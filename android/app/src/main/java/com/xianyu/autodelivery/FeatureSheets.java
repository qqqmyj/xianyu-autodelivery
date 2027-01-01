package com.xianyu.autodelivery;

import android.app.Activity;
import android.app.Dialog;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.GradientDrawable;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.animation.DecelerateInterpolator;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.widget.CompoundButton;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.Switch;
import android.widget.TextView;
import android.widget.Toast;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * 原生新增功能的底部卡片：自动备份、保活健康与桌面小组件。
 * 统一为圆角底部卡片 + 分组列表 + 状态胶囊，替代系统默认的纯文字列表弹窗，与网页「更多」抽屉风格一致。
 */
public final class FeatureSheets {
    /** 语义色跟随深浅主题：深色用高亮 systemDark 色板，浅色用高对比 systemLight 色板。 */
    private static int success(Activity act) {
        return Color.parseColor(ThemeUtil.isDark(act) ? "#30D158" : "#248A3D");
    }

    private static int warning(Activity act) {
        return Color.parseColor(ThemeUtil.isDark(act) ? "#FF9F0A" : "#C96A00");
    }

    private static int danger(Activity act) {
        return Color.parseColor(ThemeUtil.isDark(act) ? "#FF453A" : "#D70015");
    }

    private static int gray(Activity act) {
        return Color.parseColor(ThemeUtil.isDark(act) ? "#8E8E93" : "#6E6E73");
    }

    private FeatureSheets() {
    }

    private static int dp(Context ctx, float value) {
        return (int) (value * ctx.getResources().getDisplayMetrics().density + 0.5f);
    }

    private static GradientDrawable rounded(int color, float radius, Context ctx) {
        GradientDrawable d = new GradientDrawable();
        d.setShape(GradientDrawable.RECTANGLE);
        d.setColor(color);
        d.setCornerRadius(radius);
        return d;
    }

    /** blend 按比例把前景色混到背景色上，生成柔和的浅色底。 */
    private static int blend(int fg, int bg, double ratio) {
        int r = (int) (Color.red(fg) * ratio + Color.red(bg) * (1 - ratio));
        int g = (int) (Color.green(fg) * ratio + Color.green(bg) * (1 - ratio));
        int b = (int) (Color.blue(fg) * ratio + Color.blue(bg) * (1 - ratio));
        return Color.argb(Color.alpha(bg), r, g, b);
    }

    private static int brand(Activity act) {
        return ThemeUtil.tintFill(act);
    }

