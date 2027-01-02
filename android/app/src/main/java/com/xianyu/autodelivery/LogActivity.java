package com.xianyu.autodelivery;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Build;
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

import java.io.File;
import java.io.RandomAccessFile;
import java.net.HttpURLConnection;
import java.net.URL;

public class LogActivity extends Activity {
    private static final int MAX_BYTES = 120 * 1024;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private TextView logText;
    private TextView statusText;
    private ScrollView scroll;
    private String currentText = "";
    private String rawText = "";
    private boolean errorOnly = false;
    private TextView chipAll;
    private TextView chipErr;
    private Runnable ticker;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        ThemeUtil.applySystemBars(this, true);
        errorOnly = getIntent() != null && getIntent().getBooleanExtra("error_only", false);
        buildUi();
        refresh();
        ticker = new Runnable() {
            @Override
            public void run() {
                refresh();
                mainHandler.postDelayed(this, 3000);
            }
        };
        mainHandler.postDelayed(ticker, 3000);
    }

    private int dp(int v) {
        return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics());
    }

    private void buildUi() {
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.parseColor("#1C1C1E"));

        LinearLayout bar = new LinearLayout(this);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setPadding(dp(12), 0, dp(6), 0);
        bar.setBackgroundColor(Color.parseColor("#1C1C1E"));

        TextView back = new TextView(this);
        back.setText("‹ 返回");
        back.setTextColor(Color.parseColor("#3AA5FF"));
        back.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        back.setPadding(dp(8), dp(12), dp(12), dp(12));
        back.setOnClickListener(v -> finish());
        bar.addView(back);

        TextView title = new TextView(this);
        title.setText("服务日志");
        title.setTextColor(Color.WHITE);
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        title.setTypeface(null, Typeface.BOLD);
        bar.addView(title, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

        bar.addView(action("刷新", v -> {
            refresh();
            Toast.makeText(this, "日志已刷新", Toast.LENGTH_SHORT).show();
        }));
        bar.addView(action("复制", v -> copyLog()));
        bar.addView(action("重启服务", v -> confirmRestart()));

        root.addView(bar, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(48)));

        statusText = new TextView(this);
        statusText.setTextColor(Color.parseColor("#98989D"));
        statusText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        statusText.setPadding(dp(14), dp(6), dp(14), dp(6));
        statusText.setBackgroundColor(Color.parseColor("#2C2C2E"));
        root.addView(statusText, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        LinearLayout filterBar = new LinearLayout(this);
        filterBar.setOrientation(LinearLayout.HORIZONTAL);
        filterBar.setBackgroundColor(Color.parseColor("#2C2C2E"));
        filterBar.setPadding(dp(12), dp(2), dp(12), dp(4));
        chipAll = makeChip("全部", false);
        chipAll.setOnClickListener(v -> setErrorOnly(false));
        chipErr = makeChip("只看异常", true);
        chipErr.setOnClickListener(v -> setErrorOnly(true));
        filterBar.addView(chipAll);
        filterBar.addView(chipErr);
        root.addView(filterBar, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        scroll = new ScrollView(this);
        scroll.setBackgroundColor(Color.parseColor("#000000"));
        logText = new TextView(this);
        logText.setTextColor(Color.parseColor("#D1D1D6"));
        logText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        logText.setTypeface(Typeface.MONOSPACE);
        logText.setPadding(dp(12), dp(10), dp(12), dp(20));
        logText.setTextIsSelectable(true);
        scroll.addView(logText, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
        root.addView(scroll, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f));

        setContentView(root);
        PressFeedback.install(this);
    }

    private TextView action(String label, View.OnClickListener listener) {
        TextView tv = new TextView(this);
        tv.setText(label);
        tv.setTextColor(Color.parseColor("#3AA5FF"));
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        tv.setPadding(dp(9), dp(12), dp(9), dp(12));
        tv.setOnClickListener(listener);
        return tv;
    }

    private TextView makeChip(String label, boolean errorChip) {
        TextView tv = new TextView(this);
        tv.setText(label);
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        tv.setPadding(dp(10), dp(5), dp(10), dp(5));
        tv.setTag(errorChip);
        return tv;
    }

    private void setErrorOnly(boolean value) {
        errorOnly = value;
        applyFilter();
    }

    private void updateChips() {
        if (chipAll == null || chipErr == null) return;
        chipAll.setTextColor(Color.parseColor(errorOnly ? "#8E8E93" : "#3AA5FF"));
        chipErr.setTextColor(Color.parseColor(errorOnly ? "#FF453A" : "#8E8E93"));
        chipAll.setTypeface(null, errorOnly ? Typeface.NORMAL : Typeface.BOLD);
        chipErr.setTypeface(null, errorOnly ? Typeface.BOLD : Typeface.NORMAL);
    }

    private void applyFilter() {
        updateChips();
        String text;
        if (!errorOnly) {
            text = rawText;
            statusText.setText("最近 " + (text.length() > 20000 ? "约 " + (text.length() / 1000) + "K 字符" : text.length() + " 字符")
                    + " · 每 3 秒自动刷新 · 停服时日志会追加到同一文件");
        } else {
            StringBuilder sb = new StringBuilder();
            int kept = 0;
            for (String line : rawText.split("\n")) {
                String low = line.toLowerCase();
                if (line.contains("失败") || line.contains("异常") || line.contains("敏感") || line.contains("错误")
                        || line.contains("掉线") || line.contains("离线") || line.contains("未连接")
                        || low.contains("error") || low.contains("timeout") || low.contains("refused")) {
                    sb.append(line).append('\n');
                    kept++;
                }
            }
            text = kept == 0 ? "当前日志里没有异常记录 ✓" : sb.toString();
            statusText.setText("只看异常 · " + kept + " 行 · 每 3 秒自动刷新");
        }
        currentText = text;
        logText.setText(text);
        scroll.post(() -> scroll.fullScroll(View.FOCUS_DOWN));
    }

    private void refresh() {
        File f = new File(getFilesDir(), "logs/server.log");
        String text;
        try {
            if (!f.exists() || f.length() == 0) {
                text = "暂无日志";
            } else {
                long len = f.length();
                int size = (int) Math.min(len, MAX_BYTES);
                byte[] buf = new byte[size];
                try (RandomAccessFile raf = new RandomAccessFile(f, "r")) {
                    raf.seek(len - size);
                    raf.readFully(buf);
                }
                text = new String(buf, java.nio.charset.StandardCharsets.UTF_8);
                int nl = text.indexOf('\n');
                if (nl >= 0 && len > MAX_BYTES) text = text.substring(nl + 1);
            }
        } catch (Exception e) {
            text = "读取日志失败：" + e.getMessage();
        }
        rawText = text;
        applyFilter();
    }

    private void copyLog() {
        ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
        if (cm != null) {
            cm.setPrimaryClip(ClipData.newPlainText("服务日志", currentText));
            Toast.makeText(this, "日志已复制", Toast.LENGTH_SHORT).show();
        }
    }

    private void confirmRestart() {
        ThemeUtil.dialogBuilder(this)
                .setTitle("重启服务")
                .setMessage("会短暂停止自动发货约 2~4 秒，然后立即拉起，账号登录态不会丢失。")
                .setPositiveButton("立即重启", (dialog, which) -> restart())
                .setNegativeButton("取消", null)
                .show();
    }

    private void restart() {
        getSharedPreferences("app", MODE_PRIVATE).edit()
                .putLong("maintenance_until", System.currentTimeMillis() + 60000).apply();
        stopService(new Intent(this, ServerService.class));
        new Thread(() -> {
            for (int i = 0; i < 12 && checkHealth(); i++) {
                try {
                    Thread.sleep(200);
                } catch (InterruptedException ignored) {
                }
            }
            try {
                Thread.sleep(400);
            } catch (InterruptedException ignored) {
            }
            mainHandler.post(() -> {
                getSharedPreferences("app", MODE_PRIVATE).edit().putLong("maintenance_until", 0).apply();
                Intent intent = new Intent(this, ServerService.class);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    startForegroundService(intent);
                } else {
                    startService(intent);
                }
                Toast.makeText(this, "服务已重启，请稍候查看日志", Toast.LENGTH_SHORT).show();
                refresh();
            });
        }, "restart-server").start();
    }

    private boolean checkHealth() {
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL("http://127.0.0.1:59188/health").openConnection();
            conn.setConnectTimeout(600);
            conn.setReadTimeout(600);
            return conn.getResponseCode() == 200;
        } catch (Exception e) {
            return false;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    @Override
    protected void onDestroy() {
        if (ticker != null) mainHandler.removeCallbacks(ticker);
        super.onDestroy();
    }
}
