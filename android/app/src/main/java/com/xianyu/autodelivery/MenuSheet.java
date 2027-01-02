package com.xianyu.autodelivery;

import android.app.Activity;
import android.graphics.Color;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

/**
 * 底部卡片式菜单：复用一个常驻 WebView + HTML/CSS 渲染，规避部分机型原生视图高度异常。
 * 打开/关闭只切换显隐并替换 DOM，不重复创建销毁 WebView，避免点击瞬间闪屏。
 */
public class MenuSheet {

    public interface OnSelect {
        void onSelect(int index);
    }

    public static class Item {
        final boolean header;
        final String badge;
        final String title;
        final String sub;
        final String accent;
        final String state;

        /** header 创建不可点击的分组标题行，不占用选项索引。 */
        public static Item header(String title) {
            return new Item(true, "", title, null, null, null);
        }

        public Item(String badge, String title, String sub, String accent) {
            this(false, badge, title, sub, accent, null);
        }

        public Item(String badge, String title, String sub, String accent, String state) {
            this(false, badge, title, sub, accent, state);
        }

        private Item(boolean header, String badge, String title, String sub, String accent, String state) {
            this.header = header;
            this.badge = badge;
            this.title = title;
            this.sub = sub;
            this.accent = accent;
            this.state = state;
        }
    }

    private static FrameLayout overlay;
    private static WebView webView;
    private static Activity host;
    private static boolean htmlReady;
    private static Runnable pendingRender;
    private static OnSelect currentCallback;
    private static Item[] currentItems;

    private static final Object BRIDGE = new Object() {
        @JavascriptInterface
        public void select(final int index) {
            if (host == null) return;
            host.runOnUiThread(() -> {
                dismissCurrent();
                OnSelect cb = currentCallback;
                Item[] items = currentItems;
                currentCallback = null;
                currentItems = null;
                if (cb != null && items != null && index >= 0 && index < items.length) {
                    cb.onSelect(index);
                }
            });
        }

        @JavascriptInterface
        public void cancel() {
            if (host == null) return;
            host.runOnUiThread(MenuSheet::dismissCurrent);
        }
    };

    public static boolean isShowing() {
        return overlay != null && overlay.getVisibility() == View.VISIBLE;
    }

    public static boolean dismissCurrent() {
        if (!isShowing()) return false;
        overlay.setVisibility(View.GONE);
        return true;
    }

    /** 释放对 Activity 的引用，供 Activity.onDestroy 调用。 */
    public static void release(Activity act) {
        if (host == act) {
            host = null;
            currentCallback = null;
            currentItems = null;
            pendingRender = null;
            if (overlay != null) overlay.setVisibility(View.GONE);
        }
    }

    private static String hex(int color) {
        return String.format("#%06X", 0xFFFFFF & color);
    }

    private static int mix(int fg, int bg, float ratio) {
        int r = (int) (Color.red(fg) * ratio + Color.red(bg) * (1 - ratio));
        int g = (int) (Color.green(fg) * ratio + Color.green(bg) * (1 - ratio));
        int b = (int) (Color.blue(fg) * ratio + Color.blue(bg) * (1 - ratio));
        return Color.rgb(r, g, b);
    }

    private static String esc(String s) {
        if (s == null) return "";
        return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
                .replace("\"", "&quot;").replace("'", "&#39;");
    }

    /** JSON 字符串字面量，安全地把整段 HTML 传给 evaluateJavascript。 */
    private static String js(String s) {
        StringBuilder sb = new StringBuilder("\"");
        if (s != null) {
            for (int i = 0; i < s.length(); i++) {
                char c = s.charAt(i);
                if (c == '\\') sb.append("\\\\");
                else if (c == '"') sb.append("\\\"");
                else if (c == '\n') sb.append("\\n");
                else if (c == '\r') sb.append("\\r");
                else if (c < 0x20) sb.append(String.format("\\u%04x", (int) c));
                else sb.append(c);
            }
        }
        return sb.append('"').toString();
    }

    /** 在 Activity 创建时预热菜单视图，使首次点击也能立即显示而无闪屏。 */
    public static void preload(Activity act) {
        ensureOverlay(act);
    }

