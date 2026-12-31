package com.xianyu.autodelivery;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.util.Log;

import java.net.HttpURLConnection;
import java.net.URL;

/** 每 15 分钟巡检一次：服务被系统杀掉时尝试拉起，拉不起来则发通知提示手动恢复。 */
public class WatchdogReceiver extends BroadcastReceiver {
    private static final String ACTION_WATCHDOG = "com.xianyu.autodelivery.action.WATCHDOG";
    private static final int ID_DEAD = 1002;
    private static final long INTERVAL_MS = 15L * 60 * 1000;

    static void schedule(Context ctx) {
        try {
            AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
            if (am == null) return;
            Intent intent = new Intent(ctx, WatchdogReceiver.class);
            intent.setAction(ACTION_WATCHDOG);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;
            PendingIntent pi = PendingIntent.getBroadcast(ctx, 4001, intent, flags);
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, System.currentTimeMillis() + INTERVAL_MS, pi);
        } catch (Exception e) {
            Log.w(ServerService.TAG, "watchdog schedule failed", e);
        }
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        final Context app = context.getApplicationContext();
        schedule(app);
        if (intent == null || !ACTION_WATCHDOG.equals(intent.getAction())) return;
        SharedPreferences appSp = app.getSharedPreferences("app", Context.MODE_PRIVATE);
        if (!appSp.getBoolean("service_enabled", true)) return;
        if (System.currentTimeMillis() < appSp.getLong("maintenance_until", 0)) return;

        final PendingResult result = goAsync();
        new Thread(() -> {
            try {
                if (healthOk()) {
                    appSp.edit().putInt("watchdog_fail_streak", 0).apply();
                    dismissDeadNotification(app);
                    return;
                }
                int streak = appSp.getInt("watchdog_fail_streak", 0);
                if (streak == 0) KeepAliveStats.recordKill(app);
                if (streak < 3) {
                    try {
                        Intent svc = new Intent(app, ServerService.class);
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) app.startForegroundService(svc);
                        else app.startService(svc);
                        Thread.sleep(4000);
                        if (healthOk()) {
                            appSp.edit().putInt("watchdog_fail_streak", 0).apply();
                            KeepAliveStats.recordPull(app);
                            dismissDeadNotification(app);
                            return;
                        }
                    } catch (Throwable e) {
                        Log.w(ServerService.TAG, "watchdog start service failed", e);
                    }
                    appSp.edit().putInt("watchdog_fail_streak", streak + 1).apply();
                }
                notifyDead(app, streak >= 3);
            } catch (Exception e) {
                Log.w(ServerService.TAG, "watchdog error", e);
            } finally {
                result.finish();
            }
        }, "watchdog").start();
    }

    private static boolean healthOk() {
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(ApiClient.BASE + "/health").openConnection();
            conn.setConnectTimeout(1200);
            conn.setReadTimeout(1200);
            return conn.getResponseCode() == 200;
        } catch (Exception e) {
            return false;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static void dismissDeadNotification(Context ctx) {
        try {
            NotificationManager nm = ctx.getSystemService(NotificationManager.class);
            if (nm != null) nm.cancel(ID_DEAD);
        } catch (Exception ignored) {
        }
    }

    private static void notifyDead(Context ctx, boolean giveUp) {
        try {
            NotificationManager nm = ctx.getSystemService(NotificationManager.class);
            if (nm == null) return;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                NotificationChannel ch = new NotificationChannel("xianyu_service", "闲鱼自动发货服务",
                        NotificationManager.IMPORTANCE_LOW);
                nm.createNotificationChannel(ch);
                AlertCenter.ensureChannels(ctx);
            }
            Intent open = new Intent(ctx, MainActivity.class);
            open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;
            PendingIntent pi = PendingIntent.getActivity(ctx, 4102, open, flags);
            String chId = (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && giveUp)
                    ? AlertCenter.CH_HIGH : "xianyu_service";
            Notification.Builder b;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) b = new Notification.Builder(ctx, chId);
            else b = new Notification.Builder(ctx);
            b.setSmallIcon(R.drawable.ic_stat)
                    .setContentTitle(giveUp ? "服务反复启动失败，需人工处理" : "自动发货服务已停止")
                    .setContentText(giveUp ? "已连续 3 次无法拉起，请打开 App 查看日志或检查省电设置"
                            : "系统可能清理了后台，点此打开 App 恢复服务")
                    .setAutoCancel(true)
                    .setContentIntent(pi);
            if (giveUp && !AlertCenter.isQuietNow(ctx)) b.setDefaults(Notification.DEFAULT_ALL);
            nm.notify(ID_DEAD, b.build());
        } catch (Exception ignored) {
        }
    }
}
