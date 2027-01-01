# ============================================================
# 小皇鱼助手 APK 混淆与加固规则（release）
# 目标：混淆类/方法/字段名，移除日志与源文件信息，保留运行时必需入口
# ============================================================

# 通用优化选项
-optimizationpasses 5
-allowaccessmodification
-overloadaggressively
-renamesourcefileattribute S
-keepattributes SourceFile,LineNumberTable

# 保留注解（@JavascriptInterface 需要被识别）
-keepattributes *Annotation*
-keepattributes JavascriptInterface

# ---------- WebView JS 桥接：JS 按名字调用，必须保留方法名 ----------
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

# JS 桥接对象可能被 JS 访问 public 成员（目前只调用方法，兜底保留）
-keepclassmembers class com.xianyu.autodelivery.MainActivity$* {
    public <methods>;
}
-keepclassmembers class com.xianyu.autodelivery.MenuSheet$* {
    public <methods>;
}

# ---------- 系统清单组件（Manifest 声明，由系统按类名实例化） ----------
-keep class com.xianyu.autodelivery.MainActivity { *; }
-keep class com.xianyu.autodelivery.LogActivity { *; }
-keep class com.xianyu.autodelivery.PhrasesActivity { *; }
-keep class com.xianyu.autodelivery.DashboardActivity { *; }
-keep class com.xianyu.autodelivery.ChangelogActivity { *; }
-keep class com.xianyu.autodelivery.OrdersActivity { *; }
-keep class com.xianyu.autodelivery.DeliverySafetyActivity { *; }
-keep class com.xianyu.autodelivery.ServerService { *; }
-keep class com.xianyu.autodelivery.BootReceiver { *; }
-keep class com.xianyu.autodelivery.ControlReceiver { *; }
-keep class com.xianyu.autodelivery.WatchdogReceiver { *; }
-keep class com.xianyu.autodelivery.AutoBackupReceiver { *; }
-keep class com.xianyu.autodelivery.XianyuWidget { *; }
-keep class com.xianyu.autodelivery.FileShareProvider { *; }

# 自定义 View（布局 widget_layout.xml 按类名实例化）
-keep class com.xianyu.autodelivery.* extends android.view.View {
    public <init>(android.content.Context);
    public <init>(android.content.Context, android.util.AttributeSet);
}

# Parcelable / Serializable（防止后续新增模型被误删）
-keepclassmembers class * implements android.os.Parcelable {
    public static final android.os.Parcelable$Creator CREATOR;
}
-keepclassmembers class * implements java.io.Serializable {
    static final long serialVersionUID;
    private static final java.io.ObjectStreamField[] serialPersistentFields;
    private void writeObject(java.io.ObjectOutputStream);
    private void readObject(java.io.ObjectInputStream);
    java.lang.Object writeReplace();
    java.lang.Object readResolve();
}

# 枚举（保留 values/valueOf 以防反射式调用）
-keepclassmembers enum * {
    public static **[] values();
    public static ** valueOf(java.lang.String);
}

# ---------- 移除日志输出（release 不保留任何 Log 调用） ----------
-assumenosideeffects class android.util.Log {
    public static int v(...);
    public static int d(...);
    public static int i(...);
    public static int w(...);
    public static int e(...);
    public static int wtf(...);
}
-assumenosideeffects class android.util.Log {
    public static boolean isLoggable(java.lang.String, int);
}
-assumenosideeffects class java.io.PrintStream {
    public void print(...);
    public void println(...);
}
