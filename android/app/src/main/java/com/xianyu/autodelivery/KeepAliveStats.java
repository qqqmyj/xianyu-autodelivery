package com.xianyu.autodelivery;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Date;
import java.util.Iterator;
import java.util.Locale;

/** 保活健康统计：记录最近 7 天被杀/自动拉起/开机自启次数与最近重启时间，供设置页查看。 */
public class KeepAliveStats {
    private static final String PREF = "keepalive_stats";
    private static final String KEY_DAYS = "days";
    private static final String KEY_LAST_PULL_AT = "last_pull_at";
    private static final String KEY_LAST_KILL_AT = "last_kill_at";
    private static final String KEY_LAST_RESTART_AT = "last_restart_at";

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences(PREF, Context.MODE_PRIVATE);
    }

    private static String today() {
        return new SimpleDateFormat("yyyy-MM-dd", Locale.CHINA).format(new Date());
    }

    private static void bump(Context ctx, String field) {
        try {
            SharedPreferences sp = prefs(ctx);
            JSONObject days = loadDays(sp);
            String day = today();
            JSONObject bucket = days.optJSONObject(day);
            if (bucket == null) bucket = new JSONObject();
            bucket.put(field, bucket.optInt(field, 0) + 1);
            days.put(day, bucket);
            prune(days);
            sp.edit().putString(KEY_DAYS, days.toString()).apply();
        } catch (Exception ignored) {
        }
    }

    private static JSONObject loadDays(SharedPreferences sp) {
        try {
            String raw = sp.getString(KEY_DAYS, "");
            if (raw != null && !raw.isEmpty()) return new JSONObject(raw);
        } catch (Exception ignored) {
        }
        return new JSONObject();
    }

    private static void prune(JSONObject days) throws Exception {
        Calendar cutoff = Calendar.getInstance();
        cutoff.add(Calendar.DAY_OF_YEAR, -6);
        String minDay = new SimpleDateFormat("yyyy-MM-dd", Locale.CHINA).format(cutoff.getTime());
        Iterator<String> it = days.keys();
        while (it.hasNext()) {
            String key = it.next();
            if (key.compareTo(minDay) < 0) it.remove();
        }
    }

    /** 记录一次检测到服务停止/被系统杀掉。 */
    public static void recordKill(Context ctx) {
        bump(ctx, "kill");
        prefs(ctx).edit().putLong(KEY_LAST_KILL_AT, System.currentTimeMillis()).apply();
    }

    /** 记录一次看门狗自动拉起成功。 */
    public static void recordPull(Context ctx) {
        bump(ctx, "pull");
        long now = System.currentTimeMillis();
        prefs(ctx).edit().putLong(KEY_LAST_PULL_AT, now).putLong(KEY_LAST_RESTART_AT, now).apply();
    }

    /** 记录一次开机/重启后自启动。 */
    public static void recordBoot(Context ctx) {
        bump(ctx, "boot");
        prefs(ctx).edit().putLong(KEY_LAST_RESTART_AT, System.currentTimeMillis()).apply();
    }

    /** counts 返回最近 7 天的 [检测到停止, 自动拉起, 开机自启] 次数。 */
    public static int[] counts(Context ctx) {
        int[] result = new int[3];
        try {
            JSONObject days = loadDays(prefs(ctx));
            Calendar cutoff = Calendar.getInstance();
            cutoff.add(Calendar.DAY_OF_YEAR, -6);
            String minDay = new SimpleDateFormat("yyyy-MM-dd", Locale.CHINA).format(cutoff.getTime());
            Iterator<String> it = days.keys();
            while (it.hasNext()) {
                String key = it.next();
                if (key.compareTo(minDay) < 0) continue;
                JSONObject bucket = days.optJSONObject(key);
                if (bucket == null) continue;
                result[0] += bucket.optInt("kill", 0);
                result[1] += bucket.optInt("pull", 0);
                result[2] += bucket.optInt("boot", 0);
            }
        } catch (Exception ignored) {
        }
        return result;
    }

    /** lastTimes 返回 [最近检测到停止, 最近拉起, 最近重启] 的时间戳（毫秒），0 表示无记录。 */
    public static long[] lastTimes(Context ctx) {
        SharedPreferences sp = prefs(ctx);
        return new long[]{sp.getLong(KEY_LAST_KILL_AT, 0), sp.getLong(KEY_LAST_PULL_AT, 0), sp.getLong(KEY_LAST_RESTART_AT, 0)};
    }

    /** 汇总最近 7 天统计，返回给设置页弹窗展示。 */
    public static String summary(Context ctx) {
        int[] c = counts(ctx);
        int kill = c[0], pull = c[1], boot = c[2];
        SimpleDateFormat fmt = new SimpleDateFormat("MM-dd HH:mm", Locale.CHINA);
        long[] times = lastTimes(ctx);
        long lastKill = times[0];
        long lastPull = times[1];
        long lastRestart = times[2];
        StringBuilder sb = new StringBuilder();
        sb.append("最近 7 天统计\n");
        sb.append("· 检测到服务停止：" ).append(kill).append(" 次\n");
        sb.append("· 自动拉起成功：").append(pull).append(" 次\n");
        sb.append("· 开机自启动：").append(boot).append(" 次\n");
        sb.append("· 最近检测到停止：").append(lastKill > 0 ? fmt.format(new Date(lastKill)) : "无").append("\n");
        sb.append("· 最近拉起时间：").append(lastPull > 0 ? fmt.format(new Date(lastPull)) : "无").append("\n");
        sb.append("· 最近重启时间：").append(lastRestart > 0 ? fmt.format(new Date(lastRestart)) : "无").append("\n\n");
        sb.append(kill >= 5
                ? "服务近期被系统清理较频繁，建议到「防杀后台设置」配置省电白名单与自启动。"
                : "保活状态正常。每 15 分钟巡检一次，检测到服务停止会自动尝试拉起。");
        return sb.toString();
    }

    /** 清空统计记录。 */
    public static void reset(Context ctx) {
        prefs(ctx).edit().clear().apply();
    }
}
