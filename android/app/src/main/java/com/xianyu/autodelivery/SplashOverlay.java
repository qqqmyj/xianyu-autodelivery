package com.xianyu.autodelivery;

import android.animation.Animator;
import android.animation.AnimatorListenerAdapter;
import android.animation.ObjectAnimator;
import android.app.Activity;
import android.content.Context;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

/** 开屏品牌层：展示小鬼 logo 与「爱哭小鬼出品」，服务就绪或点击后淡出，不额外拖慢启动。 */
public class SplashOverlay {
    private static final long MIN_SHOW_MS = 1100L;
    private static final long MAX_SHOW_MS = 3200L;
    private static final long FADE_MS = 280L;

    private final Activity activity;
    private final FrameLayout host;
    private final View overlay;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final long startedAt = System.currentTimeMillis();
    private boolean homeReady = false;
    private boolean dismissed = false;

    /** attach 创建并挂接开屏层到最上层容器。 */
    public static SplashOverlay attach(Activity activity, FrameLayout host) {
        SplashOverlay splash = new SplashOverlay(activity, host);
        splash.show();
        return splash;
    }

    private SplashOverlay(Activity activity, FrameLayout host) {
        this.activity = activity;
        this.host = host;
        this.overlay = buildView();
    }

    /** buildView 构建居中品牌徽章、标题、出品标识与底部加载提示。 */
    private View buildView() {
        LinearLayout layer = new LinearLayout(activity);
        layer.setOrientation(LinearLayout.VERTICAL);
        layer.setGravity(Gravity.CENTER);
        GradientDrawable bg = new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM,
                new int[]{Color.parseColor("#0B1220"), Color.parseColor("#16243A")});
        layer.setBackground(bg);

