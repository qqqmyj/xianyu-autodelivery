package com.xianyu.autodelivery;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

/** 每天检查一次自动备份条件，检查完成后重新安排下一天。 */
public class AutoBackupReceiver extends BroadcastReceiver {
    public static final String ACTION_AUTO_BACKUP = "com.xianyu.autodelivery.action.AUTO_BACKUP";

    @Override
    public void onReceive(Context context, Intent intent) {
        Context app = context.getApplicationContext();
        AutoBackup.schedule(app);
        if (intent == null || !ACTION_AUTO_BACKUP.equals(intent.getAction())) return;
        AutoBackup.checkAndRun(app);
    }
}
