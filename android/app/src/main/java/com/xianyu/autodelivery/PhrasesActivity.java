package com.xianyu.autodelivery;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Typeface;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

public class PhrasesActivity extends Activity {
    private static final String[][] DEFAULTS = {
            {"download_link", "下载链接", "https://example.com/your-software.zip（改成你的真实链接）"},
            {"extract_code", "提取码", "xxxx（改成你的真实提取码）"},
            {"delivery", "发货话术", "感谢购买，订单 {{order_id}}，下载链接：https://example.com/your-software.zip 提取码：xxxx"},
            {"install", "安装说明", "下载后解压安装；若被安全软件误报，请添加信任后继续。不会安装可以随时问我。"},
            {"aftersale", "售后引导", "有问题闲鱼搜「爱哭小鬼」找我，看到都会回复～"},
            {"author", "作者闲鱼号", "爱哭小鬼"}
    };

    private LinearLayout list;
    private SharedPreferences sp;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        ThemeUtil.applySystemBars(this, true);
        sp = getSharedPreferences("phrases", MODE_PRIVATE);
        buildUi();
        renderList();
    }

    private int dp(int v) {
        return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics());
    }

    private void buildUi() {
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(ThemeUtil.bg(this));

        LinearLayout bar = new LinearLayout(this);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setPadding(dp(8), 0, dp(8), 0);
        bar.setBackgroundColor(Color.parseColor("#1C1C1E"));

        TextView back = new TextView(this);
        back.setText("‹ 返回");
        back.setTextColor(Color.parseColor("#3AA5FF"));
        back.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        back.setPadding(dp(8), dp(12), dp(12), dp(12));
        back.setOnClickListener(v -> finish());
        bar.addView(back);

        TextView title = new TextView(this);
        title.setText("常用话术");
        title.setTextColor(Color.WHITE);
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        title.setTypeface(null, Typeface.BOLD);
        bar.addView(title, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

        TextView reset = new TextView(this);
        reset.setText("恢复默认");
        reset.setTextColor(Color.parseColor("#98989D"));
        reset.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        reset.setPadding(dp(10), dp(12), dp(10), dp(12));
        reset.setOnClickListener(v -> ThemeUtil.dialogBuilder(this)
                .setTitle("恢复默认话术")
                .setMessage("将清空你编辑过的所有话术，恢复为初始内容，确定吗？")
                .setPositiveButton("恢复", (d, w) -> {
                    sp.edit().clear().apply();
                    renderList();
                })
                .setNegativeButton("取消", null)
                .show());
        bar.addView(reset);
        root.addView(bar, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(48)));

        TextView hint = new TextView(this);
        hint.setText("点「编辑」可改成你自己的链接与文案，保存后长期有效；点「复制」直接粘贴到闲鱼聊天或后台发货模板。");
        hint.setTextColor(ThemeUtil.muted(this));
        hint.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        hint.setPadding(dp(14), dp(10), dp(14), dp(10));
        root.addView(hint);

        ScrollView scroll = new ScrollView(this);
        list = new LinearLayout(this);
        list.setOrientation(LinearLayout.VERTICAL);
        list.setPadding(dp(12), dp(4), dp(12), dp(24));
        scroll.addView(list, new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        root.addView(scroll, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f));

        setContentView(root);
        PressFeedback.install(this);
    }

    private String valueOf(String[] item) {
        return sp.contains(item[0]) ? sp.getString(item[0], "") : item[2];
    }

    private void renderList() {
        list.removeAllViews();
        for (String[] item : DEFAULTS) {
            String key = item[0];
            String title = item[1];
            String value = valueOf(item);

            LinearLayout card = new LinearLayout(this);
            card.setOrientation(LinearLayout.VERTICAL);
            card.setBackgroundColor(ThemeUtil.card(this));
            card.setPadding(dp(14), dp(12), dp(14), dp(10));

            TextView name = new TextView(this);
            name.setText(title + (sp.contains(key) ? "（已自定义）" : ""));
            name.setTextColor(ThemeUtil.text(this));
            name.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
            name.setTypeface(null, Typeface.BOLD);
            card.addView(name);

            TextView body = new TextView(this);
            body.setText(value);
            body.setTextColor(ThemeUtil.muted(this));
            body.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
            body.setPadding(0, dp(6), 0, dp(8));
            card.addView(body);

            LinearLayout btns = new LinearLayout(this);
            btns.setOrientation(LinearLayout.HORIZONTAL);
            btns.setGravity(Gravity.END);
            btns.addView(btn("复制", Color.parseColor("#0A6FE0"), v -> {
                ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                if (cm != null) {
                    cm.setPrimaryClip(ClipData.newPlainText(title, value));
                    Toast.makeText(this, "已复制「" + title + "」", Toast.LENGTH_SHORT).show();
                }
            }));
            btns.addView(btn("编辑", Color.parseColor("#8E8E93"), v -> showEditor(key, title, value)));
            card.addView(btns);

            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
            lp.bottomMargin = dp(10);
            list.addView(card, lp);
        }
    }

    private TextView btn(String label, int color, View.OnClickListener listener) {
        TextView tv = new TextView(this);
        tv.setText(label);
        tv.setTextColor(color);
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        tv.setTypeface(null, Typeface.BOLD);
        tv.setPadding(dp(14), dp(6), dp(10), dp(6));
        tv.setOnClickListener(listener);
        return tv;
    }

    private void showEditor(String key, String title, String value) {
        EditText edit = new EditText(this);
        edit.setText(value);
        edit.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        edit.setPadding(dp(12), dp(10), dp(12), dp(10));
        edit.setMinLines(2);
        edit.setMaxLines(6);
        ThemeUtil.dialogBuilder(this)
                .setTitle("编辑「" + title + "」")
                .setView(edit)
                .setPositiveButton("保存", (d, w) -> {
                    sp.edit().putString(key, edit.getText().toString()).apply();
                    renderList();
                    Toast.makeText(this, "已保存", Toast.LENGTH_SHORT).show();
                })
                .setNegativeButton("取消", null)
                .show();
    }
}
