package com.xianyu.autodelivery;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;

/** 处理通知栏常驻通知上的快捷按钮：暂停/恢复发货、重启服务。 */
public class ControlReceiver extends BroadcastReceiver {
    public static final String ACTION_RESTART = "com.xianyu.autodelivery.action.RESTART";
    public static final String ACTION_PAUSE = "com.xianyu.autodelivery.action.PAUSE";
    public static final String ACTION_RESUME = "com.xianyu.autodelivery.action.RESUME";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || intent.getAction() == null) return;
        String action = intent.getAction();
        final Context app = context.getApplicationContext();
        if (ACTION_RESTART.equals(action)) {
            final PendingResult result = goAsync();
            new Thread(() -> {
                try {
                    app.getSharedPreferences("app", Context.MODE_PRIVATE).edit()
                            .putLong("maintenance_until", System.currentTimeMillis() + 60000).apply();
                    app.stopService(new Intent(app, ServerService.class));
                    Thread.sleep(1600);
                    app.getSharedPreferences("app", Context.MODE_PRIVATE).edit()
                            .putLong("maintenance_until", 0).apply();
                    Intent svc = new Intent(app, ServerService.class);
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) app.startForegroundService(svc);
                    else app.startService(svc);
                    AlertCenter.showToast(app, "服务已重启");
                } catch (Exception e) {
                    AlertCenter.showToast(app, "重启失败：" + e.getMessage());
                } finally {
                    result.finish();
                }
            }, "ctrl-restart").start();
            return;
        }
        if (ACTION_PAUSE.equals(action) || ACTION_RESUME.equals(action)) {
            final int minutes = ACTION_PAUSE.equals(action) ? 60 : 0;
            final PendingResult result = goAsync();
            new Thread(() -> {
                try {
                    int n = ApiClient.pauseAll(minutes);
                    SharedPreferences sp = app.getSharedPreferences("status", Context.MODE_PRIVATE);
                    if (minutes > 0) {
                        long until = System.currentTimeMillis() / 1000 + minutes * 60L;
                        sp.edit().putLong("paused_until", until).apply();
                        AlertCenter.showToast(app, "已暂停自动发货 " + minutes + " 分钟（" + n + " 个账号）");
                    } else {
                        sp.edit().putLong("paused_until", 0).apply();
                        AlertCenter.showToast(app, "已恢复自动发货");
                    }
                    try {
                        Intent svc = new Intent(app, ServerService.class);
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) app.startForegroundService(svc);
                        else app.startService(svc);
                    } catch (Exception ignored) {
                    }
                } catch (Exception e) {
                    AlertCenter.showToast(app, "操作失败：" + e.getMessage());
                } finally {
                    result.finish();
                }
            }, "ctrl-pause").start();
        }
    }

    static Handler mainHandler() {
        return new Handler(Looper.getMainLooper());
    }
}