        // 顶部青色柔光，衬托中央圆形徽章
        FrameLayout glowHost = new FrameLayout(activity);
        GradientDrawable glow = new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, new int[]{
                Color.parseColor("#14384A"), Color.parseColor("#0B1220")});
        glowHost.setBackground(glow);
        glowHost.setAlpha(0.55f);

        LinearLayout center = new LinearLayout(activity);
        center.setOrientation(LinearLayout.VERTICAL);
        center.setGravity(Gravity.CENTER_HORIZONTAL);

        FrameLayout badgeWrap = new FrameLayout(activity);
        badgeWrap.setElevation(dp(10));
        GradientDrawable halo = new GradientDrawable();
        halo.setShape(GradientDrawable.OVAL);
        halo.setColor(Color.parseColor("#1D4ED8"));
        halo.setAlpha(38);
        View haloView = new View(activity);
        haloView.setBackground(halo);
        badgeWrap.addView(haloView, new FrameLayout.LayoutParams(dp(168), dp(168), Gravity.CENTER));

        FrameLayout badge = new FrameLayout(activity);
        GradientDrawable circle = new GradientDrawable();
        circle.setShape(GradientDrawable.OVAL);
        circle.setColor(Color.WHITE);
        circle.setStroke(dp(2), Color.parseColor("#5EEAD4"));
        badge.setBackground(circle);
        badge.setElevation(dp(6));

        ImageView logo = new ImageView(activity);
        logo.setImageResource(R.mipmap.ic_launcher);
        logo.setAdjustViewBounds(true);
        badge.addView(logo, new FrameLayout.LayoutParams(dp(120), dp(120), Gravity.CENTER));

        // 泪滴装饰呼应「爱哭小鬼」品牌名
        GradientDrawable tear = new GradientDrawable();
        tear.setShape(GradientDrawable.OVAL);
        tear.setColor(Color.parseColor("#38BDF8"));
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
        title.setTextColor(Color.WHITE);
        title.setTextSize(android.util.TypedValue.COMPLEX_UNIT_SP, 25);
        title.setTypeface(null, android.graphics.Typeface.BOLD);
        title.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams titleLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        titleLp.topMargin = dp(10);
        center.addView(title, titleLp);

        TextView brand = new TextView(activity);
        brand.setText("爱哭小鬼出品");
        brand.setTextColor(Color.WHITE);
        brand.setTextSize(android.util.TypedValue.COMPLEX_UNIT_SP, 13);
        brand.setTypeface(null, android.graphics.Typeface.BOLD);
        brand.setGravity(Gravity.CENTER);
        GradientDrawable pill = new GradientDrawable();
        pill.setShape(GradientDrawable.RECTANGLE);
        pill.setCornerRadius(dp(999));
        pill.setColor(Color.parseColor("#0D9488"));
        pill.setStroke(dp(1), Color.parseColor("#5EEAD4"));
        brand.setBackground(pill);
        brand.setPadding(dp(18), dp(6), dp(18), dp(6));
        LinearLayout.LayoutParams brandLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        brandLp.topMargin = dp(12);
        center.addView(brand, brandLp);

        TextView slogan = new TextView(activity);
        slogan.setText("自动发货 · 省心托管");
        slogan.setTextColor(Color.parseColor("#94A3B8"));
        slogan.setTextSize(android.util.TypedValue.COMPLEX_UNIT_SP, 12);
        LinearLayout.LayoutParams sloganLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        sloganLp.topMargin = dp(10);
        center.addView(slogan, sloganLp);

        glowHost.addView(center, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT, Gravity.CENTER));
        layer.addView(glowHost, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f));

        LinearLayout footer = new LinearLayout(activity);
        footer.setOrientation(LinearLayout.HORIZONTAL);
        footer.setGravity(Gravity.CENTER);
        footer.setPadding(0, 0, 0, dp(34));

        TextView hint = new TextView(activity);
        hint.setText("正在启动本地服务…");
        hint.setTextColor(Color.parseColor("#94A3B8"));
        hint.setTextSize(android.util.TypedValue.COMPLEX_UNIT_SP, 12);
        footer.addView(hint);

        TextView skip = new TextView(activity);
        skip.setText("  跳过 ›");
        skip.setTextColor(Color.parseColor("#5EEAD4"));
        skip.setTextSize(android.util.TypedValue.COMPLEX_UNIT_SP, 12);
        skip.setTypeface(null, android.graphics.Typeface.BOLD);
        footer.addView(skip);

        layer.addView(footer, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        layer.setAlpha(0f);
        layer.setOnClickListener(v -> dismiss(true));
        return layer;
    }

    /** show 淡入开屏层，并设置最长展示时间防止遮挡加载进度。 */
    private void show() {
        if (activity.isFinishing()) return;
        host.addView(overlay, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        ObjectAnimator fadeIn = ObjectAnimator.ofFloat(overlay, "alpha", 0f, 1f).setDuration(220L);
        fadeIn.start();
        handler.postDelayed(this::onTimeout, MAX_SHOW_MS);
    }

    /** onHomeReady 在服务就绪时调用：至少展示最短时间后再淡出。 */
    public void onHomeReady() {
        homeReady = true;
        long elapsed = System.currentTimeMillis() - startedAt;
        if (elapsed >= MIN_SHOW_MS) {
            dismiss(false);
        } else {
            handler.postDelayed(() -> dismiss(false), MIN_SHOW_MS - elapsed);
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
        ObjectAnimator fadeOut = ObjectAnimator.ofFloat(overlay, "alpha", overlay.getAlpha(), 0f).setDuration(FADE_MS);
        fadeOut.addListener(new AnimatorListenerAdapter() {
            @Override public void onAnimationEnd(Animator animation) {
                host.removeView(overlay);
            }
        });
        fadeOut.start();
        if (userSkip) {
            // 立即释放上层触摸，避免点击穿透被淡出动画拦截。
            overlay.setVisibility(View.GONE);
        }
    }

    /** destroy 在 Activity 销毁时清理未完成任务。 */
    public void destroy() {
        dismissed = true;
        handler.removeCallbacksAndMessages(null);
        if (overlay.getParent() != null) host.removeView(overlay);
    }

    /** dp 将 dp 转换为像素。 */
    private int dp(int value) {
        return Math.round(value * activity.getResources().getDisplayMetrics().density);
    }
}
