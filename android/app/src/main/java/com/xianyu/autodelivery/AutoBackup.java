package com.xianyu.autodelivery;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Log;

import java.io.File;
import java.util.ArrayList;
import java.util.List;

/**
 * 可控的自动备份：每 N 天备份一次（默认 7 天），可完全关闭；支持仅充电 / 仅 WiFi 条件；
 * 备份写入与手动备份相同的目录，并只保留最近 2 份自动备份，避免占满存储。
 */
public class AutoBackup {
    private static final String TAG = "AutoBackup";
    private static final String PREF = "auto_backup";
    private static final String KEY_ENABLED = "enabled";
    private static final String KEY_INTERVAL_DAYS = "interval_days";
    private static final String KEY_ONLY_WIFI = "only_wifi";
    private static final String KEY_ONLY_CHARGING = "only_charging";
    private static final String KEY_LAST_AT = "last_at";
    private static final String KEY_LAST_RESULT = "last_result";
    private static final String KEY_LAST_ERROR = "last_error";
    private static final int KEEP_AUTO_COUNT = 2;
    private static final long DAY_MS = 24L * 60 * 60 * 1000;
    private static volatile boolean running = false;

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences(PREF, Context.MODE_PRIVATE);
    }

    public static boolean isEnabled(Context ctx) {
        return prefs(ctx).getBoolean(KEY_ENABLED, true);
    }

    public static void setEnabled(Context ctx, boolean enabled) {
        prefs(ctx).edit().putBoolean(KEY_ENABLED, enabled).apply();
    }

    public static int intervalDays(Context ctx) {
        int days = prefs(ctx).getInt(KEY_INTERVAL_DAYS, 7);
        return days <= 0 ? 7 : days;
    }

    public static void setIntervalDays(Context ctx, int days) {
        if (days != 7 && days != 14 && days != 30) days = 7;
        prefs(ctx).edit().putInt(KEY_INTERVAL_DAYS, days).apply();
    }

    public static boolean onlyWifi(Context ctx) {
        return prefs(ctx).getBoolean(KEY_ONLY_WIFI, false);
    }

    public static void setOnlyWifi(Context ctx, boolean value) {
        prefs(ctx).edit().putBoolean(KEY_ONLY_WIFI, value).apply();
    }

    public static boolean onlyCharging(Context ctx) {
        return prefs(ctx).getBoolean(KEY_ONLY_CHARGING, false);
    }

    public static void setOnlyCharging(Context ctx, boolean value) {
        prefs(ctx).edit().putBoolean(KEY_ONLY_CHARGING, value).apply();
    }

    public static long lastBackupAt(Context ctx) {
        return prefs(ctx).getLong(KEY_LAST_AT, 0);
    }

    public static String lastResult(Context ctx) {
        return prefs(ctx).getString(KEY_LAST_RESULT, "");
    }

    public static String lastError(Context ctx) {
        return prefs(ctx).getString(KEY_LAST_ERROR, "");
    }

    /** 每天触发一次的闹钟；实际是否备份由 checkAndRun 按配置判断。 */
    public static void schedule(Context ctx) {
        try {
            AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
            if (am == null) return;
            Intent intent = new Intent(ctx, AutoBackupReceiver.class);
            intent.setAction(AutoBackupReceiver.ACTION_AUTO_BACKUP);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;
            PendingIntent pi = PendingIntent.getBroadcast(ctx, 4101, intent, flags);
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, System.currentTimeMillis() + DAY_MS, pi);
        } catch (Exception e) {
            Log.w(TAG, "schedule failed", e);
        }
    }

    /** 检查开关、周期与网络/充电条件，满足时在后台线程执行一次备份。 */
    public static void checkAndRun(final Context context) {
        final Context ctx = context.getApplicationContext();
        if (running || !isEnabled(ctx)) return;
        long elapsed = System.currentTimeMillis() - lastBackupAt(ctx);
        if (elapsed < intervalDays(ctx) * DAY_MS) return;
        if (onlyWifi(ctx) && !isOnWifi(ctx)) return;
        if (onlyCharging(ctx) && !isCharging(ctx)) return;
        running = true;
        new Thread(() -> {
            try {
                String name = ConfigBackup.backup(ctx, ctx.getFilesDir());
                prefs(ctx).edit().putLong(KEY_LAST_AT, System.currentTimeMillis())
                        .putString(KEY_LAST_RESULT, name).putString(KEY_LAST_ERROR, "").apply();
                pruneOldAutoBackups(ctx);
                Log.i(TAG, "auto backup done: " + name);
            } catch (Throwable e) {
                String note = e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage();
                prefs(ctx).edit().putString(KEY_LAST_ERROR, note).apply();
                Log.w(TAG, "auto backup failed", e);
            } finally {
                running = false;
            }
        }, "auto-backup").start();
    }

    private static boolean isOnWifi(Context ctx) {
        try {
            ConnectivityManager cm = (ConnectivityManager) ctx.getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return false;
            Network network = cm.getActiveNetwork();
            if (network == null) return false;
            NetworkCapabilities caps = cm.getNetworkCapabilities(network);
            return caps != null && caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI);
        } catch (Exception e) {
            return false;
        }
    }

    private static boolean isCharging(Context ctx) {
        try {
            Intent battery = ctx.registerReceiver(null, newIntentFilterBattery());
            if (battery == null) return false;
            int status = battery.getIntExtra(BatteryManager.EXTRA_STATUS, -1);
            if (status == BatteryManager.BATTERY_STATUS_CHARGING || status == BatteryManager.BATTERY_STATUS_FULL) return true;
            int plugged = battery.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0);
            return plugged != 0;
        } catch (Exception e) {
            return false;
        }
    }

    /** 旧系统读取充电状态的粘性广播过滤器。 */
    private static android.content.IntentFilter newIntentFilterBattery() {
        return new android.content.IntentFilter(Intent.ACTION_BATTERY_CHANGED);
    }

    /** 只保留最近 2 份自动备份，兼容系统下载目录与 App 下载目录。 */
    private static void pruneOldAutoBackups(Context ctx) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            try {
                ContentResolver resolver = ctx.getContentResolver();
                List<Uri> ids = new ArrayList<>();
                try (Cursor cursor = resolver.query(
                        MediaStore.Downloads.EXTERNAL_CONTENT_URI,
                        new String[]{MediaStore.Downloads._ID},
                        MediaStore.Downloads.DISPLAY_NAME + " LIKE ?",
                        new String[]{"闲鱼自动发货备份-%"},
                        MediaStore.Downloads.DATE_ADDED + " DESC")) {
                    if (cursor != null) {
                        while (cursor.moveToNext()) ids.add(Uri.withAppendedPath(
                                MediaStore.Downloads.EXTERNAL_CONTENT_URI, String.valueOf(cursor.getLong(0))));
                    }
                }
                for (int i = KEEP_AUTO_COUNT; i < ids.size(); i++) {
                    try {
                        resolver.delete(ids.get(i), null, null);
                    } catch (Exception ignored) {
                    }
                }
            } catch (Exception e) {
                Log.w(TAG, "prune downloads failed", e);
            }
        }
        // 兼容 Android 9 及以下：直接清理公共下载目录里的旧备份。
        try {
            File dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
            pruneDir(dir);
        } catch (Exception ignored) {
        }
        // App 专属下载目录。
        try {
            pruneDir(ctx.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS));
        } catch (Exception ignored) {
        }
    }

    private static void pruneDir(File dir) {
        if (dir == null) return;
        File[] files = dir.listFiles();
        if (files == null) return;
        List<File> backups = new ArrayList<>();
        for (File f : files) {
            if (f.isFile() && f.getName().startsWith("闲鱼自动发货备份-") && f.getName().endsWith(".zip")) backups.add(f);
        }
        backups.sort((a, b) -> Long.compare(b.lastModified(), a.lastModified()));
        for (int i = KEEP_AUTO_COUNT; i < backups.size(); i++) {
            //noinspection ResultOfMethodCallIgnored
            backups.get(i).delete();
        }
    }
}
