package com.xianyu.autodelivery;

import android.content.Context;
import android.content.SharedPreferences;
import android.webkit.CookieManager;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;

/** 本地服务（127.0.0.1:59188）的轻量 HTTP 客户端，带管理员会话自动登录。 */
public class ApiClient {
    public static final String BASE = "http://127.0.0.1:59188";
    private static final String ADMIN_USER = "admin";
    // 历史版本内核启动参数没有末尾的 !，老用户数据库里的 admin 密码也不同，逐个兼容
    private static final String[] ADMIN_PASSWORDS = {"Xianyu123456", "Xianyu123456!"};
    private static final String COOKIE_NAME = "xiaohuangyu_session";
    private static final Object LOCK = new Object();
    private static String sessionId = null;
    private static Context appContext = null;

    public static void init(Context ctx) {
        if (appContext == null && ctx != null) appContext = ctx.getApplicationContext();
    }

    public static class ApiException extends Exception {
        public final int code;

        public ApiException(int code, String message) {
            super(message);
            this.code = code;
        }
    }

    public static void resetSession() {
        synchronized (LOCK) {
            sessionId = null;
        }
    }

    private static String readAll(InputStream in) throws Exception {
        if (in == null) return "";
        try (InputStream is = in) {
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = is.read(buf)) > 0) bos.write(buf, 0, n);
            return new String(bos.toByteArray(), StandardCharsets.UTF_8);
        }
    }

    private static HttpURLConnection open(String method, String path, String body, String sid) throws Exception {
        HttpURLConnection conn = (HttpURLConnection) new URL(BASE + path).openConnection();
        conn.setConnectTimeout(4000);
        conn.setReadTimeout(8000);
        conn.setRequestMethod(method);
        conn.setUseCaches(false);
        if (sid != null) conn.setRequestProperty("Cookie", COOKIE_NAME + "=" + sid);
        if (body != null) {
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json");
            try (OutputStream os = conn.getOutputStream()) {
                os.write(body.getBytes(StandardCharsets.UTF_8));
            }
        }
        return conn;
    }

    private static boolean sessionValid(String sid) {
        if (sid == null || sid.isEmpty()) return false;
        try {
            HttpURLConnection v = open("GET", "/api/v1/session", null, sid);
            int vc = v.getResponseCode();
            String body = readAll(vc >= 400 ? v.getErrorStream() : v.getInputStream());
            v.disconnect();
            return vc == 200 && body.contains("\"authenticated\":true");
        } catch (Exception e) {
            return false;
        }
    }

    /** 优先复用用户在内置网页后台已登录的会话，即使改过 admin 密码也不会 401。 */
    private static String webViewCookie() {
        try {
            String raw = CookieManager.getInstance().getCookie(BASE);
            if (raw == null || raw.isEmpty()) return null;
            for (String part : raw.split(";")) {
                String kv = part.trim();
                if (kv.startsWith(COOKIE_NAME + "=")) {
                    String val = kv.substring(COOKIE_NAME.length() + 1).trim();
                    if (!val.isEmpty()) return val;
                }
            }
        } catch (Throwable ignored) {
        }
        return null;
    }

    private static String loginLocked() throws Exception {
        String fromWeb = webViewCookie();
        if (sessionValid(fromWeb)) {
            sessionId = fromWeb;
            return fromWeb;
        }
        java.util.List<String> passwords = new java.util.ArrayList<>();
        if (appContext != null) {
            String custom = appContext.getSharedPreferences("app", Context.MODE_PRIVATE)
                    .getString("admin_password", "");
            if (custom != null && !custom.trim().isEmpty()) passwords.add(custom.trim());
        }
        for (String p : ADMIN_PASSWORDS) if (!passwords.contains(p)) passwords.add(p);

        String lastError = "登录本地服务失败";
        for (String pass : passwords) {
            try {
                return tryLogin(pass);
            } catch (ApiException e) {
                if (e.code == 401) {
                    lastError = e.getMessage();
                    continue;
                }
                throw e;
            }
        }
        throw new ApiException(401, lastError + "；若改过后台管理员密码，请恢复默认密码后重试");
    }

    private static String tryLogin(String password) throws Exception {
        HttpURLConnection conn = open("POST", "/api/v1/session/login",
                "{\"username\":\"" + ADMIN_USER + "\",\"password\":\"" + password + "\"}", null);
        int code = conn.getResponseCode();
        String text = readAll(code >= 400 ? conn.getErrorStream() : conn.getInputStream());
        if (code != 200) {
            conn.disconnect();
            throw new ApiException(code, "登录本地服务失败(" + code + ")：" + shortMsg(text));
        }
        java.util.List<String> candidates = new java.util.ArrayList<>();
        for (Map.Entry<String, List<String>> e : conn.getHeaderFields().entrySet()) {
            if (e.getKey() == null || !"Set-Cookie".equalsIgnoreCase(e.getKey())) continue;
            for (String v : e.getValue()) {
                if (v != null && v.startsWith(COOKIE_NAME + "=")) {
                    int semi = v.indexOf(';');
                    String val = semi > 0 ? v.substring(COOKIE_NAME.length() + 1, semi)
                            : v.substring(COOKIE_NAME.length() + 1);
                    if (!val.isEmpty()) candidates.add(val);
                }
            }
        }
        conn.disconnect();
        if (candidates.isEmpty()) throw new ApiException(401, "本地服务未返回登录态");
        for (int i = candidates.size() - 1; i >= 0; i--) {
            String sid = candidates.get(i);
            if (sessionValid(sid)) {
                sessionId = sid;
                return sid;
            }
        }
        throw new ApiException(401, "登录本地服务失败(401)：登录态未生效");
    }

    private static String shortMsg(String body) {
        if (body == null || body.isEmpty()) return "无响应";
        try {
            JSONObject o = new JSONObject(body);
            String m = o.optString("message", "");
            if (m.isEmpty()) {
                JSONObject err = o.optJSONObject("error");
                if (err != null) m = err.optString("message", "");
            }
            if (!m.isEmpty()) return m;
        } catch (Exception ignored) {
        }
        return body.length() > 120 ? body.substring(0, 120) : body;
    }

    /** 发起请求；遇 401 自动重新登录重试一次。 */
    public static String request(String method, String path, String body) throws Exception {
        synchronized (LOCK) {
            if (sessionId == null) loginLocked();
            for (int attempt = 0; attempt < 2; attempt++) {
                HttpURLConnection conn = open(method, path, body, sessionId);
                int code = conn.getResponseCode();
                String text = readAll(code >= 400 ? conn.getErrorStream() : conn.getInputStream());
                conn.disconnect();
                if (code == 401 && attempt == 0) {
                    sessionId = null;
                    loginLocked();
                    continue;
                }
                if (code >= 400) throw new ApiException(code, shortMsg(text));
                return text;
            }
            throw new ApiException(401, "本地服务登录失效");
        }
    }

    public static JSONObject getObject(String path) throws Exception {
        return new JSONObject(request("GET", path, null));
    }

    public static JSONArray getArray(String path) throws Exception {
        return new JSONArray(request("GET", path, null));
    }

    public static JSONObject post(String path, JSONObject body) throws Exception {
        return new JSONObject(request("POST", path, body == null ? "{}" : body.toString()));
    }

    public static JSONObject put(String path, JSONObject body) throws Exception {
        return new JSONObject(request("PUT", path, body == null ? "{}" : body.toString()));
    }

    /** 当前设备时区相对 UTC 的分钟偏移查询片段（东八区为 +480），让统计接口按本地日期切分「今日」。 */
    public static String tzQuery() {
        int minutes = java.util.TimeZone.getDefault().getOffset(System.currentTimeMillis()) / 60000;
        return "&timezone_offset_minutes=" + minutes;
    }

    /** 兼容顶层与 data 包装两种统计返回格式 */
    public static JSONObject revenueStats(JSONObject root) {
        if (root == null) return null;
        JSONObject rs = root.optJSONObject("revenue_stats");
        if (rs == null) {
            JSONObject d = root.optJSONObject("data");
            if (d != null) rs = d.optJSONObject("revenue_stats");
        }
        return rs;
    }

    public static JSONArray dailyStats(JSONObject root) {
        if (root == null) return null;
        JSONArray arr = root.optJSONArray("daily_stats");
        if (arr == null) {
            JSONObject d = root.optJSONObject("data");
            if (d != null) arr = d.optJSONArray("daily_stats");
        }
        return arr;
    }

    /** 所有账号当前的暂停截止时间（Unix 秒），取最大值；没有账号返回 0。 */
    public static long fetchPausedUntil() throws Exception {
        JSONArray accounts = getArray("/api/v1/accounts/details");
        long max = 0;
        for (int i = 0; i < accounts.length(); i++) {
            JSONObject a = accounts.optJSONObject(i);
            if (a == null) continue;
            long until = a.optLong("paused_until", 0);
            if (until > max) max = until;
        }
        return max;
    }

    /** 暂停或恢复所有账号的自动化（自动发货、自动回复都会暂停并积压，恢复后继续）。 */
    public static int pauseAll(int minutes) throws Exception {
        JSONArray accounts = getArray("/api/v1/accounts/details");
        JSONObject body = new JSONObject();
        body.put("pause_duration", minutes);
        int done = 0;
        for (int i = 0; i < accounts.length(); i++) {
            JSONObject a = accounts.optJSONObject(i);
            if (a == null) continue;
            String cid = a.optString("id", "");
            if (cid.isEmpty()) continue;
            put("/api/v1/accounts/" + android.net.Uri.encode(cid) + "/pause-duration", body);
            done++;
        }
        return done;
    }

    /** 最近订单列表（按时间倒序，最多取 pageSize 条） */
    public static JSONObject fetchOrders(int page, int pageSize) throws Exception {
        return getObject("/api/v1/orders?page=" + page + "&page_size=" + pageSize);
    }

    /** 账号详情数组（含 auto_consign、consign_proof_mode 等发货配置） */
    public static JSONArray fetchAccounts() throws Exception {
        return getArray("/api/v1/accounts/details");
    }

    /** 发货话术模板列表 */
    public static JSONArray fetchDeliveryTemplates() throws Exception {
        JSONObject o = getObject("/api/v1/delivery-templates");
        JSONArray arr = o.optJSONArray("data");
        if (arr == null && o.optBoolean("success")) arr = o.optJSONArray("items");
        return arr == null ? new JSONArray() : arr;
    }

    /** 设置账号的确认发货凭证模式（fixed 为固定文字，可避开确认发货敏感词拦截） */
    public static void setConsignProof(String cid, String mode, String text) throws Exception {
        JSONObject body = new JSONObject();
        body.put("consign_proof_mode", mode);
        if (text != null) body.put("consign_proof_text", text);
        put("/api/v1/accounts/" + android.net.Uri.encode(cid) + "/settings", body);
    }

    /** 在当前会话中执行一段 JS 并设置主题，返回是否成功 */
    public static String jsonString(String s) {
        try {
            return new JSONObject().put("v", s).getString("v");
        } catch (Exception e) {
            return "";
        }
    }
}
