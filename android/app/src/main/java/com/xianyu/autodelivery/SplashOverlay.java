package com.xianyu.autodelivery;

import android.animation.Animator;
import android.animation.AnimatorListenerAdapter;
import android.animation.ObjectAnimator;
import android.app.Activity;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapShader;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Shader;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

/** 开屏品牌层：展示小鬼 logo 与「爱哭小鬼出品」，支持三种风格，服务就绪或点击后立即淡出。 */
public class SplashOverlay {
    private static final long DEFAULT_MIN_SHOW_MS = 1100L;
    private static final long FALLBACK_MAX_SHOW_MS = 3200L;
    private static final long FADE_MS = 280L;
    private static final String PREF_KEY = "splash_style";
    private static final String DURATION_KEY = "splash_duration_ms";
    private static final long[] DURATION_OPTIONS = {0L, 2000L, 3000L, 5000L};

    /** 构建期默认风格：打包不同风格 APK 时只需调整此常量；用户手动选择优先。 */
    private static final Style BUILD_DEFAULT_STYLE = Style.CLASSIC;

    /** 开屏风格枚举。 */
    public enum Style {
        CLASSIC("极简黑", "纯黑背景 · 居中出品标识"),
        NEON("霓虹光效", "紫青双色 · 赛博光晕"),
        WARM("暖阳简约", "奶油浅底 · 暖橙点缀");

        public final String name;
        public final String desc;

        Style(String name, String desc) {
            this.name = name;
            this.desc = desc;
        }
    }

    /** 配色板：一种开屏风格对应一组完整颜色。 */
    private static final class Palette {
        final int bgTop;
        final int bgBottom;
        final int glowColor;
        final int haloColor;
        final int haloAlpha;
        final int badgeStroke;
        final int titleColor;
        final int brandColor;
        final int brandColor2;
        final int brandStroke;
        final int brandText;
        final int sloganColor;
        final int hintColor;
        final int skipColor;
        final int tearColor;
        final boolean lightStatus;

        Palette(int bgTop, int bgBottom, int glowColor, int haloColor, int haloAlpha,
                int badgeStroke, int titleColor, int brandColor, int brandColor2,
                int brandStroke, int brandText, int sloganColor, int hintColor,
                int skipColor, int tearColor, boolean lightStatus) {
            this.bgTop = bgTop;
            this.bgBottom = bgBottom;
            this.glowColor = glowColor;
            this.haloColor = haloColor;
            this.haloAlpha = haloAlpha;
            this.badgeStroke = badgeStroke;
            this.titleColor = titleColor;
            this.brandColor = brandColor;
            this.brandColor2 = brandColor2;
            this.brandStroke = brandStroke;
            this.brandText = brandText;
            this.sloganColor = sloganColor;
            this.hintColor = hintColor;
            this.skipColor = skipColor;
            this.tearColor = tearColor;
            this.lightStatus = lightStatus;
        }
    }

    private final Activity activity;
    private final FrameLayout host;
    private final View overlay;
    private final Palette palette;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final long startedAt = System.currentTimeMillis();
    private final long minShowMs;
    private final long maxShowMs;
    private boolean homeReady = false;
    private boolean dismissed = false;

    /** currentStyle 读取用户选择的开屏风格，未选择时使用构建默认风格。 */
    public static Style currentStyle(Context ctx) {
        String saved = ctx.getSharedPreferences("app", Context.MODE_PRIVATE).getString(PREF_KEY, "");
        if ("neon".equals(saved)) return Style.NEON;
        if ("warm".equals(saved)) return Style.WARM;
        if ("classic".equals(saved)) return Style.CLASSIC;
        return BUILD_DEFAULT_STYLE;
    }

    /** saveStyle 保存用户选择的开屏风格。 */
    public static void saveStyle(Context ctx, Style style) {
        String value = style == Style.NEON ? "neon" : style == Style.WARM ? "warm" : "classic";
        ctx.getSharedPreferences("app", Context.MODE_PRIVATE).edit().putString(PREF_KEY, value).apply();
    }

    /** durationOptions 返回可选的开屏持续时间（毫秒，0 表示跟随启动）。 */
    public static long[] durationOptions() {
        return DURATION_OPTIONS.clone();
    }

    /** currentDurationMs 读取用户设定的开屏最短展示时长，默认 2 秒让 logo 完整可见。 */
    public static long currentDurationMs(Context ctx) {
        return ctx.getSharedPreferences("app", Context.MODE_PRIVATE).getLong(DURATION_KEY, 2000L);
    }

