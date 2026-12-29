package com.xianyu.autodelivery;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * 对接 GitHub Releases 的版本检测与安装包下载。
 * 读取仓库最新 Release 的 tag_name、正文与 .apk 附件，和当前 BuildConfig.VERSION_NAME 比较。
 */
public final class UpdateChecker {
    /** 默认更新仓库（owner/repo），由发布构建时确定。 */
    public static final String DEFAULT_REPO = "qqqmyj/xianyu-autodelivery";
    private static final String PREF_NAME = "xianyu_update_prefs";
    private static final String KEY_REPO = "github_repo";
    private static final ExecutorService IO = Executors.newSingleThreadExecutor();
    private static final Handler MAIN = new Handler(Looper.getMainLooper());

    private static BroadcastReceiver downloadReceiver;

    private UpdateChecker() {
    }

    public static String repo(Context ctx) {
        SharedPreferences p = ctx.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE);
        String saved = p.getString(KEY_REPO, "");
        return saved != null && saved.trim().contains("/") ? saved.trim() : DEFAULT_REPO;
    }

    public static void setRepo(Context ctx, String repo) {
        ctx.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
                .edit().putString(KEY_REPO, repo == null ? "" : repo.trim()).apply();
    }

    public static String releasesUrl(Context ctx) {
        String r = repo(ctx);
        return r.isEmpty() ? "https://github.com/" : "https://github.com/" + r + "/releases";
    }

    /** 入口：点击「检测更新」后异步查询 GitHub，结果回到主线程展示。 */
    public static void check(final Activity act) {
        final String repo = repo(act);
        if (repo.isEmpty()) {
            toast(act, "尚未配置更新源", Toast.LENGTH_LONG);
            return;
        }
        toast(act, "正在检查更新…", Toast.LENGTH_SHORT);
        IO.execute(() -> {
            Result result = fetch(repo);
            MAIN.post(() -> showResult(act, result));
        });
    }

    private static final class Result {
        String version;
        String notes;
        String apkUrl;
        String htmlUrl;
        String error;
    }

    private static Result fetch(String repo) {
        Result r = new Result();
        HttpURLConnection conn = null;
        try {
            URL url = new URL("https://api.github.com/repos/" + repo + "/releases/latest");
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(8000);
            conn.setRequestProperty("Accept", "application/vnd.github+json");
            conn.setRequestProperty("User-Agent", "XianyuAutoDelivery-Android");
            int code = conn.getResponseCode();
            if (code != 200) {
                r.error = code == 404 ? "仓库还没有发布版本" : "GitHub 返回 " + code;
                return r;
            }
            JSONObject obj;
            try (InputStream in = conn.getInputStream()) {
                obj = new JSONObject(readAll(in));
            }
            r.version = obj.optString("tag_name", "");
            r.notes = obj.optString("body", "");
            r.htmlUrl = obj.optString("html_url", "https://github.com/" + repo + "/releases");
            JSONArray assets = obj.optJSONArray("assets");
            if (assets != null) {
                for (int i = 0; i < assets.length(); i++) {
                    JSONObject a = assets.optJSONObject(i);
                    if (a == null) continue;
                    String name = a.optString("name", "");
                    if (name.toLowerCase().endsWith(".apk")) {
                        r.apkUrl = a.optString("browser_download_url", "");
                        break;
                    }
                }
            }
        } catch (Exception e) {
            r.error = "连接 GitHub 失败，请检查网络";
        } finally {
            if (conn != null) conn.disconnect();
        }
        return r;
    }

    private static String readAll(InputStream in) throws Exception {
        java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream();
        byte[] buf = new byte[4096];
        int n;
        while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
        return bos.toString("UTF-8");
    }

    private static void showResult(final Activity act, final Result r) {
        if (act == null || act.isFinishing()) return;
        String versionName = "";
        try {
            versionName = act.getPackageManager().getPackageInfo(act.getPackageName(), 0).versionName;
        } catch (Exception ignored) {
        }
        final String current = "v" + versionName;
        if (r.error != null) {
            ThemeUtil.dialogBuilder(act)
                    .setTitle("检测更新失败")
                    .setMessage(r.error + "\n可以打开 GitHub 发布页手动查看下载。")
                    .setNegativeButton("取消", null)
                    .setPositiveButton("打开发布页", (d, w) -> openUrl(act, releasesUrl(act)))
                    .show();
            return;
        }
        if (!newer(r.version, current)) {
            toast(act, "已是最新版本 " + current, Toast.LENGTH_SHORT);
            return;
        }
        String notes = r.notes == null ? "" : r.notes.trim();
        if (notes.length() > 600) notes = notes.substring(0, 600) + "\n…";
        String msg = "当前版本：" + current + "\n最新版本：" + r.version
                + (notes.isEmpty() ? "" : "\n\n更新说明：\n" + notes);
        AlertDialog.Builder b = ThemeUtil.dialogBuilder(act)
                .setTitle("发现新版本 " + r.version)
                .setMessage(msg)
                .setNegativeButton("稍后再说", null)
                .setNeutralButton("发布页", (d, w) -> openUrl(act,
                        r.htmlUrl != null && r.htmlUrl.startsWith("https://") ? r.htmlUrl : releasesUrl(act)));
        if (r.apkUrl != null && !r.apkUrl.isEmpty()) {
            b.setPositiveButton("下载并安装", (d, w) -> download(act, r.apkUrl, r.version));
        } else {
            b.setPositiveButton("去下载", (d, w) -> openUrl(act,
                    r.htmlUrl != null && r.htmlUrl.startsWith("https://") ? r.htmlUrl : releasesUrl(act)));
        }
        b.show();
    }

    private static void download(final Activity act, String apkUrl, String version) {
        final Context ctx = act.getApplicationContext();
        final String safe = version.replaceAll("[^A-Za-z0-9._-]", "");
        final String fileName = "xianyu-autodelivery-" + safe + ".apk";
        try {
            final DownloadManager dm = (DownloadManager) ctx.getSystemService(Context.DOWNLOAD_SERVICE);
            if (dm == null) {
                openUrl(act, apkUrl);
                return;
            }
            DownloadManager.Request req = new DownloadManager.Request(Uri.parse(apkUrl));
            req.setTitle("闲鱼自动发货 " + version);
            req.setDescription("正在下载新版本安装包");
            req.setMimeType("application/vnd.android.package-archive");
            if (Build.VERSION.SDK_INT < 29) {
                req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fileName);
            } else {
                req.setDestinationInExternalFilesDir(ctx, Environment.DIRECTORY_DOWNLOADS, fileName);
            }
            req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            final long id = dm.enqueue(req);
            toast(act, "已开始下载 " + version + "，完成后会提示安装", Toast.LENGTH_LONG);
            if (downloadReceiver != null) {
                try {
                    ctx.unregisterReceiver(downloadReceiver);
                } catch (Exception ignored) {
                }
            }
            downloadReceiver = new BroadcastReceiver() {
                @Override
                public void onReceive(Context c, Intent intent) {
                    long doneId = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1);
                    if (doneId != id) return;
                    try {
                        try {
                            ctx.unregisterReceiver(this);
                        } catch (Exception ignored) {
                        }
                        downloadReceiver = null;
                        Cursor cur = dm.query(new DownloadManager.Query().setFilterById(id));
                        if (cur == null) return;
                        int status;
                        try {
                            if (!cur.moveToFirst()) return;
                            status = cur.getInt(cur.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
                        } finally {
                            cur.close();
                        }
                        if (status != DownloadManager.STATUS_SUCCESSFUL) {
                            toast(ctx, "安装包下载失败，请打开发布页手动下载", Toast.LENGTH_LONG);
                            return;
                        }
                        Uri downloaded = dm.getUriForDownloadedFile(id);
                        File apk = copyToShareDir(ctx, downloaded, fileName);
                        if (apk == null) {
                            toast(ctx, "安装包读取失败，请在下载目录手动安装", Toast.LENGTH_LONG);
                            return;
                        }
                        Intent install = new Intent(Intent.ACTION_VIEW);
                        install.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK
                                | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        install.setDataAndType(FileShareProvider.uriFor(ctx, apk),
                                "application/vnd.android.package-archive");
                        ctx.startActivity(install);
                    } catch (Exception e) {
                        toast(ctx, "安装失败，请在下载目录手动点击安装包", Toast.LENGTH_LONG);
                    }
                }
            };
            ctx.registerReceiver(downloadReceiver, new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE));
        } catch (Exception e) {
            openUrl(act, apkUrl);
        }
    }

    private static File copyToShareDir(Context ctx, Uri uri, String fileName) {
        if (uri == null) return null;
        File dest = new File(FileShareProvider.shareDir(ctx), fileName);
        try (InputStream in = ctx.getContentResolver().openInputStream(uri);
             OutputStream out = new FileOutputStream(dest)) {
            if (in == null) return null;
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            return dest;
        } catch (Exception e) {
            return null;
        }
    }

    private static void openUrl(Activity act, String url) {
        try {
            act.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
        } catch (Exception ignored) {
            toast(act, "无法打开浏览器", Toast.LENGTH_SHORT);
        }
    }

    private static int[] parseVersion(String s) {
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("(\\d+)\\.(\\d+)\\.(\\d+)")
                .matcher(s == null ? "" : s);
        if (!m.find()) return null;
        try {
            return new int[]{Integer.parseInt(m.group(1)), Integer.parseInt(m.group(2)), Integer.parseInt(m.group(3))};
        } catch (Exception e) {
            return null;
        }
    }

    private static boolean newer(String latest, String current) {
        if (latest == null || latest.trim().isEmpty()) return false;
        int[] a = parseVersion(latest);
        int[] b = parseVersion(current);
        if (a != null && b != null) {
            for (int i = 0; i < 3; i++) if (a[i] != b[i]) return a[i] > b[i];
            return false;
        }
        return !latest.trim().equalsIgnoreCase(current == null ? "" : current.trim());
    }

    private static void toast(Context ctx, String text, int duration) {
        try {
            Toast.makeText(ctx, text, duration).show();
        } catch (Exception ignored) {
        }
    }
}
