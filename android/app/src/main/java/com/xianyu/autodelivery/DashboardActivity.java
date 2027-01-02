package com.xianyu.autodelivery;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/** 今日看板：今日订单/金额、账单统计、近 7 天趋势、待处理异常（可直接重试/忽略）。 */
public class DashboardActivity extends Activity {
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private TextView tvOrders, tvAmount, tvIssues, statusText, issuesTitle;
    private LinearLayout issuesBox;
    private BarChartView chart;
    private boolean loading = false;
    /** manualRefresh 区分用户手动点「刷新」与每 15 秒自动刷新，仅手动时弹完成提示。 */
    private boolean manualRefresh = false;
    private Runnable ticker;
    /** billSection 是账单统计整块区域（标题 + 卡片 + 说明），免费版隐藏。 */
    private LinearLayout billSection;
    /** 账单统计数值格：行 0=成交额 / 1=收入 / 2=支出 / 3=结余，列 0=今日 / 1=近7天 / 2=近30天。 */
    private final TextView[][] billCells = new TextView[4][3];

    private static class DayStat {
        String date;
        int orders;
        double amount;
    }

    /** 账单统计三项指标（今日 / 近7天 / 近30天）。 */
    private static class BillStats {
        final double[] gmv = new double[3];
        final double[] income = new double[3];
        final double[] expense = new double[3];
    }