    private static TextView label(Context ctx, CharSequence text, float sizeSp, int color, boolean bold) {
        TextView tv = new TextView(ctx);
        tv.setText(text);
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, sizeSp);
        tv.setTextColor(color);
        if (bold) tv.setTypeface(null, Typeface.BOLD);
        tv.setLineSpacing(0f, 1.15f);
        return tv;
    }

    private static DragSheet sheetRoot(Activity act) {
        DragSheet sheet = new DragSheet(act);
        GradientDrawable bg = new GradientDrawable();
        bg.setShape(GradientDrawable.RECTANGLE);
        bg.setColor(ThemeUtil.card(act));
        float r = dp(act, 28);
        bg.setCornerRadii(new float[]{r, r, r, r, 0, 0, 0, 0});
        sheet.setBackground(bg);
        sheet.setPadding(dp(act, 20), dp(act, 8), dp(act, 20), dp(act, 24));
        sheet.setClickable(true);
        return sheet;
    }

    private static void addGrabber(Activity act, LinearLayout sheet) {
        View grabber = new View(act);
        grabber.setBackground(rounded(Color.parseColor("#668E8E93"), dp(act, 3), act));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(dp(act, 36), dp(act, 5));
        lp.gravity = Gravity.CENTER_HORIZONTAL;
        lp.topMargin = dp(act, 4);
        lp.bottomMargin = dp(act, 8);
        sheet.addView(grabber, lp);
    }

    /** header 渲染卡片头部：彩色圆角字标 + 标题 + 一句话说明。 */
    private static void header(Activity act, LinearLayout sheet, String badge, int tint, String title, String subtitle) {
        LinearLayout row = new LinearLayout(act);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout.LayoutParams rowLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        rowLp.bottomMargin = dp(act, 14);
        sheet.addView(row, rowLp);

        TextView icon = label(act, badge, 16, tint, true);
        icon.setGravity(Gravity.CENTER);
        icon.setBackground(rounded(blend(tint, ThemeUtil.card(act), 0.16), dp(act, 12), act));
        LinearLayout.LayoutParams iconLp = new LinearLayout.LayoutParams(dp(act, 40), dp(act, 40));
        iconLp.rightMargin = dp(act, 12);
        row.addView(icon, iconLp);

        LinearLayout texts = new LinearLayout(act);
        texts.setOrientation(LinearLayout.VERTICAL);
        texts.addView(label(act, title, 19, ThemeUtil.text(act), true));
        TextView sub = label(act, subtitle, 12.5f, ThemeUtil.muted(act), false);
        LinearLayout.LayoutParams subLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        subLp.topMargin = dp(act, 2);
        texts.addView(sub, subLp);
        row.addView(texts, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
    }

    private static LinearLayout card(Activity act) {
        LinearLayout card = new LinearLayout(act);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setBackground(rounded(ThemeUtil.subtle(act), dp(act, 18), act));
        card.setPadding(dp(act, 16), dp(act, 4), dp(act, 16), dp(act, 4));
        return card;
    }

    private static void divider(Activity act, LinearLayout card) {
        View line = new View(act);
        line.setBackgroundColor(blend(ThemeUtil.separator(act), ThemeUtil.subtle(act), 0.55));
        card.addView(line, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, Math.max(1, dp(act, 0.7f))));
    }

    /** row 渲染一行设置项：左侧标题与可选说明，右侧留给开关、分段控件或取值。 */
    private static LinearLayout row(Activity act, String title, String sub, View right) {
        LinearLayout row = new LinearLayout(act);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setMinimumHeight(dp(act, 52));
        row.setPadding(0, dp(act, 10), 0, dp(act, 10));

        LinearLayout texts = new LinearLayout(act);
        texts.setOrientation(LinearLayout.VERTICAL);
        texts.addView(label(act, title, 15, ThemeUtil.text(act), false));
        if (!TextUtils.isEmpty(sub)) {
            TextView subView = label(act, sub, 11.5f, ThemeUtil.muted(act), false);
            LinearLayout.LayoutParams subLp = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
            subLp.topMargin = dp(act, 2);
            texts.addView(subView, subLp);
        }
        LinearLayout.LayoutParams textLp = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
        textLp.rightMargin = dp(act, 10);
        row.addView(texts, textLp);
        if (right != null) row.addView(right);
        return row;
    }

    private static TextView pill(Activity act, String text, int color) {
        TextView p = label(act, text, 11.5f, color, true);
        p.setPadding(dp(act, 10), dp(act, 5), dp(act, 10), dp(act, 5));
        p.setBackground(rounded(blend(color, ThemeUtil.subtle(act), 0.16), dp(act, 20), act));
        return p;
    }

    /** toggle 构建与品牌色一致的系统开关；先设状态再挂监听，避免初始化触发回调。 */
    private static Switch toggle(Activity act, boolean checked, CompoundButton.OnCheckedChangeListener listener) {
        Switch sw = new Switch(act);
        sw.setChecked(checked);
        sw.setOnCheckedChangeListener(listener);
        int on = brand(act);
        int off = Color.argb(70, 142, 142, 147);
        int[][] states = new int[][]{{android.R.attr.state_checked}, {-android.R.attr.state_checked}};
        sw.setTrackTintList(new ColorStateList(states, new int[]{on, off}));
        sw.setThumbTintList(new ColorStateList(states, new int[]{Color.WHITE, Color.WHITE}));
        sw.setShowText(false);
        return sw;
    }

    /** segment 构建内联分段控件，选中项用浅色小胶囊突出。 */
    private static LinearLayout segment(Activity act, String[] options, int selected,
                                        java.util.function.IntConsumer onPick) {
        LinearLayout seg = new LinearLayout(act);
        seg.setOrientation(LinearLayout.HORIZONTAL);
        seg.setBackground(rounded(ThemeUtil.isDark(act)
                ? ThemeUtil.card(act) : Color.parseColor("#E5E5EA"), dp(act, 12), act));
        seg.setPadding(dp(act, 3), dp(act, 3), dp(act, 3), dp(act, 3));
        int selectedBg = ThemeUtil.isDark(act) ? Color.parseColor("#48484A") : Color.WHITE;
        for (int i = 0; i < options.length; i++) {
            final int index = i;
            boolean active = i == selected;
            TextView option = label(act, options[i], 12.5f,
                    active ? ThemeUtil.text(act) : ThemeUtil.muted(act), active);
            option.setGravity(Gravity.CENTER);
            option.setSingleLine(true);
            option.setPadding(dp(act, 4), dp(act, 7), dp(act, 4), dp(act, 7));
            if (active) {
                option.setBackground(rounded(selectedBg, dp(act, 9), act));
            }
            option.setOnClickListener(v -> onPick.accept(index));
            seg.addView(option, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        }
        return seg;
    }

    private static TextView primaryButton(Activity act, String text, View.OnClickListener listener) {
        TextView button = label(act, text, 16, Color.WHITE, true);
        button.setGravity(Gravity.CENTER);
        button.setPadding(0, dp(act, 14), 0, dp(act, 14));
        button.setBackground(rounded(brand(act), dp(act, 15), act));
        button.setOnClickListener(listener);
        return button;
    }

    private static void addTop(Activity act, LinearLayout parent, View child, float topDp) {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(act, topDp);
        parent.addView(child, lp);
    }

    /**
     * DragSheet 是支持下拉跟手关闭的底部卡片容器：
     * 向下拖动时 1:1 跟随手指并同步降低遮罩，抬手按位移与速度决定关闭或回弹，和网页底栏「更多」抽屉手感一致。
     */
    private static final class DragSheet extends LinearLayout {
        /** Callback 由 present 注入，用于在拖动与抬手时更新遮罩和播放关闭 / 回弹动画。 */
        interface Callback {
            void onDrag(float offset, float height);
            void onRelease(float offset, float velocityDpPerMs, float height);
        }

        private final float density;
        private final int touchSlop;
        private float startX;
        private float startY;
        private long startTime;
        private boolean dragging;
        private Callback callback;

        DragSheet(Context ctx) {
            super(ctx);
            density = ctx.getResources().getDisplayMetrics().density;
            touchSlop = ViewConfiguration.get(ctx).getScaledTouchSlop();
            setOrientation(VERTICAL);
        }

        void setCallback(Callback callback) {
            this.callback = callback;
        }

        @Override
        public boolean onInterceptTouchEvent(MotionEvent ev) {
            switch (ev.getActionMasked()) {
                case MotionEvent.ACTION_DOWN:
                    startX = ev.getX();
                    startY = ev.getY();
                    startTime = ev.getEventTime();
                    dragging = false;
                    return false;
                case MotionEvent.ACTION_MOVE: {
                    float dx = ev.getX() - startX;
                    float dy = ev.getY() - startY;
                    // 只有明显向下且以纵向为主的手势才接管，避免和按钮点击、横向操作冲突。
                    if (!dragging && dy > touchSlop && Math.abs(dy) > Math.abs(dx)) {
                        dragging = true;
                        startY = ev.getY();
                        startTime = ev.getEventTime();
                        if (getParent() != null) getParent().requestDisallowInterceptTouchEvent(true);
                        return true;
                    }
                    return false;
                }
                default:
                    return false;
            }
        }

        @Override
        public boolean onTouchEvent(MotionEvent ev) {
            switch (ev.getActionMasked()) {
                case MotionEvent.ACTION_DOWN:
                    startX = ev.getX();
                    startY = ev.getY();
                    startTime = ev.getEventTime();
                    dragging = false;
                    return true;
                case MotionEvent.ACTION_MOVE: {
                    float dy = ev.getY() - startY;
                    if (dy < 0) dy = 0;
                    setTranslationY(dy);
                    if (callback != null) callback.onDrag(dy, getHeight());
                    return true;
                }
                case MotionEvent.ACTION_UP:
                case MotionEvent.ACTION_CANCEL: {
                    float offset = Math.max(0f, ev.getY() - startY);
                    long elapsed = Math.max(1L, ev.getEventTime() - startTime);
                    float velocity = (offset / density) / elapsed;
                    dragging = false;
                    if (callback != null) callback.onRelease(offset, velocity, getHeight());
                    return true;
                }
                default:
                    return super.onTouchEvent(ev);
            }
        }
    }

    /** present 把卡片放到屏幕底部，支持点击卡片外、返回键与下拉跟手关闭。 */
    private static void present(final Activity act, final Dialog dialog, final DragSheet sheet) {
        final FrameLayout root = new FrameLayout(act);
        root.setBackgroundColor(Color.TRANSPARENT);
        root.setOnClickListener(v -> dialog.dismiss());
        FrameLayout.LayoutParams sheetLp = new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM);
        root.addView(sheet, sheetLp);
        dialog.setContentView(root);
        dialog.show();
        final Window window = dialog.getWindow();
        if (window != null) {
            window.setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
            window.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
            window.addFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND);
            window.setWindowAnimations(R.style.SheetDialogAnim);
            WindowManager.LayoutParams attrs = window.getAttributes();
            attrs.width = WindowManager.LayoutParams.MATCH_PARENT;
            attrs.height = WindowManager.LayoutParams.MATCH_PARENT;
            attrs.dimAmount = 0.5f;
            attrs.gravity = Gravity.BOTTOM;
            window.setAttributes(attrs);
        }
        final float threshold = dp(act, 92);
        sheet.setCallback(new DragSheet.Callback() {
            @Override
            public void onDrag(float offset, float height) {
                // 遮罩随下拉进度淡出，拖到卡片差不多离场时背景基本透出原页面。
                float progress = Math.min(1f, offset / Math.max(1f, height));
                setDim(window, 0.5f * (1f - progress * 0.85f));
            }

            @Override
            public void onRelease(float offset, float velocityDpPerMs, float height) {
                boolean dismiss = offset > threshold || velocityDpPerMs > 0.55f;
                if (dismiss) {
                    sheet.animate().translationY(Math.max(height, offset + dp(act, 120)))
                            .setDuration(200)
                            .setInterpolator(new DecelerateInterpolator())
                            .withEndAction(dialog::dismiss)
                            .start();
                    return;
                }
                // 未达到阈值：平滑回弹到屏幕底部原位，遮罩恢复。
                sheet.animate().translationY(0f)
                        .setDuration(240)
                        .setInterpolator(new DecelerateInterpolator())
                        .start();
                setDim(window, 0.5f);
            }
        });
    }

    /** setDim 更新弹窗背后遮罩的不透明度；窗口尚未创建时忽略。 */
    private static void setDim(Window window, float dim) {
        if (window == null) return;
        WindowManager.LayoutParams lp = window.getAttributes();
        lp.dimAmount = Math.max(0f, dim);
        window.setAttributes(lp);
    }

    private static String formatTime(long at) {
        return new SimpleDateFormat("MM-dd HH:mm", Locale.CHINA).format(new Date(at));
    }

    /** showAutoBackup 自动备份卡片：总开关、周期、充电 / WiFi 条件与立即备份。 */
    public static void showAutoBackup(final Activity act) {
        final boolean enabled = AutoBackup.isEnabled(act);
        final int days = AutoBackup.intervalDays(act);
        final boolean onlyCharging = AutoBackup.onlyCharging(act);
        final boolean onlyWifi = AutoBackup.onlyWifi(act);
        final long lastAt = AutoBackup.lastBackupAt(act);
        final String err = AutoBackup.lastError(act);

        final Dialog dialog = new Dialog(act, R.style.SheetDialog);
        DragSheet sheet = sheetRoot(act);
        addGrabber(act, sheet);
        header(act, sheet, "备", brand(act), "自动备份", "账号 / 库存 / 规则，可随时关闭");

        // 状态卡：上次备份时间 + 开启胶囊 + 失败原因。
        LinearLayout status = new LinearLayout(act);
        status.setOrientation(LinearLayout.HORIZONTAL);
        status.setGravity(Gravity.CENTER_VERTICAL);
        status.setBackground(rounded(ThemeUtil.subtle(act), dp(act, 18), act));
        status.setPadding(dp(act, 16), dp(act, 14), dp(act, 16), dp(act, 14));
        LinearLayout statusTexts = new LinearLayout(act);
        statusTexts.setOrientation(LinearLayout.VERTICAL);
        statusTexts.addView(label(act, "上次备份", 12, ThemeUtil.muted(act), false));
        TextView lastView = label(act, lastAt > 0 ? formatTime(lastAt) : "尚未自动备份", 16, ThemeUtil.text(act), true);
        LinearLayout.LayoutParams lastLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lastLp.topMargin = dp(act, 3);
        statusTexts.addView(lastView, lastLp);
        if (err != null && !err.isEmpty()) {
            TextView errView = label(act, "上次失败：" + err, 11.5f, danger(act), false);
            LinearLayout.LayoutParams errLp = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
            errLp.topMargin = dp(act, 4);
            statusTexts.addView(errView, errLp);
        }
        status.addView(statusTexts, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        status.addView(pill(act, enabled ? "已开启" : "已关闭", enabled ? success(act) : gray(act)));
        addTop(act, sheet, status, 0);

        // 设置卡：总开关 / 周期 / 仅充电 / 仅 WiFi。
        LinearLayout settings = card(act);
        settings.addView(row(act, "自动备份", "开启后按周期在后台自动打包", toggle(act, enabled, (button, checked) -> {
            AutoBackup.setEnabled(act, checked);
            dialog.dismiss();
            showAutoBackup(act);
        })));
        divider(act, settings);

        final int[] periodValues = {7, 14, 30};
        int periodIndex = days == 7 ? 0 : days == 14 ? 1 : 2;
        LinearLayout periodSeg = segment(act, new String[]{"7 天", "14 天", "30 天"}, periodIndex, index -> {
            AutoBackup.setIntervalDays(act, periodValues[index]);
            dialog.dismiss();
            showAutoBackup(act);
        });
        LinearLayout periodRow = row(act, "备份周期", "每隔 " + days + " 天自动备份一次", periodSeg);
        ViewGroup.LayoutParams periodSegLp = periodSeg.getLayoutParams();
        if (periodSegLp instanceof LinearLayout.LayoutParams) {
            ((LinearLayout.LayoutParams) periodSegLp).width = dp(act, 146);
        }
        settings.addView(periodRow);
        divider(act, settings);

        settings.addView(row(act, "仅充电时备份", "未插电时不执行自动备份", toggle(act, onlyCharging, (button, checked) -> {
            AutoBackup.setOnlyCharging(act, checked);
            dialog.dismiss();
            showAutoBackup(act);
        })));
        divider(act, settings);
        settings.addView(row(act, "仅 WiFi 时备份", "使用移动网络时不备份", toggle(act, onlyWifi, (button, checked) -> {
            AutoBackup.setOnlyWifi(act, checked);
            dialog.dismiss();
            showAutoBackup(act);
        })));
        addTop(act, sheet, settings, 12);

        TextView backupNow = primaryButton(act, "立即备份一次", v -> {
            dialog.dismiss();
            Toast.makeText(act, "正在备份…", Toast.LENGTH_SHORT).show();
            final Context app = act.getApplicationContext();
            new Thread(() -> {
                try {
                    String name = ConfigBackup.backup(app, act.getFilesDir());
                    act.runOnUiThread(() -> {
                        if (!act.isFinishing()) Toast.makeText(act, "备份完成：" + name, Toast.LENGTH_LONG).show();
                    });
                } catch (Exception e) {
                    act.runOnUiThread(() -> {
                        if (!act.isFinishing()) Toast.makeText(act, "备份失败：" + e.getMessage(), Toast.LENGTH_LONG).show();
                    });
                }
            }, "auto-backup-manual").start();
        });
        addTop(act, sheet, backupNow, 14);

        present(act, dialog, sheet);
    }

    /** showKeepAliveHealth 保活健康卡片：7 天三项计数磁贴 + 最近时间记录 + 清零。 */
    public static void showKeepAliveHealth(final Activity act) {
        final int[] counts = KeepAliveStats.counts(act);
        final long[] times = KeepAliveStats.lastTimes(act);
        final boolean healthy = counts[0] < 5;

        final Dialog dialog = new Dialog(act, R.style.SheetDialog);
        DragSheet sheet = sheetRoot(act);
        addGrabber(act, sheet);
        header(act, sheet, "健", success(act), "保活健康", "最近 7 天服务运行与自动拉起记录");

        // 状态横幅：运行良好 / 建议优化。
        int tone = healthy ? success(act) : warning(act);
        LinearLayout banner = new LinearLayout(act);
        banner.setOrientation(LinearLayout.VERTICAL);
        banner.setBackground(rounded(blend(tone, ThemeUtil.card(act), 0.14), dp(act, 18), act));
        banner.setPadding(dp(act, 16), dp(act, 13), dp(act, 16), dp(act, 13));
        banner.addView(label(act, healthy ? "保活状态正常" : "建议优化保活设置", 14, tone, true));
        TextView desc = label(act, healthy
                ? "每 15 分钟巡检一次，检测到服务停止会自动尝试拉起。"
                : "服务近期被系统清理较频繁，建议到「防杀后台设置」配置省电白名单与自启动。", 12, ThemeUtil.muted(act), false);
        LinearLayout.LayoutParams descLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        descLp.topMargin = dp(act, 3);
        banner.addView(desc, descLp);
        addTop(act, sheet, banner, 0);

        // 三个统计磁贴。
        LinearLayout stats = new LinearLayout(act);
        stats.setOrientation(LinearLayout.HORIZONTAL);
        String[] labels = {"检测到停止", "自动拉起", "开机自启"};
        int[] colors = {counts[0] > 0 ? warning(act) : ThemeUtil.text(act), success(act), brand(act)};
        for (int i = 0; i < 3; i++) {
            LinearLayout tile = new LinearLayout(act);
            tile.setOrientation(LinearLayout.VERTICAL);
            tile.setGravity(Gravity.CENTER_HORIZONTAL);
            tile.setBackground(rounded(ThemeUtil.subtle(act), dp(act, 16), act));
            tile.setPadding(dp(act, 6), dp(act, 13), dp(act, 6), dp(act, 12));
            TextView number = label(act, String.valueOf(counts[i]), 23, colors[i], true);
            tile.addView(number);
            TextView caption = label(act, labels[i], 11, ThemeUtil.muted(act), false);
            LinearLayout.LayoutParams capLp = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
            capLp.topMargin = dp(act, 4);
            tile.addView(caption, capLp);
            LinearLayout.LayoutParams tileLp = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
            if (i > 0) tileLp.leftMargin = dp(act, 8);
            stats.addView(tile, tileLp);
        }
        addTop(act, sheet, stats, 12);

        // 最近时间记录。
        LinearLayout details = card(act);
        details.addView(row(act, "最近检测到停止", null, label(act,
                times[0] > 0 ? formatTime(times[0]) : "无", 12.5f, ThemeUtil.muted(act), false)));
        divider(act, details);
        details.addView(row(act, "最近拉起时间", null, label(act,
                times[1] > 0 ? formatTime(times[1]) : "无", 12.5f, ThemeUtil.muted(act), false)));
        divider(act, details);
        details.addView(row(act, "最近重启时间", null, label(act,
                times[2] > 0 ? formatTime(times[2]) : "无", 12.5f, ThemeUtil.muted(act), false)));
        addTop(act, sheet, details, 12);

        TextView reset = label(act, "清零统计", 14, danger(act), true);
        reset.setGravity(Gravity.CENTER);
        reset.setPadding(0, dp(act, 13), 0, dp(act, 13));
        reset.setBackground(rounded(ThemeUtil.subtle(act), dp(act, 15), act));
        reset.setOnClickListener(v -> {
            KeepAliveStats.reset(act);
            dialog.dismiss();
            showKeepAliveHealth(act);
        });
        addTop(act, sheet, reset, 12);

        present(act, dialog, sheet);
    }

    /** showWidgetSettings 桌面小组件卡片：显示项开关与点击打开目标。 */
    public static void showWidgetSettings(final Activity act) {
        final SharedPreferences wp = act.getSharedPreferences("widget_prefs", Context.MODE_PRIVATE);
        final boolean showCount = wp.getBoolean("show_count", true);
        final boolean showAmount = wp.getBoolean("show_amount", true);
        final boolean showIssues = wp.getBoolean("show_issues", true);
        final String target = wp.getString("click_target", "main");
        final int targetIndex = "dashboard".equals(target) ? 1 : "orders".equals(target) ? 2 : 0;

        final Dialog dialog = new Dialog(act, R.style.SheetDialog);
        DragSheet sheet = sheetRoot(act);
        addGrabber(act, sheet);
        header(act, sheet, "件", warning(act), "桌面小组件", "显示内容与点击后打开的页面");

        LinearLayout display = card(act);
        display.addView(row(act, "显示今日单量", "在小组件上展示今天的发货单数", toggle(act, showCount, (button, checked) -> {
            wp.edit().putBoolean("show_count", checked).apply();
            XianyuWidget.refresh(act);
            dialog.dismiss();
            showWidgetSettings(act);
        })));
        divider(act, display);
        display.addView(row(act, "显示今日金额", "展示今天发货订单的总金额", toggle(act, showAmount, (button, checked) -> {
            wp.edit().putBoolean("show_amount", checked).apply();
            XianyuWidget.refresh(act);
            dialog.dismiss();
            showWidgetSettings(act);
        })));
        divider(act, display);
        display.addView(row(act, "显示异常数量", "有待处理异常时在小组件上提醒", toggle(act, showIssues, (button, checked) -> {
            wp.edit().putBoolean("show_issues", checked).apply();
            XianyuWidget.refresh(act);
            dialog.dismiss();
            showWidgetSettings(act);
        })));
        addTop(act, sheet, display, 0);

        LinearLayout clickCard = new LinearLayout(act);
        clickCard.setOrientation(LinearLayout.VERTICAL);
        clickCard.setBackground(rounded(ThemeUtil.subtle(act), dp(act, 18), act));
        clickCard.setPadding(dp(act, 16), dp(act, 14), dp(act, 16), dp(act, 14));
        clickCard.addView(label(act, "点击小组件打开", 13, ThemeUtil.text(act), false));
        TextView targetHint = label(act, "当前：" + new String[]{"主界面", "今日看板", "发货明细"}[targetIndex],
                11.5f, ThemeUtil.muted(act), false);
        LinearLayout.LayoutParams hintLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        hintLp.topMargin = dp(act, 2);
        clickCard.addView(targetHint, hintLp);
        final String[] targets = {"main", "dashboard", "orders"};
        LinearLayout targetSeg = segment(act, new String[]{"主界面", "今日看板", "发货明细"}, targetIndex, index -> {
            wp.edit().putString("click_target", targets[index]).apply();
            XianyuWidget.refresh(act);
            dialog.dismiss();
            showWidgetSettings(act);
        });
        LinearLayout.LayoutParams segLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        segLp.topMargin = dp(act, 10);
        clickCard.addView(targetSeg, segLp);
        addTop(act, sheet, clickCard, 12);

        TextView note = label(act, "修改后桌面小组件会立即刷新", 11.5f, ThemeUtil.muted(act), false);
        note.setGravity(Gravity.CENTER);
        addTop(act, sheet, note, 12);

        present(act, dialog, sheet);
    }

    /** secondaryButton 构建次要操作按钮：浅灰圆角底，用于「稍后再说」等并列操作。 */
    private static TextView secondaryButton(Activity act, String text, View.OnClickListener listener) {
        TextView button = label(act, text, 15, ThemeUtil.text(act), true);
        button.setGravity(Gravity.CENTER);
        button.setPadding(0, dp(act, 13), 0, dp(act, 13));
        button.setBackground(rounded(ThemeUtil.subtle(act), dp(act, 15), act));
        button.setOnClickListener(listener);
        return button;
    }

    /** formatReleaseNotes 把 Release 正文的 Markdown 转成卡片可读的列表文案：去掉 # 标题符号、列表转圆点。 */
    private static String formatReleaseNotes(String raw) {
        if (raw == null) return "";
        StringBuilder sb = new StringBuilder();
        for (String line : raw.replace("\r", "").split("\n")) {
            String t = line.trim();
            while (t.startsWith("#")) t = t.substring(1).trim();
            if (t.startsWith("- ") || t.startsWith("* ")) t = "• " + t.substring(2);
            if (t.isEmpty()) continue;
            if (sb.length() > 0) sb.append("\n");
            sb.append(t);
        }
        String text = sb.toString();
        if (text.length() > 520) text = text.substring(0, 520) + "\n…";
        return text;
    }

    /** 通知条统一 tag：检查中与结果提示共用同一个，互相替换而不叠层。 */
    private static final String TAG_TOP_BANNER = "xy_top_banner";

    /**
     * topBanner 构建从页面底部滑入的横条通知：
     * 左右留 12dp、16dp 圆角、跟随主题的磨砂底，浮在底部导航栏上方，不遮挡页面主体。
     * 返回的容器已加入 content 并启动滑入动画；调用方往里塞图标与文案后再调 {@link #dismissTopBanner}。
     */
    private static LinearLayout topBanner(final Activity act) {
        View cv = act.findViewById(android.R.id.content);
        if (!(cv instanceof ViewGroup)) return null;
        final ViewGroup content = (ViewGroup) cv;
        View old = content.findViewWithTag(TAG_TOP_BANNER);
        if (old != null) content.removeView(old);

        final LinearLayout bar = new LinearLayout(act);
        bar.setTag(TAG_TOP_BANNER);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setPadding(dp(act, 14), dp(act, 12), dp(act, 16), dp(act, 12));
        GradientDrawable bg = new GradientDrawable();
        bg.setShape(GradientDrawable.RECTANGLE);
        bg.setCornerRadius(dp(act, 16));
        boolean dark = ThemeUtil.isDark(act);
        // 方案 B：分组灰底（不透明）+ 灰色描边，贴合 iOS 分组列表的填充色
        bg.setColor(Color.parseColor(dark ? "#2C2C2E" : "#F2F2F7"));
        bg.setStroke(dp(act, 1), Color.parseColor(dark ? "#48484A" : "#D1D1D6"));
        bar.setBackground(bg);
        bar.setElevation(dp(act, 8));
        bar.setClickable(false);
        bar.setFocusable(false);

        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT);
        lp.gravity = Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL;
        // 主页面网页底栏约 60dp，横条浮在底栏上方；其余页面留 24dp 贴底
        lp.bottomMargin = dp(act, act instanceof MainActivity ? 78 : 24);
        lp.leftMargin = dp(act, 12);
        lp.rightMargin = dp(act, 12);
        content.addView(bar, lp);

        // 从下方滑入
        bar.setAlpha(0f);
        bar.setTranslationY(dp(act, 24));
        bar.animate().alpha(1f).translationY(0f).setDuration(240).start();
        return bar;
    }

    /** dismissTopBanner 延迟下滑淡出并移除通知条。 */
    private static void dismissTopBanner(final Activity act, final View bar, long delayMs) {
        bar.postDelayed(() -> {
            bar.animate()
                    .alpha(0f)
                    .translationY(dp(act, 18))
                    .setDuration(200)
                    .withEndAction(() -> {
                        ViewGroup parent = (ViewGroup) bar.getParent();
                        if (parent != null) parent.removeView(bar);
                    })
                    .start();
        }, delayMs);
    }

    /** spinnerBanner 构建带转圈的底部通知条（正在检查更新 / 正在刷新等处理中状态）。 */
    private static LinearLayout spinnerBanner(final Activity act, String text) {
        final LinearLayout bar = topBanner(act);
        if (bar == null) return null;
        ProgressBar pb = new ProgressBar(act, null, android.R.attr.progressBarStyleSmall);
        pb.setIndeterminate(true);
        pb.setIndeterminateTintList(ColorStateList.valueOf(ThemeUtil.muted(act)));
        LinearLayout.LayoutParams plp = new LinearLayout.LayoutParams(dp(act, 18), dp(act, 18));
        plp.rightMargin = dp(act, 10);
        bar.addView(pb, plp);
        bar.addView(label(act, text, 14, ThemeUtil.text(act), false),
                new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        return bar;
    }

    /** resultBanner 构建带实心圆标的结果通知条：成功为实心绿圆白勾，否则橙色圆白感叹。 */
    private static LinearLayout resultBanner(final Activity act, String text, boolean ok) {
        final LinearLayout bar = topBanner(act);
        if (bar == null) return null;
        TextView badge = label(act, ok ? "✓" : "!", 12, Color.WHITE, true);
        badge.setGravity(Gravity.CENTER);
        badge.setBackground(rounded(ok ? success(act) : warning(act), dp(act, 11), act));
        LinearLayout.LayoutParams blp = new LinearLayout.LayoutParams(dp(act, 22), dp(act, 22));
        blp.rightMargin = dp(act, 10);
        bar.addView(badge, blp);
        bar.addView(label(act, text, 14, ThemeUtil.text(act), true),
                new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        return bar;
    }

    /** showCheckingBanner 点击「检测更新」后的底部提示条：进度圈 + 文案，结果返回后被替换。 */
    public static void showCheckingBanner(final Activity act) {
        if (act == null || act.isFinishing()) return;
        final LinearLayout bar = spinnerBanner(act, "正在检查更新…");
        if (bar == null) return;
        // 兜底：若结果长时间没回来（如页面被销毁），不残留这条提示
        dismissTopBanner(act, bar, 6000);
    }

    /**
     * showLatestHud 检查更新结果为「已是最新版本」时的轻量提示：
     * 底部滑入通知横条（勾选圆标 + 文案 + 右侧版本号），不弹卡片、不阻挡页面操作。
     */
    public static void showLatestHud(final Activity act, final String current) {
        if (act == null || act.isFinishing()) return;
        final LinearLayout bar = resultBanner(act, "已是最新版本", true);
        if (bar == null) return;

        TextView ver = label(act, current, 12.5f, ThemeUtil.muted(act), false);
        bar.addView(ver);

        dismissTopBanner(act, bar, 2000);
    }

    /** showRefreshingBanner 点击「刷新」后的底部提示条：转圈 + 「正在刷新…」，页面加载结束后由结果条替换。 */
    public static void showRefreshingBanner(final Activity act) {
        if (act == null || act.isFinishing()) return;
        final LinearLayout bar = spinnerBanner(act, "正在刷新…");
        if (bar == null) return;
        // 兜底：页面长时间未回调时自动收起
        dismissTopBanner(act, bar, 8000);
    }

    /** showRefreshedBanner 页面刷新完成：实心绿勾 + 「已刷新」。 */
    public static void showRefreshedBanner(final Activity act) {
        if (act == null || act.isFinishing()) return;
        final LinearLayout bar = resultBanner(act, "已刷新", true);
        if (bar == null) return;
        dismissTopBanner(act, bar, 2000);
    }

    /** showRefreshFailedBanner 页面刷新失败/服务不可用：橙色感叹圆标 + 文案。 */
    public static void showRefreshFailedBanner(final Activity act) {
        if (act == null || act.isFinishing()) return;
        final LinearLayout bar = resultBanner(act, "刷新失败，等待服务恢复…", false);
        if (bar == null) return;
        dismissTopBanner(act, bar, 2600);
    }

    /** showNoticeBanner 普通轻量提示（如「配置维护中…」）：橙色感叹圆标 + 文案。 */
    public static void showNoticeBanner(final Activity act, String text) {
        if (act == null || act.isFinishing()) return;
        final LinearLayout bar = resultBanner(act, text, false);
        if (bar == null) return;
        dismissTopBanner(act, bar, 2000);
    }

    /** showUpdate 检测更新结果卡片：发现新版本时展示版本对比、更新说明与下载入口；已是最新时给出确认。 */
    public static void showUpdate(final Activity act, final String current, final String version,
                                  String notes, final String apkUrl, final String htmlUrl) {
        final boolean hasNew = version != null && !version.trim().isEmpty();
        final Dialog dialog = new Dialog(act, R.style.SheetDialog);
        DragSheet sheet = sheetRoot(act);
        addGrabber(act, sheet);
        if (hasNew) {
            header(act, sheet, "新", brand(act), "发现新版本 " + version, "当前版本 " + current + "，建议立即更新");

            LinearLayout versions = card(act);
            versions.addView(row(act, "当前版本", current, pill(act, "使用中", gray(act))));
            divider(act, versions);
            versions.addView(row(act, "最新版本", version, pill(act, "可更新", success(act))));
            addTop(act, sheet, versions, 0);

            String clean = formatReleaseNotes(notes);
            if (!clean.isEmpty()) {
                LinearLayout notesCard = new LinearLayout(act);
                notesCard.setOrientation(LinearLayout.VERTICAL);
                notesCard.setBackground(rounded(ThemeUtil.subtle(act), dp(act, 18), act));
                notesCard.setPadding(dp(act, 16), dp(act, 14), dp(act, 16), dp(act, 14));
                notesCard.addView(label(act, "更新说明", 12, ThemeUtil.muted(act), true));
                TextView body = label(act, clean, 13.5f, ThemeUtil.text(act), false);
                body.setLineSpacing(dp(act, 3), 1.1f);
                body.setMaxLines(16);
                body.setEllipsize(TextUtils.TruncateAt.END);
                LinearLayout.LayoutParams bodyLp = new LinearLayout.LayoutParams(
                        LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
                bodyLp.topMargin = dp(act, 6);
                notesCard.addView(body, bodyLp);
                addTop(act, sheet, notesCard, 10);
            }

            if (apkUrl != null && !apkUrl.isEmpty()) {
                addTop(act, sheet, primaryButton(act, "下载并安装", v -> {
                    dialog.dismiss();
                    UpdateChecker.download(act, apkUrl, version);
                }), 16);
                LinearLayout row = new LinearLayout(act);
                row.setOrientation(LinearLayout.HORIZONTAL);
                TextView later = secondaryButton(act, "稍后再说", v -> dialog.dismiss());
                LinearLayout.LayoutParams leftLp = new LinearLayout.LayoutParams(0,
                        LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
                leftLp.rightMargin = dp(act, 8);
                row.addView(later, leftLp);
                TextView page = secondaryButton(act, "发布页", v -> {
                    dialog.dismiss();
                    UpdateChecker.openUrl(act, htmlUrl);
                });
                row.addView(page, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
                addTop(act, sheet, row, 10);
            } else {
                addTop(act, sheet, primaryButton(act, "打开发布页", v -> {
                    dialog.dismiss();
                    UpdateChecker.openUrl(act, htmlUrl);
                }), 16);
                addTop(act, sheet, secondaryButton(act, "稍后再说", v -> dialog.dismiss()), 10);
            }
        } else {
            header(act, sheet, "✓", success(act), "已是最新版本", "当前版本 " + current + "，无需更新");
            addTop(act, sheet, primaryButton(act, "知道了", v -> dialog.dismiss()), 14);
        }
        present(act, dialog, sheet);
    }
}
