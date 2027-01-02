package com.xianyu.autodelivery;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Typeface;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;

/** 发货防坑自检：提前发现易触发 HIT_SENSITIVE_WORD 的凭证模式与外链，并支持一键改为固定文字凭证。 */
public class DeliverySafetyActivity extends Activity {
    private static final Pattern RISKY = Pattern.compile(
            "(?i)(https?://|www\\.|[a-z0-9-]+\\.(com|cn|net|org|top|xyz|cc|io|link)|"
                    + "百度网盘|夸克|蓝奏|阿里云盘|迅雷|微云|天翼云|提取码|下载链接|压缩包)");
    private static final String DEFAULT_PROOF = "已发货，请注意查收";

    private final Handler main = new Handler(Looper.getMainLooper());
    private LinearLayout resultBox;
    private TextView summary;
    private String proofText = DEFAULT_PROOF;
    private JSONArray lastAccounts = new JSONArray();

    private int dp(int v) {
        return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics());
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        ThemeUtil.applySystemBars(this, true);
        buildUi();
        runCheck();
    }

    private void buildUi() {
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(ThemeUtil.bg(this));

        LinearLayout bar = new LinearLayout(this);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setBackgroundColor(Color.parseColor("#1C1C1E"));
        bar.setPadding(dp(8), 0, dp(12), 0);
        TextView back = new TextView(this);
        back.setText("‹ 返回");
        back.setTextColor(Color.parseColor("#3AA5FF"));
        back.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        back.setPadding(dp(8), dp(12), dp(12), dp(12));
        back.setOnClickListener(v -> finish());
        TextView title = new TextView(this);
        title.setText("发货防坑自检");
        title.setTextColor(Color.WHITE);
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        title.setTypeface(null, Typeface.BOLD);
        bar.addView(back);
        bar.addView(title);
        root.addView(bar, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        ScrollView scroll = new ScrollView(this);
        LinearLayout body = new LinearLayout(this);
        body.setOrientation(LinearLayout.VERTICAL);
        body.setPadding(dp(14), dp(12), dp(14), dp(20));

        TextView intro = new TextView(this);
        intro.setText("闲鱼会对「确认发货」提交的内容做敏感词过滤（报错 HIT_SENSITIVE_WORD）。"
                + "软件下载包的链接、网盘名、提取码最容易触发拦截，建议把确认发货凭证设为「固定文字」，"
                + "下载链接只在聊天话术里发给买家。\n\n下面会自动检查当前账号凭证与话术：");
        intro.setTextColor(ThemeUtil.text(this));
        intro.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        intro.setLineSpacing(dp(2), 1f);
        body.addView(intro);

        summary = new TextView(this);
        summary.setText("正在检查…");
        summary.setTextColor(ThemeUtil.muted(this));
        summary.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        summary.setTypeface(null, Typeface.BOLD);
        summary.setPadding(0, dp(12), 0, dp(8));
        body.addView(summary);

        resultBox = new LinearLayout(this);
        resultBox.setOrientation(LinearLayout.VERTICAL);
        body.addView(resultBox);

        scroll.addView(body);
        root.addView(scroll, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f));

        LinearLayout actions = new LinearLayout(this);
        actions.setOrientation(LinearLayout.HORIZONTAL);
        actions.setPadding(dp(12), dp(8), dp(12), dp(10));
        actions.setBackgroundColor(ThemeUtil.card(this));
        TextView edit = new TextView(this);
        edit.setText("改凭证文字");
        edit.setTextColor(ThemeUtil.text(this));
        edit.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        edit.setPadding(dp(12), dp(10), dp(12), dp(10));
        edit.setOnClickListener(v -> editProof());
        TextView apply = new TextView(this);
        apply.setText("一键套用安全凭证");
        apply.setTextColor(Color.WHITE);
        apply.setBackgroundColor(Color.parseColor("#0A6FE0"));
        apply.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        apply.setGravity(Gravity.CENTER);
        apply.setPadding(dp(12), dp(10), dp(12), dp(10));
        apply.setOnClickListener(v -> applySafeProof());
        actions.addView(edit, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        actions.addView(apply, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1.4f));
        root.addView(actions, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
        setContentView(root);
        PressFeedback.install(this);
    }

    private void addItem(String title, String detail, boolean risky) {
        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setBackgroundColor(ThemeUtil.card(this));
        card.setPadding(dp(12), dp(10), dp(12), dp(10));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.bottomMargin = dp(8);
        TextView t = new TextView(this);
        t.setText((risky ? "⚠ " : "✓ ") + title);
        t.setTextColor(Color.parseColor(risky ? "#FF9F0A" : "#248A3D"));
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        t.setTypeface(null, Typeface.BOLD);
        card.addView(t);
        if (detail != null && !detail.isEmpty()) {
            TextView d = new TextView(this);
            d.setText(detail);
            d.setTextColor(ThemeUtil.muted(this));
            d.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
            d.setPadding(0, dp(4), 0, 0);
            card.addView(d);
        }
        resultBox.addView(card, lp);
    }

    private void runCheck() {
        new Thread(() -> {
            List<String[]> items = new ArrayList<>();
            try {
                lastAccounts = ApiClient.fetchAccounts();
                for (int i = 0; i < lastAccounts.length(); i++) {
                    JSONObject a = lastAccounts.optJSONObject(i);
                    if (a == null) continue;
                    String nick = a.optString("nickname", "");
                    if (nick.isEmpty()) nick = a.optString("username", "账号" + a.optString("id", ""));
                    String mode = a.optString("consign_proof_mode", "");
                    String text = a.optString("consign_proof_text", "");
                    if ("delivery".equals(mode)) {
                        items.add(new String[]{"「" + nick + "」确认发货凭证=全文模式（高风险）",
                                "当前会把卡密或发货模板全文提交给平台，含链接时容易被判敏感词拦截。建议改为固定文字。", "1"});
                    } else if ("fixed".equals(mode)) {
                        if (RISKY.matcher(text).find()) {
                            items.add(new String[]{"「" + nick + "」固定凭证文字含链接/敏感词",
                                    "当前内容：" + text, "1"});
                        } else {
                            items.add(new String[]{"「" + nick + "」凭证模式安全（固定文字）",
                                    text.isEmpty() ? "未填写凭证文字" : "凭证：" + text, "0"});
                        }
                    } else if ("none".equals(mode)) {
                        items.add(new String[]{"「" + nick + "」凭证模式安全（不携带）", null, "0"});
                    }
                }
                JSONArray tpls = ApiClient.fetchDeliveryTemplates();
                for (int i = 0; i < tpls.length(); i++) {
                    JSONObject t = tpls.optJSONObject(i);
                    if (t == null || !t.optBoolean("enabled", true)) continue;
                    JSONArray msgs = t.optJSONArray("messages");
                    if (msgs == null) continue;
                    for (int j = 0; j < msgs.length(); j++) {
                        JSONObject m = msgs.optJSONObject(j);
                        if (m == null) continue;
                        String c = m.optString("content", "");
                        if (RISKY.matcher(c).find()) {
                            items.add(new String[]{"发货模板「" + t.optString("name", "") + "」含链接/网盘词",
                                    "聊天发送时可能被平台拦截；如确认发货失败，请先检查凭证模式是否为固定文字。", "1"});
                            break;
                        }
                    }
                }
                SharedPreferences phrases = getSharedPreferences("phrases", MODE_PRIVATE);
                String[] keys = {"download_link", "extract_code", "delivery", "install", "aftersale", "author"};
                for (String key : keys) {
                    String val = phrases.getString(key, "");
                    if (val != null && !val.isEmpty() && !val.contains("example.com")
                            && RISKY.matcher(val).find()) {
                        items.add(new String[]{"常用话术含链接/网盘词", "请在聊天里谨慎发送，避免触发平台风控。", "1"});
                        break;
                    }
                }
                final List<String[]> result = items;
                main.post(() -> render(result, null));
            } catch (Exception e) {
                main.post(() -> render(null, e.getMessage()));
            }
        }, "delivery-check").start();
    }

    private void render(List<String[]> items, String error) {
        resultBox.removeAllViews();
        if (error != null) {
            summary.setText("检查失败：" + error);
            summary.setTextColor(Color.parseColor("#FF453A"));
            return;
        }
        int risky = 0;
        for (String[] it : items) if ("1".equals(it[2])) risky++;
        if (items.isEmpty()) {
            addItem("未发现需要调整的发货配置", "建议仍确认凭证模式为「固定文字」或「不携带」。", false);
        } else {
            for (String[] it : items) addItem(it[0], it[1], "1".equals(it[2]));
        }
        summary.setText(risky == 0 ? "✓ 未发现高风险设置" : "⚠ 发现 " + risky + " 处高风险设置，建议一键修复");
        summary.setTextColor(Color.parseColor(risky == 0 ? "#248A3D" : "#FF9F0A"));
    }

    private void editProof() {
        EditText et = new EditText(this);
        et.setInputType(InputType.TYPE_CLASS_TEXT);
        et.setText(proofText);
        et.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        LinearLayout box = new LinearLayout(this);
        box.setPadding(dp(20), dp(8), dp(20), dp(4));
        box.addView(et, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
        ThemeUtil.dialogBuilder(this)
                .setTitle("固定凭证文字（≤200字，不要放链接）")
                .setView(box)
                .setPositiveButton("保存", (d, w) -> {
                    String v = et.getText().toString().trim();
                    if (v.isEmpty()) {
                        Toast.makeText(this, "凭证文字不能为空", Toast.LENGTH_SHORT).show();
                        return;
                    }
                    proofText = v;
                    runCheck();
                })
                .setNegativeButton("取消", null)
                .show();
    }

    private void applySafeProof() {
        if (RISKY.matcher(proofText).find()) {
            Toast.makeText(this, "凭证文字里不能包含链接或网盘词，请先修改", Toast.LENGTH_LONG).show();
            return;
        }
        ThemeUtil.dialogBuilder(this)
                .setTitle("一键套用安全凭证")
                .setMessage("将所有账号的「确认发货凭证」改为固定文字：\n\n「" + proofText + "」\n\n"
                        + "不影响聊天里的发货话术，也不影响自动发货流程，只是确认发货时不再提交含链接的全文。")
                .setPositiveButton("确定套用", (d, w) -> doApply())
                .setNegativeButton("取消", null)
                .show();
    }

    private void doApply() {
        new Thread(() -> {
            int ok = 0;
            try {
                JSONArray accounts = ApiClient.fetchAccounts();
                for (int i = 0; i < accounts.length(); i++) {
                    JSONObject a = accounts.optJSONObject(i);
                    if (a == null) continue;
                    String cid = a.optString("id", "");
                    if (cid.isEmpty()) continue;
                    if ("fixed".equals(a.optString("consign_proof_mode", ""))
                            && proofText.equals(a.optString("consign_proof_text", ""))) {
                        ok++;
                        continue;
                    }
                    ApiClient.setConsignProof(cid, "fixed", proofText);
                    ok++;
                }
                final int n = ok;
                main.post(() -> {
                    Toast.makeText(this, "已套用到 " + n + " 个账号，正在重新检查", Toast.LENGTH_LONG).show();
                    runCheck();
                });
            } catch (Exception e) {
                main.post(() -> Toast.makeText(this, "套用失败：" + e.getMessage(), Toast.LENGTH_LONG).show());
            }
        }, "apply-proof").start();
    }
}
