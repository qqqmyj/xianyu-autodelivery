package com.xianyu.autodelivery;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.provider.Settings;
import android.os.IBinder;
import android.os.PowerManager;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Date;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicBoolean;

public class ServerService extends Service {
    static final String TAG = "XianyuServer";
    private static final String CHANNEL_ID = "xianyu_service";
    private static final int NOTIF_ID = 1001;
    private static final String ADMIN_EMAIL = "admin@local";
    private static final String ADMIN_PASSWORD = "Xianyu123456";
    private static final String HEALTH_URL = "http://127.0.0.1:59188/health";
    private static final long POLL_INTERVAL = 15L * 1000;
    private static final long STOCK_INTERVAL = 5L * 60 * 1000;

    private Process process;
    private Thread monitor;
    private volatile boolean stopping = false;
    private volatile boolean lastHealthOk = false;
    private String lastNotifText = "";
    private long lastWidgetRefresh = 0;
    private final AtomicBoolean monitorStarted = new AtomicBoolean(false);
    private PowerManager.WakeLock wakeLock;
    private long lastPoll = 0;
    private long lastStockPoll = 0;
    private long lastLogCleanup = 0;

    @Override
    public void onCreate() {
        super.onCreate();
        createChannel();
        AlertCenter.ensureChannels(this);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        Notification notification = buildNotification();
        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(NOTIF_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        } else {
            startForeground(NOTIF_ID, notification);
        }
        WatchdogReceiver.schedule(this);
        if (monitorStarted.compareAndSet(false, true)) {
            stopping = false;
            startMonitor();
        }
        return START_STICKY;
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm == null) return;
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID, "闲鱼自动发货服务", NotificationManager.IMPORTANCE_LOW);
            channel.setDescription("保持自动发货服务在后台运行");
            channel.setShowBadge(false);
            nm.createNotificationChannel(channel);
        }
    }

    private Notification buildNotification() {
        SharedPreferences status = getSharedPreferences("status", MODE_PRIVATE);
        boolean online = lastHealthOk;
        boolean paused = status.getLong("paused_until", 0) > System.currentTimeMillis() / 1000;
        String today = new SimpleDateFormat("yyyy-MM-dd", Locale.CHINA).format(new Date());
        int count = today.equals(status.getString("today_date", "")) ? status.getInt("today_count", 0) : 0;
        String amount = today.equals(status.getString("today_date", "")) ? status.getString("today_amount", "0") : "0";
        String text;
        if (!online) {
            text = "本地服务未响应 · 正在自动重启…";
        } else if (paused) {
            long until = status.getLong("paused_until", 0);
            String hm = new SimpleDateFormat("HH:mm", Locale.CHINA).format(new Date(until * 1000));
            text = "已暂停自动发货（恢复于 " + hm + "）· 点此打开后台";
        } else {
            text = "在线 · 今日订单 " + count + " 单 · ¥" + amount + " · 点此打开后台";
        }
        return buildNotification(text, paused);
    }

    private PendingIntent flagsPi(Intent intent, int requestCode, boolean activity) {
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;
        return activity ? PendingIntent.getActivity(this, requestCode, intent, flags)
                : PendingIntent.getBroadcast(this, requestCode, intent, flags);
    }

    private Notification buildNotification(String text, boolean paused) {
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pending = flagsPi(openIntent, 0, true);

        Intent logIntent = new Intent(this, LogActivity.class);
        logIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        logIntent.putExtra("error_only", true);
        PendingIntent logPi = flagsPi(logIntent, 5002, true);

        Intent pauseIntent = new Intent(this, ControlReceiver.class);
        pauseIntent.setAction(paused ? ControlReceiver.ACTION_RESUME : ControlReceiver.ACTION_PAUSE);
        PendingIntent pausePi = flagsPi(pauseIntent, 5001, false);

        Intent restartIntent = new Intent(this, ControlReceiver.class);
        restartIntent.setAction(ControlReceiver.ACTION_RESTART);
        PendingIntent restartPi = flagsPi(restartIntent, 5003, false);

        Notification.Builder builder;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            builder = new Notification.Builder(this, CHANNEL_ID);
        } else {
            builder = new Notification.Builder(this);
        }
        return builder
                .setSmallIcon(R.drawable.ic_stat)
                .setContentTitle("闲鱼自动发货运行中")
                .setContentText(text)
                .setOngoing(true)
                .setContentIntent(pending)
                .addAction(R.drawable.ic_stat, paused ? "恢复发货" : "暂停1小时", pausePi)
                .addAction(R.drawable.ic_stat, "日志", logPi)
                .addAction(R.drawable.ic_stat, "重启", restartPi)
                .build();
    }

    private void startMonitor() {
        monitor = new Thread(() -> {
            long unhealthySince = 0;
            while (!stopping) {
                try {
                    updateWakeLock();
                    checkDailyRestart();
                    checkLogCleanup();
                    checkDiskAndLogs();

                    // 只在进程已经退出时回收退出码；进程正常运行时绝不能阻塞在 waitFor()，
                    // 否则整个监控线程会停住，通知栏状态与后台统计都不再更新。
                    if (process != null && !process.isAlive()) {
                        int code = -1;
                        try {
                            code = process.waitFor();
                        } catch (InterruptedException ie) {
                            throw ie;
                        }
                        Log.w(TAG, "server exited with code " + code);
                        process = null;
                        lastHealthOk = false;
                        updateStatusNotification();
                    }

                    boolean healthy = isHealthy();
                    lastHealthOk = healthy;
                    if (healthy) {
                        unhealthySince = 0;
                        if (System.currentTimeMillis() - lastPoll >= POLL_INTERVAL) {
                            lastPoll = System.currentTimeMillis();
                            pollBackend();
                        }
                        updateStatusNotification();
                        Thread.sleep(2500);
                        continue;
                    }

                    if (unhealthySince == 0) unhealthySince = System.currentTimeMillis();
                    updateStatusNotification();
                    if (process != null && process.isAlive()) {
                        // 启动期若正在做大数据库瘦身，给足 6 分钟，避免被误判僵死强杀
                        long timeoutMs = isCompacting() ? 6L * 60 * 1000 : 30000L;
                        if (System.currentTimeMillis() - unhealthySince > timeoutMs) {
                            Log.w(TAG, "server unresponsive for " + timeoutMs + "ms, restarting process");
                            killProcess();
                            unhealthySince = 0;
                        } else {
                            Thread.sleep(800);
                            continue;
                        }
                    }
                    process = spawn();
                    if (process == null) {
                        Log.w(TAG, "spawn failed, retry in 4s");
                        Thread.sleep(4000);
                        continue;
                    }
                    Thread.sleep(2500);
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                    break;
                } catch (Exception e) {
                    Log.e(TAG, "monitor loop error", e);
                    try {
                        Thread.sleep(3000);
                    } catch (InterruptedException ie) {
                        Thread.currentThread().interrupt();
                        break;
                    }
                }
            }
        }, "xianyu-server-monitor");
        monitor.start();
    }

    /** 根据设置持有/释放 CPU 唤醒锁，防止息屏后深度休眠导致 WebSocket 断连 */
    private void updateWakeLock() {
        boolean keep = getSharedPreferences("app", MODE_PRIVATE).getBoolean("keep_awake", true);
        try {
            if (keep && wakeLock == null) {
                PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
                if (pm != null) {
                    wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "xianyu:keepalive");
                    wakeLock.setReferenceCounted(false);
                    wakeLock.acquire();
                }
            } else if (!keep && wakeLock != null) {
                wakeLock.release();
                wakeLock = null;
            }
        } catch (Exception e) {
            Log.w(TAG, "wakelock update failed", e);
        }
    }

    /** 每天凌晨 4 点左右自动重启一次服务，清理内存与长连接 */
    private void checkDailyRestart() {
        SharedPreferences sp = getSharedPreferences("app", MODE_PRIVATE);
        if (!sp.getBoolean("daily_restart", true)) return;
        Calendar c = Calendar.getInstance();
        if (c.get(Calendar.HOUR_OF_DAY) != 4) return;
        String today = new SimpleDateFormat("yyyy-MM-dd", Locale.CHINA).format(new Date());
        if (today.equals(sp.getString("last_daily_restart", ""))) return;
        sp.edit().putString("last_daily_restart", today).apply();
        Log.i(TAG, "daily restart triggered");
        killProcess();
    }

    private void killProcess() {
        try {
            if (process != null && process.isAlive()) {
                process.destroy();
                process.waitFor();
            }
        } catch (Exception ignored) {
        }
        process = null;
    }

    /** 每天清理一次 logs 目录下超过 7 天的旧日志文件 */
    private void checkLogCleanup() {
        long now = System.currentTimeMillis();
        if (now - lastLogCleanup < 6L * 60 * 60 * 1000) return;
        lastLogCleanup = now;
        try {
            File dir = new File(getFilesDir(), "logs");
            File[] files = dir.listFiles();
            if (files == null) return;
            long cutoff = now - 7L * 24 * 60 * 60 * 1000;
            for (File f : files) {
                if (f.isFile() && !"server.log".equals(f.getName()) && f.lastModified() < cutoff) {
                    //noinspection ResultOfMethodCallIgnored
                    f.delete();
                }
            }
        } catch (Exception ignored) {
        }
    }

    private long lastDiskCheck = 0;

    /** 只清 WebView 磁盘缓存，不动 Cookies / LocalStorage / IndexedDB，避免登录态与配置丢失 */
    private void clearWebViewDiskCache() {
        try {
            File defaultDir = new File(getApplicationInfo().dataDir, "app_webview/Default");
            String[] cacheNames = {"Cache", "Code Cache", "GPUCache", "GrShaderCache", "Service Worker"};
            for (String name : cacheNames) {
                clearDirContents(new File(defaultDir, name));
            }
        } catch (Throwable ignored) {
        }
    }

    private void clearDirContents(File dir) {
        File[] files = dir.listFiles();
        if (files == null) return;
        for (File f : files) {
            //noinspection ResultOfMethodCallIgnored
            if (f.isDirectory()) clearDirContents(f);
            else f.delete();
        }
    }

    /** 每 6 小时检查磁盘可用空间与日志占用，过低时提醒并清理旧轮转日志 */
    private void checkDiskAndLogs() {
        long now = System.currentTimeMillis();
        if (now - lastDiskCheck < 6L * 60 * 60 * 1000) return;
        lastDiskCheck = now;
        try {
            android.os.StatFs fs = new android.os.StatFs(getFilesDir().getAbsolutePath());
            long freeMb = fs.getAvailableBytes() / (1024 * 1024);
            if (freeMb < 500) {
                AlertCenter.notifySystem(this, 2005, "手机存储空间不足（剩余 " + freeMb + " MB）",
                        "可能影响配置备份与订单数据库，请清理相册或旧备份文件");
            }
            // 每天清理一次 WebView 磁盘缓存与超过 24 小时的临时缓存，避免长期累积到数十 MB。
            SharedPreferences storagePrefs = getSharedPreferences("xy_storage", MODE_PRIVATE);
            long lastCacheClean = storagePrefs.getLong("last_cache_clean", 0);
            if (now - lastCacheClean >= 24L * 60 * 60 * 1000) {
                storagePrefs.edit().putLong("last_cache_clean", now).apply();
                clearWebViewDiskCache();
                File[] cached = getCacheDir().listFiles();
                if (cached != null) {
                    long cacheCutoff = now - 24L * 60 * 60 * 1000;
                    for (File f : cached) {
                        if (f.isFile() && f.lastModified() < cacheCutoff) {
                            //noinspection ResultOfMethodCallIgnored
                            f.delete();
                        }
                    }
                }
            }
            File dir = new File(getFilesDir(), "logs");
            File[] files = dir.listFiles();
            if (files == null) return;
            long total = 0;
            java.util.List<File> rot = new java.util.ArrayList<>();
            for (File f : files) {
                if (!f.isFile()) continue;
                total += f.length();
                if (!"server.log".equals(f.getName())) rot.add(f);
            }
            if (total > 50L * 1024 * 1024) {
                java.util.Collections.sort(rot, (a, b) -> Long.compare(a.lastModified(), b.lastModified()));
                for (File f : rot) {
                    if (total <= 30L * 1024 * 1024) break;
                    total -= f.length();
                    //noinspection ResultOfMethodCallIgnored
                    f.delete();
                }
                Log.i(TAG, "old rotation logs pruned, remaining " + (total / (1024 * 1024)) + "MB");
            }
        } catch (Exception ignored) {
        }
    }

    /** 拉取今日统计、暂停状态、待处理异常、账号运行状态、卡密库存 */
    private void pollBackend() {
        try {
            String today = new SimpleDateFormat("yyyy-MM-dd", Locale.CHINA).format(new Date());
            SharedPreferences status = getSharedPreferences("status", MODE_PRIVATE);
            try {
                JSONObject stat = ApiClient.getObject(
                        "/api/v1/analytics/orders?start_date=" + today + "&end_date=" + today + ApiClient.tzQuery());
                JSONObject rs = ApiClient.revenueStats(stat);
                if (rs != null) {
                    int count = rs.optInt("total_orders", 0);
                    double amount = rs.optDouble("total_amount", 0);
                    status.edit().putString("today_date", today)
                            .putInt("today_count", count)
                            .putString("today_amount", String.format(Locale.US, "%.2f", amount))
                            .apply();
                }
            } catch (Exception e) {
                Log.w(TAG, "stats poll failed: " + e.getMessage());
            }
            try {
                long until = ApiClient.fetchPausedUntil();
                status.edit().putLong("paused_until", until).apply();
            } catch (Exception e) {
                Log.w(TAG, "pause poll failed: " + e.getMessage());
            }
            try {
                JSONObject issues = ApiClient.getObject("/api/v1/automation-issues");
                AlertCenter.handleIssues(this, issues.optJSONArray("runs"), issues.optJSONArray("pending_tasks"));
            } catch (Exception e) {
                Log.w(TAG, "issues poll failed: " + e.getMessage());
            }
            try {
                AlertCenter.handleRuntimeStatus(this, ApiClient.getObject("/api/v1/accounts/runtime-status"));
            } catch (Exception e) {
                Log.w(TAG, "runtime status poll failed: " + e.getMessage());
            }
            if (System.currentTimeMillis() - lastStockPoll >= STOCK_INTERVAL) {
                lastStockPoll = System.currentTimeMillis();
                try {
                    AlertCenter.handleStock(this, ApiClient.getArray("/api/v1/cards"));
                } catch (Exception e) {
                    Log.w(TAG, "stock poll failed: " + e.getMessage());
                }
            }
            XianyuWidget.refresh(this);
        } catch (Exception e) {
            Log.w(TAG, "poll backend failed", e);
        }
    }

    private void updateStatusNotification() {
        SharedPreferences status = getSharedPreferences("status", MODE_PRIVATE);
        status.edit().putBoolean("online", lastHealthOk).apply();
        boolean paused = status.getLong("paused_until", 0) > System.currentTimeMillis() / 1000;
        String today = new SimpleDateFormat("yyyy-MM-dd", Locale.CHINA).format(new Date());
        int count = today.equals(status.getString("today_date", "")) ? status.getInt("today_count", 0) : 0;
        String amount = today.equals(status.getString("today_date", "")) ? status.getString("today_amount", "0") : "0";
        String text;
        if (!lastHealthOk) {
            text = "本地服务未响应 · 正在自动重启…";
        } else if (paused) {
            long until = status.getLong("paused_until", 0);
            String hm = new SimpleDateFormat("HH:mm", Locale.CHINA).format(new Date(until * 1000));
            text = "已暂停自动发货（恢复于 " + hm + "）· 点此打开后台";
        } else {
            text = "在线 · 今日订单 " + count + " 单 · ¥" + amount + " · 点此打开后台";
        }
        // 小组件独立节流刷新：即使通知文案没变，后台统计更新后也要同步到桌面
        long nowMs = System.currentTimeMillis();
        if (text.equals(lastNotifText) && nowMs - lastWidgetRefresh < 5000) return;
        lastNotifText = text;
        lastWidgetRefresh = nowMs;
        XianyuWidget.refresh(this);
        try {
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null) nm.notify(NOTIF_ID, buildNotification(text, paused));
        } catch (Exception ignored) {
        }
    }

    /** 内核启动期正在清理/压缩大数据库时会创建标记文件，此时放宽健康检查超时。 */
    private boolean isCompacting() {
        try {
            File marker = new File(new File(getFilesDir(), "data"), "xianyu_data.db.compacting");
            return marker.exists();
        } catch (Exception e) {
            return false;
        }
    }

    private boolean isHealthy() {
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(HEALTH_URL).openConnection();
            conn.setConnectTimeout(1000);
            conn.setReadTimeout(1000);
            int code = conn.getResponseCode();
            return code == 200;
        } catch (Exception e) {
            return false;
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
    }

    /** 兜底：从 APK 内解压 libxianyu.so 到私有目录，保证内核始终能作为独立进程启动。 */
    private boolean extractNativeBinary(File target) {
        try {
            File dir = target.getParentFile();
            if (dir != null && !dir.exists()) {
                //noinspection ResultOfMethodCallIgnored
                dir.mkdirs();
            }
            File tmp = new File(target.getAbsolutePath() + ".tmp");
            try (java.util.zip.ZipFile apk = new java.util.zip.ZipFile(getApplicationInfo().sourceDir)) {
                java.util.zip.ZipEntry entry = apk.getEntry("lib/arm64-v8a/libxianyu.so");
                if (entry == null) return false;
                try (InputStream in = apk.getInputStream(entry);
                     FileOutputStream out = new FileOutputStream(tmp)) {
                    byte[] buf = new byte[65536];
                    int n;
                    while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                }
            }
            if (!tmp.renameTo(target)) {
                //noinspection ResultOfMethodCallIgnored
                target.delete();
                //noinspection ResultOfMethodCallIgnored
                tmp.renameTo(target);
            }
            //noinspection ResultOfMethodCallIgnored
            target.setExecutable(true, false);
            return target.exists() && target.length() > 1024 * 1024;
        } catch (Exception e) {
            Log.e(TAG, "extract native binary failed", e);
            return false;
        }
    }

    private Process spawn() {
        try {
            File bin = new File(getApplicationInfo().nativeLibraryDir, "libxianyu.so");
            if (!bin.exists()) {
                // 某些安装方式下系统不会解压原生库，改为从 APK 自愈解压一份到私有目录执行。
                bin = new File(new File(getFilesDir(), "native"), "libxianyu.so");
                if (!bin.exists() || bin.length() < 1024 * 1024) {
                    if (!extractNativeBinary(bin)) {
                        Log.e(TAG, "missing binary: " + bin.getAbsolutePath());
                        return null;
                    }
                }
            }
            if (!bin.canExecute()) {
                //noinspection ResultOfMethodCallIgnored
                bin.setExecutable(true, false);
            }
            File workdir = getFilesDir();
            File logs = new File(workdir, "logs");
            if (!logs.exists()) {
                //noinspection ResultOfMethodCallIgnored
                logs.mkdirs();
            }
            File logFile = new File(logs, "server.log");
            if (logFile.length() > 5L * 1024 * 1024) {
                File oldLog = new File(logs, "server.log.old");
                //noinspection ResultOfMethodCallIgnored
                oldLog.delete();
                //noinspection ResultOfMethodCallIgnored
                logFile.renameTo(oldLog);
            }

            File caFile = new File(workdir, "cacert.pem");
            if (!caFile.exists() || caFile.length() == 0) {
                try (InputStream in = getAssets().open("cacert.pem");
                     FileOutputStream out = new FileOutputStream(caFile)) {
                    byte[] buffer = new byte[8192];
                    int read;
                    while ((read = in.read(buffer)) > 0) {
                        out.write(buffer, 0, read);
                    }
                }
            }

            ProcessBuilder pb = new ProcessBuilder(
                    bin.getAbsolutePath(),
                    "-workdir", workdir.getAbsolutePath(),
                    "-addr", "127.0.0.1:59188",
                    "-no-browser",
                    "-ensure-admin",
                    "-admin-email", ADMIN_EMAIL,
                    "-admin-password", ADMIN_PASSWORD,
                    "-device-id", resolveDeviceId()
            );
            pb.directory(workdir);
            pb.redirectErrorStream(true);
            pb.redirectOutput(ProcessBuilder.Redirect.appendTo(logFile));

            // 关键：GOOS=android 且开启 cgo 时会优先走系统 getaddrinfo；
            // 这里显式锁定 cgo 解析器，避免去读不存在的 /etc/resolv.conf。
            pb.environment().put("GODEBUG", "netdns=cgo");
            pb.environment().put("SSL_CERT_FILE", caFile.getAbsolutePath());
            pb.environment().put("HOME", workdir.getAbsolutePath());
            pb.environment().put("TMPDIR", getCacheDir().getAbsolutePath());
            pb.environment().put("PATH", "/system/bin:/system/xbin");

            Log.i(TAG, "starting server: " + bin.getAbsolutePath());
            return pb.start();
        } catch (Exception e) {
            Log.e(TAG, "spawn failed", e);
            return null;
        }
    }

    /** resolveDeviceId 返回用于离线授权绑定的稳定设备标识：优先 ANDROID_ID，异常时退回持久化随机值。 */
    private String resolveDeviceId() {
        try {
            String androidID = Settings.Secure.getString(getContentResolver(), Settings.Secure.ANDROID_ID);
            if (androidID != null && !androidID.trim().isEmpty()) {
                return androidID.trim();
            }
        } catch (Exception ignored) {
        }
        android.content.SharedPreferences sp = getSharedPreferences("xianyu_license", MODE_PRIVATE);
        String fallback = sp.getString("device_fallback", "");
        if (fallback == null || fallback.isEmpty()) {
            fallback = java.util.UUID.randomUUID().toString().replace("-", "");
            sp.edit().putString("device_fallback", fallback).apply();
        }
        return fallback;
    }

    @Override
    public void onDestroy() {
        stopping = true;
        killProcess();
        if (wakeLock != null) {
            try {
                wakeLock.release();
            } catch (Exception ignored) {
            }
            wakeLock = null;
        }
        monitorStarted.set(false);
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
