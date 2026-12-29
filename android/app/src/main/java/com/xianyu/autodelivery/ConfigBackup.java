package com.xianyu.autodelivery;

import android.content.ContentValues;
import android.content.Context;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;

public class ConfigBackup {
    private static final String BACKUP_PREFIX = "闲鱼自动发货备份-";
    private static final long MAX_ENTRY_BYTES = 200L * 1024 * 1024;
    /** 上一次备份写入位置说明；系统「下载」目录不可写时给出降级提示 */
    static volatile String lastLocationNote = null;

    /** 打包 workdir 下除 logs 外的所有配置与数据，返回保存后的文件名；同时保留一份缓存副本用于分享 */
    static String backup(Context ctx, File workdir) throws IOException {
        lastLocationNote = null;
        String stamp = new SimpleDateFormat("yyyyMMdd-HHmmss", Locale.CHINA).format(new Date());
        String name = BACKUP_PREFIX + stamp + ".zip";
        File cacheFile = new File(FileShareProvider.shareDir(ctx), name);
        try (ZipOutputStream zos = new ZipOutputStream(new BufferedOutputStream(new FileOutputStream(cacheFile)))) {
            zipDir(workdir, workdir, zos);
        }
        // 写「下载」目录失败不应让整个备份失败：zip 已保存在 App 分享缓存里，仍可通过「分享」导出
        copyToDownloads(ctx, cacheFile, name);
        pruneShareDir(FileShareProvider.shareDir(ctx), 1);
        return name;
    }

