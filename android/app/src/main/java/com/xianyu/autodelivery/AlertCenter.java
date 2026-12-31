package com.xianyu.autodelivery;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Calendar;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/** 本地异常提醒：发货失败/待处理订单、账号掉线。支持夜间静默与去重。 */
public class AlertCenter {
    public static final String CH_HIGH = "xianyu_alert";
    public static final String CH_SILENT = "xianyu_alert_silent";
    public static final String CH_MESSAGE = "xianyu_message";
    private static final int ID_ISSUES = 2001;
    private static final int ID_ACCOUNT = 2002;
    private static final String PREF = "alerts";

    public static void ensureChannels(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        if (nm == null) return;
        NotificationChannel high = new NotificationChannel(CH_HIGH, "异常与待处理提醒",
                NotificationManager.IMPORTANCE_HIGH);
        high.setDescription("发货失败、待处理订单、账号掉线时提醒");
        high.enableVibration(true);
        high.setShowBadge(true);
        nm.createNotificationChannel(high);

        NotificationChannel silent = new NotificationChannel(CH_SILENT, "夜间静默提醒",
                NotificationManager.IMPORTANCE_LOW);
        silent.setDescription("夜间免打扰时段内的异常提醒，不响铃不震动");
        silent.setShowBadge(true);
        nm.createNotificationChannel(silent);

        NotificationChannel msg = new NotificationChannel(CH_MESSAGE, "新消息提醒",
                NotificationManager.IMPORTANCE_DEFAULT);
        msg.setDescription("开启聊天页「浏览器提醒」后，收到买家新消息时通知");
        msg.enableVibration(true);
        msg.setShowBadge(true);
        nm.createNotificationChannel(msg);
    }

    public static boolean isQuietNow(Context ctx) {
        SharedPreferences app = ctx.getSharedPreferences("app", Context.MODE_PRIVATE);
        if (!app.getBoolean("quiet_hours", true)) return false;
        int hour = Calendar.getInstance().get(Calendar.HOUR_OF_DAY);
        return hour >= 0 && hour < 7;
    }

    private static String channelId(Context ctx) {
        return isQuietNow(ctx) ? CH_SILENT : CH_HIGH;
    }

    private static PendingIntent openActivity(Context ctx, Class<?> cls, int requestCode, String extraKey, String extraValue) {
        Intent intent = new Intent(ctx, cls);
        intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        if (extraKey != null) intent.putExtra(extraKey, extraValue);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;
        return PendingIntent.getActivity(ctx, requestCode, intent, flags);
    }

    /** 同一提醒在 10 分钟内只弹一次，避免异常轮询反复轰炸同一条订单/账号。 */
    private static final long DEDUPE_WINDOW_MS = 10L * 60 * 1000;

    private static boolean isDuplicateNotify(Context ctx, String key) {
        try {
            SharedPreferences sp = ctx.getSharedPreferences(PREF, Context.MODE_PRIVATE);
            String raw = sp.getString("notify_dedupe", "");
            JSONObject map = raw == null || raw.isEmpty() ? new JSONObject() : new JSONObject(raw);
            long now = System.currentTimeMillis();
            java.util.Iterator<String> it = map.keys();
            while (it.hasNext()) {
                String k = it.next();
                if (now - map.optLong(k, 0) > DEDUPE_WINDOW_MS) it.remove();
            }
            long last = map.optLong(key, 0);
            if (last > 0 && now - last < DEDUPE_WINDOW_MS) {
                sp.edit().putString("notify_dedupe", map.toString()).apply();
                return true;
            }
            map.put(key, now);
            sp.edit().putString("notify_dedupe", map.toString()).apply();
            return false;
        } catch (Exception e) {
            return false;
        }
    }

