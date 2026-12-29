package com.xianyu.autodelivery;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.os.Build;
import android.os.StatFs;

import java.io.BufferedOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.text.SimpleDateFormat;
import java.util.Arrays;
import java.util.Date;
import java.util.Locale;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

/** 一键导出诊断包：设备与版本信息 + 最近日志，不含账号 Cookie、密码、备份内容。 */
public class Diagnostics {
    private static final long MAX_LOG_BYTES = 300L * 1024;

    public static File build(Context ctx) throws IOException {
        String stamp = new SimpleDateFormat("yyyyMMdd-HHmmss", Locale.CHINA).format(new Date());
        File out = new File(FileShareProvider.shareDir(ctx), "闲鱼诊断-" + stamp + ".zip");
        SharedPreferences app = ctx.getSharedPreferences("app", Context.MODE_PRIVATE);
        SharedPreferences status = ctx.getSharedPreferences("status", Context.MODE_PRIVATE);

        StringBuilder info = new StringBuilder();
        info.append("闲鱼自动发货 · 诊断信息\n");
        info.append("生成时间：").append(new SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.CHINA).format(new Date())).append('\n');
        try {
            PackageInfo pi = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            info.append("App 版本：").append(pi.versionName).append(" (versionCode ").append(pi.versionCode).append(")\n");
        } catch (Exception ignored) {
        }
        info.append("手机：").append(Build.MANUFACTURER).append(' ').append(Build.MODEL)
                .append(" / Android ").append(Build.VERSION.RELEASE).append(" (API ").append(Build.VERSION.SDK_INT).append(")\n");
        StatFs fs = new StatFs(ctx.getFilesDir().getAbsolutePath());
        info.append("内部可用空间：").append(fs.getAvailableBytes() / (1024 * 1024)).append(" MB\n");
        info.append("服务在线：").append(status.getBoolean("online", false)).append('\n');
        info.append("今日订单：").append(status.getInt("today_count", 0))
                .append(" / 金额：").append(status.getString("today_amount", "0")).append('\n');
        info.append("待处理异常：").append(status.getInt("issue_count", 0)).append('\n');
        info.append("外观：").append(ThemeUtil.modeName(ctx)).append('\n');
        info.append("开关：夜间静默=").append(app.getBoolean("quiet_hours", true))
                .append("，每日重启=").append(app.getBoolean("daily_restart", true))
                .append("，CPU唤醒=").append(app.getBoolean("keep_awake", true))
                .append("，库存提醒=").append(app.getBoolean("stock_alert", true))
                .append("，安全锁=").append(LockManager.isEnabled(ctx))
                .append("，切后台即锁=").append(app.getBoolean("lock_immediately", false))
                .append('\n');
        info.append("说明：本文件仅含运行状态与最近日志，不含账号 Cookie / 发货链接 / 密码。\n");

        try (ZipOutputStream zos = new ZipOutputStream(new BufferedOutputStream(new FileOutputStream(out)))) {
            put(zos, "device.txt", info.toString().getBytes("UTF-8"));
            File logs = new File(ctx.getFilesDir(), "logs");
            File[] files = logs.listFiles();
            if (files != null) {
                Arrays.sort(files, (a, b) -> Long.compare(b.lastModified(), a.lastModified()));
                int added = 0;
                for (File f : files) {
                    if (!f.isFile() || added >= 3) continue;
                    String name = f.getName();
                    if (!name.endsWith(".log") && !name.endsWith(".txt")) continue;
                    byte[] data = readTail(f, MAX_LOG_BYTES);
                    if (data.length == 0) continue;
                    put(zos, "logs/" + name, data);
                    added++;
                }
            }
        }
        return out;
    }

    private static byte[] readTail(File f, long max) throws IOException {
        long len = f.length();
        if (len == 0) return new byte[0];
        long skip = Math.max(0, len - max);
        try (InputStream in = new FileInputStream(f)) {
            long skipped = 0;
            while (skipped < skip) {
                long n = in.skip(skip - skipped);
                if (n <= 0) break;
                skipped += n;
            }
            java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            long total = 0;
            while ((n = in.read(buf)) > 0 && total < max) {
                int take = (int) Math.min(n, max - total);
                bos.write(buf, 0, take);
                total += take;
            }
            return bos.toByteArray();
        }
    }

    private static void put(ZipOutputStream zos, String name, byte[] data) throws IOException {
        zos.putNextEntry(new ZipEntry(name));
        zos.write(data);
        zos.closeEntry();
    }
}
