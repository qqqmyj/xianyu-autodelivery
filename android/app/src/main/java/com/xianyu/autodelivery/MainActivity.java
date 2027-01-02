package com.xianyu.autodelivery;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.res.ColorStateList;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.SurfaceTexture;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.media.MediaPlayer;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import android.telephony.TelephonyManager;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.Surface;
import android.view.TextureView;
import android.view.View;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLConnection;
import java.util.HashMap;
import java.util.Map;
import java.util.zip.GZIPInputStream;
import org.json.JSONObject;

public class MainActivity extends Activity {
    private static final String AUTHOR_XIANYU = "爱哭小鬼";
    private static final String HOME_URL = "http://127.0.0.1:59188";
    private static final String HEALTH_URL = HOME_URL + "/health";
    private static final int REQ_NOTIFICATION = 1001;
    private static final int REQ_OPEN_BACKUP = 2002;
    private static final int REQ_WRITE_STORAGE = 2003;
    private static final int REQ_FILE_CHOOSER = 21003;
    private static final int REQ_PICK_WALLPAPER = 2004;
    private static final int REQ_PICK_VIDEO_WALLPAPER = 2005;
    private static final int MAX_POLL_ATTEMPTS = 180;

    private WebView webView;
    /** splashOverlay 是冷启动时的品牌开屏层，服务就绪或点击后立即淡出。 */
    private SplashOverlay splashOverlay;
    /** root 承载原生顶栏与 WebView；壁纸为动态视频时设为透明以透出下层的原生视频播放器。 */
    private LinearLayout root;
    /** videoBg 是位于 WebView 下层的原生视频壁纸层，不依赖 WebView 的自动播放策略。 */
    private TextureView videoBg;
    /** wallpaperPlayer 由原生 MediaPlayer 静音循环播放本地壁纸视频。 */
    private MediaPlayer wallpaperPlayer;
    /** playingVideoKey 记录已加载的视频路径与版本，避免配置变化时重复重启播放。 */
    private String playingVideoKey = null;
    /** videoCompatTries 记录当前视频已尝试自动转码的次数，避免解码失败时无限循环。 */
    private int videoCompatTries = 0;
    private TextView loading;
    private LinearLayout topBar;
    private LinearLayout statusPill;
    private TextView statusLine;
    /** planBadge 是顶栏标题旁的套餐身份徽章，随授权在 免费版 / PRO / MAX 间切换。 */
    private TextView planBadge;
    private String lastPlanBadgeKey = "";
    private TextView alertBar;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private boolean pageLoaded = false;
    private boolean serviceOnline = false;
    private boolean maintaining = false;
    private boolean pageError = false;
    /** pendingReloadToast 表示顶部「刷新」触发的页面重载尚未完成，加载结束后给出完成提示。 */
    private boolean pendingReloadToast = false;
    /** refreshToken 标识最近一次刷新请求，避免连续点击时旧回调覆盖新提示。 */
    private long refreshToken = 0;
    /** rootFrame 是最外层容器，覆盖 WebView 与顶栏。 */
    private FrameLayout rootFrame;
    private Runnable pendingAfterStorage = null;
    private Runnable statusTicker = null;
    private long pausedAt = 0;
    private boolean unlocked = false;
    private boolean lockDialogShowing = false;
    private String lastBackupName = null;
    private Boolean lastThemeDark = null;
    /** 顶栏「更新」图标圆钮：versionDot 为有新版时右上角的红点，其余字段用于刷新按钮配色。 */
    private View versionDot;
    private FrameLayout updateButton;
    private ImageView updateIcon;
    private int updateTint = Color.parseColor("#0A84FF");
    private String updateIdleBg = "#3A3A3C";

