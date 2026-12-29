package com.xianyu.autodelivery;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import android.widget.Toast;

/** 按手机品牌引导用户把本 App 加入省电白名单并允许自启动，防止后台被杀。 */
public class BatteryGuide {

    private static String brandTip(Context ctx) {
        String m = (Build.MANUFACTURER + " " + Build.BRAND).toLowerCase();
        if (m.contains("xiaomi") || m.contains("redmi") || m.contains("miui")) {
            return "小米 / 红米：请在弹窗里选「无限制」，并到 设置 → 应用设置 → 授权管理 → 自启动管理 打开本 App，"
                    + "再锁住最近任务卡片，防止一键清理被杀。";
        }
        if (m.contains("huawei") || m.contains("honor")) {
            return "华为 / 荣耀：请到 设置 → 应用 → 应用启动管理 → 关闭「自动管理」并手动打开「自启动、关联启动、后台活动」，"
                    + "并在 电池 → 更多电池设置 里加入休眠白名单。";
        }
        if (m.contains("oppo") || m.contains("oneplus") || m.contains("realme")) {
            return "OPPO / 一加：请到 设置 → 电池 → 更多电池设置 → 允许后台高耗电，"
                    + "并在 设置 → 权限与隐私 → 自启动管理 里打开本 App。";
        }
        if (m.contains("vivo") || m.contains("iqoo")) {
            return "vivo / iQOO：请到 设置 → 电池 → 后台高耗电 打开本 App，"
                    + "并在 i管家 → 应用管理 → 自启动 里允许自启动。";
        }
        if (m.contains("samsung")) {
            return "三星：请到 设置 → 电池和设备维护 → 电池 → 后台使用限制，把本 App 设为「不受限制」，"
                    + "并加入休眠应用白名单。";
        }
        return "请在系统弹出的省电白名单中选择「不优化 / 允许后台运行」，"
                + "并在手机的「自启动管理」「后台锁定」里允许本 App 常驻。";
    }

    public static void show(final Activity act) {
        PowerManager pm = (PowerManager) act.getSystemService(Context.POWER_SERVICE);
        boolean ignored = pm != null && pm.isIgnoringBatteryOptimizations(act.getPackageName());
        String state = ignored ? "当前已在省电白名单中 ✓" : "当前未加入省电白名单，息屏后可能被系统清理";
        ThemeUtil.dialogBuilder(act)
                .setTitle("防杀后台设置")
                .setMessage(state + "\n\n" + brandTip(act)
                        + "\n\n提示：本 App 已开启常驻通知与 CPU 唤醒锁，通常只需设置一次。")
                .setPositiveButton("申请省电白名单", (d, w) -> openBatteryWhitelist(act))
                .setNeutralButton("电池优化列表", (d, w) -> safeStart(act, new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)))
                .setNegativeButton("应用详情 / 自启动", (d, w) -> {
                    Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                    i.setData(Uri.parse("package:" + act.getPackageName()));
                    safeStart(act, i);
                })
                .show();
    }

    private static void openBatteryWhitelist(Activity act) {
        try {
            Intent i = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
            i.setData(Uri.parse("package:" + act.getPackageName()));
            act.startActivity(i);
        } catch (Exception e) {
            Toast.makeText(act, "本机不支持直接申请，请用「电池优化列表」手动设置", Toast.LENGTH_LONG).show();
            safeStart(act, new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS));
        }
    }

    private static void safeStart(Activity act, Intent i) {
        try {
            act.startActivity(i);
        } catch (Exception e) {
            Toast.makeText(act, "无法打开该设置页：" + e.getMessage(), Toast.LENGTH_LONG).show();
        }
    }
}
