package com.xianyu.autodelivery;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.util.Log;
import android.widget.RemoteViews;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/** 桌面小组件：一眼看在线状态 / 今日订单 / 今日金额 / 待处理异常，点主体进 App、点「重启」恢复服务。 */
public class XianyuWidget extends AppWidgetProvider {

    private static final String TAG = "XianyuWidget";

    public static void refresh(Context ctx) {
        try {
            AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
            if (mgr == null) return;
            ComponentName cn = new ComponentName(ctx, XianyuWidget.class);
            int[] ids = mgr.getAppWidgetIds(cn);
            if (ids == null || ids.length == 0) return;
            for (int id : ids) updateWidget(ctx, mgr, id);
        } catch (Exception e) {
            Log.w(TAG, "refresh widget failed", e);
        }
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        for (int id : appWidgetIds) updateWidget(context, appWidgetManager, id);
    }

    private static void updateWidget(Context ctx, AppWidgetManager mgr, int id) {
        try {
            SharedPreferences sp = ctx.getSharedPreferences("status", Context.MODE_PRIVATE);
            boolean online = sp.getBoolean("online", false);
            String today = new SimpleDateFormat("yyyy-MM-dd", Locale.CHINA).format(new Date());
            boolean isToday = today.equals(sp.getString("today_date", ""));
            int count = isToday ? sp.getInt("today_count", 0) : 0;
            String amount = isToday ? sp.getString("today_amount", "0.00") : "0.00";
            int issues = sp.getInt("issue_count", 0);
            boolean paused = sp.getLong("paused_until", 0) > System.currentTimeMillis() / 1000;

            RemoteViews views = new RemoteViews(ctx.getPackageName(), R.layout.widget_layout);
            String text;
            int color;
            if (!online) {
                text = "○ 本地服务未响应 · 点此恢复";
                color = 0xFFF87171;
            } else if (paused) {
                text = "⏸ 已暂停发货 · 今日 " + count + " 单";
                color = 0xFFFBBF24;
            } else {
                text = "● 在线 · 今日 " + count + " 单 · ¥" + amount;
                if (issues > 0) text += " · 异常 " + issues;
                color = issues > 0 ? 0xFFFBBF24 : 0xFF4ADE80;
            }
            views.setTextViewText(R.id.widget_status, text);
            views.setTextColor(R.id.widget_status, color);

            int flags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;

            Intent open = new Intent(ctx, MainActivity.class);
            open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            views.setOnClickPendingIntent(R.id.widget_root, PendingIntent.getActivity(ctx, 6001, open, flags));

            Intent restart = new Intent(ctx, ControlReceiver.class);
            restart.setAction(ControlReceiver.ACTION_RESTART);
            views.setOnClickPendingIntent(R.id.widget_restart,
                    PendingIntent.getBroadcast(ctx, 6002, restart, flags));

            mgr.updateAppWidget(id, views);
        } catch (Exception e) {
            Log.w(TAG, "update widget failed for id " + id, e);
        }
    }
}