    /** networkCallback 监听默认网络在 WiFi 与移动流量之间的切换，实时同步到网页。 */
    private ConnectivityManager.NetworkCallback networkCallback = null;
    /** lastNetworkJson 保存最近一次推给网页的网络类型 JSON，页面加载完成后可立即补发。 */
    private String lastNetworkJson = "{\"kind\":\"unknown\",\"label\":\"网络\"}";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        ApiClient.init(this);
        buildUi();
        lastThemeDark = ThemeUtil.isDark(this);
        MenuSheet.preload(this);
        askNotificationPermission();
        AlertCenter.ensureChannels(this);
        WatchdogReceiver.schedule(this);
        AutoBackup.schedule(this);
        startServer();
        pollUntilReady(0);
        startStatusTicker();
        registerNetworkMonitor();
        maybeAskBatteryWhitelist();
    }

    @Override
    protected void onResume() {
        super.onResume();
        AutoBackup.checkAndRun(this);
        if (LockManager.isEnabled(this)) {
            long now = System.currentTimeMillis();
            boolean immediate = getSharedPreferences("app", MODE_PRIVATE).getBoolean("lock_immediately", false);
            if (!unlocked && !lockDialogShowing && (immediate || pausedAt == 0 || now - pausedAt > 30000)) {
                lockDialogShowing = true;
                LockManager.showUnlockDialog(this, () -> {
                    unlocked = true;
                    lockDialogShowing = false;
                });
            }
        }
        updateStatusUi();
        notifyNetworkType();
        syncWallpaperVideoLayer();
        if (wallpaperPlayer != null && !wallpaperPlayer.isPlaying()) {
            try {
                wallpaperPlayer.start();
            } catch (Exception ignored) {
            }
        }
        if (webView != null && pageLoaded) WallpaperPrefs.inject(this, webView);
        XianyuWidget.refresh(this);
        // 启动/回到前台时按 12 小时节流静默检查更新，发现新版只刷新红点与提示，不打断使用。
        refreshUpdateBadge();
        refreshPlanBadge();
        UpdateChecker.silentCheck(this);
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (wallpaperPlayer != null && wallpaperPlayer.isPlaying()) {
            try {
                wallpaperPlayer.pause();
            } catch (Exception ignored) {
            }
        }
        pausedAt = System.currentTimeMillis();
        if (getSharedPreferences("app", MODE_PRIVATE).getBoolean("lock_immediately", false)) {
            unlocked = false;
        }
    }

    private int dp(int value) {
        return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics());
    }

    private GradientDrawable roundedBg(int color, int radius) {
        GradientDrawable d = new GradientDrawable();
        d.setShape(GradientDrawable.RECTANGLE);
        d.setColor(color);
        d.setCornerRadius(radius);
        return d;
    }

    /** 让系统状态栏与 iOS 导航栏同色，消除顶部深色硬边。 */
    private void applyIosStatusBar() {
        boolean dark = ThemeUtil.isDark(this);
        int barColor = Color.parseColor(dark ? "#1C1C1E" : "#FFFFFF");
        Window w = getWindow();
        w.setStatusBarColor(barColor);
        w.setNavigationBarColor(barColor);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            View decor = w.getDecorView();
            int flags = decor.getSystemUiVisibility();
            if (dark) flags &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            else flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            decor.setSystemUiVisibility(flags);
        }
    }

    /** 主题切换时重建顶栏，使原生标题栏与深浅外观同步。 */
    private void rebuildTopBar() {
        if (root == null || topBar == null) return;
        int idx = root.indexOfChild(topBar);
        if (idx < 0) return;
        applyIosStatusBar();
        root.removeViewAt(idx);
        topBar = buildTopBar();
        root.addView(topBar, idx, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
        updateStatusUi();
        refreshPlanBadge();
    }

    private void setStatusTone(int textColor, int pillBg) {
        if (statusLine != null) statusLine.setTextColor(textColor);
        if (statusPill != null) statusPill.setBackground(roundedBg(pillBg, dp(7)));
    }

    /** iOS 原生导航栏：图标 + 标题 / 成组操作按钮，下行状态胶囊 + 作者署名。 */
    private LinearLayout buildTopBar() {
        final boolean dark = ThemeUtil.isDark(this);
        final int navBg = Color.parseColor(dark ? "#1C1C1E" : "#FFFFFF");
        final int navAccent = Color.parseColor(dark ? "#0A84FF" : "#007AFF");
        final int navTitle = Color.parseColor(dark ? "#FFFFFF" : "#000000");
        final int navMuted = Color.parseColor(dark ? "#98989D" : "#8E8E93");
        final int groupBg = Color.parseColor(dark ? "#2C2C2E" : "#F2F2F7");
        final int groupLine = Color.parseColor(dark ? "#3A3A3C" : "#E5E5EA");

        LinearLayout bar = new LinearLayout(this);
        bar.setOrientation(LinearLayout.VERTICAL);
        bar.setBackgroundColor(navBg);

        LinearLayout navRow = new LinearLayout(this);
        navRow.setOrientation(LinearLayout.HORIZONTAL);
        navRow.setGravity(Gravity.CENTER_VERTICAL);
        navRow.setPadding(dp(16), dp(8), dp(12), dp(4));
        bar.addView(navRow, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        ImageView appIcon = new ImageView(this);
        appIcon.setImageResource(R.drawable.splash_logo);
        appIcon.setScaleType(ImageView.ScaleType.FIT_CENTER);
        appIcon.setPadding(dp(2), dp(2), dp(2), dp(2));
        appIcon.setBackground(roundedBg(groupBg, dp(8)));
        navRow.addView(appIcon, new LinearLayout.LayoutParams(dp(30), dp(30)));

        LinearLayout titleGroup = new LinearLayout(this);
        titleGroup.setOrientation(LinearLayout.HORIZONTAL);
        titleGroup.setGravity(Gravity.CENTER_VERTICAL);
        navRow.addView(titleGroup, new LinearLayout.LayoutParams(0,
                LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

        TextView title = new TextView(this);
        title.setText("闲鱼自动发货");
        title.setTextColor(navTitle);
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17);
        title.setTypeface(null, Typeface.BOLD);
        title.setSingleLine(true);
        title.setPadding(dp(10), 0, 0, 0);
        titleGroup.addView(title, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        lastPlanBadgeKey = "";
        planBadge = new TextView(this);
        planBadge.setGravity(Gravity.CENTER);
        planBadge.setSingleLine(true);
        planBadge.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10);
        planBadge.setTypeface(null, Typeface.BOLD);
        planBadge.setPadding(dp(7), dp(2), dp(7), dp(2));
        planBadge.setOnClickListener(v -> openLicenseDialogFromBadge());
        LinearLayout.LayoutParams badgeLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        badgeLp.setMargins(dp(7), 0, dp(4), 0);
        titleGroup.addView(planBadge, badgeLp);
        applyPlanBadge("free", dark);
        refreshPlanBadge();

        LinearLayout actions = new LinearLayout(this);
        actions.setOrientation(LinearLayout.HORIZONTAL);
        actions.setGravity(Gravity.CENTER_VERTICAL);
        actions.setBackground(roundedBg(groupBg, dp(10)));
        actions.setPadding(dp(2), dp(2), dp(2), dp(2));
        navRow.addView(actions, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        addUpdateButton(actions, navAccent, dark ? "#3A3A3C" : "#E9E9EB");
        addNavActionDivider(actions, groupLine);
        addNavAction(actions, "刷新", navAccent, v -> {
            if (maintaining) {
                FeatureSheets.showNoticeBanner(this, "配置维护中…");
                return;
            }
            if (webView != null && pageLoaded) {
                FeatureSheets.showRefreshingBanner(this);
                softRefresh();
            } else {
                showLoading("正在启动服务…");
                pollUntilReady(0);
            }
        });

        LinearLayout subRow = new LinearLayout(this);
        subRow.setOrientation(LinearLayout.HORIZONTAL);
        subRow.setGravity(Gravity.CENTER_VERTICAL);
        subRow.setPadding(dp(16), 0, dp(12), dp(9));
        bar.addView(subRow, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        final boolean statusDark = dark;
        statusPill = new LinearLayout(this);
        statusPill.setOrientation(LinearLayout.HORIZONTAL);
        statusPill.setBackground(roundedBg(Color.parseColor(statusDark ? "#3A2A12" : "#FFF4E5"), dp(7)));
        statusPill.setPadding(dp(7), dp(2), dp(8), dp(3));
        statusLine = new TextView(this);
        statusLine.setText("○ 连接中…");
        statusLine.setTextColor(Color.parseColor(statusDark ? "#FF9F0A" : "#B25000"));
        statusLine.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        statusPill.addView(statusLine);
        subRow.addView(statusPill, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        TextView authorLine = new TextView(this);
        authorLine.setText("作者闲鱼：" + AUTHOR_XIANYU);
        authorLine.setTextColor(navMuted);
        authorLine.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        authorLine.setPadding(dp(8), 0, 0, 0);
        authorLine.setOnClickListener(v -> {
            ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
            if (cm != null) cm.setPrimaryClip(ClipData.newPlainText("author", AUTHOR_XIANYU));
            Toast.makeText(this, "已复制作者闲鱼号：" + AUTHOR_XIANYU, Toast.LENGTH_SHORT).show();
        });
        subRow.addView(authorLine, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT));
        return bar;
    }

    /** applyPlanBadge 按套餐绘制顶栏身份徽章：免费版低调浅灰、PRO 蓝紫、MAX 鎏金。 */
    private void applyPlanBadge(String plan, boolean dark) {
        if (planBadge == null) return;
        String key = plan + "|" + dark;
        if (key.equals(lastPlanBadgeKey)) return;
        lastPlanBadgeKey = key;
        GradientDrawable bg;
        int textColor;
        String label;
        String tierName;
        if ("max".equals(plan)) {
            tierName = "Max";
            label = "♛ MAX";
            bg = new GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT,
                    new int[]{Color.parseColor("#FFE08A"), Color.parseColor("#E3A53A")});
            bg.setStroke(dp(1), Color.parseColor("#D18E24"));
            textColor = Color.parseColor("#4A2E00");
        } else if ("pro".equals(plan)) {
            tierName = "Pro";
            label = "✦ PRO";
            bg = new GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT,
                    new int[]{Color.parseColor("#4F7BFF"), Color.parseColor("#8B5CF6")});
            bg.setStroke(dp(1), Color.parseColor("#6A5CF0"));
            textColor = Color.WHITE;
        } else {
            tierName = "免费版";
            label = "免费版";
            bg = new GradientDrawable();
            bg.setColor(Color.parseColor(dark ? "#2C2C2E" : "#EDF0F5"));
            bg.setStroke(dp(1), Color.parseColor(dark ? "#3A3A3C" : "#DDE2EA"));
            textColor = Color.parseColor(dark ? "#AEAEB2" : "#6B7280");
        }
        bg.setCornerRadius(dp(999));
        planBadge.setBackground(bg);
        planBadge.setText(label);
        planBadge.setTextColor(textColor);
        planBadge.setContentDescription("当前套餐：" + tierName + "，点击打开授权与套餐");
    }

    /** refreshPlanBadge 读取后端授权套餐并刷新顶栏身份徽章；服务未就绪时静默保持免费版。 */
    private void refreshPlanBadge() {
        new Thread(() -> {
            String plan = "free";
            try {
                JSONObject json = ApiClient.getObject("/api/v1/license");
                if (json != null) {
                    String raw = json.optString("plan", "free");
                    if ("pro".equalsIgnoreCase(raw) || "max".equalsIgnoreCase(raw)) {
                        plan = raw.toLowerCase(java.util.Locale.US);
                    }
                }
            } catch (Exception ignored) {
            }
            final String resolved = plan;
            mainHandler.post(() -> applyPlanBadge(resolved, ThemeUtil.isDark(MainActivity.this)));
        }, "plan-badge").start();
    }

    /** openLicenseDialogFromBadge 点击徽章唤起网页「授权与套餐」弹窗，方便查看与升级。 */
    private void openLicenseDialogFromBadge() {
        if (webView == null || !pageLoaded) {
            Toast.makeText(this, "服务启动后可在「更多 → 授权与套餐」查看", Toast.LENGTH_SHORT).show();
            return;
        }
        webView.evaluateJavascript(
                "try{window.dispatchEvent(new Event('xianyu:open-license'));}catch(e){}", null);
    }

    private void addNavAction(LinearLayout group, String label, int color, View.OnClickListener click) {
        TextView btn = new TextView(this);
        btn.setText(label);
        btn.setTextColor(color);
        btn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        btn.setTypeface(null, Typeface.BOLD);
        btn.setGravity(Gravity.CENTER);
        btn.setPadding(dp(11), dp(7), dp(11), dp(7));
        btn.setOnClickListener(click);
        group.addView(btn, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT));
    }

    /** refreshUpdateBadge 依据静默检查缓存的新版本刷新顶栏「版本」红点，并同步给网页底栏「更多」抽屉。 */
    public void refreshUpdateBadge() {
        final String available = UpdateChecker.availableVersion(this);
        mainHandler.post(() -> {
            applyUpdateButtonState(!available.isEmpty(), updateTint, updateIdleBg);
            if (webView == null) return;
            try {
                webView.evaluateJavascript(
                        "try{window.XianyuToolsUpdate&&XianyuToolsUpdate(" + JSONObject.quote(available) + ");}catch(e){}", null);
            } catch (Exception ignored) {
            }
        });
    }

    /**
     * addUpdateButton 构建顶栏右侧的「更新」图标圆钮：去掉版本号文字，
     * 平时低调灰底 + 蓝色下载图标；发现新版本时亮蓝底 + 白色图标 + 右上角红点。
     * 点击直接发起检测更新，与底栏「更多」抽屉的更新横幅保持一致。
     */
    private void addUpdateButton(LinearLayout group, int color, String idleBg) {
        updateTint = color;
        updateIdleBg = idleBg;
        FrameLayout btn = new FrameLayout(this);
        ImageView icon = new ImageView(this);
        icon.setImageResource(R.drawable.ic_update);
        icon.setScaleType(ImageView.ScaleType.FIT_CENTER);
        btn.addView(icon, new FrameLayout.LayoutParams(dp(18), dp(18), Gravity.CENTER));
        updateButton = btn;
        updateIcon = icon;
        versionDot = new View(this);
        versionDot.setBackground(roundedBg(Color.parseColor("#FF3B30"), dp(4)));
        FrameLayout.LayoutParams dotLp = new FrameLayout.LayoutParams(dp(7), dp(7));
        dotLp.gravity = Gravity.TOP | Gravity.END;
        dotLp.setMargins(0, dp(2), dp(2), 0);
        versionDot.setVisibility(UpdateChecker.availableVersion(this).isEmpty() ? View.GONE : View.VISIBLE);
        btn.addView(versionDot, dotLp);
        btn.setContentDescription("检测更新");
        btn.setOnClickListener(v -> UpdateChecker.check(MainActivity.this));
        group.addView(btn, new LinearLayout.LayoutParams(dp(30), dp(28)));
        applyUpdateButtonState(!UpdateChecker.availableVersion(this).isEmpty(), color, idleBg);
    }

    /** 按是否有可用新版本切换更新圆钮底色与图标颜色。 */
    private void applyUpdateButtonState(boolean hasUpdate, int tint, String idleBg) {
        if (updateButton == null || updateIcon == null) return;
        updateButton.setBackground(roundedBg(
                Color.parseColor(hasUpdate ? "#0A6FE0" : idleBg), dp(9)));
        updateIcon.setImageTintList(ColorStateList.valueOf(hasUpdate ? Color.WHITE : tint));
        if (versionDot != null) versionDot.setVisibility(hasUpdate ? View.VISIBLE : View.GONE);
    }

    private void addNavActionDivider(LinearLayout group, int color) {
        View d = new View(this);
        d.setBackgroundColor(color);
        group.addView(d, new LinearLayout.LayoutParams(1, dp(16)));
    }

    private void buildUi() {
        FrameLayout outer = new FrameLayout(this);
        rootFrame = outer;
        outer.setBackgroundColor(ThemeUtil.bg(this));
        // 原生视频壁纸层放在最底层，WebView 与卡片浮在其上；彻底不使用页面内 <video> 元素。
        videoBg = new TextureView(this);
        videoBg.setVisibility(View.GONE);
        videoBg.setSurfaceTextureListener(new TextureView.SurfaceTextureListener() {
            @Override public void onSurfaceTextureAvailable(SurfaceTexture surface, int width, int height) {
                syncWallpaperVideoLayer();
            }
            @Override public void onSurfaceTextureSizeChanged(SurfaceTexture surface, int width, int height) {
                if (wallpaperPlayer != null) fitVideoCover(wallpaperPlayer.getVideoWidth(), wallpaperPlayer.getVideoHeight());
            }
            @Override public boolean onSurfaceTextureDestroyed(SurfaceTexture surface) {
                playingVideoKey = null;
                stopWallpaperPlayer();
                return true;
            }
            @Override public void onSurfaceTextureUpdated(SurfaceTexture surface) {
            }
        });
        outer.addView(videoBg, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(ThemeUtil.bg(this));

        // 顶部栏：iOS 原生导航栏，状态栏同色、图标+标题分层、操作按钮成组、状态胶囊。
        applyIosStatusBar();
        topBar = buildTopBar();
        root.addView(topBar, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
        View topDivider = new View(this);
        topDivider.setBackgroundColor(Color.parseColor(ThemeUtil.isDark(this) ? "#38383A" : "#E5E5EA"));
        root.addView(topDivider, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 1));

        // 异常 / 暂停 提示条（仅在有异常或暂停时显示，点击进入看板）
        alertBar = new TextView(this);
        alertBar.setTextColor(Color.parseColor("#B25000"));
        alertBar.setBackgroundColor(Color.parseColor("#FFF4E5"));
        alertBar.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        alertBar.setPadding(dp(12), dp(6), dp(12), dp(6));
        alertBar.setVisibility(View.GONE);
        alertBar.setOnClickListener(v -> startActivity(new Intent(this, DashboardActivity.class)));
        root.addView(alertBar, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        // 内容区
        FrameLayout container = new FrameLayout(this);
        webView = new WebView(this);
        WebSettings settings = webView.getSettings();
        android.webkit.CookieManager.getInstance().setAcceptCookie(true);
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setCacheMode(android.webkit.WebSettings.LOAD_NO_CACHE);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        settings.setJavaScriptCanOpenWindowsAutomatically(true);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        settings.setTextZoom(100);
        webView.setBackgroundColor(WallpaperPrefs.load(this).enabled && (WallpaperPrefs.imageFile(this) != null || WallpaperPrefs.videoFile(this) != null) ? Color.TRANSPARENT : ThemeUtil.bg(this));
        webView.addJavascriptInterface(new StatusBridge(), "XianyuStatus");
        webView.addJavascriptInterface(new WallpaperBridge(), "XianyuWallpaper");
        webView.addJavascriptInterface(new ToolsBridge(), "XianyuTools");
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, android.webkit.ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileChooserCallback != null) {
                    fileChooserCallback.onReceiveValue(null);
                }
                fileChooserCallback = callback;
                try {
                    Intent pick = new Intent(Intent.ACTION_GET_CONTENT);
                    pick.addCategory(Intent.CATEGORY_OPENABLE);
                    pick.setType("image/*");
                    startActivityForResult(Intent.createChooser(pick, "选择图片"), REQ_FILE_CHOOSER);
                } catch (android.content.ActivityNotFoundException e) {
                    fileChooserCallback = null;
                    Toast.makeText(MainActivity.this, "未找到可用的文件选择器", Toast.LENGTH_SHORT).show();
                    return false;
                }
                return true;
            }
        });
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                WebResourceResponse wallpaper = serveWallpaper(request);
                if (wallpaper != null) return wallpaper;
                return injectNotificationShim(request);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (maintaining) return;
                pageError = false;
                hideLoading();
                injectStats(view);
                injectAppVersion(view);
                injectNetworkType(view);
                WallpaperPrefs.inject(MainActivity.this, view);
                if (pendingReloadToast) {
                    pendingReloadToast = false;
                    FeatureSheets.showRefreshedBanner(MainActivity.this);
                }
            }

            @Override
            public void onReceivedError(WebView view, android.webkit.WebResourceRequest request, android.webkit.WebResourceError error) {
                if (request != null && request.isForMainFrame() && !maintaining) {
                    pageError = true;
                    if (pendingReloadToast) {
                        pendingReloadToast = false;
                        FeatureSheets.showRefreshFailedBanner(MainActivity.this);
                    }
                    showLoading("服务暂时不可用，恢复后会自动重新加载\n也可点右上角「刷新」");
                }
            }
        });
        container.addView(webView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));

        loading = new TextView(this);
        loading.setGravity(Gravity.CENTER);
        loading.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        loading.setTextColor(ThemeUtil.text(this));
        loading.setBackgroundColor(ThemeUtil.bg(this));
        loading.setText("正在启动服务…\n首次启动约需 5~10 秒");
        loading.setOnClickListener(v -> {
            if (maintaining) return;
            if (pageLoaded) {
                hideLoading();
                webView.reload();
            }
        });
        container.addView(loading, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));

        root.addView(container, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f));
        outer.addView(root, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));

        setContentView(outer);
        syncWallpaperVideoLayer();
        PressFeedback.install(this);
        splashOverlay = SplashOverlay.attach(this, outer);
    }

    /**
     * handleNativeTool 供网页底栏「更多」抽屉调用：按标识打开原生工具、备份或设置页面。
     * 所有入口统一收口在这里，顶栏不再单独放「工具 / 备份」按钮。
     */
    private void handleNativeTool(String key) {
        if (key == null) return;
        switch (key) {
            case "dashboard":
                startActivity(new Intent(this, DashboardActivity.class));
                break;
            case "orders":
                startActivity(new Intent(this, OrdersActivity.class));
                break;
            case "safety":
                startActivity(new Intent(this, DeliverySafetyActivity.class));
                break;
            case "pause":
                emergencyPauseDialog();
                break;
            case "backup":
                runConfigAction(this::doBackup);
                break;
            case "restore":
                runConfigAction(this::confirmRestore);
                break;
            case "autobackup":
                showAutoBackupDialog();
                break;
            case "hang":
                showHangSettings();
                break;
            case "battery":
                BatteryGuide.show(this);
                break;
            case "splash":
                showSplashSettingsMenu();
                break;
            case "lock":
                LockManager.showManage(this);
                break;
            case "widget":
                showWidgetSettingsDialog();
                break;
            case "keepalive":
                showKeepAliveHealthDialog();
                break;
            case "phrases":
                startActivity(new Intent(this, PhrasesActivity.class));
                break;
            case "log":
                startActivity(new Intent(this, LogActivity.class));
                break;
            case "diagnostics":
                exportDiagnostics();
                break;
            case "update":
                UpdateChecker.check(this);
                break;
            case "changelog":
                startActivity(new Intent(this, ChangelogActivity.class));
                break;
            case "about":
                showAbout();
                break;
            default:
                break;
        }
    }

    /** runConfigAction 备份 / 恢复前检查是否正处于配置维护中，避免并发打断服务。 */
    private void runConfigAction(Runnable action) {
        if (maintaining) {
            Toast.makeText(this, "配置维护中，请稍候…", Toast.LENGTH_SHORT).show();
            return;
        }
        action.run();
    }

    /** showAutoBackupDialog 打开自动备份底部卡片（开关、周期、备份条件与立即备份）。 */
    private void showAutoBackupDialog() {
        FeatureSheets.showAutoBackup(this);
    }

    /** showKeepAliveHealthDialog 打开保活健康底部卡片（7 天统计磁贴与最近记录）。 */
    private void showKeepAliveHealthDialog() {
        FeatureSheets.showKeepAliveHealth(this);
    }

    /** showWidgetSettingsDialog 打开桌面小组件底部卡片（显示项与点击目标）。 */
    private void showWidgetSettingsDialog() {
        FeatureSheets.showWidgetSettings(this);
    }

    /** showSplashSettingsMenu 在同一页分组展示开屏样式与持续时间，保存后下次冷启动生效。 */
    private void showSplashSettingsMenu() {
        SplashOverlay.Style curStyle = SplashOverlay.currentStyle(this);
        SplashOverlay.Style[] styles = SplashOverlay.Style.values();
        long curDuration = SplashOverlay.currentDurationMs(this);
        long[] options = SplashOverlay.durationOptions();
        String[] titles = {"跟随启动", "2 秒", "3 秒", "5 秒"};
        String[] descs = {"服务就绪即淡出（最短 1.1 秒）", "开屏 logo 至少停留 2 秒",
                "开屏 logo 至少停留 3 秒", "开屏 logo 至少停留 5 秒"};
        int styleStart = 1;
        int durationHeader = styleStart + styles.length;
        int durationStart = durationHeader + 1;
        MenuSheet.Item[] items = new MenuSheet.Item[durationStart + options.length];
        int idx = 0;
        items[idx++] = MenuSheet.Item.header("开屏样式 · 爱哭小鬼出品");
        for (int i = 0; i < styles.length; i++) {
            items[idx++] = new MenuSheet.Item(String.valueOf(i + 1), styles[i].name, styles[i].desc,
                    "#EC4899", curStyle == styles[i] ? "当前" : null);
        }
        items[idx++] = MenuSheet.Item.header("开屏持续时间");
        for (int i = 0; i < options.length; i++) {
            items[idx++] = new MenuSheet.Item(String.valueOf(i + 1), titles[i], descs[i],
                    "#FF9F0A", curDuration == options[i] ? "当前" : null);
        }
        MenuSheet.show(this, "开屏设置", items, which -> {
            if (which >= styleStart && which < durationHeader) {
                SplashOverlay.Style chosen = styles[which - styleStart];
                SplashOverlay.saveStyle(this, chosen);
                Toast.makeText(this, "已切换为「" + chosen.name + "」，下次打开生效", Toast.LENGTH_SHORT).show();
            } else if (which >= durationStart && which < items.length) {
                int pos = which - durationStart;
                SplashOverlay.saveDurationMs(this, options[pos]);
                Toast.makeText(this, "已设为「" + titles[pos] + "」，下次打开生效", Toast.LENGTH_SHORT).show();
            }
        });
    }

    private void showThemeMenu() {
        int cur = ThemeUtil.mode(this);
        MenuSheet.show(this, "外观主题 · 原生页与后台同步", new MenuSheet.Item[]{
                new MenuSheet.Item("系", "跟随系统", "随手机系统浅色 / 深色自动切换", "#0088FF", cur == 0 ? "当前" : null),
                new MenuSheet.Item("亮", "浅色", "始终使用浅色界面", "#FF9F0A", cur == 1 ? "当前" : null),
                new MenuSheet.Item("暗", "深色", "始终使用深色界面，夜间更柔和", "#5E5CE6", cur == 2 ? "当前" : null)
        }, which -> {
            ThemeUtil.setMode(this, which);
            lastThemeDark = ThemeUtil.isDark(this);
            applyThemeUi();
            ThemeUtil.applyToWebView(this, webView);
        });
    }

    private void applyThemeUi() {
        applyIosStatusBar();
        rebuildTopBar();
        if (loading != null) {
            loading.setTextColor(ThemeUtil.text(this));
            loading.setBackgroundColor(ThemeUtil.bg(this));
        }
        if (webView != null) {
            boolean wp = WallpaperPrefs.load(this).enabled && (WallpaperPrefs.imageFile(this) != null || WallpaperPrefs.videoFile(this) != null);
            webView.setBackgroundColor(wp ? Color.TRANSPARENT : ThemeUtil.bg(this));
        }
        if (root != null && (videoBg == null || videoBg.getVisibility() != View.VISIBLE)) {
            root.setBackgroundColor(ThemeUtil.bg(this));
        }
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        checkSystemTheme();
    }

    /** 检测系统夜间模式变化并同步原生页与内置后台；定时轮询兜底部分机型不回调 uiMode 的情况。 */
    private void checkSystemTheme() {
        boolean dark = ThemeUtil.isDark(this);
        if (lastThemeDark != null && lastThemeDark == dark) return;
        lastThemeDark = dark;
        applyThemeUi();
        MenuSheet.dismissCurrent();
        syncWebTheme(dark);
    }

    private void syncWebTheme(boolean dark) {
        if (webView == null) return;
        String pref = ThemeUtil.webValue(this);
        webView.evaluateJavascript("(function(){try{localStorage.setItem('"
                + ThemeUtil.WEB_KEY + "','" + pref + "');}catch(e){}"
                + "document.documentElement.dataset.theme='" + (dark ? "dark" : "light") + "';"
                + "var L=window.__xyThemeListeners||[];for(var i=0;i<L.length;i++){"
                + "try{L[i]({matches:" + (dark ? "true" : "false") + "});}catch(e){}}})()", null);
    }

    private void exportDiagnostics() {
        showLoading("正在打包诊断信息…");
        new Thread(() -> {
            try {
                final File file = Diagnostics.build(this);
                mainHandler.post(() -> {
                    hideLoading();
                    Uri uri = FileShareProvider.uriFor(this, file);
                    Intent send = new Intent(Intent.ACTION_SEND);
                    send.setType("application/zip");
                    send.putExtra(Intent.EXTRA_STREAM, uri);
                    send.putExtra(Intent.EXTRA_SUBJECT, "闲鱼自动发货诊断包");
                    send.setClipData(ClipData.newRawUri("诊断包", uri));
                    send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    try {
                        startActivity(Intent.createChooser(send, "发送诊断包（发给作者排查问题）"));
                    } catch (Exception e) {
                        showError("分享失败", e.getMessage());
                    }
                });
            } catch (Exception e) {
                mainHandler.post(() -> {
                    hideLoading();
                    showError("导出失败", e.getMessage());
                });
            }
        }, "diagnostics").start();
    }

    /** 紧急暂停 / 恢复自动发货：暂停期间自动发货与自动回复都会积压，恢复后继续执行 */
    private void emergencyPauseDialog() {
        new Thread(() -> {
            try {
                final long until = ApiClient.fetchPausedUntil();
                mainHandler.post(() -> showPauseOptions(until));
            } catch (Exception e) {
                mainHandler.post(() -> showError("读取账号状态失败", e.getMessage()));
            }
        }, "pause-state").start();
    }

    private void showPauseOptions(long until) {
        boolean paused = until > System.currentTimeMillis() / 1000;
        String state = paused ? "已暂停至 "
                + new java.text.SimpleDateFormat("MM-dd HH:mm", java.util.Locale.CHINA)
                .format(new java.util.Date(until * 1000))
                : "当前正常自动发货中";
        MenuSheet.show(this, "紧急暂停 · " + state, new MenuSheet.Item[]{
                new MenuSheet.Item("半", "暂停 30 分钟", "临时改规则或处理订单", "#FF9F0A"),
                new MenuSheet.Item("时", "暂停 2 小时", "短暂离开手机", "#FF8D28"),
                new MenuSheet.Item("天", "暂停 24 小时", "最长暂停时长", "#FF3B30"),
                new MenuSheet.Item("复", "立即恢复自动发货", "积压订单会在恢复后继续处理", "#34C759")
        }, which -> {
            int[] minutes = {30, 120, 1440, 0};
            if (minutes[which] == 0 && !paused) {
                Toast.makeText(this, "当前并未暂停", Toast.LENGTH_SHORT).show();
                return;
            }
            applyPause(minutes[which]);
        });
    }

    private void applyPause(int minutes) {
        showLoading(minutes > 0 ? "正在暂停自动发货…" : "正在恢复自动发货…");
        new Thread(() -> {
            try {
                int n = ApiClient.pauseAll(minutes);
                long until = minutes > 0 ? System.currentTimeMillis() / 1000 + minutes * 60L : 0;
                getSharedPreferences("status", MODE_PRIVATE).edit().putLong("paused_until", until).apply();
                mainHandler.post(() -> {
                    hideLoading();
                    Toast.makeText(this, minutes > 0
                            ? "已暂停 " + n + " 个账号的自动发货（" + minutes + " 分钟）"
                            : "已恢复自动发货", Toast.LENGTH_LONG).show();
                    updateStatusUi();
                });
            } catch (Exception e) {
                mainHandler.post(() -> {
                    hideLoading();
                    showError("操作失败", e.getMessage());
                });
            }
        }, "pause-apply").start();
    }

    private void showHangSettings() {
        final SharedPreferences sp = getSharedPreferences("app", MODE_PRIVATE);
        final String[] keys = {"quiet_hours", "daily_restart", "keep_awake", "stock_alert"};
        String[] on = {"开", "开", "开", "开"};
        for (int i = 0; i < keys.length; i++) if (!sp.getBoolean(keys[i], true)) on[i] = "关";
        MenuSheet.show(this, "挂机设置", new MenuSheet.Item[]{
                new MenuSheet.Item("静", "夜间免打扰", "0:00–7:00 异常提醒不响铃", "#5E5CE6", on[0]),
                new MenuSheet.Item("重", "每日自动重启", "凌晨 4 点重启服务清内存", "#0088FF", on[1]),
                new MenuSheet.Item("醒", "保持 CPU 唤醒", "防息屏断连，略耗电", "#FF9F0A", on[2]),
                new MenuSheet.Item("库", "卡密库存提醒", "剩余 ≤5 条时通知补货", "#34C759", on[3])
        }, which -> {
            boolean cur = sp.getBoolean(keys[which], true);
            sp.edit().putBoolean(keys[which], !cur).apply();
            showHangSettings();
        });
    }

    /**
     * Android WebView 不提供可用的 Web Notification API，上游聊天页的「浏览器提醒」开关会被禁用。
     * 在主页面注入兼容层，把网页通知转成 App 的原生通知，使该开关可用。
     */
    private static final String NOTIFICATION_SHIM_JS =
            "(function(){if(window.__xyNotifShim)return;window.__xyNotifShim=true;"
                    + "function XyNotification(title,opts){"
                    + "var body=(opts&&opts.body)||'';"
                    + "try{if(window.XianyuStatus)window.XianyuStatus.onBrowserNotify(String(title||''),String(body));}catch(e){}"
                    + "this.onclick=null;this.close=function(){};}"
                    + "Object.defineProperty(XyNotification,'permission',{configurable:true,get:function(){return 'granted';}});"
                    + "XyNotification.requestPermission=function(cb){"
                    + "if(typeof cb==='function')setTimeout(function(){cb('granted');},0);"
                    + "return Promise.resolve('granted');};"
                    + "Object.defineProperty(window,'Notification',{configurable:true,writable:true,value:XyNotification});"
                    + "})();";

    private static final String STATS_JS =
            "(function(){if(window.__xyStatTimer)return;"
                    + "window.__xyStatTimer=setInterval(function(){"
                    + "var d=new Date(),p=function(n){return n<10?'0'+n:''+n};"
                    + "var s=d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate());"
                    + "fetch('/api/v1/analytics/orders?start_date='+s+'&end_date='+s+'&timezone_offset_minutes='+(-d.getTimezoneOffset()))"
                    + ".then(function(r){return r.json()})"
                    + ".then(function(j){var n=(j.revenue_stats&&j.revenue_stats.total_orders)||"
                    + "(j.data&&j.data.revenue_stats&&j.data.revenue_stats.total_orders)||0;"
                    + "if(window.XianyuStatus)window.XianyuStatus.onTodayCount(n)})"
                    + ".catch(function(){})},10000);})();";

    /** 拦截首页 HTML，在 <head> 内注入 Web Notification 兼容脚本。 */
    /** 拦截本地 /wallpaper 与 /wallpaper_video 请求，直接从 App 私有目录返回图片或动态视频（支持 Range）。 */
    private WebResourceResponse serveWallpaper(WebResourceRequest request) {
        if (request == null || request.getUrl() == null) return null;
        Uri u = request.getUrl();
        if (!"http".equalsIgnoreCase(u.getScheme()) || !"127.0.0.1".equals(u.getHost())) return null;
        String path = u.getPath();
        boolean video = "/wallpaper_video".equals(path);
        if (!"/wallpaper".equals(path) && !video) return null;
        File file = video ? WallpaperPrefs.videoFile(this) : WallpaperPrefs.imageFile(this);
        if (file == null) return new WebResourceResponse("image/png", null, WallpaperPrefs.placeholder());
        String mime = WallpaperPrefs.mimeOf(file);
        Map<String, String> headers = new HashMap<>();
        headers.put("Accept-Ranges", "bytes");
        headers.put("Cache-Control", "no-store");
        long total = file.length();
        long start = 0;
        long end = total - 1;
        int status = 200;
        String range = request.getRequestHeaders() != null ? request.getRequestHeaders().get("Range") : null;
        if (range != null && range.startsWith("bytes=")) {
            try {
                String spec = range.substring(6).split(",")[0].trim();
                if (spec.startsWith("-")) {
                    start = Math.max(0, total - Long.parseLong(spec.substring(1)));
                } else {
                    int dash = spec.indexOf('-');
                    start = Long.parseLong(dash < 0 ? spec : spec.substring(0, dash));
                    if (dash >= 0 && !spec.substring(dash + 1).trim().isEmpty()) {
                        end = Math.min(end, Long.parseLong(spec.substring(dash + 1).trim()));
                    }
                }
                if (start >= 0 && start <= end && start < total) {
                    status = 206;
                    headers.put("Content-Range", "bytes " + start + "-" + end + "/" + total);
                } else {
                    status = 416;
                }
            } catch (Exception ignored) {
                status = 200;
            }
        }
        if (status == 416) {
            headers.put("Content-Range", "bytes */" + total);
            return new WebResourceResponse(mime, null, 416, "Range Not Satisfiable", headers, WallpaperPrefs.placeholder());
        }
        try {
            FileInputStream in = new FileInputStream(file);
            if (start > 0) {
                long skipped = 0;
                while (skipped < start) {
                    long n = in.skip(start - skipped);
                    if (n <= 0) break;
                    skipped += n;
                }
            }
            headers.put("Content-Length", String.valueOf(end - start + 1));
            return new WebResourceResponse(mime, null, status, status == 206 ? "Partial Content" : "OK", headers, in);
        } catch (Exception e) {
            return null;
        }
    }

    private WebResourceResponse injectNotificationShim(WebResourceRequest request) {
        if (request == null || request.getUrl() == null) return null;
        Uri u = request.getUrl();
        String path = u.getPath();
        if (path == null || !("/".equals(path) || path.endsWith(".html"))) return null;
        if (!"http".equalsIgnoreCase(u.getScheme()) || !"127.0.0.1".equals(u.getHost())) return null;
        try {
            URLConnection conn = new URL(u.toString()).openConnection();
            conn.setConnectTimeout(4000);
            conn.setReadTimeout(6000);
            String enc = conn.getContentEncoding();
            if (enc != null && !"identity".equalsIgnoreCase(enc) && !"gzip".equalsIgnoreCase(enc)) return null;
            byte[] raw;
            try (InputStream in = conn.getInputStream()) {
                ByteArrayOutputStream bos = new ByteArrayOutputStream();
                byte[] buf = new byte[8192];
                int n;
                while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
                raw = bos.toByteArray();
            }
            if (enc != null && "gzip".equalsIgnoreCase(enc)) {
                try (GZIPInputStream gz = new GZIPInputStream(new ByteArrayInputStream(raw))) {
                    ByteArrayOutputStream bos = new ByteArrayOutputStream();
                    byte[] buf = new byte[8192];
                    int n;
                    while ((n = gz.read(buf)) > 0) bos.write(buf, 0, n);
                    raw = bos.toByteArray();
                }
            }
            String html = new String(raw, "UTF-8");
            if (html.contains("__xyNotifShim")) return null;
            int idx = html.indexOf("</head>");
            if (idx < 0) return null;
            html = html.substring(0, idx) + "<script>" + ThemeUtil.preInjectJs(this) + NOTIFICATION_SHIM_JS + "</script>" + html.substring(idx);
            return new WebResourceResponse("text/html", "utf-8",
                    new ByteArrayInputStream(html.getBytes("UTF-8")));
        } catch (Exception e) {
            return null;
        }
    }

    private void injectStats(WebView view) {
        try {
            view.evaluateJavascript(STATS_JS, null);
        } catch (Exception ignored) {
        }
    }

    /** 读取 APK 的权威版本号，避免服务端未注入构建信息时显示 dev/unknown。 */
    private String appVersionName() {
        try {
            android.content.pm.PackageInfo info = getPackageManager().getPackageInfo(getPackageName(), 0);
            return info.versionName == null ? "" : info.versionName;
        } catch (Exception ignored) {
            return "";
        }
    }

    /** 把 APK 的权威版本号注入网页，作为前端展示运行版本的兜底来源。 */
    private void injectAppVersion(WebView view) {
        try {
            String js = "try{window.__XY_APP_VERSION__=" + org.json.JSONObject.quote(appVersionName()) + ";}catch(e){}";
            view.evaluateJavascript(js, null);
        } catch (Exception ignored) {
        }
    }

    /** cellularLabel 尽量读取移动数据代际（5G / 4G / 3G），无权限或未知时统一显示「流量」。 */
    private String cellularLabel() {
        try {
            TelephonyManager tm = (TelephonyManager) getSystemService(Context.TELEPHONY_SERVICE);
            int type = tm != null ? tm.getDataNetworkType() : TelephonyManager.NETWORK_TYPE_UNKNOWN;
            if (type == TelephonyManager.NETWORK_TYPE_NR) return "5G";
            if (type == TelephonyManager.NETWORK_TYPE_LTE || type == TelephonyManager.NETWORK_TYPE_IWLAN) return "4G";
            if (type == TelephonyManager.NETWORK_TYPE_HSPAP || type == TelephonyManager.NETWORK_TYPE_HSDPA
                    || type == TelephonyManager.NETWORK_TYPE_HSUPA || type == TelephonyManager.NETWORK_TYPE_UMTS
                    || type == TelephonyManager.NETWORK_TYPE_EVDO_0 || type == TelephonyManager.NETWORK_TYPE_EVDO_A
                    || type == TelephonyManager.NETWORK_TYPE_EVDO_B || type == TelephonyManager.NETWORK_TYPE_EHRPD
                    || type == TelephonyManager.NETWORK_TYPE_CDMA || type == TelephonyManager.NETWORK_TYPE_1xRTT) return "3G";
            if (type == TelephonyManager.NETWORK_TYPE_GPRS || type == TelephonyManager.NETWORK_TYPE_EDGE) return "2G";
        } catch (Exception ignored) {
        }
        return "流量";
    }

    /** cellularConnected 用 TelephonyManager 兜底判断移动数据是否已连接。 */
    private boolean cellularConnected() {
        try {
            TelephonyManager tm = (TelephonyManager) getSystemService(Context.TELEPHONY_SERVICE);
            return tm != null && tm.getDataState() == TelephonyManager.DATA_CONNECTED;
        } catch (Exception ignored) {
            return false;
        }
    }

    /** currentNetworkJson 基于系统网络能力返回真实制式：WiFi / 流量（含 4G、5G）/ 有线 / 离线。 */
    private String currentNetworkJson() {
        String kind = "unknown";
        String label = "网络";
        try {
            ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            Network active = cm != null ? cm.getActiveNetwork() : null;
            NetworkCapabilities caps = active != null && cm != null ? cm.getNetworkCapabilities(active) : null;
            // 默认网络未具备 INTERNET 能力时（例如 WiFi 已连接但无外网、流量仍在承载上网），
            // 遍历全部网络找出真正在上网的那一条，避免用流量却判成「网络」或 WiFi。
            if (cm != null && (caps == null || !caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET))) {
                Network[] all = cm.getAllNetworks();
                if (all != null) {
                    for (Network n : all) {
                        NetworkCapabilities nc = cm.getNetworkCapabilities(n);
                        if (nc != null && nc.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)) {
                            caps = nc;
                            break;
                        }
                    }
                }
            }
            if (caps != null) {
                if (caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) {
                    kind = "wifi";
                    label = "WiFi";
                } else if (caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)) {
                    kind = "cellular";
                    label = cellularLabel();
                } else if (caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)) {
                    kind = "ethernet";
                    label = "有线";
                } else if (caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)) {
                    kind = "unknown";
                    label = "已联网";
                }
            }
            if ("unknown".equals(kind) && cellularConnected()) {
                kind = "cellular";
                label = cellularLabel();
            }
        } catch (Exception ignored) {
        }
        try {
            return new JSONObject().put("kind", kind).put("label", label).toString();
        } catch (Exception ignored) {
            return "{\"kind\":\"unknown\",\"label\":\"网络\"}";
        }
    }

    /** registerNetworkMonitor 监听默认网络变化，保证 WiFi 与流量切换时角标立即变化。 */
    private void registerNetworkMonitor() {
        try {
            ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return;
            lastNetworkJson = currentNetworkJson();
            networkCallback = new ConnectivityManager.NetworkCallback() {
                @Override public void onAvailable(Network network) { notifyNetworkType(); }
                @Override public void onCapabilitiesChanged(Network network, NetworkCapabilities caps) { notifyNetworkType(); }
                @Override public void onLost(Network network) { notifyNetworkType(); }
            };
            cm.registerDefaultNetworkCallback(networkCallback);
        } catch (Exception ignored) {
            networkCallback = null;
        }
    }

    /** unregisterNetworkMonitor 在页面销毁时注销网络监听，避免泄漏。 */
    private void unregisterNetworkMonitor() {
        if (networkCallback == null) return;
        try {
            ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm != null) cm.unregisterNetworkCallback(networkCallback);
        } catch (Exception ignored) {
        }
        networkCallback = null;
    }

    /** notifyNetworkType 把最新网络制式推送给当前网页。 */
    private void notifyNetworkType() {
        lastNetworkJson = currentNetworkJson();
        mainHandler.post(() -> {
            if (webView == null) return;
            try {
                webView.evaluateJavascript(
                        "try{window.XianyuNetworkCallback&&XianyuNetworkCallback(" + JSONObject.quote(lastNetworkJson) + ");}catch(e){}", null);
            } catch (Exception ignored) {
            }
        });
    }

    /** injectNetworkType 在页面加载完成后补发最近一次网络状态，避免首屏显示占位文案。 */
    private void injectNetworkType(WebView view) {
        try {
            lastNetworkJson = currentNetworkJson();
            view.evaluateJavascript(
                    "try{window.XianyuNetworkCallback&&XianyuNetworkCallback(" + JSONObject.quote(lastNetworkJson) + ");}catch(e){}", null);
        } catch (Exception ignored) {
        }
    }

    public class StatusBridge {
        @JavascriptInterface
        public String networkType() {
            lastNetworkJson = currentNetworkJson();
            return lastNetworkJson;
        }

        @JavascriptInterface
        public void onBrowserNotify(String title, String body) {
            AlertCenter.notifyMessage(MainActivity.this, title, body);
        }

        @JavascriptInterface
        public void onTodayCount(int count) {
            SharedPreferences sp = getSharedPreferences("status", MODE_PRIVATE);
            String today = new java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.CHINA)
                    .format(new java.util.Date());
            sp.edit().putString("today_date", today).putInt("today_count", count).apply();
            mainHandler.post(() -> {
                updateStatusUi();
                XianyuWidget.refresh(MainActivity.this);
            });
        }

        /** 网页激活或移除授权后通知原生立即刷新顶栏套餐徽章。 */
        @JavascriptInterface
        public void onLicenseChanged() {
            mainHandler.post(() -> refreshPlanBadge());
        }

        /** 供网页主题同步脚本读取原生当前是否为深色（跟随系统时即系统夜间模式）。 */
        @JavascriptInterface
        public boolean isDarkTheme() {
            return ThemeUtil.isDark(MainActivity.this);
        }

        /** 供「运行版本」读取 APK 的权威版本号，避免显示 dev/unknown。 */
        @JavascriptInterface
        public String appVersion() {
            return appVersionName();
        }

        /** 供网页「跟随壁纸」主题读取壁纸明暗建议：1 深色、0 浅色、-1 无可用壁纸。 */
        @JavascriptInterface
        public int wallpaperDark() {
            Boolean dark = WallpaperPrefs.wallpaperDark(MainActivity.this);
            return dark == null ? -1 : (dark ? 1 : 0);
        }

        /** 网页登录勾选「记住账号密码」后同步给原生本地服务客户端，避免后台改密后原生功能 401。 */
        @JavascriptInterface
        public void onAdminCredentials(final String username, final String pass) {
            SharedPreferences sp = getSharedPreferences("app", MODE_PRIVATE);
            if (pass == null || pass.trim().isEmpty()) {
                sp.edit().remove("admin_password").apply();
            } else {
                sp.edit().putString("admin_password", pass.trim()).apply();
            }
            ApiClient.resetSession();
        }

        /** 网页后台内切换主题时回写原生偏好，保证菜单与后台一致。 */
        @JavascriptInterface
        public void onThemePreference(final String pref) {
            int mode;
            if ("light".equals(pref)) mode = 1;
            else if ("dark".equals(pref)) mode = 2;
            else if ("wallpaper".equals(pref)) mode = 3;
            else mode = 0;
            runOnUiThread(() -> {
                if (ThemeUtil.mode(MainActivity.this) == mode) return;
                ThemeUtil.setMode(MainActivity.this, mode);
                applyThemeUi();
                // 选择「跟随壁纸」后弹一句提示，让用户知道界面深浅是按壁纸亮度判定出来的。
                if (mode == 3) {
                    Boolean wd = WallpaperPrefs.wallpaperDark(MainActivity.this);
                    String tip = wd == null ? "未设置自定义壁纸，按系统深浅显示"
                            : (wd ? "当前壁纸判定为深色，已按深色显示" : "当前壁纸判定为浅色，已按浅色显示");
                    Toast.makeText(MainActivity.this, tip, Toast.LENGTH_SHORT).show();
                }
            });
        }
    }

    /** 供网页「自定义壁纸」面板调用：选图、读写参数、立即应用与移除。 */
    public class WallpaperBridge {
        @JavascriptInterface
        public String getConfig() {
            return WallpaperPrefs.load(MainActivity.this).toJsonString(MainActivity.this);
        }

        @JavascriptInterface
        public void pick() {
            runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                    intent.setType("image/*");
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    startActivityForResult(Intent.createChooser(intent, "选择壁纸图片"), REQ_PICK_WALLPAPER);
                } catch (Exception e) {
                    Toast.makeText(MainActivity.this, "无法打开相册，请检查是否安装了文件选择器", Toast.LENGTH_SHORT).show();
                }
            });
        }

        /** pickVideo 调起系统文件选择器挑选动态壁纸视频（mp4 / webm，限 20MB）。 */
        @JavascriptInterface
        public void pickVideo() {
            runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                    intent.setType("video/*");
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    startActivityForResult(Intent.createChooser(intent, "选择动态壁纸视频"), REQ_PICK_VIDEO_WALLPAPER);
                } catch (Exception e) {
                    Toast.makeText(MainActivity.this, "无法打开视频选择器，请检查是否安装了文件选择器", Toast.LENGTH_SHORT).show();
                }
            });
        }

        /** switchMedia 在已上传的图片与视频之间切换，无需重新上传。 */
        @JavascriptInterface
        public boolean switchMedia(final String media) {
            boolean ok = WallpaperPrefs.switchMedia(MainActivity.this, media);
            if (ok) runOnUiThread(() -> {
                applyWallpaper();
                if (ThemeUtil.mode(MainActivity.this) == 3) applyThemeUi();
            });
            return ok;
        }

        @JavascriptInterface
        public void setConfig(final String json) {
            WallpaperPrefs.Config c = WallpaperPrefs.Config.fromJson(json);
            WallpaperPrefs.save(MainActivity.this, c);
            runOnUiThread(() -> {
                applyWallpaper();
                if (ThemeUtil.mode(MainActivity.this) == 3) applyThemeUi();
            });
        }

        @JavascriptInterface
        public void clear() {
            WallpaperPrefs.clear(MainActivity.this);
            runOnUiThread(() -> {
                applyWallpaper();
                if (ThemeUtil.mode(MainActivity.this) == 3) applyThemeUi();
            });
        }
    }

    /** 供网页底栏「更多」抽屉调用：原生工具入口、自动备份状态与新版提示。 */
    public class ToolsBridge {
        /** updateAvailable 返回静默检查缓存的新版本号，无新版时返回空字符串。 */
        @JavascriptInterface
        public String updateAvailable() {
            return UpdateChecker.availableVersion(MainActivity.this);
        }

        /** backupState 返回自动备份当前配置的 JSON，供抽屉展示开启状态与上次备份时间。 */
        @JavascriptInterface
        public String backupState() {
            boolean enabled = AutoBackup.isEnabled(MainActivity.this);
            int days = AutoBackup.intervalDays(MainActivity.this);
            long lastAt = AutoBackup.lastBackupAt(MainActivity.this);
            return "{\"enabled\":" + enabled + ",\"days\":" + days + ",\"lastAt\":" + lastAt + "}";
        }

        /** open 按入口标识打开对应的原生页面或弹窗，必须在主线程执行。 */
        @JavascriptInterface
        public void open(final String key) {
            runOnUiThread(() -> handleNativeTool(key));
        }
    }

    /** fitVideoCover 按 cover 方式缩放视频帧，保证铺满整个屏幕不变形。 */
    private void fitVideoCover(int vw, int vh) {
        if (videoBg == null || vw <= 0 || vh <= 0) return;
        int w = videoBg.getWidth();
        int h = videoBg.getHeight();
        if (w <= 0 || h <= 0) return;
        float scale = Math.max((float) w / vw, (float) h / vh);
        Matrix matrix = new Matrix();
        matrix.setScale(scale, scale);
        matrix.postTranslate((w - vw * scale) / 2f, (h - vh * scale) / 2f);
        videoBg.setTransform(matrix);
    }

    /** stopWallpaperPlayer 释放原生视频壁纸播放器。 */
    private void stopWallpaperPlayer() {
        MediaPlayer mp = wallpaperPlayer;
        wallpaperPlayer = null;
        if (mp == null) return;
        try {
            mp.setOnPreparedListener(null);
            mp.setOnErrorListener(null);
            mp.setOnVideoSizeChangedListener(null);
            mp.stop();
        } catch (Exception ignored) {
        }
        try {
            mp.release();
        } catch (Exception ignored) {
        }
    }

    /** startWallpaperPlayer 用原生 MediaPlayer 静音无限循环播放本地壁纸视频。 */
    private void startWallpaperPlayer(File file) {
        stopWallpaperPlayer();
        SurfaceTexture st = videoBg != null ? videoBg.getSurfaceTexture() : null;
        if (st == null) return;
        MediaPlayer mp = new MediaPlayer();
        try {
            wallpaperPlayer = mp;
            mp.setDataSource(file.getAbsolutePath());
            mp.setSurface(new Surface(st));
            mp.setLooping(true);
            mp.setVolume(0f, 0f);
            mp.setOnVideoSizeChangedListener((media, w, h) -> fitVideoCover(w, h));
            mp.setOnPreparedListener(media -> {
                fitVideoCover(media.getVideoWidth(), media.getVideoHeight());
                try {
                    media.start();
                } catch (Exception ignored) {
                }
            });
            mp.setOnErrorListener((media, what, extra) -> {
                android.util.Log.w("XianyuWallpaper", "native playback error what=" + what + " extra=" + extra);
                stopWallpaperPlayer();
                if (videoCompatTries < 1) {
                    videoCompatTries++;
                    WallpaperVideoCompat.ensureCompatible(this, file, true,
                            result -> handleVideoCompatResult(result, false));
                }
                return true;
            });
            mp.prepareAsync();
        } catch (Exception e) {
            android.util.Log.w("XianyuWallpaper", "start native video wallpaper failed", e);
            stopWallpaperPlayer();
            if (videoCompatTries < 1) {
                videoCompatTries++;
                WallpaperVideoCompat.ensureCompatible(this, file, true,
                        result -> handleVideoCompatResult(result, false));
            }
        }
    }

    /** syncWallpaperVideoLayer 依据壁纸配置显示/隐藏原生视频层并同步透明度、模糊与循环播放。 */
    private void syncWallpaperVideoLayer() {
        if (videoBg == null || root == null) return;
        WallpaperPrefs.Config c = WallpaperPrefs.load(this);
        File file = WallpaperPrefs.videoFile(this);
        boolean active = c.enabled && "video".equals(c.media) && file != null;
        if (!active) {
            videoBg.setVisibility(View.GONE);
            root.setBackgroundColor(ThemeUtil.bg(this));
            playingVideoKey = null;
            videoCompatTries = 0;
            stopWallpaperPlayer();
            return;
        }
        videoBg.setVisibility(View.VISIBLE);
        root.setBackgroundColor(Color.TRANSPARENT);
        videoBg.setAlpha(Math.max(0.05f, Math.min(1f, c.opacity / 100f)));
        if (Build.VERSION.SDK_INT >= 31) {
            try {
                float blur = c.blur > 0 ? c.blur * 2f : 0f;
                videoBg.setRenderEffect(blur > 0
                        ? android.graphics.RenderEffect.createBlurEffect(blur, blur, android.graphics.Shader.TileMode.CLAMP)
                        : null);
            } catch (Exception ignored) {
            }
        }
        String key = file.getAbsolutePath() + ":" + c.version;
        if (!key.equals(playingVideoKey) && videoBg.getSurfaceTexture() != null) {
            playingVideoKey = key;
            videoCompatTries = 0;
            startWallpaperPlayer(file);
        }
    }

    /** handleVideoCompatResult 统一处理视频兼容结果：转码成功自动重播，彻底不支持时回退静态壁纸。 */
    private void handleVideoCompatResult(WallpaperVideoCompat.Result result, boolean fromPick) {
        if (result == null) return;
        if (!result.ok) {
            Toast.makeText(this, result.message, Toast.LENGTH_LONG).show();
            WallpaperPrefs.Config c = WallpaperPrefs.load(this);
            if (WallpaperPrefs.imageFile(this) != null) c.media = "image";
            else c.enabled = false;
            c.version++;
            WallpaperPrefs.save(this, c);
            playingVideoKey = null;
            applyWallpaper();
            return;
        }
        playingVideoKey = null;
        applyWallpaper();
        if (fromPick) {
            Toast.makeText(this, result.converted ? "动态壁纸已应用（" + result.message + "）" : "动态壁纸已应用",
                    Toast.LENGTH_SHORT).show();
        } else if (result.converted) {
            Toast.makeText(this, result.message, Toast.LENGTH_SHORT).show();
        }
    }

    private void applyWallpaper() {
        syncWallpaperVideoLayer();
        applyThemeUi();
        WallpaperPrefs.inject(this, webView);
        webView.evaluateJavascript("window.XianyuWallpaperCallback&&XianyuWallpaperCallback()", null);
    }

    private void startStatusTicker() {
        if (statusTicker != null) mainHandler.removeCallbacks(statusTicker);
        statusTicker = new Runnable() {
            @Override
            public void run() {
                new Thread(() -> {
                    boolean ok = checkHealth();
                    mainHandler.post(() -> {
                        checkSystemTheme();
                        serviceOnline = ok;
                        updateStatusUi();
                        if (ok && pageError && !maintaining && webView != null) {
                            showLoading("服务已恢复，正在加载后台…");
                            webView.loadUrl(HOME_URL);
                        }
                    });
                }, "status-check").start();
                mainHandler.postDelayed(this, 3000);
            }
        };
        mainHandler.post(statusTicker);
    }

    private void updateStatusUi() {
        if (statusLine == null) return;
        SharedPreferences sp = getSharedPreferences("status", MODE_PRIVATE);
        String today = new java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.CHINA)
                .format(new java.util.Date());
        boolean isToday = today.equals(sp.getString("today_date", ""));
        int count = isToday ? sp.getInt("today_count", 0) : 0;
        String amount = isToday ? sp.getString("today_amount", "0.00") : "0.00";
        int issues = sp.getInt("issue_count", 0);
        boolean paused = sp.getLong("paused_until", 0) > System.currentTimeMillis() / 1000;
        boolean compacting = new File(new File(getFilesDir(), "data"), "xianyu_data.db.compacting").exists();
        final boolean dark = ThemeUtil.isDark(this);
        if (maintaining) {
            statusLine.setText("○ 配置维护中 · 服务稍后自动恢复");
            setStatusTone(Color.parseColor(dark ? "#FF9F0A" : "#B25000"),
                    Color.parseColor(dark ? "#3A2A12" : "#FFF4E5"));
        } else if (compacting) {
            statusLine.setText("○ 正在清理数据库 · 首次可能需要几分钟");
            setStatusTone(Color.parseColor(dark ? "#FF9F0A" : "#B25000"),
                    Color.parseColor(dark ? "#3A2A12" : "#FFF4E5"));
        } else if (serviceOnline) {
            statusLine.setText("● 在线 · 今日 " + count + " 单");
            setStatusTone(Color.parseColor(dark ? "#30D158" : "#248A3D"),
                    Color.parseColor(dark ? "#123322" : "#E9F8EF"));
        } else {
            statusLine.setText("○ 本地服务未响应 · 正在重启");
            setStatusTone(Color.parseColor(dark ? "#FF453A" : "#D70015"),
                    Color.parseColor(dark ? "#3A1C1A" : "#FFEBE9"));
        }
        if (alertBar != null) {
            StringBuilder ab = new StringBuilder();
            if (issues > 0) ab.append("⚠ ").append(issues).append(" 单异常待处理");
            if (paused) {
                if (ab.length() > 0) ab.append("  ·  ");
                long until = sp.getLong("paused_until", 0);
                ab.append("⏸ 已暂停自动发货（")
                        .append(new java.text.SimpleDateFormat("HH:mm", java.util.Locale.CHINA)
                                .format(new java.util.Date(until * 1000)))
                        .append(" 恢复）");
            }
            if (ab.length() > 0) {
                ab.append("   点击处理 ›");
                alertBar.setText(ab.toString());
                alertBar.setVisibility(View.VISIBLE);
            } else {
                alertBar.setVisibility(View.GONE);
            }
        }
    }

    private void showAbout() {
        String ver = "1.1.18";
        try {
            ver = getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
        } catch (Exception ignored) {
        }
        MenuSheet.show(this, "关于 · 独立版 v" + ver, new MenuSheet.Item[]{
                new MenuSheet.Item("鱼", "闲鱼：爱哭小鬼", "作者联系方式 · 点此复制闲鱼号", "#0088FF"),
                new MenuSheet.Item("源", "开源许可", "基于 xiaohuangyu-assistant（Apache-2.0）", "#8E8E93")
        }, which -> {
            if (which == 0) {
                ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                if (cm != null) cm.setPrimaryClip(ClipData.newPlainText("闲鱼号", AUTHOR_XIANYU));
                Toast.makeText(this, "已复制作者闲鱼号：" + AUTHOR_XIANYU, Toast.LENGTH_SHORT).show();
            } else if (which == 1) {
                ThemeUtil.dialogBuilder(this)
                        .setTitle("开源许可")
                        .setMessage("内核基于 Fangyuan-fyyyy/xiaohuangyu-assistant（Apache-2.0 许可）二次封装，安卓外壳由本 App 独立实现。\n\n原项目地址：github.com/Fangyuan-fyyyy/xiaohuangyu-assistant\n作者闲鱼：爱哭小鬼")
                        .setPositiveButton("知道了", null)
                        .show();
            }
        });
    }

    private void doBackup() {
        if (Build.VERSION.SDK_INT <= Build.VERSION_CODES.P
                && checkSelfPermission(android.Manifest.permission.WRITE_EXTERNAL_STORAGE)
                != PackageManager.PERMISSION_GRANTED) {
            pendingAfterStorage = this::doBackup;
            requestPermissions(new String[]{android.Manifest.permission.WRITE_EXTERNAL_STORAGE}, REQ_WRITE_STORAGE);
            return;
        }
        maintaining = true;
        updateStatusUi();
        showLoading("正在备份配置…\n服务会短暂暂停，完成后自动恢复");
        stopServerAndWait(() -> new Thread(() -> {
            try {
                String name = ConfigBackup.backup(this, getFilesDir());
                String note = ConfigBackup.lastLocationNote;
                mainHandler.post(() -> {
                    lastBackupName = name;
                    showLoading("备份完成，正在恢复服务…");
                    startServer();
                    waitServerReady(() -> ThemeUtil.dialogBuilder(this)
                            .setTitle("备份成功")
                            .setMessage("已保存：\n" + name
                                    + (note == null ? "（手机「下载」目录）" : "\n" + note)
                                    + "\n\n换机或重装 App 后，可用「一键恢复配置」导入；"
                                    + "也可以点「分享」直接发到微信 / QQ 保存。")
                            .setPositiveButton("分享到微信 / QQ", (dialog, which) -> shareBackup(name))
                            .setNegativeButton("知道了", null)
                            .show());
                });
            } catch (Exception e) {
                android.util.Log.e("XianyuBackup", "backup failed", e);
                mainHandler.post(() -> {
                    showLoading("备份失败，正在恢复服务…");
                    startServer();
                    showError("备份失败", friendlyBackupError(e));
                    waitServerReady(null);
                });
            }
        }, "backup-task").start());
    }

    private String friendlyBackupError(Exception e) {
        String msg = e == null ? "" : String.valueOf(e.getMessage());
        if (msg.contains("Permission") || msg.contains("权限")) {
            return "无法写入手机「下载」目录，请检查存储权限或剩余空间后重试。\n\n" + msg;
        }
        if (msg.contains("空间") || msg.contains("ENOSPC") || msg.contains("No space")) {
            return "手机存储空间不足，请清理后重试。\n\n" + msg;
        }
        return "打包配置时出错：" + msg + "\n\n原有配置未受影响，可重试或导出诊断包联系作者。";
    }

    private void shareBackup(String name) {
        File f = ConfigBackup.latestShareFile(this, name);
        if (f == null) {
            showError("分享失败", "备份文件已不在缓存中，请到「下载」目录里手动发送。");
            return;
        }
        Uri uri = FileShareProvider.uriFor(this, f);
        Intent send = new Intent(Intent.ACTION_SEND);
        send.setType("application/zip");
        send.putExtra(Intent.EXTRA_STREAM, uri);
        send.putExtra(Intent.EXTRA_SUBJECT, "闲鱼自动发货配置备份");
        send.setClipData(ClipData.newRawUri("备份", uri));
        send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        try {
            startActivity(Intent.createChooser(send, "分享备份到"));
        } catch (Exception e) {
            showError("分享失败", e.getMessage());
        }
    }

    private void confirmRestore() {
        ThemeUtil.dialogBuilder(this)
                .setTitle("恢复配置")
                .setMessage("恢复会覆盖当前所有账号、发货库存和规则；恢复前会自动为当前配置留一份快照到「下载」目录。\n请在接下来的文件选择器中选中备份 zip 文件：\n· 手机保存的：在「下载」目录\n· 微信收到的：在选择器里点「微信」或右上角搜索文件名\n· QQ 收到的：点「QQ」目录")
                .setPositiveButton("选择备份文件", (dialog, which) -> {
                    Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType("*/*");
                    try {
                        startActivityForResult(intent, REQ_OPEN_BACKUP);
                    } catch (Exception e) {
                        showError("无法打开文件选择器", e.getMessage());
                    }
                })
                .setNegativeButton("取消", null)
                .show();
    }

    private void stopServerAndWait(Runnable next) {
        getSharedPreferences("app", MODE_PRIVATE).edit()
                .putLong("maintenance_until", System.currentTimeMillis() + 5L * 60 * 1000).apply();
        stopService(new Intent(this, ServerService.class));
        new Thread(() -> {
            for (int i = 0; i < 60 && checkHealth(); i++) {
                try {
                    Thread.sleep(250);
                } catch (InterruptedException ignored) {
                }
            }
            if (checkHealth()) {
                // 极少数情况下 stopService 与服务启动竞态，补停一次
                mainHandler.post(() -> stopService(new Intent(MainActivity.this, ServerService.class)));
                try {
                    Thread.sleep(1500);
                } catch (InterruptedException ignored) {
                }
            }
            try {
                Thread.sleep(600);
            } catch (InterruptedException ignored) {
            }
            mainHandler.post(next);
        }, "stop-server").start();
    }

    /** 等待本地服务恢复并重新加载后台页面，期间保留友好遮罩，避免露出 ERR_CONNECTION_REFUSED 错误页 */
    private void waitServerReady(Runnable onReady) {
        new Thread(() -> {
            boolean ok = false;
            for (int i = 0; i < 120; i++) {
                if (checkHealth()) {
                    ok = true;
                    break;
                }
                try {
                    Thread.sleep(500);
                } catch (InterruptedException ignored) {
                    break;
                }
            }
            final boolean ready = ok;
            mainHandler.post(() -> {
                if (ready) {
                    serviceOnline = true;
                    maintaining = false;
                    updateStatusUi();
                    showLoading("服务已恢复，正在加载后台…");
                    if (webView != null) {
                        webView.loadUrl(HOME_URL);
                        mainHandler.postDelayed(() -> {
                            if (!maintaining && loading != null && loading.getVisibility() == View.VISIBLE
                                    && "服务已恢复，正在加载后台…".equals(loading.getText().toString())) {
                                hideLoading();
                            }
                        }, 6000);
                    } else {
                        hideLoading();
                    }
                } else {
                    maintaining = false;
                    getSharedPreferences("app", MODE_PRIVATE).edit().putLong("maintenance_until", 0).apply();
                    updateStatusUi();
                    showLoading("服务恢复超时，请点右上角「刷新」重试");
                }
                if (onReady != null) onReady.run();
            });
        }, "wait-server-ready").start();
    }

    private void showError(String title, String message) {
        ThemeUtil.dialogBuilder(this)
                .setTitle(title)
                .setMessage(message == null ? "未知错误" : message)
                .setPositiveButton("知道了", null)
                .show();
    }

    // fileChooserCallback 保存 WebView 文件选择器回调，用于聊天发送图片等 <input type=file> 场景。
    private android.webkit.ValueCallback<Uri[]> fileChooserCallback;

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (LockManager.handleCredentialResult(requestCode, resultCode)) {
            return;
        }
        if (requestCode == REQ_FILE_CHOOSER) {
            if (fileChooserCallback != null) {
                Uri[] uris = null;
                if (resultCode == RESULT_OK && data != null && data.getData() != null) {
                    uris = new Uri[]{data.getData()};
                }
                fileChooserCallback.onReceiveValue(uris);
                fileChooserCallback = null;
            }
            return;
        }
        if (requestCode == REQ_PICK_WALLPAPER || requestCode == REQ_PICK_VIDEO_WALLPAPER) {
            boolean video = requestCode == REQ_PICK_VIDEO_WALLPAPER;
            WallpaperVideoCompat.Callback compat = new WallpaperVideoCompat.Callback() {
                @Override public void onConverting() {
                    Toast.makeText(MainActivity.this, "正在转换视频格式，请稍候…", Toast.LENGTH_SHORT).show();
                }
                @Override public void onResult(WallpaperVideoCompat.Result result) {
                    handleVideoCompatResult(result, true);
                }
            };
            boolean ok = resultCode == RESULT_OK && data != null && data.getData() != null
                    && (video ? WallpaperPrefs.saveVideo(this, data.getData(), compat)
                    : WallpaperPrefs.saveImage(this, data.getData()));
            if (ok && !video) {
                applyWallpaper();
                Toast.makeText(this, "壁纸已应用", Toast.LENGTH_SHORT).show();
            } else if (!ok && resultCode == RESULT_OK) {
                Toast.makeText(this, video ? "读取视频失败，请使用 20MB 以内的 mp4 / webm" : "读取图片失败，请换一张试试", Toast.LENGTH_SHORT).show();
            }
            return;
        }
        if (requestCode != REQ_OPEN_BACKUP || resultCode != RESULT_OK || data == null || data.getData() == null) {
            return;
        }
        Uri uri = data.getData();
        try {
            getContentResolver().takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
        } catch (Exception ignored) {
        }
        maintaining = true;
        updateStatusUi();
        showLoading("正在恢复配置…\n服务会短暂暂停，完成后自动恢复");
        stopServerAndWait(() -> new Thread(() -> {
            try {
                String snapshot = ConfigBackup.backup(this, getFilesDir());
                ConfigBackup.restore(this, getFilesDir(), uri);
                final String snapName = snapshot;
                mainHandler.post(() -> {
                    showLoading("恢复完成，正在启动服务…");
                    startServer();
                    waitServerReady(() -> ThemeUtil.dialogBuilder(this)
                            .setTitle("恢复成功")
                            .setMessage("配置已导入，服务已恢复。\n恢复前的配置已自动留档到「下载」目录：\n"
                                    + snapName + "\n\n如发现异常，可用这份快照恢复回去。")
                            .setPositiveButton("知道了", null)
                            .show());
                });
            } catch (Exception e) {
                android.util.Log.e("XianyuBackup", "restore failed", e);
                mainHandler.post(() -> {
                    showLoading("恢复失败，正在恢复服务…");
                    startServer();
                    showError("恢复失败", "原有配置已自动保留，未受影响。\n" + e.getMessage());
                    waitServerReady(null);
                });
            }
        }, "restore-task").start());
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_WRITE_STORAGE && pendingAfterStorage != null) {
            Runnable action = pendingAfterStorage;
            pendingAfterStorage = null;
            if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                action.run();
            } else {
                showError("未获得存储权限", "Android 9 及以下需要允许写入存储才能导出备份到「下载」目录。");
            }
        }
    }

    /**
     * softRefresh 点击「刷新」时让网页只重新拉取当前页面数据，不重载整页，
     * 因此不会出现整屏空白闪烁；网页未就绪或不支持时退回整页 reload。
     */
    private void softRefresh() {
        if (webView == null) return;
        if (pageError) {
            pendingReloadToast = true;
            webView.reload();
            return;
        }
        final long token = ++refreshToken;
        webView.evaluateJavascript(
                "(function(){try{window.dispatchEvent(new Event('xianyu:soft-refresh'));"
                        + "return window.__xianyuSoftRefresh?'1':'0';}catch(e){return '0';}})()",
                value -> {
                    if (token != refreshToken || isFinishing()) return;
                    if (value == null || !value.contains("1")) {
                        pendingReloadToast = true;
                        if (webView != null) webView.reload();
                        return;
                    }
                    // 软刷新是异步请求，稍等片刻后确认服务可用并给出完成/失败提示
                    mainHandler.postDelayed(() -> {
                        if (token != refreshToken || isFinishing()) return;
                        new Thread(() -> {
                            final boolean online = checkHealth();
                            runOnUiThread(() -> {
                                if (token != refreshToken || isFinishing()) return;
                                if (online) {
                                    FeatureSheets.showRefreshedBanner(MainActivity.this);
                                } else {
                                    FeatureSheets.showRefreshFailedBanner(MainActivity.this);
                                    showLoading("服务暂时不可用，恢复后会自动重新加载\n也可点右上角「刷新」");
                                }
                            });
                        }).start();
                    }, 550);
                });
    }

    private void showLoading(String text) {
        loading.setText(text);
        loading.setVisibility(View.VISIBLE);
    }

    private void hideLoading() {
        if (maintaining && loading != null) return;
        loading.setVisibility(View.GONE);
    }

    private void askNotificationPermission() {
        if (Build.VERSION.SDK_INT >= 33) {
            if (checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)
                    != PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS}, REQ_NOTIFICATION);
            }
        }
    }

    private void startServer() {
        getSharedPreferences("app", MODE_PRIVATE).edit().putBoolean("service_enabled", true)
                .putLong("maintenance_until", 0).putInt("watchdog_fail_streak", 0).apply();
        Intent intent = new Intent(this, ServerService.class);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                startForegroundService(intent);
            } else {
                startService(intent);
            }
        } catch (Exception e) {
            showLoading("启动服务失败：" + e.getMessage());
        }
    }

    private void pollUntilReady(int attempt) {
        if (attempt > MAX_POLL_ATTEMPTS) {
            showLoading("服务启动超时，请点右上角「刷新」重试");
            return;
        }
        new Thread(() -> {
            boolean ok = checkHealth();
            mainHandler.post(() -> {
                if (ok) {
                    loadHome();
                } else {
                    mainHandler.postDelayed(() -> pollUntilReady(attempt + 1), 500);
                }
            });
        }, "health-check").start();
    }

    private boolean checkHealth() {
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(HEALTH_URL).openConnection();
            conn.setConnectTimeout(800);
            conn.setReadTimeout(800);
            int code = conn.getResponseCode();
            return code == 200;
        } catch (Exception e) {
            return false;
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
    }

    private void loadHome() {
        hideLoading();
        pageLoaded = true;
        refreshPlanBadge();
        webView.loadUrl(HOME_URL);
        if (splashOverlay != null) splashOverlay.onHomeReady();
    }

    private void maybeAskBatteryWhitelist() {
        PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
        if (pm != null && pm.isIgnoringBatteryOptimizations(getPackageName())) {
            return;
        }
        SharedPreferences sp = getSharedPreferences("app", MODE_PRIVATE);
        if (sp.getBoolean("battery_asked", false)) {
            return;
        }
        sp.edit().putBoolean("battery_asked", true).apply();
        ThemeUtil.dialogBuilder(this)
                .setTitle("保持后台运行")
                .setMessage("为了避免息屏或切到后台后系统杀掉服务导致漏单，请在接下来的系统弹窗里选择「允许」（忽略电池优化）。")
                .setPositiveButton("去设置", (dialog, which) -> openBatterySettings())
                .setNegativeButton("稍后", null)
                .show();
    }

    private void openBatterySettings() {
        try {
            Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                    Uri.parse("package:" + getPackageName()));
            startActivity(intent);
        } catch (Exception e) {
            try {
                startActivity(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS));
            } catch (Exception ignored) {
            }
        }
    }

    @Override
    public void onBackPressed() {
        if (MenuSheet.dismissCurrent()) {
            return;
        }
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        if (splashOverlay != null) splashOverlay.destroy();
        stopWallpaperPlayer();
        unregisterNetworkMonitor();
        MenuSheet.release(this);
        if (statusTicker != null) mainHandler.removeCallbacks(statusTicker);
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
