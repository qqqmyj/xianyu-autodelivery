package com.xianyu.autodelivery;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.text.InputType;
import android.util.TypedValue;
import android.view.ViewGroup;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.Toast;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;

/** App 打开密码锁：4~6 位数字，本地加盐哈希保存。 */
public class LockManager {
    private static final String PREF = "app";
    private static final String KEY_HASH = "lock_hash";
    public static final int REQ_DEVICE_CREDENTIAL = 7001;
    private static AlertDialog activeUnlockDialog;
    private static Runnable activeUnlockCallback;

    private static String getHash(Context ctx) {
        return ctx.getSharedPreferences(PREF, Context.MODE_PRIVATE).getString(KEY_HASH, "");
    }

    public static boolean isEnabled(Context ctx) {
        return !getHash(ctx).isEmpty();
    }

    private static String hash(String pin) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] d = md.digest(("xianyu-lock:" + pin).getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder();
            for (byte b : d) sb.append(String.format("%02x", b));
            return sb.toString();
        } catch (Exception e) {
            return "";
        }
    }

    public static boolean verify(Context ctx, String pin) {
        String h = getHash(ctx);
        return !h.isEmpty() && h.equals(hash(pin));
    }

    private static void setPin(Context ctx, String pin) {
        ctx.getSharedPreferences(PREF, Context.MODE_PRIVATE).edit().putString(KEY_HASH, hash(pin)).apply();
    }

    private static void clearPin(Context ctx) {
        ctx.getSharedPreferences(PREF, Context.MODE_PRIVATE).edit().remove(KEY_HASH).apply();
    }

    private static int dp(Activity act, int v) {
        return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, act.getResources().getDisplayMetrics());
    }

    private static EditText pinInput(Activity act, String hint) {
        EditText et = new EditText(act);
        et.setInputType(InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_VARIATION_PASSWORD);
        et.setHint(hint);
        et.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
        et.setSingleLine(true);
        return et;
    }

    private static LinearLayout wrap(Activity act, android.view.View... views) {
        LinearLayout box = new LinearLayout(act);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(dp(act, 22), dp(act, 10), dp(act, 22), dp(act, 4));
        for (android.view.View v : views) {
            box.addView(v, new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        }
        return box;
    }

    /** 需要解锁时弹出不可取消的密码框；取消则退出 App。支持用系统指纹/锁屏密码解锁。 */
    public static void showUnlockDialog(final Activity act, final Runnable onUnlocked) {
        final EditText et = pinInput(act, "请输入 4~6 位数字密码");
        AlertDialog d = ThemeUtil.dialogBuilder(act)
                .setTitle("输入密码解锁")
                .setView(wrap(act, et))
                .setPositiveButton("解锁", null)
                .setNeutralButton("指纹/锁屏", null)
                .setNegativeButton("退出", null)
                .create();
        d.setCancelable(false);
        d.setCanceledOnTouchOutside(false);
        d.show();
        activeUnlockDialog = d;
        activeUnlockCallback = onUnlocked;
        d.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> {
            String pin = et.getText().toString().trim();
            if (verify(act, pin)) {
                d.dismiss();
                activeUnlockDialog = null;
                activeUnlockCallback = null;
                if (onUnlocked != null) onUnlocked.run();
            } else {
                et.setError("密码不正确");
                et.setText("");
            }
        });
        d.getButton(AlertDialog.BUTTON_NEUTRAL).setOnClickListener(v -> {
            Intent i = deviceCredentialIntent(act);
            if (i == null) {
                Toast.makeText(act, "请先在手机系统设置里设置锁屏密码或指纹", Toast.LENGTH_LONG).show();
                return;
            }
            try {
                act.startActivityForResult(i, REQ_DEVICE_CREDENTIAL);
            } catch (Exception e) {
                Toast.makeText(act, "无法调起系统验证：" + e.getMessage(), Toast.LENGTH_SHORT).show();
            }
        });
        d.getButton(AlertDialog.BUTTON_NEGATIVE).setOnClickListener(v -> {
            d.dismiss();
            activeUnlockDialog = null;
            activeUnlockCallback = null;
            act.finish();
        });
    }

    private static Intent deviceCredentialIntent(Activity act) {
        try {
            KeyguardManager km = (KeyguardManager) act.getSystemService(Context.KEYGUARD_SERVICE);
            if (km != null && km.isDeviceSecure()) {
                return km.createConfirmDeviceCredentialIntent("解锁闲鱼自动发货", "验证系统锁屏密码或指纹");
            }
        } catch (Exception ignored) {
        }
        return null;
    }

    /** 在 Activity.onActivityResult 中调用；返回 true 表示已处理 */
    public static boolean handleCredentialResult(int requestCode, int resultCode) {
        if (requestCode != REQ_DEVICE_CREDENTIAL) return false;
        if (resultCode == Activity.RESULT_OK && activeUnlockDialog != null) {
            activeUnlockDialog.dismiss();
            activeUnlockDialog = null;
            Runnable cb = activeUnlockCallback;
            activeUnlockCallback = null;
            if (cb != null) cb.run();
        }
        return true;
    }

    /** 先校验当前密码，再执行 next。 */
    public static void verifyThen(final Activity act, final String title, final Runnable next) {
        final EditText et = pinInput(act, "当前密码");
        AlertDialog d = ThemeUtil.dialogBuilder(act)
                .setTitle(title)
                .setView(wrap(act, et))
                .setPositiveButton("确定", null)
                .setNegativeButton("取消", null)
                .create();
        d.show();
        d.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> {
            if (verify(act, et.getText().toString().trim())) {
                d.dismiss();
                if (next != null) next.run();
            } else {
                et.setError("密码不正确");
                et.setText("");
            }
        });
    }

    public static void showNewPinDialog(final Activity act) {
        final EditText p1 = pinInput(act, "新密码（4~6 位数字）");
        final EditText p2 = pinInput(act, "再输入一次");
        AlertDialog d = ThemeUtil.dialogBuilder(act)
                .setTitle("设置安全锁密码")
                .setView(wrap(act, p1, p2))
                .setPositiveButton("保存", null)
                .setNegativeButton("取消", null)
                .create();
        d.show();
        d.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> {
            String a = p1.getText().toString().trim();
            String b = p2.getText().toString().trim();
            if (a.length() < 4 || a.length() > 6) {
                p1.setError("请输入 4~6 位数字");
                return;
            }
            if (!a.equals(b)) {
                p2.setError("两次输入不一致");
                p2.setText("");
                return;
            }
            setPin(act, a);
            d.dismiss();
            Toast.makeText(act, "安全锁已开启，下次打开 App 需要输入密码", Toast.LENGTH_SHORT).show();
        });
    }

    public static void showDisableDialog(final Activity act) {
        verifyThen(act, "关闭安全锁（请输入当前密码）", () -> {
            clearPin(act);
            Toast.makeText(act, "安全锁已关闭", Toast.LENGTH_SHORT).show();
        });
    }

    public static void showManage(final Activity act) {
        if (!isEnabled(act)) {
            showNewPinDialog(act);
            return;
        }
        final SharedPreferences sp = act.getSharedPreferences(PREF, Context.MODE_PRIVATE);
        boolean immediate = sp.getBoolean("lock_immediately", false);
        ThemeUtil.dialogBuilder(act)
                .setTitle("安全锁")
                .setItems(new CharSequence[]{"修改密码",
                        "切到后台立即锁定：" + (immediate ? "已开启" : "已关闭"),
                        "关闭安全锁"}, (dialog, which) -> {
                    if (which == 0) verifyThen(act, "验证当前密码", () -> showNewPinDialog(act));
                    else if (which == 1) {
                        sp.edit().putBoolean("lock_immediately", !immediate).apply();
                        Toast.makeText(act, !immediate ? "已开启：切到后台后再回来需重新解锁" : "已关闭：30 分钟后才需重新解锁",
                                Toast.LENGTH_SHORT).show();
                    } else showDisableDialog(act);
                })
                .setNegativeButton("取消", null)
                .show();
    }
}
