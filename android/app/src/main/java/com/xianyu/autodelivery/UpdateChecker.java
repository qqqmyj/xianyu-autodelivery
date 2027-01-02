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
import android.text.Html;
import android.util.Xml;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;
import org.xmlpull.v1.XmlPullParser;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.StringReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLDecoder;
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
    /** KEY_LAST_SILENT 记录上一次启动静默检查的时间（毫秒），用于节流。 */
    private static final String KEY_LAST_SILENT = "last_silent_check_at";
    /** KEY_AVAILABLE_* 缓存静默检查发现的可用新版本信息，供「工具」红点与菜单展示。 */
    private static final String KEY_AVAILABLE_VERSION = "available_version";
    private static final String KEY_AVAILABLE_APK = "available_apk_url";
    private static final String KEY_AVAILABLE_HTML = "available_html_url";
    private static final String KEY_AVAILABLE_NOTES = "available_notes";
    /** KEY_NOTIFIED_VERSION 记录已经通过 Toast 提醒过的版本，避免每次启动重复打扰。 */
    private static final String KEY_NOTIFIED_VERSION = "notified_version";
    /** SILENT_INTERVAL_MS 是两次启动静默检查的最小间隔。 */
    private static final long SILENT_INTERVAL_MS = 12L * 60L * 60L * 1000L;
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
        FeatureSheets.showCheckingBanner(act);
        IO.execute(() -> {
            Result result = fetch(repo);
            MAIN.post(() -> showResult(act, result));
        });
    }

    /** 读取当前安装包的版本名，失败时返回空串。 */
    private static String currentVersion(Context ctx) {
        try {
            return ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0).versionName;
        } catch (Exception e) {
            return "";
        }
    }

    /** 缓存静默检查发现的可用新版本信息。 */
    private static void saveAvailable(SharedPreferences p, Result r) {
        p.edit()
                .putString(KEY_AVAILABLE_VERSION, r.version == null ? "" : r.version.trim())
                .putString(KEY_AVAILABLE_APK, r.apkUrl == null ? "" : r.apkUrl)
                .putString(KEY_AVAILABLE_HTML, r.htmlUrl == null ? "" : r.htmlUrl)
                .putString(KEY_AVAILABLE_NOTES, r.notes == null ? "" : r.notes)
                .apply();
    }

    /** 清除已缓存的可用新版本信息。 */
    private static void clearAvailable(SharedPreferences p) {
        p.edit()
                .remove(KEY_AVAILABLE_VERSION)
                .remove(KEY_AVAILABLE_APK)
                .remove(KEY_AVAILABLE_HTML)
                .remove(KEY_AVAILABLE_NOTES)
                .apply();
    }

    /**
     * 返回静默检查缓存且确实高于当前安装版本的新版本号；没有时返回空串。
     * 已升级到缓存版本或更高版本时会顺手清理过期缓存，避免红点残留。
     */
    public static String availableVersion(Context ctx) {
        if (ctx == null) return "";
        SharedPreferences p = ctx.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE);
        String saved = p.getString(KEY_AVAILABLE_VERSION, "");
        if (saved == null || saved.trim().isEmpty()) return "";
        if (!newer(saved, "v" + currentVersion(ctx))) {
            clearAvailable(p);
            return "";
        }
        return saved.trim();
    }

    /**
     * 启动后的静默检查：按 12 小时节流查询 GitHub Releases，
     * 发现更高版本时缓存到本地并回调 MainActivity 刷新「工具」入口红点，同一版本只提示一次。
     */
    public static void silentCheck(final Activity act) {
        if (act == null || act.isFinishing()) return;
        final Context app = act.getApplicationContext();
        final String repo = repo(app);
        if (repo.isEmpty()) return;
        final SharedPreferences p = app.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE);
        long now = System.currentTimeMillis();
        if (now - p.getLong(KEY_LAST_SILENT, 0) < SILENT_INTERVAL_MS) return;
        p.edit().putLong(KEY_LAST_SILENT, now).apply();
        IO.execute(() -> {
            final Result r = fetch(repo);
            boolean found = r.error == null && r.version != null && !r.version.trim().isEmpty();
            boolean hasNewer = found && newer(r.version, "v" + currentVersion(app));
            if (found) {
                if (hasNewer) saveAvailable(p, r);
                else clearAvailable(p);
            }
            MAIN.post(() -> {
                if (act instanceof MainActivity && !act.isFinishing()) {
                    ((MainActivity) act).refreshUpdateBadge();
                }
                if (!hasNewer) return;
                String notified = p.getString(KEY_NOTIFIED_VERSION, "");
                if (!r.version.trim().equals(notified)) {
                    p.edit().putString(KEY_NOTIFIED_VERSION, r.version.trim()).apply();
                    toast(app, "发现新版本 " + r.version.trim() + "，点右上角版本号查看", Toast.LENGTH_LONG);
                }
            });
        });
    }

    /** 展示静默检查已发现的新版本对话框；没有缓存版本时给出提示。 */
    public static void showAvailable(Activity act) {
        if (act == null || act.isFinishing()) return;
        SharedPreferences p = act.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE);
        String version = availableVersion(act);
        if (version.isEmpty()) {
            toast(act, "当前已是最新版本", Toast.LENGTH_SHORT);
            return;
        }
        Result r = new Result();
        r.version = version;
        r.apkUrl = p.getString(KEY_AVAILABLE_APK, "");
        r.htmlUrl = p.getString(KEY_AVAILABLE_HTML, "");
        r.notes = p.getString(KEY_AVAILABLE_NOTES, "");
        showResult(act, r);
    }

    private static final class Result {
        String version;
        String notes;
        String apkUrl;
        String htmlUrl;
        String error;
        int httpCode;
    }

    private static final String UA = "XianyuAutoDelivery-Android";

    private static Result fetch(String repo) {
        // 首选 GitHub API；接口限流或网络受限时改用网页来源，避免匿名 403 导致检测更新失败。
        Result api = fetchFromApi(repo);
        if (api.error == null || api.httpCode == 404) return api;
        Result web = fetchFromWeb(repo);
        if (web.error == null) return web;
        if (api.httpCode == 403 || api.httpCode == 429) {
            api.error = "GitHub 接口访问受限（" + api.httpCode + "），请稍后重试或打开发布页查看";
        }
        return api;
    }

    /** fetchFromApi 直接读取 GitHub Releases API；匿名请求受每小时限额约束。 */
    private static Result fetchFromApi(String repo) {
        Result r = new Result();
        HttpURLConnection conn = null;
        try {
            URL url = new URL("https://api.github.com/repos/" + repo + "/releases/latest");
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(8000);
            conn.setRequestProperty("Accept", "application/vnd.github+json");
            conn.setRequestProperty("User-Agent", UA);
            int code = conn.getResponseCode();
            r.httpCode = code;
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
            r.apkUrl = pickApkFromApi(obj);
        } catch (Exception e) {
            r.error = "连接 GitHub 失败，请检查网络";
        } finally {
            if (conn != null) conn.disconnect();
        }
        return r;
    }

    /** pickApkFromApi 从 API 附件数组中取第一个 APK 的下载地址。 */
    private static String pickApkFromApi(JSONObject obj) {
        JSONArray assets = obj.optJSONArray("assets");
        if (assets == null) return "";
        for (int i = 0; i < assets.length(); i++) {
            JSONObject a = assets.optJSONObject(i);
            if (a == null) continue;
            String name = a.optString("name", "");
            if (name.toLowerCase().endsWith(".apk")) {
                return a.optString("browser_download_url", "");
            }
        }
        return "";
    }

    /** fetchFromWeb 走 github.com 网页来源：先 Atom 订阅源，再退回 releases/latest 重定向解析。 */
    private static Result fetchFromWeb(String repo) {
        Result atom = fetchFromAtom(repo);
        if (atom.error == null) {
            atom.apkUrl = findApkUrl(repo, atom.version);
            if (atom.apkUrl == null || atom.apkUrl.isEmpty()) atom.apkUrl = guessApkUrl(repo, atom.version);
            return atom;
        }
        Result redirect = fetchFromLatestRedirect(repo);
        if (redirect.error == null) {
            redirect.apkUrl = findApkUrl(repo, redirect.version);
            if (redirect.apkUrl == null || redirect.apkUrl.isEmpty()) redirect.apkUrl = guessApkUrl(repo, redirect.version);
            return redirect;
        }
        if (atom.error == null || atom.error.isEmpty()) atom.error = redirect.error;
        return atom;
    }

    /** fetchFromAtom 读取仓库 Releases 的 Atom 订阅源，取最新一条的版本号、说明与链接。 */
    private static Result fetchFromAtom(String repo) {
        Result r = new Result();
        HttpURLConnection conn = null;
        try {
            URL url = new URL("https://github.com/" + repo + "/releases.atom");
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(8000);
            conn.setRequestProperty("Accept", "application/atom+xml,application/xml;q=0.9,*/*;q=0.8");
            conn.setRequestProperty("User-Agent", UA);
            int code = conn.getResponseCode();
            r.httpCode = code;
            if (code != 200) {
                r.error = "GitHub 发布页返回 " + code;
                return r;
            }
            String xml;
            try (InputStream in = conn.getInputStream()) {
                xml = readAll(in);
            }
            parseAtomLatest(xml, r);
            if (r.version == null || r.version.trim().isEmpty()) {
                r.error = "解析 GitHub 发布页失败";
            }
        } catch (Exception e) {
            r.error = "连接 GitHub 失败，请检查网络";
        } finally {
            if (conn != null) conn.disconnect();
        }
        return r;
    }

    /** parseAtomLatest 解析 Atom XML 中第一条 release，提取版本号、正文纯文本与发布页链接。 */
    private static void parseAtomLatest(String xml, Result r) throws Exception {
        XmlPullParser parser = Xml.newPullParser();
        parser.setInput(new StringReader(xml));
        boolean inEntry = false;
        String link = "";
        String entryID = "";
        String contentHtml = "";
        int event = parser.getEventType();
        while (event != XmlPullParser.END_DOCUMENT) {
            if (event == XmlPullParser.START_TAG) {
                String name = parser.getName();
                if ("entry".equals(name)) {
                    inEntry = true;
                    link = "";
                    entryID = "";
                    contentHtml = "";
                } else if (inEntry && "link".equals(name)) {
                    String href = parser.getAttributeValue(null, "href");
                    String rel = parser.getAttributeValue(null, "rel");
                    if (href != null && (rel == null || "alternate".equals(rel))) link = href;
                } else if (inEntry && "id".equals(name)) {
                    entryID = parser.nextText();
                } else if (inEntry && "content".equals(name)) {
                    contentHtml = parser.nextText();
                }
            } else if (event == XmlPullParser.END_TAG && "entry".equals(parser.getName()) && inEntry) {
                break;
            }
            event = parser.next();
        }
        String tag = tagFromUrl(link);
        if (tag.isEmpty()) tag = tagFromId(entryID);
        if (tag.isEmpty()) return;
        r.version = tag;
        if (link.startsWith("https://github.com/")) r.htmlUrl = link;
        r.notes = htmlToText(contentHtml);
    }

    /** tagFromUrl 从 releases/tag 链接中解出版本标签。 */
    private static String tagFromUrl(String url) {
        if (url == null) return "";
        int i = url.indexOf("/releases/tag/");
        if (i < 0) return "";
        String tag = url.substring(i + "/releases/tag/".length());
        int q = tag.indexOf('?');
        if (q >= 0) tag = tag.substring(0, q);
        int h = tag.indexOf('#');
        if (h >= 0) tag = tag.substring(0, h);
        return decodeTag(tag);
    }

    /** tagFromId 从 Atom 条目的 id 末段解出版本标签。 */
    private static String tagFromId(String id) {
        if (id == null) return "";
        String t = id.trim();
        int slash = t.lastIndexOf('/');
        if (slash >= 0 && slash + 1 < t.length()) return decodeTag(t.substring(slash + 1));
        return "";
    }

    private static String decodeTag(String tag) {
        try {
            return URLDecoder.decode(tag, "UTF-8");
        } catch (Exception e) {
            return tag;
        }
    }

    /** htmlToText 把 Atom 正文 HTML 转成弹窗可读的纯文本列表。 */
    @SuppressWarnings("deprecation")
    private static String htmlToText(String html) {
        if (html == null || html.trim().isEmpty()) return "";
        CharSequence chars = Build.VERSION.SDK_INT >= 24
                ? Html.fromHtml(html, Html.FROM_HTML_MODE_LEGACY)
                : Html.fromHtml(html);
        StringBuilder sb = new StringBuilder();
        for (String line : chars.toString().replace("\r", "").split("\n")) {
            String t = line.trim();
            if (t.isEmpty()) continue;
            if (t.startsWith("- ") || t.startsWith("* ")) t = "• " + t.substring(2);
            if (sb.length() > 0) sb.append("\n");
            sb.append(t);
        }
        return sb.toString();
    }

    /** findApkUrl 在 GitHub 发布页的附件列表片段里找到第一个 APK 下载地址。 */
    private static String findApkUrl(String repo, String tag) {
        if (tag == null || tag.trim().isEmpty()) return "";
        HttpURLConnection conn = null;
        try {
            URL url = new URL("https://github.com/" + repo + "/releases/expanded_assets/" + Uri.encode(tag.trim()));
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(8000);
            conn.setRequestProperty("User-Agent", UA);
            conn.setRequestProperty("Accept", "text/html,application/xhtml+xml");
            if (conn.getResponseCode() != 200) return "";
            String html;
            try (InputStream in = conn.getInputStream()) {
                html = readAll(in);
            }
            java.util.regex.Matcher m = java.util.regex.Pattern
                    .compile("href=\"([^\"]*/releases/download/[^\"]+\\.apk)\"")
                    .matcher(html);
            if (m.find()) {
                String href = m.group(1).replace("&amp;", "&");
                if (href.startsWith("/")) href = "https://github.com" + href;
                return href;
            }
        } catch (Exception ignored) {
        } finally {
            if (conn != null) conn.disconnect();
        }
        return "";
    }

    /** guessApkUrl 在附件列表不可用时按发布命名规则拼接 APK 地址。 */
    private static String guessApkUrl(String repo, String tag) {
        if (tag == null || tag.trim().isEmpty()) return "";
        String t = tag.trim();
        return "https://github.com/" + repo + "/releases/download/" + Uri.encode(t)
                + "/xianyu-autodelivery-" + t + ".apk";
    }

    /** fetchFromLatestRedirect 请求 releases/latest 并解析 302 Location 中的版本标签。 */
    private static Result fetchFromLatestRedirect(String repo) {
        Result r = new Result();
        HttpURLConnection conn = null;
        try {
            URL url = new URL("https://github.com/" + repo + "/releases/latest");
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(8000);
            conn.setRequestProperty("User-Agent", UA);
            conn.setRequestProperty("Accept", "text/html");
            int code = conn.getResponseCode();
            r.httpCode = code;
            String loc = conn.getHeaderField("Location");
            String tag = tagFromUrl(loc);
            if (tag.isEmpty()) {
                r.error = "GitHub 发布页返回 " + code;
                return r;
            }
            r.version = tag;
            r.htmlUrl = (loc != null && loc.startsWith("https://")) ? loc : "https://github.com" + (loc == null ? "" : loc);
            r.notes = "";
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
        // 手动检查结果与静默缓存保持一致：发现新版写入缓存供红点使用，确认最新则清理过期缓存。
        SharedPreferences prefs = act.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE);
        if (r.error == null) {
            if (newer(r.version, current)) saveAvailable(prefs, r);
            else clearAvailable(prefs);
            if (act instanceof MainActivity) ((MainActivity) act).refreshUpdateBadge();
        }
        if (r.error != null) {
            ThemeUtil.dialogBuilder(act)
                    .setTitle("检测更新失败")
                    .setMessage(r.error + "\n可以打开 GitHub 发布页手动查看下载。")
                    .setNegativeButton("取消", null)
                    .setPositiveButton("打开发布页", (d, w) -> openUrl(act, releasesUrl(act)))
                    .show();
            return;
        }
        String html = r.htmlUrl != null && r.htmlUrl.startsWith("https://") ? r.htmlUrl : releasesUrl(act);
        if (!newer(r.version, current)) {
            FeatureSheets.showLatestHud(act, current);
            return;
        }
        FeatureSheets.showUpdate(act, current, r.version.trim(),
                r.notes == null ? "" : r.notes.trim(), r.apkUrl, html);
    }

    static void download(final Activity act, String apkUrl, String version) {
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

    static void openUrl(Activity act, String url) {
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
