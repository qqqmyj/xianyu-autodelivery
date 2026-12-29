package com.xianyu.autodelivery;

import android.app.Activity;
import android.view.View;

/**
 * 按压反馈入口。按用户要求已彻底去掉按下时的圆角描边高亮框、底色与缩放，
 * 保留空方法以免改动各页面的调用代码；底部菜单由 MenuSheet 自行渲染，不受影响。
 */
public final class PressFeedback {
    private PressFeedback() {
    }

    public static void install(Activity activity) {
    }

    public static void exclude(View view) {
    }

    public static void attach(View root) {
    }
}