    /** saveDurationMs 保存用户设定的开屏持续时间。 */
    public static void saveDurationMs(Context ctx, long durationMs) {
        ctx.getSharedPreferences("app", Context.MODE_PRIVATE).edit().putLong(DURATION_KEY, durationMs).apply();
    }

    /** durationSummary 返回菜单上展示的当前时长文案。 */
    public static String durationSummary(Context ctx) {
        long ms = currentDurationMs(ctx);
        return ms <= 0 ? "跟随启动" : String.format(java.util.Locale.CHINA, "%.0f 秒", ms / 1000.0);
    }

    /** attach 创建并挂接开屏层到最上层容器。 */
    public static SplashOverlay attach(Activity activity, FrameLayout host) {
        SplashOverlay splash = new SplashOverlay(activity, host);
        splash.show();
        return splash;
    }

    private SplashOverlay(Activity activity, FrameLayout host) {
        this.activity = activity;
        this.host = host;
        this.palette = paletteFor(currentStyle(activity));
        this.minShowMs = Math.max(DEFAULT_MIN_SHOW_MS, currentDurationMs(activity));
        this.maxShowMs = Math.max(FALLBACK_MAX_SHOW_MS, minShowMs + 800L);
        this.overlay = buildView();
    }

    /** paletteFor 返回指定风格的配色板。 */
    private static Palette paletteFor(Style style) {
        if (style == Style.NEON) {
            return new Palette(
                    Color.parseColor("#0A0618"), Color.parseColor("#1B1236"),
                    Color.parseColor("#3B1D7A"), Color.parseColor("#7C3AED"), 95,
                    Color.parseColor("#22D3EE"), Color.WHITE,
                    Color.parseColor("#7C3AED"), Color.parseColor("#06B6D4"),
                    Color.parseColor("#C4B5FD"), Color.WHITE,
                    Color.parseColor("#A5B4FC"), Color.parseColor("#C4B5FD"),
                    Color.parseColor("#67E8F9"), Color.parseColor("#22D3EE"), false);
        }
        if (style == Style.WARM) {
            return new Palette(
                    Color.parseColor("#FFFDF7"), Color.parseColor("#FDEFD9"),
                    Color.parseColor("#FDE2BE"), Color.parseColor("#F97316"), 34,
                    Color.parseColor("#F59E0B"), Color.parseColor("#3B2412"),
                    Color.parseColor("#F97316"), Color.parseColor("#F97316"),
                    Color.parseColor("#FDBA74"), Color.WHITE,
                    Color.parseColor("#9A7B5F"), Color.parseColor("#8C6B4F"),
                    Color.parseColor("#EA580C"), Color.parseColor("#38BDF8"), true);
        }
        return new Palette(
                Color.BLACK, Color.BLACK,
                Color.BLACK, Color.BLACK, 0,
                Color.BLACK, Color.WHITE,
                Color.BLACK, Color.BLACK,
                Color.BLACK, Color.WHITE,
                Color.WHITE, Color.WHITE,
                Color.WHITE, Color.WHITE, false);
    }

    /** buildMinimalView 极简黑开屏：纯黑背景，居中显示圆形小鬼 logo 与「爱哭小鬼出品」。 */
    private View buildMinimalView() {
        LinearLayout layer = new LinearLayout(activity);
        layer.setOrientation(LinearLayout.VERTICAL);
        layer.setGravity(Gravity.CENTER);
        layer.setBackgroundColor(Color.BLACK);

        ImageView logo = new ImageView(activity);
        logo.setImageBitmap(circularLogo());
        layer.addView(logo, new LinearLayout.LayoutParams(dp(124), dp(124)));

        TextView brand = new TextView(activity);
        brand.setText("爱哭小鬼出品");
        brand.setTextColor(Color.WHITE);
        brand.setTextSize(android.util.TypedValue.COMPLEX_UNIT_SP, 22);
        brand.setTypeface(null, android.graphics.Typeface.BOLD);
        brand.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams brandLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        brandLp.topMargin = dp(22);
        layer.addView(brand, brandLp);

        layer.setAlpha(0f);
        layer.setOnClickListener(v -> dismiss(true));
        return layer;
    }

    /** buildView 构建居中品牌徽章、标题、出品标识与底部加载提示。 */
    private View buildView() {
        if (currentStyle(activity) == Style.CLASSIC) {
            return buildMinimalView();
        }
        FrameLayout layer = new FrameLayout(activity);
        GradientDrawable bg = new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM,
                new int[]{palette.bgTop, palette.bgBottom});
        layer.setBackground(bg);