    private static void ensureOverlay(Activity act) {
        ViewGroup content = act.findViewById(android.R.id.content);
        if (content == null) return;
        if (overlay != null && overlay.getParent() == content) {
            host = act;
            return;
        }
        if (overlay != null && overlay.getParent() instanceof ViewGroup) {
            ((ViewGroup) overlay.getParent()).removeView(overlay);
        }
        host = act;
        htmlReady = false;
        pendingRender = null;

        final WebView wv = new WebView(act);
        wv.setBackgroundColor(Color.TRANSPARENT);
        WebSettings st = wv.getSettings();
        st.setJavaScriptEnabled(true);
        st.setDomStorageEnabled(false);
        st.setAllowFileAccess(false);
        st.setTextZoom(100);
        wv.addJavascriptInterface(BRIDGE, "NativeMenu");
        wv.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                htmlReady = true;
                Runnable r = pendingRender;
                pendingRender = null;
                if (r != null) r.run();
            }
        });

        final FrameLayout ov = new FrameLayout(act);
        // 遮罩过深会让夜间主题下背后的后台文字也发暗，改用较轻的半透明黑 + 顶部卡片阴影区分层次
        ov.setBackgroundColor(Color.parseColor("#5A000000"));
        ov.setClickable(true);
        PressFeedback.exclude(ov);
        ov.setFocusableInTouchMode(true);
        ov.setVisibility(View.GONE);
        ov.setOnKeyListener((v, keyCode, event) -> {
            if (keyCode == KeyEvent.KEYCODE_BACK && event.getAction() == KeyEvent.ACTION_UP) {
                dismissCurrent();
                return true;
            }
            return false;
        });
        ov.addView(wv, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        content.addView(ov, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));

        overlay = ov;
        webView = wv;
        wv.loadDataWithBaseURL(null, SHELL_HTML, "text/html", "utf-8", null);
    }

    public static void show(Activity act, String title, Item[] items, OnSelect callback) {
        if (items == null || items.length == 0) return;
        ensureOverlay(act);
        if (overlay == null || webView == null) return;

        currentCallback = callback;
        currentItems = items;
        final boolean dark = ThemeUtil.isDark(act);
        final int cardBg = ThemeUtil.card(act);
        final int textColor = ThemeUtil.text(act);
        final int muted = ThemeUtil.muted(act);
        final int border = Color.parseColor(dark ? "#3A3A3C" : "#D1D1D6");
        final int accentMain = Color.parseColor(dark ? "#3AA5FF" : "#1A66E6");

        StringBuilder rows = new StringBuilder();
        for (int i = 0; i < items.length; i++) {
            Item item = items[i];
            if (item.header) {
                rows.append("<div class='group' style='color:").append(hex(muted))
                        .append(";border-top:").append(i == 0 ? "none" : "1px solid " + hex(border))
                        .append("'>").append(esc(item.title)).append("</div>");
                continue;
            }
            int accent;
            try {
                accent = Color.parseColor(item.accent);
            } catch (Exception e) {
                accent = accentMain;
            }
            int badgeBg = mix(accent, cardBg, dark ? 0.22f : 0.12f);
            int pressBg = mix(accent, cardBg, dark ? 0.20f : 0.10f);
            String stateHtml = "";
            if (item.state != null && !item.state.isEmpty()) {
                int stateColor = muted;
                if ("开".equals(item.state)) stateColor = Color.parseColor("#34C759");
                else if ("当前".equals(item.state)) stateColor = accentMain;
                stateHtml = "<span class='state' style='color:" + hex(stateColor) + ";background:"
                        + hex(mix(stateColor, cardBg, 0.13f)) + "'>" + esc(item.state) + "</span>";
            }
            String subHtml = (item.sub == null || item.sub.isEmpty())
                    ? "" : "<div class='sub' style='color:" + hex(muted) + "'>" + esc(item.sub) + "</div>";
            rows.append("<div class='item' data-i='").append(i)
                    .append("' style='--press:").append(hex(pressBg))
                    .append(";color:").append(hex(textColor)).append("'>")
                    .append("<span class='badge' style='color:").append(hex(accent))
                    .append(";background:").append(hex(badgeBg)).append("'>")
                    .append(esc(item.badge)).append("</span>")
                    .append("<div class='texts'><div class='main'>").append(esc(item.title))
                    .append("</div>").append(subHtml).append("</div>")
                    .append(stateHtml)
                    .append("<span class='arrow' style='color:").append(hex(muted)).append("'>›</span></div>");
        }

        String sheetStyle = "background:" + hex(cardBg) + ";border-top:1px solid " + hex(border)
                + ";box-shadow:0 -18px 50px -20px rgba(0,0,0,.38)";
        String html = "<div class='sheet' id='sheet' style='" + sheetStyle + "'>"
                + "<div class='grabber'><span></span></div>"
                + "<div class='header'>"
                + "<span class='title' style='color:" + hex(textColor) + "'>" + esc(title) + "</span>"
                + "<span class='close' style='color:" + hex(accentMain) + "'>完成</span></div>"
                + "<div id='list'>" + rows + "</div>"
                + "<div class='cancel' style='border-top:1px solid " + hex(border)
                + ";color:" + hex(accentMain) + "'>取消</div>"
                + "</div>";
        final String script = "document.body.style.color=" + js(hex(textColor))
                + ";window.setMenu(" + js(html) + ");";

        // 常驻 WebView 已预热：仅切换显隐并替换 DOM，不重建视图，无白屏闪烁
        overlay.setVisibility(View.VISIBLE);
        overlay.requestFocus();
        if (htmlReady) {
            webView.evaluateJavascript(script, null);
        } else {
            pendingRender = () -> webView.evaluateJavascript(script, null);
        }
    }

    private static final String SHELL_HTML =
            "<!doctype html><html><head><meta charset='utf-8'>"
            + "<meta name='viewport' content='width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no'>"
            + "<style>"
            + "*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}"
            + "html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:transparent;"
            + "font-family:system-ui,-apple-system,'PingFang SC','Microsoft YaHei',sans-serif}"
            + "body{display:flex;align-items:flex-end;justify-content:center}"
            + ".sheet{width:100%;max-height:80vh;display:flex;flex-direction:column;"
            + "border-radius:28px 28px 0 0;overflow:hidden;padding-bottom:env(safe-area-inset-bottom,0px)}"
            + ".grabber{display:flex;justify-content:center;padding:8px 0 2px}"
            + ".grabber span{width:36px;height:5px;border-radius:999px;background:rgba(142,142,147,.42)}"
            + ".header{display:flex;align-items:center;padding:10px 16px 12px;gap:10px}"
            + ".title{flex:1;font-size:17px;font-weight:700;letter-spacing:-.02em}"
            + ".close{font-size:15px;font-weight:600;padding:4px 8px;cursor:pointer}"
            + "#list{overflow-y:auto;max-height:64vh}"
            + ".group{font-size:12px;font-weight:600;letter-spacing:.2px;padding:12px 16px 6px}"
            + ".item{display:flex;align-items:center;min-height:56px;padding:8px 16px;gap:12px;cursor:pointer;position:relative}"
            + ".item+.item:before{content:'';position:absolute;top:0;left:64px;right:0;height:1px;background:rgba(142,142,147,.24)}"
            + ".item:active{background:var(--press)}"
            + ".badge{width:36px;height:36px;border-radius:11px;flex:none;display:flex;"
            + "align-items:center;justify-content:center;font-size:13px;font-weight:600}"
            + ".texts{flex:1;min-width:0}"
            + ".main{font-size:15px;font-weight:500;line-height:1.35}"
            + ".sub{font-size:12px;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}"
            + ".state{font-size:11px;font-weight:600;padding:4px 9px;border-radius:999px;flex:none}"
            + ".arrow{color:#98989D;font-size:19px;padding-left:2px;flex:none}"
            + ".cancel{text-align:center;padding:14px;font-size:16px;font-weight:600;cursor:pointer}"
            + ".cancel:active{opacity:.65}"
            + "</style></head><body>"
            + "<script>"
            + "window.setMenu=function(h){document.body.innerHTML=h;"
            + "document.querySelectorAll('.item').forEach(function(el){el.addEventListener('click',function(){"
            + "NativeMenu.select(parseInt(el.dataset.i,10));});});"
            + "document.querySelectorAll('.close,.cancel').forEach(function(el){el.addEventListener('click',function(){"
            + "NativeMenu.cancel();});});};"
            + "document.body.addEventListener('click',function(e){if(e.target===document.body)NativeMenu.cancel();});"
            + "</script></body></html>";
}