    /** 把缓存里的备份 zip 复制到手机「下载」目录，失败时逐级降级并给出说明 */
    private static void copyToDownloads(Context ctx, File src, String name) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            android.net.Uri uri = null;
            try (InputStream in = new BufferedInputStream(new FileInputStream(src))) {
                ContentValues cv = new ContentValues();
                cv.put(MediaStore.Downloads.DISPLAY_NAME, name);
                cv.put(MediaStore.Downloads.MIME_TYPE, "application/zip");
                cv.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                uri = ctx.getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
                if (uri == null) throw new IOException("MediaStore 返回空 URI");
                OutputStream out = ctx.getContentResolver().openOutputStream(uri);
                if (out == null) throw new IOException("MediaStore 输出流为空");
                try (OutputStream os = out) {
                    copy(in, os);
                }
                return;
            } catch (Exception e) {
                android.util.Log.w("XianyuBackup", "MediaStore downloads failed", e);
                if (uri != null) {
                    try {
                        ctx.getContentResolver().delete(uri, null, null);
                    } catch (Exception ignored) {
                    }
                }
            }
        } else {
            try (InputStream in = new BufferedInputStream(new FileInputStream(src))) {
                File dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                if (dir != null && (dir.exists() || dir.mkdirs())) {
                    try (OutputStream os = new FileOutputStream(new File(dir, name))) {
                        copy(in, os);
                    }
                    return;
                }
            } catch (Exception e) {
                android.util.Log.w("XianyuBackup", "public downloads failed", e);
            }
        }
        // 降级 1：App 专属外部下载目录（无需存储权限，用户可在文件管理器「Android/data/…/Download」找到）
        try (InputStream in = new BufferedInputStream(new FileInputStream(src))) {
            File dir = ctx.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
            if (dir != null && (dir.exists() || dir.mkdirs())) {
                File target = new File(dir, name);
                try (OutputStream os = new FileOutputStream(target)) {
                    copy(in, os);
                }
                lastLocationNote = "系统「下载」目录暂不可写，已保存到 App 下载目录：\n"
                        + target.getAbsolutePath() + "\n也可点「分享」发到微信 / QQ 保存。";
                return;
            }
        } catch (Exception e) {
            android.util.Log.w("XianyuBackup", "app downloads failed", e);
        }
        // 降级 2：仅保留 App 内分享缓存
        lastLocationNote = "系统「下载」目录暂不可写，备份已保存在 App 内，请点「分享」发到微信 / QQ 或保存到文件。";
    }

    /** 缓存里的分享副本只保留最近 keep 份 */
    private static void pruneShareDir(File dir, int keep) {
        File[] files = dir.listFiles();
        if (files == null) return;
        java.util.List<File> list = new java.util.ArrayList<>();
        for (File f : files) {
            if (f.isFile() && f.getName().endsWith(".zip")) list.add(f);
        }
        java.util.Collections.sort(list, (a, b) -> Long.compare(b.lastModified(), a.lastModified()));
        for (int i = keep; i < list.size(); i++) {
            //noinspection ResultOfMethodCallIgnored
            list.get(i).delete();
        }
    }

    /** 取最近一次备份对应的缓存文件（用于分享），不存在返回 null */
    static File latestShareFile(Context ctx, String name) {
        if (name == null) return null;
        File f = new File(FileShareProvider.shareDir(ctx), name);
        return f.exists() ? f : null;
    }

    private static void zipDir(File root, File dir, ZipOutputStream zos) throws IOException {
        File[] children = dir.listFiles();
        if (children == null) return;
        for (File f : children) {
            if ("logs".equals(f.getName())) continue;
            String rel = f.getAbsolutePath().substring(root.getAbsolutePath().length() + 1)
                    .replace(File.separatorChar, '/');
            if (f.isDirectory()) {
                zos.putNextEntry(new ZipEntry(rel + "/"));
                zos.closeEntry();
                zipDir(root, f, zos);
            } else if (f.isFile()) {
                zos.putNextEntry(new ZipEntry(rel));
                try (FileInputStream fis = new FileInputStream(f)) {
                    copy(fis, zos);
                }
                zos.closeEntry();
            }
        }
    }

    /** 从用户选择的 zip 恢复配置到 workdir；调用前必须确保服务已停止 */
    static void restore(Context ctx, File workdir, android.net.Uri uri) throws IOException {
        File canonicalRoot = workdir.getCanonicalFile();
        File dataDir = new File(workdir, "data");
        File oldDir = new File(workdir, "data.before-restore");

        // 先保留一份旧数据用于失败回滚
        deleteRecursive(oldDir);
        if (dataDir.exists() && !dataDir.renameTo(oldDir)) {
            throw new IOException("无法备份现有配置，恢复已取消");
        }

        try (InputStream raw = ctx.getContentResolver().openInputStream(uri)) {
            if (raw == null) throw new IOException("无法读取所选备份文件");
            try (ZipInputStream zis = new ZipInputStream(new BufferedInputStream(raw))) {
                ZipEntry entry;
                while ((entry = zis.getNextEntry()) != null) {
                    String name = entry.getName();
                    if (name.startsWith("/") || name.contains("..") || name.contains("\\")) {
                        throw new IOException("备份文件内容不安全，恢复已取消");
                    }
                    File target = new File(workdir, name);
                    if (!target.getCanonicalPath().startsWith(canonicalRoot.getCanonicalPath() + File.separator)
                            && !target.getCanonicalFile().equals(canonicalRoot)) {
                        throw new IOException("备份文件路径越界，恢复已取消");
                    }
                    if (entry.isDirectory()) {
                        if (!target.exists() && !target.mkdirs()) throw new IOException("无法创建目录 " + name);
                        zis.closeEntry();
                        continue;
                    }
                    File parent = target.getParentFile();
                    if (parent != null && !parent.exists() && !parent.mkdirs()) {
                        throw new IOException("无法创建目录 " + name);
                    }
                    long total = 0;
                    try (FileOutputStream fos = new FileOutputStream(target)) {
                        byte[] buf = new byte[8192];
                        int n;
                        while ((n = zis.read(buf)) > 0) {
                            total += n;
                            if (total > MAX_ENTRY_BYTES) throw new IOException("备份文件过大");
                            fos.write(buf, 0, n);
                        }
                    }
                    zis.closeEntry();
                }
            }
            File restoredDb = new File(dataDir, "xianyu_data.db");
            if (!restoredDb.exists() || restoredDb.length() == 0) {
                throw new IOException("备份中未找到数据库文件，不是有效的配置备份");
            }
        } catch (IOException | RuntimeException e) {
            // 失败时回滚到恢复前的配置
            deleteRecursive(dataDir);
            if (oldDir.exists()) oldDir.renameTo(dataDir);
            throw e;
        }
        deleteRecursive(oldDir);
    }

    private static void copy(InputStream in, OutputStream out) throws IOException {
        byte[] buf = new byte[8192];
        int n;
        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
    }

    private static void deleteRecursive(File f) {
        if (f == null || !f.exists()) return;
        File[] children = f.listFiles();
        if (children != null) {
            for (File c : children) deleteRecursive(c);
        }
        //noinspection ResultOfMethodCallIgnored
        f.delete();
    }
}