    private static void notify(Context ctx, int id, String title, String text, String bigText, Class<?> target, int reqCode) {
        try {
            if (isDuplicateNotify(ctx, title + "|" + (text == null ? "" : text))) return;
            ensureChannels(ctx);
            NotificationManager nm = ctx.getSystemService(NotificationManager.class);
            if (nm == null) return;
            Notification.Builder b;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                b = new Notification.Builder(ctx, channelId(ctx));
            } else {
                b = new Notification.Builder(ctx);
                b.setPriority(isQuietNow(ctx) ? Notification.PRIORITY_LOW : Notification.PRIORITY_HIGH);
            }
            b.setSmallIcon(R.drawable.ic_stat)
                    .setContentTitle(title)
                    .setContentText(text)
                    .setStyle(new Notification.BigTextStyle().bigText(bigText == null ? text : bigText))
                    .setAutoCancel(true)
                    .setContentIntent(openActivity(ctx, target, reqCode, null, null));
            if (!isQuietNow(ctx)) b.setDefaults(Notification.DEFAULT_ALL);
            nm.notify(id, b.build());
        } catch (Exception ignored) {
        }
    }

    private static Set<String> loadSet(SharedPreferences sp, String key) {
        Set<String> out = new HashSet<>();
        String raw = sp.getString(key, "");
        if (raw == null || raw.isEmpty()) return out;
        try {
            JSONArray arr = new JSONArray(raw);
            for (int i = 0; i < arr.length(); i++) out.add(arr.optString(i));
        } catch (Exception ignored) {
        }
        return out;
    }

    private static void saveSet(SharedPreferences sp, String key, Set<String> set) {
        JSONArray arr = new JSONArray();
        try {
            for (String s : set) arr.put(s);
        } catch (Exception ignored) {
        }
        sp.edit().putString(key, arr.toString()).apply();
    }

    public static String truncate(String s, int max) {
        if (s == null) return "";
        s = s.replace('\n', ' ').replace('\r', ' ').trim();
        return s.length() > max ? s.substring(0, max) + "…" : s;
    }

    /**
     * 处理 automation-issues 返回：统计待处理数、写入状态、对新出现的异常发通知。
     * @return 待处理总数
     */
    public static int handleIssues(Context ctx, JSONArray runs, JSONArray tasks) {
        SharedPreferences sp = ctx.getSharedPreferences(PREF, Context.MODE_PRIVATE);
        Set<String> oldSeen = loadSet(sp, "seen_issue_keys");
        Set<String> nowKeys = new HashSet<>();
        List<String> newLines = new ArrayList<>();
        int total = 0;
        String firstMsg = "";
        if (runs != null) {
            for (int i = 0; i < runs.length(); i++) {
                JSONObject o = runs.optJSONObject(i);
                if (o == null) continue;
                total++;
                String key = "r" + o.optLong("id", 0);
                nowKeys.add(key);
                String order = o.optString("order_id", "");
                String msg = o.optString("error_message", "执行异常");
                String line = (order.isEmpty() ? "" : "订单 " + order + "：") + truncate(msg, 80);
                if (firstMsg.isEmpty()) firstMsg = line;
                if (!oldSeen.contains(key)) newLines.add(line);
            }
        }
        if (tasks != null) {
            for (int i = 0; i < tasks.length(); i++) {
                JSONObject o = tasks.optJSONObject(i);
                if (o == null) continue;
                total++;
                String key = "t" + o.optLong("id", 0);
                nowKeys.add(key);
                String msg = o.optString("error_message", "任务失败");
                String line = "延期任务：" + truncate(msg, 80);
                if (firstMsg.isEmpty()) firstMsg = line;
                if (!oldSeen.contains(key)) newLines.add(line);
            }
        }
        SharedPreferences status = ctx.getSharedPreferences("status", Context.MODE_PRIVATE);
        status.edit().putInt("issue_count", total)
                .putString("issue_first", firstMsg)
                .apply();
        saveSet(sp, "seen_issue_keys", nowKeys);

        if (!newLines.isEmpty()) {
            StringBuilder big = new StringBuilder();
            for (int i = 0; i < newLines.size() && i < 5; i++) {
                if (i > 0) big.append('\n');
                big.append("· ").append(newLines.get(i));
            }
            if (newLines.size() > 5) big.append("\n… 共 ").append(newLines.size()).append(" 条");
            String title = "有 " + newLines.size() + " 条待处理异常";
            notify(ctx, ID_ISSUES, title, newLines.get(0), big.toString(), DashboardActivity.class, 3001);
        } else if (total == 0) {
            try {
                NotificationManager nm = ctx.getSystemService(NotificationManager.class);
                if (nm != null) nm.cancel(ID_ISSUES);
            } catch (Exception ignored) {
            }
        }
        return total;
    }

    /** 账号运行状态异常提醒（按 账号+状态 去重，恢复后自动清除）。 */
    public static void handleRuntimeStatus(Context ctx, JSONObject statusMap) {
        if (statusMap == null) return;
        SharedPreferences sp = ctx.getSharedPreferences(PREF, Context.MODE_PRIVATE);
        Set<String> oldSeen = loadSet(sp, "seen_acct_keys");
        Set<String> nowKeys = new HashSet<>();
        List<String> newLines = new ArrayList<>();
        java.util.Iterator<String> it = statusMap.keys();
        while (it.hasNext()) {
            String cid = it.next();
            JSONObject st = statusMap.optJSONObject(cid);
            if (st == null) continue;
            String state = st.optString("state", "");
            String message = st.optString("message", "");
            boolean bad = "auth_expired".equals(state) || "verification_required".equals(state)
                    || "runtime_conflict".equals(state) || "error".equals(state);
            if (!bad) continue;
            String key = cid + ":" + state;
            nowKeys.add(key);
            if (!oldSeen.contains(key)) {
                String label = "auth_expired".equals(state) ? "登录已失效，请重新扫码"
                        : "verification_required".equals(state) ? "需要完成安全验证"
                        : "runtime_conflict".equals(state) ? "运行冲突，请重启服务"
                        : (message.isEmpty() ? "运行异常" : truncate(message, 80));
                newLines.add("账号 " + safeTail(cid) + "：" + label);
            }
        }
        saveSet(sp, "seen_acct_keys", nowKeys);
        if (!newLines.isEmpty()) {
            StringBuilder big = new StringBuilder();
            for (int i = 0; i < newLines.size(); i++) {
                if (i > 0) big.append('\n');
                big.append("· ").append(newLines.get(i));
            }
            notify(ctx, ID_ACCOUNT, "账号状态异常", newLines.get(0), big.toString(), MainActivity.class, 3002);
        } else if (nowKeys.isEmpty()) {
            try {
                NotificationManager nm = ctx.getSystemService(NotificationManager.class);
                if (nm != null) nm.cancel(ID_ACCOUNT);
            } catch (Exception ignored) {
            }
        }
    }

    private static String safeTail(String cid) {
        if (cid == null) return "";
        return cid.length() > 8 ? cid.substring(cid.length() - 8) : cid;
    }

    /** 卡密库存不足提醒：data 类型卡密剩余有效行数 ≤ threshold 时提醒，补货后自动清除。 */
    public static void handleStock(Context ctx, JSONArray cards) {
        if (cards == null) return;
        SharedPreferences app = ctx.getSharedPreferences("app", Context.MODE_PRIVATE);
        if (!app.getBoolean("stock_alert", true)) return;
        int threshold = 5;
        SharedPreferences sp = ctx.getSharedPreferences(PREF, Context.MODE_PRIVATE);
        Set<String> oldSeen = loadSet(sp, "seen_stock_keys");
        Set<String> nowKeys = new HashSet<>();
        List<String> lines = new ArrayList<>();
        for (int i = 0; i < cards.length(); i++) {
            JSONObject c = cards.optJSONObject(i);
            if (c == null) continue;
            if (!"data".equals(c.optString("type", ""))) continue;
            if (!c.optBoolean("enabled", true)) continue;
            String content = c.optString("data_content", "");
            int left = 0;
            if (content != null) {
                for (String line : content.split("\n")) {
                    if (!line.trim().isEmpty()) left++;
                }
            }
            if (left > threshold) continue;
            String key = "s" + c.optLong("id", 0);
            nowKeys.add(key);
            String name = c.optString("name", "卡密");
            if (!oldSeen.contains(key)) lines.add("「" + truncate(name, 20) + "」剩 " + left + " 条");
        }
        saveSet(sp, "seen_stock_keys", nowKeys);
        if (!lines.isEmpty()) {
            StringBuilder big = new StringBuilder();
            for (int i = 0; i < lines.size(); i++) {
                if (i > 0) big.append('\n');
                big.append("· ").append(lines.get(i));
            }
            notify(ctx, 2003, "卡密库存不足，请及时补货", lines.get(0), big.toString(), MainActivity.class, 3003);
        } else if (nowKeys.isEmpty()) {
            try {
                NotificationManager nm = ctx.getSystemService(NotificationManager.class);
                if (nm != null) nm.cancel(2003);
            } catch (Exception ignored) {
            }
        }
    }

    /** 系统级提醒（磁盘不足、服务异常等），走高优先级异常渠道。 */
    public static void notifySystem(Context ctx, int id, String title, String body) {
        try {
            ensureChannels(ctx);
            NotificationManager nm = ctx.getSystemService(NotificationManager.class);
            if (nm == null) return;
            String ch = isQuietNow(ctx) ? CH_SILENT : CH_HIGH;
            Notification.Builder b;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                b = new Notification.Builder(ctx, ch);
            } else {
                b = new Notification.Builder(ctx);
                b.setPriority(isQuietNow(ctx) ? Notification.PRIORITY_LOW : Notification.PRIORITY_HIGH);
            }
            b.setSmallIcon(R.drawable.ic_stat)
                    .setContentTitle(truncate(title, 60))
                    .setContentText(truncate(body, 120))
                    .setStyle(new Notification.BigTextStyle().bigText(truncate(body, 300)))
                    .setAutoCancel(true)
                    .setContentIntent(openActivity(ctx, MainActivity.class, 3005 + id, null, null));
            if (!isQuietNow(ctx)) b.setDefaults(Notification.DEFAULT_ALL);
            nm.notify(id, b.build());
        } catch (Exception ignored) {
        }
    }

    /** 网页「浏览器提醒」开关开启后，由 WebView 通知桥转发的买家新消息提醒。 */
    public static void notifyMessage(Context ctx, String title, String body) {
        try {
            ensureChannels(ctx);
            NotificationManager nm = ctx.getSystemService(NotificationManager.class);
            if (nm == null) return;
            String ch = isQuietNow(ctx) ? CH_SILENT : CH_MESSAGE;
            Notification.Builder b;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                b = new Notification.Builder(ctx, ch);
            } else {
                b = new Notification.Builder(ctx);
                b.setPriority(isQuietNow(ctx) ? Notification.PRIORITY_LOW : Notification.PRIORITY_DEFAULT);
            }
            String t = truncate(title, 60);
            String s = truncate(body, 120);
            b.setSmallIcon(R.drawable.ic_stat)
                    .setContentTitle(t.isEmpty() ? "闲鱼新消息" : t)
                    .setContentText(s)
                    .setStyle(new Notification.BigTextStyle().bigText(s))
                    .setAutoCancel(true)
                    .setContentIntent(openActivity(ctx, MainActivity.class, 3004, null, null));
            if (!isQuietNow(ctx)) b.setDefaults(Notification.DEFAULT_ALL);
            nm.notify(2004, b.build());
        } catch (Exception ignored) {
        }
    }

    public static void showToast(Context ctx, String msg) {
        try {
            android.widget.Toast.makeText(ctx, msg, android.widget.Toast.LENGTH_SHORT).show();
        } catch (Exception ignored) {
        }
    }
}
