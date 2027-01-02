package com.xianyu.autodelivery;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.LruCache;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewOutlineProvider;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/** 今日发货明细：查看最近订单的订单号、金额、发货状态，支持一键复制订单号用于售后。 */
public class OrdersActivity extends Activity {
    private final Handler main = new Handler(Looper.getMainLooper());
    private LinearLayout list;
    private TextView filterBtn;
    private TextView syncBtn;
    private TextView summary;
    private AlertDialog actionsDialog;
    private JSONArray orders = new JSONArray();
    private int filter = 0; // 0 全部 / 1 今日 / 2 异常或关闭
    // 每次点击「同步」递增，旧轮询线程据此自动退出，新点击立即接管，避免按钮被静默任务占死
    private final java.util.concurrent.atomic.AtomicInteger syncGeneration =
            new java.util.concurrent.atomic.AtomicInteger();
    private final Object jobLock = new Object();
    private volatile String pendingJobId = null;
    private volatile boolean syncActive = false;
    // 订单商品缩略图缓存，避免同步刷新列表时反复下载同一张图。
    private static final LruCache<String, Bitmap> IMAGE_CACHE = new LruCache<>(8 * 1024 * 1024);

    private int dp(int v) {
        return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics());
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        ThemeUtil.applySystemBars(this);
        buildUi();
        load(null);
    }

    private void buildUi() {
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(ThemeUtil.bg(this));

        LinearLayout bar = new LinearLayout(this);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setBackgroundColor(ThemeUtil.bar(this));
        bar.setPadding(dp(8), 0, dp(8), 0);
        TextView back = new TextView(this);
        back.setText("‹ 返回");
        back.setTextColor(ThemeUtil.tintText(this));
        back.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        back.setPadding(dp(8), dp(12), dp(10), dp(12));
        back.setOnClickListener(v -> finish());
        TextView title = new TextView(this);
        title.setText("发货明细");
        title.setTextColor(ThemeUtil.text(this));
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17);
        title.setTypeface(null, Typeface.BOLD);
        filterBtn = new TextView(this);
        filterBtn.setText("全部");
        filterBtn.setTextColor(ThemeUtil.tintText(this));
        filterBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        filterBtn.setPadding(dp(10), dp(10), dp(6), dp(10));
        filterBtn.setOnClickListener(v -> {
            filter = (filter + 1) % 3;
            load(null);
        });
        syncBtn = new TextView(this);
        syncBtn.setText("同步");
        syncBtn.setTextColor(ThemeUtil.tintText(this));
        syncBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        syncBtn.setPadding(dp(6), dp(10), dp(8), dp(10));
        syncBtn.setOnClickListener(v -> syncOrders(false));
        bar.addView(back);
        bar.addView(title, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        bar.addView(filterBtn);
        bar.addView(syncBtn);
        root.addView(bar, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        summary = new TextView(this);
        summary.setText("正在读取订单…");
        summary.setTextColor(ThemeUtil.muted(this));
        summary.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        summary.setPadding(dp(14), dp(8), dp(14), dp(6));
        root.addView(summary, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        ScrollView scroll = new ScrollView(this);
        list = new LinearLayout(this);
        list.setOrientation(LinearLayout.VERTICAL);
        list.setPadding(dp(12), dp(2), dp(12), dp(24));
        scroll.addView(list);
        root.addView(scroll, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f));
        setContentView(root);
        PressFeedback.install(this);
    }

    private void load(final String note) {
        filterBtn.setText(new String[]{"全部", "仅今日", "仅异常/关闭"}[filter]);
        new Thread(() -> {
            try {
                JSONObject res = ApiClient.fetchOrders(1, 200);
                JSONArray arr = res.optJSONArray("data");
                if (arr == null && res.optJSONObject("data") != null) {
                    arr = res.optJSONObject("data").optJSONArray("orders");
                }
                if (arr == null) arr = new JSONArray();
                final JSONArray data = arr;
                main.post(() -> render(data, note));
            } catch (Exception e) {
                main.post(() -> {
                    summary.setText("读取失败：" + e.getMessage());
                    list.removeAllViews();
                });
            }
        }, "orders-load").start();
    }

    /** 确保有一个后端订单刷新任务；已有任务时直接复用，避免重复创建。 */
    private String ensureJobId() throws Exception {
        String existing = pendingJobId;
        if (existing != null && !existing.isEmpty()) return existing;
        synchronized (jobLock) {
            if (pendingJobId != null && !pendingJobId.isEmpty()) return pendingJobId;
            JSONObject start = ApiClient.post("/api/v1/orders/refresh", new JSONObject());
            String id = start.optString("job_id", "");
            if (id.isEmpty() && start.optJSONObject("data") != null) {
                id = start.optJSONObject("data").optString("job_id", "");
            }
            if (id.isEmpty()) throw new Exception("后台未返回同步任务");
            pendingJobId = id;
            return id;
        }
    }

    /** 把任务结果中的统计与失败原因转成用户可读的一句话。 */
    private static String describeResult(JSONObject result, int localTotal) {
        if (result == null) return "已同步最新订单";
        JSONObject s = result.optJSONObject("summary");
        if (s == null) {
            String msg = result.optString("message", "");
            return msg.isEmpty() ? "已同步最新订单" : msg;
        }
        int discovered = s.optInt("discovered", 0);
        int updated = s.optInt("list_updated", 0) + s.optInt("updated", 0);
        int failed = s.optInt("failed", 0);
        StringBuilder text = new StringBuilder("已同步最新订单：新增 ")
                .append(discovered).append(" 单");
        if (updated > 0) text.append("，更新 ").append(updated).append(" 条");
        if (discovered == 0) text.append("（实时新单已在本地，不重复计入新增）");
        if (localTotal >= 0) text.append("；本地共 ").append(localTotal).append(" 条");
        if (failed > 0) {
            text.append("，").append(failed).append(" 项失败");
            JSONArray items = result.optJSONArray("results");
            if (items != null) {
                for (int i = 0; i < items.length(); i++) {
                    JSONObject item = items.optJSONObject(i);
                    if (item == null || item.optBoolean("success", true)) continue;
                    String err = item.optString("error", "");
                    if (err.isEmpty()) err = item.optString("message", "");
                    if (!err.isEmpty()) {
                        text.append("（").append(err).append("）");
                        break;
                    }
                }
            }
        }
        return text.toString();
    }

    /** 读取本地订单总数，用于在同步结果里直观说明当前已有的订单量。 */
    private static int localOrderTotal() {
        try {
            return ApiClient.getObject("/api/v1/orders?page=1&page_size=1").optInt("total", -1);
        } catch (Exception e) {
            return -1;
        }
    }

    /** 把后端 UTC ISO-8601 时间转成手机本地时间，与「订单管理」显示保持一致。 */
    private static String localTime(String raw) {
        if (raw == null || raw.trim().isEmpty()) return "";
        String s = raw.trim();
        long ms = parseIsoMs(s);
        if (ms > 0) {
            return new SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.CHINA).format(new Date(ms));
        }
        String fallback = s.replace('T', ' ');
        return fallback.length() > 16 ? fallback.substring(0, 16) : fallback;
    }

    private static long parseIsoMs(String raw) {
        try {
            String t = raw.replace(' ', 'T');
            if (android.os.Build.VERSION.SDK_INT >= 26) {
                if (t.endsWith("Z")) t = t.substring(0, t.length() - 1) + "+00:00";
                else if (t.indexOf('+', 10) < 0 && t.indexOf('-', 10) < 0) t += "+00:00";
                return java.time.OffsetDateTime.parse(t).toInstant().toEpochMilli();
            }
            String clean = t.endsWith("Z") ? t.substring(0, t.length() - 1) + "+0000" : t;
            if (clean.indexOf('+', 10) < 0 && clean.indexOf('-', 10) < 0) clean += "+0000";
            clean = clean.replaceAll("([+-]\\d\\d):(\\d\\d)$", "$1$2");
            try {
                return new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ssZ", Locale.US).parse(clean).getTime();
            } catch (Exception ignored) {
                return new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSSZ", Locale.US).parse(clean).getTime();
            }
        } catch (Exception e) {
            return 0;
        }
    }

    /** 点击「同步」时总是立即发起或接管同步，不再被进入页面时的静默任务挡掉。 */
    private void syncOrders(boolean silent) {
        final int gen = syncGeneration.incrementAndGet();
        syncActive = true;
        if (!silent && syncBtn != null) {
            syncBtn.setText("同步中…");
            summary.setText("正在向闲鱼同步最新订单…");
            Toast.makeText(this, "正在同步订单…", Toast.LENGTH_SHORT).show();
        }
        new Thread(() -> {
            String note = null;
            boolean succeeded = false;
            try {
                boolean done = false;
                for (int i = 0; i < 170; i++) {
                    if (gen != syncGeneration.get()) return;
                    if (i > 0) Thread.sleep(700);
                    if (gen != syncGeneration.get()) return;
                    String jobId = ensureJobId();
                    JSONObject st;
                    try {
                        st = ApiClient.getObject("/api/v1/orders/refresh/" + android.net.Uri.encode(jobId));
                    } catch (ApiClient.ApiException e) {
                        if (e.code == 404) {
                            // 服务重启或任务已过期，清空旧任务号让下一轮重新创建
                            pendingJobId = null;
                            continue;
                        }
                        throw e;
                    }
                    JSONObject d = st.optJSONObject("data");
                    String status = st.optString("status", "");
                    if (status.isEmpty() && d != null) status = d.optString("status", "");
                    if ("succeeded".equals(status)) {
                        done = true;
                        pendingJobId = null;
                        succeeded = true;
                        note = describeResult(d != null ? d.optJSONObject("result") : st.optJSONObject("result"),
                                localOrderTotal());
                        break;
                    }
                    if ("failed".equals(status) || "cancelled".equals(status)) {
                        pendingJobId = null;
                        JSONObject src = d != null ? d : st;
                        String msg = src.optString("error_message", "");
                        throw new Exception(msg.isEmpty() ? "同步任务未完成" : msg);
                    }
                    if (!silent && i % 5 == 0) {
                        final int seconds = i * 7 / 10;
                        main.post(() -> {
                            if (gen == syncGeneration.get()) {
                                summary.setText("正在向闲鱼同步最新订单… 已等待 " + seconds + " 秒（新订单会陆续入库）");
                            }
                        });
                    }
                    // 后端按页增量入库，同步过程中定期刷新本地列表，用户能马上看到新订单
                    if (i > 0 && i % 10 == 0) main.post(() -> {
                        if (gen == syncGeneration.get()) load(null);
                    });
                }
                if (!done) note = "同步仍在后台进行，订单会陆续入库；再点「同步」可继续查看结果";
            } catch (Exception e) {
                pendingJobId = null;
                note = "同步未完成：" + e.getMessage();
            } finally {
                final String resultNote = note;
                final boolean resultOk = succeeded;
                if (gen == syncGeneration.get()) {
                    main.post(() -> {
                        if (gen != syncGeneration.get()) return;
                        syncActive = false;
                        if (syncBtn != null) syncBtn.setText("同步");
                        load(resultNote);
                        if (!silent && resultNote != null) {
                            Toast.makeText(this, resultNote, resultOk ? Toast.LENGTH_SHORT : Toast.LENGTH_LONG).show();
                        }
                    });
                }
            }
        }, "orders-sync-" + gen).start();
    }

    /** 把后端英文订单状态统一翻译成用户可读的中文。 */
    private static String statusZh(String status) {
        if (status == null || status.trim().isEmpty()) return "未知";
        String s = status.trim().toLowerCase();
        switch (s) {
            case "pending_ship":
            case "pending_shipment":
            case "wait_ship":
            case "to_ship":
                return "待发货";
            case "shipped":
            case "delivered":
                return "已发货";
            case "completed":
            case "complete":
            case "finished":
            case "finish":
                return "已完成";
            case "cancelled":
            case "canceled":
                return "已取消";
            case "closed":
                return "已关闭";
            case "paid":
            case "payed":
                return "已付款";
            case "unpaid":
            case "pending_pay":
            case "wait_pay":
            case "created":
                return "待付款";
            case "refunding":
                return "退款中";
            case "refunded":
                return "已退款";
            case "failed":
            case "error":
                return "发货失败";
            default:
                return status;
        }
    }

    private static boolean isBad(String status) {
        if (status == null) return false;
        String s = statusZh(status).toLowerCase();
        return s.contains("失败") || s.contains("异常") || s.contains("关闭") || s.contains("取消")
                || s.contains("退款") || s.contains("fail") || s.contains("cancel")
                || s.contains("closed") || s.contains("error");
    }

    private void render(JSONArray data, String note) {
        orders = data;
        list.removeAllViews();
        String today = new SimpleDateFormat("yyyy-MM-dd", Locale.CHINA).format(new Date());
        int shown = 0;
        for (int i = 0; i < data.length(); i++) {
            JSONObject o = data.optJSONObject(i);
            if (o == null) continue;
            String created = localTime(o.optString("created_at", ""));
            String status = o.optString("order_status", "");
            if (status.isEmpty()) status = o.optString("status", "");
            if (filter == 1 && !created.startsWith(today)) continue;
            if (filter == 2 && !isBad(status)) continue;
            shown++;
            list.addView(card(o, status, created), new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
        }
        if (syncActive && (note == null || note.isEmpty())) {
            // 同步中增量刷新列表时保留上方的进度文案，不覆盖为统计行
        } else {
            summary.setText("共 " + data.length() + " 条记录，当前显示 " + shown + " 条 · 点条目可复制订单号"
                    + (note == null || note.isEmpty() ? "" : "\n" + note));
        }
        if (shown == 0) {
            TextView empty = new TextView(this);
            empty.setText("暂无符合条件的订单");
            empty.setTextColor(ThemeUtil.muted(this));
            empty.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
            empty.setGravity(Gravity.CENTER);
            empty.setPadding(0, dp(40), 0, 0);
            list.addView(empty);
        }
    }

    private View card(JSONObject o, String status, String created) {
        LinearLayout c = new LinearLayout(this);
        c.setOrientation(LinearLayout.HORIZONTAL);
        c.setGravity(Gravity.CENTER_VERTICAL);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(ThemeUtil.card(this));
        bg.setCornerRadius(dp(10));
        bg.setStroke(1, Color.parseColor(ThemeUtil.isDark(this) ? "#3A3A3C" : "#D1D1D6"));
        c.setBackground(bg);
        c.setPadding(dp(12), dp(10), dp(12), dp(10));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.bottomMargin = dp(8);

        LinearLayout info = new LinearLayout(this);
        info.setOrientation(LinearLayout.VERTICAL);

        String orderId = o.optString("order_id", "");
        String amount = o.optString("amount", "");
        TextView line1 = new TextView(this);
        line1.setText("订单 " + tail(orderId));
        line1.setTextColor(ThemeUtil.text(this));
        line1.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        line1.setTypeface(null, Typeface.BOLD);
        line1.setSingleLine(true);
        info.addView(line1);

        LinearLayout mid = new LinearLayout(this);
        mid.setOrientation(LinearLayout.HORIZONTAL);
        mid.setGravity(Gravity.CENTER_VERTICAL);
        mid.setPadding(0, dp(3), 0, 0);
        TextView itemView = new TextView(this);
        String item = o.optString("item_title", "");
        itemView.setText(item.isEmpty() ? "标价就是售价" : item);
        itemView.setTextColor(ThemeUtil.muted(this));
        itemView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        itemView.setSingleLine(true);
        itemView.setEllipsize(android.text.TextUtils.TruncateAt.END);
        mid.addView(itemView, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        if (!amount.isEmpty()) {
            TextView price = new TextView(this);
            price.setText("¥" + amount);
            price.setTextColor(Color.parseColor(ThemeUtil.isDark(this) ? "#3AA5FF" : "#0A6FE0"));
            price.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
            price.setTypeface(null, Typeface.BOLD);
            price.setPadding(dp(8), 0, 0, 0);
            mid.addView(price);
        }
        info.addView(mid, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        TextView line2 = new TextView(this);
        String shipped = o.optBoolean("system_shipped", false) ? " · 自动发货" : "";
        line2.setText("状态：" + statusZh(status) + shipped
                + (created.isEmpty() ? "" : "   " + created));
        line2.setTextColor(isBad(status) ? Color.parseColor("#FF453A") : ThemeUtil.muted(this));
        line2.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        line2.setPadding(0, dp(4), 0, 0);
        info.addView(line2);
        c.addView(info, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

        final ImageView thumb = new ImageView(this);
        thumb.setScaleType(ImageView.ScaleType.CENTER_CROP);
        thumb.setBackgroundColor(Color.parseColor(ThemeUtil.isDark(this) ? "#3A3A3C" : "#D1D1D6"));
        if (Build.VERSION.SDK_INT >= 21) {
            thumb.setOutlineProvider(new ViewOutlineProvider() {
                @Override public void getOutline(View view, android.graphics.Outline outline) {
                    outline.setRoundRect(0, 0, view.getWidth(), view.getHeight(), dp(6));
                }
            });
            thumb.setClipToOutline(true);
        }
        int thumbSize = dp(56);
        LinearLayout.LayoutParams imgLp = new LinearLayout.LayoutParams(thumbSize, thumbSize);
        imgLp.leftMargin = dp(10);
        c.addView(thumb, imgLp);
        loadItemImage(o.optString("item_image", ""), thumb);

        c.setOnClickListener(v -> showActions(o));
        return c;
    }

    /** 把订单里的商品图地址规范成可直接访问的 https 链接。 */
    private static String normalizeImageUrl(String raw) {
        if (raw == null) return "";
        String s = raw.trim();
        if (s.startsWith("//")) s = "https:" + s;
        else if (s.startsWith("http://")) s = "https://" + s.substring(7);
        return s.startsWith("https://") ? s : "";
    }

    /** 异步加载并缓存订单缩略图；失败时保持占位，不影响订单信息展示。 */
    private void loadItemImage(String rawUrl, final ImageView target) {
        final String url = normalizeImageUrl(rawUrl);
        if (url.isEmpty()) {
            target.setVisibility(View.GONE);
            return;
        }
        Bitmap cached = IMAGE_CACHE.get(url);
        if (cached != null) {
            target.setImageBitmap(cached);
            return;
        }
        target.setTag(url);
        new Thread(() -> {
            Bitmap bmp = downloadThumb(url, dp(56) * 2);
            if (bmp != null) IMAGE_CACHE.put(url, bmp);
            main.post(() -> {
                if (!url.equals(target.getTag())) return;
                if (bmp != null) target.setImageBitmap(bmp);
                else target.setVisibility(View.GONE);
            });
        }, "orders-thumb").start();
    }

    /** 按目标像素读取网络商品图，先用边界探测计算采样率，避免大图占内存。 */
    private static Bitmap downloadThumb(String url, int targetPx) {
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(url).openConnection();
            conn.setConnectTimeout(5000);
            conn.setReadTimeout(5000);
            conn.setRequestProperty("User-Agent", "Mozilla/5.0");
            BitmapFactory.Options bounds = new BitmapFactory.Options();
            bounds.inJustDecodeBounds = true;
            try (InputStream in = conn.getInputStream()) {
                BitmapFactory.decodeStream(in, null, bounds);
            }
            if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null;
            int minSide = Math.min(bounds.outWidth, bounds.outHeight);
            BitmapFactory.Options opts = new BitmapFactory.Options();
            opts.inSampleSize = Math.max(1, minSide / Math.max(48, targetPx));
            conn.disconnect();
            conn = (HttpURLConnection) new URL(url).openConnection();
            conn.setConnectTimeout(5000);
            conn.setReadTimeout(5000);
            conn.setRequestProperty("User-Agent", "Mozilla/5.0");
            try (InputStream in = conn.getInputStream()) {
                return BitmapFactory.decodeStream(in, null, opts);
            }
        } catch (Exception ignored) {
            return null;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static String tail(String s) {
        // 闲鱼订单号为 19 位，完整显示便于与「订单管理」逐单核对
        return s.length() > 24 ? "…" + s.substring(s.length() - 22) : s;
    }

    private void showActions(JSONObject o) {
        final String orderId = o.optString("order_id", "");
        final String buyer = o.optString("buyer_id", "");
        final String summaryLine = "订单 " + orderId + " | " + o.optString("item_title", "")
                + " | ¥" + o.optString("amount", "") + " | " + statusZh(o.optString("order_status", ""));

        // 部分机型下 AlertDialog.setItems 的列表不渲染，改用明确的线性按钮行，确保复制入口始终可见可点
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(dp(16), dp(6), dp(16), dp(4));

        TextView info = new TextView(this);
        info.setText(summaryLine);
        info.setTextColor(ThemeUtil.muted(this));
        info.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        info.setPadding(0, dp(4), 0, dp(10));
        box.addView(info);

        String[][] actions = {
                {"复制订单号", orderId},
                {"复制买家 ID", buyer},
                {"复制整条信息", summaryLine}
        };
        for (int i = 0; i < actions.length; i++) {
            final String label = actions[i][0];
            final String value = actions[i][1];
            TextView row = new TextView(this);
            row.setText(label);
            row.setTextColor(ThemeUtil.text(this));
            row.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
            row.setGravity(Gravity.CENTER_VERTICAL);
            row.setPadding(dp(4), dp(12), dp(4), dp(12));
            if (i > 0) {
                View divider = new View(this);
                divider.setBackgroundColor(Color.parseColor(ThemeUtil.isDark(this) ? "#3A3A3C" : "#D1D1D6"));
                box.addView(divider, new LinearLayout.LayoutParams(
                        LinearLayout.LayoutParams.MATCH_PARENT, 1));
            }
            row.setOnClickListener(v -> {
                ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                if (cm != null && value != null && !value.isEmpty()) {
                    cm.setPrimaryClip(ClipData.newPlainText(label, value));
                    Toast.makeText(this, "已复制" + label.replace("复制", ""), Toast.LENGTH_SHORT).show();
                } else {
                    Toast.makeText(this, "该项暂无内容", Toast.LENGTH_SHORT).show();
                }
                if (actionsDialog != null) actionsDialog.dismiss();
            });
            box.addView(row, new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
        }

        PressFeedback.attach(box);
        actionsDialog = ThemeUtil.dialogBuilder(this)
                .setTitle("订单 " + tail(orderId))
                .setView(box)
                .setNegativeButton("取消", null)
                .show();
        // 调轻背景压暗，让弹窗打开时背后的订单列表仍可辨认
        if (actionsDialog.getWindow() != null) actionsDialog.getWindow().setDimAmount(0.18f);
    }
}