    private int dp(int v) {
        return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics());
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        ThemeUtil.applySystemBars(this, true);
        buildUi();
        refresh();
        ticker = new Runnable() {
            @Override
            public void run() {
                refresh();
                mainHandler.postDelayed(this, 15000);
            }
        };
        mainHandler.postDelayed(ticker, 15000);
    }

    private void buildUi() {
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.parseColor("#1C1C1E"));

        // 顶部栏
        LinearLayout bar = new LinearLayout(this);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setPadding(dp(8), 0, dp(8), 0);

        TextView back = new TextView(this);
        back.setText("‹ 返回");
        back.setTextColor(Color.parseColor("#3AA5FF"));
        back.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        back.setPadding(dp(8), dp(12), dp(10), dp(12));
        back.setOnClickListener(v -> finish());
        bar.addView(back);

        TextView title = new TextView(this);
        title.setText("今日看板");
        title.setTextColor(Color.WHITE);
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        title.setTypeface(null, Typeface.BOLD);
        bar.addView(title, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

        TextView refresh = new TextView(this);
        refresh.setText("刷新");
        refresh.setTextColor(Color.parseColor("#3AA5FF"));
        refresh.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        refresh.setPadding(dp(10), dp(12), dp(10), dp(12));
        refresh.setOnClickListener(v -> {
            manualRefresh = true;
            Toast.makeText(this, "正在刷新看板…", Toast.LENGTH_SHORT).show();
            refresh();
        });
        bar.addView(refresh);
        root.addView(bar, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(48)));

        statusText = new TextView(this);
        statusText.setText("正在加载…");
        statusText.setTextColor(Color.parseColor("#98989D"));
        statusText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        statusText.setPadding(dp(14), dp(2), dp(14), dp(8));
        root.addView(statusText);

        ScrollView scroll = new ScrollView(this);
        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setPadding(dp(12), 0, dp(12), dp(20));

        // 三个统计卡片
        LinearLayout cards = new LinearLayout(this);
        cards.setOrientation(LinearLayout.HORIZONTAL);
        tvOrders = card(cards, "今日订单", "0", "#30D158");
        tvAmount = card(cards, "今日金额", "¥0.00", "#3AA5FF");
        tvIssues = card(cards, "待处理异常", "0", "#FF453A");
        content.addView(cards, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        // 账单统计（Pro / Max 权益，免费版隐藏整块区域）
        billSection = new LinearLayout(this);
        billSection.setOrientation(LinearLayout.VERTICAL);
        TextView billTitle = new TextView(this);
        billTitle.setText("账单统计");
        billTitle.setTextColor(Color.parseColor("#F2F2F7"));
        billTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        billTitle.setTypeface(null, Typeface.BOLD);
        billTitle.setPadding(dp(4), dp(14), 0, dp(6));
        billSection.addView(billTitle);

        billSection.addView(buildBillCard(), new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
        content.addView(billSection, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        // 趋势图
        TextView chartTitle = new TextView(this);
        chartTitle.setText("近 7 天成交金额");
        chartTitle.setTextColor(Color.parseColor("#F2F2F7"));
        chartTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        chartTitle.setTypeface(null, Typeface.BOLD);
        chartTitle.setPadding(dp(4), dp(14), 0, dp(6));
        content.addView(chartTitle);

        chart = new BarChartView(this);
        content.addView(chart, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(170)));

        // 异常列表
        issuesTitle = new TextView(this);
        issuesTitle.setText("待处理异常");
        issuesTitle.setTextColor(Color.parseColor("#F2F2F7"));
        issuesTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        issuesTitle.setTypeface(null, Typeface.BOLD);
        issuesTitle.setPadding(dp(4), dp(16), 0, dp(6));
        content.addView(issuesTitle);

        issuesBox = new LinearLayout(this);
        issuesBox.setOrientation(LinearLayout.VERTICAL);
        content.addView(issuesBox, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        scroll.addView(content, new ScrollView.LayoutParams(
                ScrollView.LayoutParams.MATCH_PARENT, ScrollView.LayoutParams.WRAP_CONTENT));
        root.addView(scroll, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f));

        setContentView(root);
        PressFeedback.install(this);
    }

    private TextView card(LinearLayout parent, String label, String value, String color) {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setPadding(dp(4), dp(12), dp(4), dp(12));
        box.setBackgroundColor(Color.parseColor("#2C2C2E"));

        TextView v = new TextView(this);
        v.setText(value);
        v.setTextColor(Color.parseColor(color));
        v.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17);
        v.setTypeface(null, Typeface.BOLD);
        v.setGravity(Gravity.CENTER);
        box.addView(v);

        TextView l = new TextView(this);
        l.setText(label);
        l.setTextColor(Color.parseColor("#98989D"));
        l.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10);
        l.setGravity(Gravity.CENTER);
        l.setPadding(0, dp(2), 0, 0);
        box.addView(l);

        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
        lp.setMargins(dp(3), 0, dp(3), 0);
        parent.addView(box, lp);
        return v;
    }

    /** 账单统计卡片（iOS 分组风格）：圆角卡片 + 细分割线，行=成交额/收入/支出/结余，列=今日/近7天/近30天。 */
    private LinearLayout buildBillCard() {
        LinearLayout wrapper = new LinearLayout(this);
        wrapper.setOrientation(LinearLayout.VERTICAL);

        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        // iOS 风格圆角卡片背景
        GradientDrawable bg = new GradientDrawable();
        bg.setShape(GradientDrawable.RECTANGLE);
        bg.setColor(Color.parseColor("#2C2C2E"));
        bg.setCornerRadius(dp(16));
        card.setBackground(bg);
        card.setPadding(dp(14), dp(4), dp(14), dp(4));
        card.setClipToOutline(true);

        LinearLayout head = new LinearLayout(this);
        head.setOrientation(LinearLayout.HORIZONTAL);
        head.setGravity(Gravity.CENTER_VERTICAL);
        head.setPadding(0, dp(10), 0, dp(8));
        head.addView(billText("", 10, "#8E8E93", false), billLp(0.95f));
        String[] columns = {"今日", "近7天", "近30天"};
        for (String column : columns) {
            TextView c = billText(column, 10, "#8E8E93", false);
            c.setGravity(Gravity.END);
            head.addView(c, billLp(1f));
        }
        card.addView(head);

        card.addView(billDivider(), billDividerLp());

        String[] rows = {"成交额", "收入", "支出", "结余"};
        String[] colors = {"#3AA5FF", "#30D158", "#FF453A", "#FFD60A"};
        for (int r = 0; r < 4; r++) {
            LinearLayout row = new LinearLayout(this);
            row.setOrientation(LinearLayout.HORIZONTAL);
            row.setGravity(Gravity.CENTER_VERTICAL);
            row.setPadding(0, dp(10), 0, dp(10));
            boolean net = r == 3;
            row.addView(billText(rows[r], 12, net ? "#FFFFFF" : "#D1D1D6", net), billLp(0.95f));
            for (int c = 0; c < 3; c++) {
                TextView v = billText("¥0.00", net ? 13.5f : 13, colors[r], true);
                v.setGravity(Gravity.END);
                // 等宽数字，三列金额右对齐时小数位整齐
                v.setFontFeatureSettings("tnum");
                billCells[r][c] = v;
                row.addView(v, billLp(1f));
            }
            card.addView(row);
            if (r < 3) card.addView(billDivider(), billDividerLp());
        }

        wrapper.addView(card, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        // iOS 分组表格 footer：放在卡片外的小字说明
        TextView note = new TextView(this);
        note.setText("成交额=已付款订单；收入=已完成货款；支出=已取消/退款；结余=收入−支出");
        note.setTextColor(Color.parseColor("#8E8E93"));
        note.setTextSize(TypedValue.COMPLEX_UNIT_SP, 9.5f);
        note.setLineSpacing(dp(2), 1f);
        note.setPadding(dp(6), dp(6), dp(6), 0);
        wrapper.addView(note, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
        return wrapper;
    }

    private View billDivider() {
        View line = new View(this);
        line.setBackgroundColor(Color.parseColor("#3A3A3C"));
        return line;
    }

    private LinearLayout.LayoutParams billDividerLp() {
        return new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 1);
    }

    private LinearLayout.LayoutParams billLp(float weight) {
        return new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, weight);
    }

    private TextView billText(String text, float sp, String color, boolean bold) {
        TextView v = new TextView(this);
        v.setText(text);
        v.setTextColor(Color.parseColor(color));
        v.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        if (bold) v.setTypeface(null, Typeface.BOLD);
        return v;
    }

    private static String money(double v) {
        return "¥" + String.format(Locale.CHINA, "%,.2f", v);
    }

    private void refresh() {
        if (loading) return;
        loading = true;
        statusText.setText("正在刷新…");
        new Thread(() -> {
            try {
                // 账单统计属于 Pro / Max 权益：读取授权状态决定是否请求 30 天与销售统计接口；授权接口异常时保持旧行为。
                boolean planLicensed = true;
                try {
                    JSONObject license = ApiClient.getObject("/api/v1/license");
                    planLicensed = license.optBoolean("licensed", false) || license.optBoolean("active", false);
                } catch (Exception ignored) {
                }
                final boolean allowBill = planLicensed;
                SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd", Locale.CHINA);
                Calendar c = Calendar.getInstance();
                String end = f.format(c.getTime());
                JSONObject today = ApiClient.getObject(
                        "/api/v1/analytics/orders?start_date=" + end + "&end_date=" + end + ApiClient.tzQuery());
                JSONObject rs = ApiClient.revenueStats(today);
                final int todayOrders = rs != null ? rs.optInt("total_orders", 0) : 0;
                final double todayAmount = rs != null ? rs.optDouble("total_amount", 0) : 0;

                c.add(Calendar.DAY_OF_MONTH, -6);
                String start = f.format(c.getTime());
                JSONObject week = ApiClient.getObject(
                        "/api/v1/analytics/orders?start_date=" + start + "&end_date=" + end + ApiClient.tzQuery());
                JSONArray daily = ApiClient.dailyStats(week);
                Map<String, DayStat> map = new HashMap<>();
                if (daily != null) {
                    for (int i = 0; i < daily.length(); i++) {
                        JSONObject d = daily.optJSONObject(i);
                        if (d == null) continue;
                        DayStat s = new DayStat();
                        s.date = d.optString("date", "");
                        s.orders = d.optInt("order_count", 0);
                        s.amount = d.optDouble("amount", 0);
                        map.put(s.date, s);
                    }
                }
                List<DayStat> days = new ArrayList<>();
                Calendar cc = Calendar.getInstance();
                cc.add(Calendar.DAY_OF_MONTH, -6);
                for (int i = 0; i < 7; i++) {
                    String ds = f.format(cc.getTime());
                    DayStat s = map.get(ds);
                    if (s == null) {
                        s = new DayStat();
                        s.date = ds;
                    }
                    days.add(s);
                    cc.add(Calendar.DAY_OF_MONTH, 1);
                }

                JSONObject issues = ApiClient.getObject("/api/v1/automation-issues");
                final JSONArray runs = issues.optJSONArray("runs");
                final JSONArray tasks = issues.optJSONArray("pending_tasks");

                // 近 7 天成交额（有效订单口径，与上方「今日金额」一致）
                JSONObject weekRs = ApiClient.revenueStats(week);
                final double weekAmount = weekRs != null ? weekRs.optDouble("total_amount", 0) : 0;

                // 账单统计：成交额按今日/近7天/近30天；收入=已完成订单货款，支出=已取消/退款订单金额
                final BillStats bill = new BillStats();
                bill.gmv[0] = todayAmount;
                bill.gmv[1] = weekAmount;
                if (allowBill) {
                    // 近 30 天订单：取近 30 天成交额
                    Calendar monthCal = Calendar.getInstance();
                    monthCal.add(Calendar.DAY_OF_MONTH, -29);
                    final String start30 = f.format(monthCal.getTime());
                    JSONObject month = ApiClient.getObject(
                            "/api/v1/analytics/orders?start_date=" + start30 + "&end_date=" + end + ApiClient.tzQuery());
                    JSONObject monthRs = ApiClient.revenueStats(month);
                    bill.gmv[2] = monthRs != null ? monthRs.optDouble("total_amount", 0) : 0;
                    // 销售统计单独容错，接口异常时仅账单的收支显示为 0，不影响看板其余内容
                    try {
                        JSONObject sales = ApiClient.getObject(
                                "/api/v1/analytics/sales?start_date=" + start30 + "&end_date=" + end + ApiClient.tzQuery());
                        bill.income[2] = sales.optDouble("received_amount", 0);
                        bill.expense[2] = sales.optDouble("refunded_amount", 0);
                        Calendar weekCal = Calendar.getInstance();
                        weekCal.add(Calendar.DAY_OF_MONTH, -6);
                        String start7 = f.format(weekCal.getTime());
                        JSONArray salesDaily = sales.optJSONArray("daily");
                        if (salesDaily != null) {
                            for (int i = 0; i < salesDaily.length(); i++) {
                                JSONObject d = salesDaily.optJSONObject(i);
                                if (d == null) continue;
                                String ds = d.optString("date", "");
                                double received = d.optDouble("received_amount", 0);
                                double refunded = d.optDouble("refunded_amount", 0);
                                if (ds.equals(end)) {
                                    bill.income[0] = received;
                                    bill.expense[0] = refunded;
                                }
                                if (ds.compareTo(start7) >= 0 && ds.compareTo(end) <= 0) {
                                    bill.income[1] += received;
                                    bill.expense[1] += refunded;
                                }
                            }
                        }
                    } catch (Exception ignored) {
                    }
                }

                final String stamp = new SimpleDateFormat("HH:mm:ss", Locale.CHINA).format(new java.util.Date());
                mainHandler.post(() -> render(todayOrders, todayAmount, days, bill, runs, tasks, stamp, allowBill));
            } catch (Exception e) {
                mainHandler.post(() -> {
                    loading = false;
                    if (manualRefresh) {
                        manualRefresh = false;
                        Toast.makeText(DashboardActivity.this, "刷新失败：" + e.getMessage(), Toast.LENGTH_SHORT).show();
                    }
                    statusText.setText("刷新失败：" + e.getMessage());
                });
            }
        }, "dashboard-load").start();
    }

    private void render(int orders, double amount, List<DayStat> days, BillStats bill,
                        JSONArray runs, JSONArray tasks, String stamp, boolean showBill) {
        loading = false;
        tvOrders.setText(String.valueOf(orders));
        tvAmount.setText("¥" + String.format(Locale.CHINA, "%.2f", amount));
        if (billSection != null) {
            billSection.setVisibility(showBill ? View.VISIBLE : View.GONE);
        }
        if (showBill) {
            for (int c = 0; c < 3; c++) {
                billCells[0][c].setText(money(bill.gmv[c]));
                billCells[1][c].setText(money(bill.income[c]));
                billCells[2][c].setText(money(bill.expense[c]));
                // 结余 = 收入 − 支出，为负时标红提示倒挂
                double net = bill.income[c] - bill.expense[c];
                billCells[3][c].setText(money(net));
                billCells[3][c].setTextColor(Color.parseColor(net < 0 ? "#FF453A" : "#FFD60A"));
            }
        }
        int totalIssues = (runs != null ? runs.length() : 0) + (tasks != null ? tasks.length() : 0);
        tvIssues.setText(String.valueOf(totalIssues));
        tvIssues.setTextColor(Color.parseColor(totalIssues > 0 ? "#FF453A" : "#30D158"));
        chart.setData(days);
        statusText.setText("更新于 " + stamp + " · 每 15 秒自动刷新");
        if (manualRefresh) {
            manualRefresh = false;
            Toast.makeText(this, "看板已更新", Toast.LENGTH_SHORT).show();
        }

        issuesTitle.setText("待处理异常（" + totalIssues + "）");
        issuesBox.removeAllViews();
        if (totalIssues == 0) {
            TextView ok = new TextView(this);
            ok.setText("✓ 暂无待处理异常，自动发货运行正常");
            ok.setTextColor(Color.parseColor("#30D158"));
            ok.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
            ok.setPadding(dp(4), dp(6), dp(4), dp(6));
            issuesBox.addView(ok);
            return;
        }
        if (runs != null) {
            for (int i = 0; i < runs.length(); i++) {
                JSONObject o = runs.optJSONObject(i);
                if (o == null) continue;
                String order = o.optString("order_id", "");
                String msg = o.optString("error_message", "执行异常");
                String time = o.optString("updated_at", "");
                JSONArray allowed = o.optJSONArray("allowed_resolutions");
                issuesBox.addView(issueRow("订单 " + (order.isEmpty() ? "-" : order),
                        msg, time, allowed, "run", o.optLong("id", 0)));
            }
        }
        if (tasks != null) {
            for (int i = 0; i < tasks.length(); i++) {
                JSONObject o = tasks.optJSONObject(i);
                if (o == null) continue;
                String msg = o.optString("error_message", "任务失败");
                String time = o.optString("updated_at", "");
                JSONArray allowed = new JSONArray();
                try {
                    allowed.put("retry");
                    allowed.put("dismiss");
                } catch (Exception ignored) {
                }
                issuesBox.addView(issueRow("延期任务 · 重试 " + o.optInt("attempt_count", 0) + " 次",
                        msg, time, allowed, "task", o.optLong("id", 0)));
            }
        }
    }

    private View issueRow(String title, String msg, String time, JSONArray allowed,
                          String kind, long id) {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setBackgroundColor(Color.parseColor("#2C2C2E"));
        box.setPadding(dp(12), dp(10), dp(12), dp(8));
        LinearLayout.LayoutParams boxLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        boxLp.setMargins(0, dp(4), 0, dp(4));
        box.setLayoutParams(boxLp);

        TextView t = new TextView(this);
        t.setText(title);
        t.setTextColor(Color.WHITE);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        t.setTypeface(null, Typeface.BOLD);
        box.addView(t);

        TextView m = new TextView(this);
        m.setText(AlertCenter.truncate(msg, 160));
        m.setTextColor(Color.parseColor("#FF6961"));
        m.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        m.setPadding(0, dp(3), 0, dp(2));
        box.addView(m);

        LinearLayout bottom = new LinearLayout(this);
        bottom.setOrientation(LinearLayout.HORIZONTAL);
        bottom.setGravity(Gravity.CENTER_VERTICAL);

        TextView tm = new TextView(this);
        tm.setText(time == null ? "" : time);
        tm.setTextColor(Color.parseColor("#8E8E93"));
        tm.setTextSize(TypedValue.COMPLEX_UNIT_SP, 9);
        bottom.addView(tm, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

        if (allowed != null) {
            for (int i = 0; i < allowed.length(); i++) {
                String res = allowed.optString(i, "");
                String label;
                switch (res) {
                    case "retry": label = "重试"; break;
                    case "continue": label = "继续"; break;
                    case "cancel":
                    case "dismiss": label = "忽略"; break;
                    default: continue;
                }
                TextView btn = new TextView(this);
                btn.setText(label);
                btn.setTextColor("retry".equals(res) ? Color.parseColor("#3AA5FF") : Color.parseColor("#98989D"));
                btn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
                btn.setPadding(dp(10), dp(6), dp(4), dp(6));
                btn.setOnClickListener(v -> confirmResolve(kind, id, res, label));
                bottom.addView(btn);
            }
        }
        box.addView(bottom);
        return box;
    }

    private void confirmResolve(String kind, long id, String resolution, String label) {
        String explain;
        if ("retry".equals(resolution)) {
            explain = "重试会重新执行该订单的发货动作。\n如果之前已经发出过部分内容，买家可能收到重复消息。\n建议先在闲鱼聊天里确认是否已发成功。";
        } else if ("continue".equals(resolution)) {
            explain = "继续会跳过失败的那一步，后面的步骤照常执行。\n可能导致买家收到的内容不完整，请先在闲鱼聊天里核对。";
        } else {
            explain = "忽略后这条异常会从列表移除，不再自动处理。\n对应订单需要你自己在闲鱼里手动跟进。";
        }
        ThemeUtil.dialogBuilder(this)
                .setTitle(label + "这条异常？")
                .setMessage(explain)
                .setPositiveButton("确认" + label, (d, w) -> resolve(kind, id, resolution))
                .setNegativeButton("取消", null)
                .show();
    }

    private void resolve(String kind, long id, String resolution) {
        statusText.setText("正在处理…");
        new Thread(() -> {
            try {
                String path = "run".equals(kind)
                        ? "/api/v1/automation-runs/" + id + "/resolve"
                        : "/api/v1/automation-pending-tasks/" + id + "/resolve";
                JSONObject body = new JSONObject();
                body.put("resolution", resolution);
                ApiClient.post(path, body);
                mainHandler.post(() -> {
                    Toast.makeText(this, "已处理", Toast.LENGTH_SHORT).show();
                    refresh();
                });
            } catch (Exception e) {
                mainHandler.post(() -> {
                    statusText.setText("处理失败：" + e.getMessage());
                    Toast.makeText(this, "处理失败：" + e.getMessage(), Toast.LENGTH_LONG).show();
                });
            }
        }, "resolve-issue").start();
    }

    @Override
    protected void onDestroy() {
        if (ticker != null) mainHandler.removeCallbacks(ticker);
        super.onDestroy();
    }

    /** 近 7 天柱状图 */
    private static class BarChartView extends View {
        private List<DayStat> data = new ArrayList<>();
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final float density;

        BarChartView(Context context) {
            super(context);
            density = context.getResources().getDisplayMetrics().density;
        }

        void setData(List<DayStat> list) {
            data = list == null ? new ArrayList<>() : list;
            invalidate();
        }

        @Override
        protected void onDraw(Canvas canvas) {
            super.onDraw(canvas);
            int w = getWidth();
            int h = getHeight();
            if (w == 0 || h == 0) return;
            float labelH = 18 * density;
            float valueH = 14 * density;
            float top = valueH;
            float bottom = h - labelH;
            float chartH = bottom - top;
            double max = 0;
            for (DayStat d : data) if (d.amount > max) max = d.amount;
            if (max <= 0) {
                paint.setColor(Color.parseColor("#8E8E93"));
                paint.setTextSize(11 * density);
                paint.setTextAlign(Paint.Align.CENTER);
                canvas.drawText("近 7 天暂无成交", w / 2f, h / 2f, paint);
                return;
            }
            int n = Math.max(data.size(), 1);
            float slot = w / (float) n;
            float barW = Math.min(slot * 0.52f, 28 * density);
            for (int i = 0; i < data.size(); i++) {
                DayStat d = data.get(i);
                float cx = slot * i + slot / 2f;
                float ratio = (float) (d.amount / max);
                float barH = Math.max(2 * density, chartH * ratio);
                float left = cx - barW / 2f;
                float right = cx + barW / 2f;
                paint.setColor(Color.parseColor(d.amount > 0 ? "#3AA5FF" : "#3A3A3C"));
                canvas.drawRoundRect(left, bottom - barH, right, bottom, 3 * density, 3 * density, paint);

                paint.setTextAlign(Paint.Align.CENTER);
                paint.setColor(Color.parseColor("#D1D1D6"));
                paint.setTextSize(9 * density);
                if (d.amount > 0) {
                    String val = "¥" + formatAmount(d.amount);
                    canvas.drawText(val, cx, bottom - barH - 3 * density, paint);
                }
                paint.setColor(Color.parseColor("#8E8E93"));
                paint.setTextSize(9 * density);
                String label = d.date != null && d.date.length() >= 10
                        ? d.date.substring(5).replace('-', '/') : "";
                canvas.drawText(label, cx, h - 4 * density, paint);
            }
        }

        private String formatAmount(double v) {
            if (v >= 10000) return String.format(Locale.CHINA, "%.1fw", v / 10000);
            if (v == Math.floor(v)) return String.valueOf((long) v);
            return String.format(Locale.CHINA, "%.1f", v);
        }
    }
}
