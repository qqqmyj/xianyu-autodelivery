package com.xianyu.autodelivery;

import android.app.AlertDialog;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.graphics.Color;
import android.view.ContextThemeWrapper;
import android.webkit.WebView;

/** 统一外观：0 跟随系统 / 1 浅色 / 2 深色，并与网页后台主题偏好同步。 */
public class ThemeUtil {
    public static final String KEY = "theme_mode";
    public static final String WEB_KEY = "xiaohuangyu.theme.v1";

    public static int mode(Context ctx) {
        return ctx.getSharedPreferences("app", Context.MODE_PRIVATE).getInt(KEY, 0);
    }

    public static void setMode(Context ctx, int mode) {
        ctx.getSharedPreferences("app", Context.MODE_PRIVATE).edit().putInt(KEY, mode).apply();
    }

    public static String modeName(Context ctx) {
        int m = mode(ctx);
        return m == 1 ? "浅色" : m == 2 ? "深色" : "跟随系统";
    }

    public static String webValue(Context ctx) {
        int m = mode(ctx);
        return m == 1 ? "light" : m == 2 ? "dark" : "system";
    }

    public static boolean isDark(Context ctx) {
        int m = mode(ctx);
        if (m == 1) return false;
        if (m == 2) return true;
        boolean uiDark = (ctx.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)
                == Configuration.UI_MODE_NIGHT_YES;
        // 部分定制机型开启系统深色模式后不更新 Activity 的 uiMode，补充读取系统与 UiModeManager 的夜间设置
        try {
            if (android.os.Build.VERSION.SDK_INT >= 29) {
                android.app.UiModeManager um =
                        (android.app.UiModeManager) ctx.getSystemService(Context.UI_MODE_SERVICE);
                if (um != null && um.getNightMode() == android.app.UiModeManager.MODE_NIGHT_YES) return true;
            }
        } catch (Exception ignored) {
        }
        try {
            if (android.provider.Settings.Secure.getInt(ctx.getContentResolver(), "ui_night_mode", -1) == 2) {
                return true;
            }
        } catch (Exception ignored) {
        }
        return uiDark;
    }

    public static int bg(Context ctx) {
        return Color.parseColor(isDark(ctx) ? "#0F172A" : "#F8FAFC");
    }

    public static int card(Context ctx) {
        return Color.parseColor(isDark(ctx) ? "#1E293B" : "#FFFFFF");
    }

    public static int text(Context ctx) {
        return Color.parseColor(isDark(ctx) ? "#E2E8F0" : "#0F172A");
    }

    public static int muted(Context ctx) {
        return Color.parseColor(isDark(ctx) ? "#94A3B8" : "#64748B");
    }

    /** 按当前外观构造系统弹窗：深色模式使用深底浅字，避免浅灰字落在白色弹窗上。 */
    public static AlertDialog.Builder dialogBuilder(Context ctx) {
        Context themed = new ContextThemeWrapper(ctx, isDark(ctx) ? R.style.DialogDark : R.style.DialogLight);
        return new AlertDialog.Builder(themed);
    }

    private static String jsStr(String s) {
        StringBuilder sb = new StringBuilder("'");
        if (s != null) {
            for (int i = 0; i < s.length(); i++) {
                char c = s.charAt(i);
                if (c == '\\' || c == '\'') sb.append('\\').append(c);
                else if (c == '\n') sb.append("\\n");
                else sb.append(c);
            }
        }
        return sb.append('\'').toString();
    }

    /**
     * 在网页首帧前注入主题同步脚本：
     * 1. 以原生 uiMode 为准模拟 prefers-color-scheme，避免部分机型 WebView 不跟随系统深色模式；
     * 2. 网页后台内切换主题时回写到原生偏好，让菜单与原生页保持一致。
     */
    public static String preInjectJs(Context ctx) {
        // 原生直接给出最终主题，避免旧 localStorage 或 WebView 配色查询把页面拉回浅色
        final String pref = webValue(ctx);
        final String resolved = isDark(ctx) ? "dark" : "light";
        return "(function(){"
                + "var KEY=" + jsStr(WEB_KEY) + ";"
                + "try{localStorage.setItem(KEY," + jsStr(pref) + ");}catch(e){}"
                + "document.documentElement.dataset.theme=" + jsStr(resolved) + ";"
                + "function nativeDark(){return (window.XianyuStatus&&XianyuStatus.isDarkTheme)"
                + "?!!XianyuStatus.isDarkTheme():" + (isDark(ctx) ? "true" : "false") + ";}"
                + "if(!window.__xyThemePatched){window.__xyThemePatched=true;window.__xyThemeListeners=[];"
                + "var origMM=window.matchMedia&&window.matchMedia.bind(window);"
                + "if(origMM){window.matchMedia=function(q){"
                + "if(q==='(prefers-color-scheme: dark)'){var L=window.__xyThemeListeners;return{"
                + "media:q,get matches(){return nativeDark();},onchange:null,"
                + "addEventListener:function(t,f){if(t==='change'&&L.indexOf(f)<0)L.push(f);},"
                + "removeEventListener:function(t,f){var i=L.indexOf(f);if(i>=0)L.splice(i,1);},"
                + "addListener:function(f){if(L.indexOf(f)<0)L.push(f);},"
                + "removeListener:function(f){var i=L.indexOf(f);if(i>=0)L.splice(i,1);},"
                + "dispatchEvent:function(){return true;}};}"
                + "return origMM(q);};}"
                + "try{var origSet=localStorage.setItem.bind(localStorage);"
                + "localStorage.setItem=function(k,v){origSet(k,v);"
                + "if(k===KEY&&window.XianyuStatus&&XianyuStatus.onThemePreference){"
                + "XianyuStatus.onThemePreference(String(v));}};}catch(e){}"
                + "}"
                + "})();";
    }

    /** 切换主题后同步网页并刷新。 */
    public static void applyToWebView(Context ctx, WebView wv) {
        if (wv == null) return;
        try {
            wv.evaluateJavascript("(function(){try{localStorage.setItem('" + WEB_KEY + "','"
                    + webValue(ctx) + "')}catch(e){};location.reload();})()", null);
        } catch (Exception ignored) {
        }
    }
}