        // 顶部柔光，衬托中央圆形徽章
        FrameLayout glowHost = new FrameLayout(activity);
        GradientDrawable glow = new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM,
                new int[]{palette.glowColor, palette.bgBottom});
        glowHost.setBackground(glow);
        glowHost.setAlpha(palette.lightStatus ? 0.32f : 0.55f);

        LinearLayout center = new LinearLayout(activity);
        center.setOrientation(LinearLayout.VERTICAL);
        center.setGravity(Gravity.CENTER);

        FrameLayout badgeWrap = new FrameLayout(activity);
        badgeWrap.setElevation(dp(10));
        GradientDrawable halo = new GradientDrawable();
        halo.setShape(GradientDrawable.OVAL);
        halo.setColor(palette.haloColor);
        halo.setAlpha(palette.haloAlpha);
        View haloView = new View(activity);
        haloView.setBackground(halo);
        badgeWrap.addView(haloView, new FrameLayout.LayoutParams(dp(168), dp(168), Gravity.CENTER));

        FrameLayout badge = new FrameLayout(activity);
        GradientDrawable circle = new GradientDrawable();
        circle.setShape(GradientDrawable.OVAL);
        circle.setColor(Color.WHITE);
        circle.setStroke(dp(2), palette.badgeStroke);
        badge.setBackground(circle);
        badge.setElevation(dp(6));

        ImageView logo = new ImageView(activity);
        logo.setImageBitmap(circularLogo());
        badge.addView(logo, new FrameLayout.LayoutParams(dp(126), dp(126), Gravity.CENTER));

        // 泪滴装饰呼应「爱哭小鬼」品牌名
        GradientDrawable tear = new GradientDrawable();
        tear.setShape(GradientDrawable.OVAL);
        tear.setColor(palette.tearColor);
        tear.setStroke(dp(1), Color.WHITE);
        View tearView = new View(activity);
        tearView.setBackground(tear);
        tearView.setRotation(-22f);
        FrameLayout.LayoutParams tearLp = new FrameLayout.LayoutParams(dp(15), dp(20), Gravity.BOTTOM | Gravity.RIGHT);
        tearLp.rightMargin = dp(10);
        tearLp.bottomMargin = dp(12);
        badge.addView(tearView, tearLp);

        badgeWrap.addView(badge, new FrameLayout.LayoutParams(dp(142), dp(142), Gravity.CENTER));
        center.addView(badgeWrap, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, dp(168)));

        TextView title = new TextView(activity);
        title.setText("闲鱼自动发货");
        title.setTextColor(palette.titleColor);
        title.setTextSize(android.util.TypedValue.COMPLEX_UNIT_SP, 25);
        title.setTypeface(null, android.graphics.Typeface.BOLD);
        title.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams titleLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        titleLp.topMargin = dp(10);
        center.addView(title, titleLp);

        TextView brand = new TextView(activity);
        brand.setText("爱哭小鬼出品");
        brand.setTextColor(palette.brandText);
        brand.setTextSize(android.util.TypedValue.COMPLEX_UNIT_SP, 13);
        brand.setTypeface(null, android.graphics.Typeface.BOLD);
        brand.setGravity(Gravity.CENTER);
        GradientDrawable pill;
        if (palette.brandColor != palette.brandColor2) {
            pill = new GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT,
                    new int[]{palette.brandColor, palette.brandColor2});
        } else {
            pill = new GradientDrawable();
            pill.setColor(palette.brandColor);
        }
        pill.setShape(GradientDrawable.RECTANGLE);
        pill.setCornerRadius(dp(999));
        pill.setStroke(dp(1), palette.brandStroke);
        brand.setBackground(pill);
        brand.setPadding(dp(18), dp(6), dp(18), dp(6));
        LinearLayout.LayoutParams brandLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        brandLp.topMargin = dp(12);
        center.addView(brand, brandLp);

        TextView slogan = new TextView(activity);
        slogan.setText("自动发货 · 省心托管");
        slogan.setTextColor(palette.sloganColor);
        slogan.setTextSize(android.util.TypedValue.COMPLEX_UNIT_SP, 12);
        LinearLayout.LayoutParams sloganLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        sloganLp.topMargin = dp(10);
        center.addView(slogan, sloganLp);

        glowHost.addView(center, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.CENTER));
        layer.addView(glowHost, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));

        // 底部加载提示独立一行，不参与上方品牌组居中
        LinearLayout footer = new LinearLayout(activity);
        footer.setOrientation(LinearLayout.HORIZONTAL);
        footer.setGravity(Gravity.CENTER);
        footer.setPadding(0, 0, 0, dp(34));

        TextView hint = new TextView(activity);
        hint.setText("正在启动本地服务…");
        hint.setTextColor(palette.hintColor);
        hint.setTextSize(android.util.TypedValue.COMPLEX_UNIT_SP, 12);
        footer.addView(hint);

        TextView skip = new TextView(activity);
        skip.setText("  跳过 ›");
        skip.setTextColor(palette.skipColor);
        skip.setTextSize(android.util.TypedValue.COMPLEX_UNIT_SP, 12);
        skip.setTypeface(null, android.graphics.Typeface.BOLD);
        footer.addView(skip);

        layer.addView(footer, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM));

        layer.setAlpha(0f);
        layer.setOnClickListener(v -> dismiss(true));
        return layer;
    }

    /** show 淡入开屏层，并设置最长展示时间防止遮挡加载进度。 */
    private void show() {
        if (activity.isFinishing()) return;
        applyStatusBar(true);
        host.addView(overlay, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        ObjectAnimator fadeIn = ObjectAnimator.ofFloat(overlay, "alpha", 0f, 1f).setDuration(220L);
        fadeIn.start();
        handler.postDelayed(this::onTimeout, maxShowMs);
    }

    /** applyStatusBar 浅色开屏时同步状态栏配色，淡出后恢复原生深色状态栏。 */
    private void applyStatusBar(boolean splashVisible) {
        if (Build.VERSION.SDK_INT < 23) return;
        View decor = activity.getWindow().getDecorView();
        int flag = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
        if (splashVisible && palette.lightStatus) {
            activity.getWindow().setStatusBarColor(palette.bgTop);
            decor.setSystemUiVisibility(decor.getSystemUiVisibility() | flag);
        } else {
            activity.getWindow().setStatusBarColor(
                    currentStyle(activity) == Style.CLASSIC ? Color.BLACK : Color.parseColor("#0F172A"));
            decor.setSystemUiVisibility(decor.getSystemUiVisibility() & ~flag);
        }
    }

    /** onHomeReady 在服务就绪时调用：至少展示最短时间后再淡出。 */
    public void onHomeReady() {
        homeReady = true;
        long elapsed = System.currentTimeMillis() - startedAt;
        if (elapsed >= minShowMs) {
            dismiss(false);
        } else {
            handler.postDelayed(() -> dismiss(false), minShowMs - elapsed);
        }
    }

    /** onTimeout 兜底淡出，保证服务慢时也不会挡住原有加载提示。 */
    private void onTimeout() {
        if (!homeReady) dismiss(false);
    }

    /** dismiss 淡出并移除开屏层；userSkip 表示由用户点击触发。 */
    private void dismiss(boolean userSkip) {
        if (dismissed || activity.isFinishing() || overlay.getParent() == null) return;
        dismissed = true;
        handler.removeCallbacksAndMessages(null);
        applyStatusBar(false);
        ObjectAnimator fadeOut = ObjectAnimator.ofFloat(overlay, "alpha", overlay.getAlpha(), 0f).setDuration(FADE_MS);
        fadeOut.addListener(new AnimatorListenerAdapter() {
            @Override public void onAnimationEnd(Animator animation) {
                host.removeView(overlay);
            }
        });
        fadeOut.start();
        if (userSkip) {
            overlay.setVisibility(View.GONE);
        }
    }

    /** destroy 在 Activity 销毁时清理未完成任务。 */
    public void destroy() {
        dismissed = true;
        handler.removeCallbacksAndMessages(null);
        if (overlay.getParent() != null) host.removeView(overlay);
    }

    /** circularLogo 加载独立 PNG 小鬼 logo 并裁成圆形。 */
    private Bitmap circularLogo() {
        Drawable drawable = null;
        try {
            drawable = activity.getResources().getDrawable(R.drawable.splash_logo, null);
        } catch (Exception ignored) {
        }
        if (drawable == null) {
            try {
                drawable = activity.getResources().getDrawable(R.mipmap.ic_launcher_foreground, null);
            } catch (Exception ignored) {
            }
        }
        if (drawable == null) return null;
        int size = Math.max(drawable.getIntrinsicWidth(), drawable.getIntrinsicHeight());
        if (size <= 0) size = dp(136);
        Bitmap src = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        drawable.setBounds(0, 0, size, size);
        drawable.draw(new Canvas(src));
        Bitmap out = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(out);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        paint.setShader(new BitmapShader(src, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP));
        float radius = size / 2f;
        canvas.drawCircle(radius, radius, radius, paint);
        return out;
    }

    /** dp 将 dp 转换为像素。 */
    private int dp(int value) {
        return Math.round(value * activity.getResources().getDisplayMetrics().density);
    }
}
