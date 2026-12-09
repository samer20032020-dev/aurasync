package com.aurasync.mobile;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

/**
 * Foreground Service keeping uploads, moves, and restores running at full speed
 * in the background with an ongoing Android status-bar progress notification.
 */
public class AuraSyncTransferService extends Service {
    public static final String ACTION_START_OR_UPDATE = "com.aurasync.mobile.action.START_OR_UPDATE";
    public static final String ACTION_STOP = "com.aurasync.mobile.action.STOP";
    public static final String ACTION_CMD_PAUSE = "com.aurasync.mobile.action.CMD_PAUSE";
    public static final String ACTION_CMD_RESUME = "com.aurasync.mobile.action.CMD_RESUME";
    public static final String ACTION_CMD_CANCEL = "com.aurasync.mobile.action.CMD_CANCEL";

    public static final String BROADCAST_TRANSFER_COMMAND = "com.aurasync.mobile.TRANSFER_COMMAND";
    public static final String EXTRA_CMD = "command";
    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_SUBTITLE = "subtitle";
    public static final String EXTRA_PERCENT = "percent";
    public static final String EXTRA_PAUSED = "paused";

    private static final String CHANNEL_ID = "aurasync_bg_progress";
    private static final int NOTIFICATION_ID = 7701;

    private PowerManager.WakeLock wakeLock;
    private WifiManager.WifiLock wifiLock;
    private boolean foregroundStarted = false;

    @Override
    public void onCreate() {
        super.onCreate();
        ensureChannel();
        acquireLocks();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) {
            return START_NOT_STICKY;
        }
        String action = intent.getAction();
        if (ACTION_STOP.equals(action)) {
            releaseLocks();
            foregroundStarted = false;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_REMOVE);
            } else {
                stopForeground(true);
            }
            stopSelf();
            return START_NOT_STICKY;
        }

        if (ACTION_CMD_PAUSE.equals(action) || ACTION_CMD_RESUME.equals(action) || ACTION_CMD_CANCEL.equals(action)) {
            String cmd = ACTION_CMD_PAUSE.equals(action) ? "pause" : (ACTION_CMD_RESUME.equals(action) ? "resume" : "cancel");
            Intent bc = new Intent(BROADCAST_TRANSFER_COMMAND);
            bc.setPackage(getPackageName());
            bc.putExtra(EXTRA_CMD, cmd);
            sendBroadcast(bc);
            if ("cancel".equals(cmd)) {
                releaseLocks();
                foregroundStarted = false;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                    stopForeground(STOP_FOREGROUND_REMOVE);
                } else {
                    stopForeground(true);
                }
                stopSelf();
            }
            return START_NOT_STICKY;
        }

        String title = intent.getStringExtra(EXTRA_TITLE);
        String subtitle = intent.getStringExtra(EXTRA_SUBTITLE);
        int percent = Math.max(0, Math.min(100, intent.getIntExtra(EXTRA_PERCENT, 0)));
        boolean paused = intent.getBooleanExtra(EXTRA_PAUSED, false);

        Notification notif = buildNotification(title, subtitle, percent, paused);
        if (!foregroundStarted) {
            foregroundStarted = true;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIFICATION_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
            } else {
                startForeground(NOTIFICATION_ID, notif);
            }
        } else {
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.notify(NOTIFICATION_ID, notif);
            }
        }
        return START_NOT_STICKY;
    }

    private void ensureChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
                if (nm == null) return;
                NotificationChannel ch = new NotificationChannel(
                    CHANNEL_ID,
                    "AuraSync Background Transfers",
                    NotificationManager.IMPORTANCE_LOW
                );
                ch.setDescription("Live upload, backup & restore progress bar");
                ch.setShowBadge(false);
                ch.enableVibration(false);
                ch.setSound(null, null);
                nm.createNotificationChannel(ch);
            } catch (Throwable ignored) {}
        }
    }

    private Notification buildNotification(String title, String subtitle, int percent, boolean paused) {
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            piFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent contentIntent = PendingIntent.getActivity(this, 7702, openIntent, piFlags);

        Intent toggleIntent = new Intent(this, AuraSyncTransferService.class);
        toggleIntent.setAction(paused ? ACTION_CMD_RESUME : ACTION_CMD_PAUSE);
        PendingIntent togglePi = PendingIntent.getService(this, 7703, toggleIntent, piFlags);

        Intent cancelIntent = new Intent(this, AuraSyncTransferService.class);
        cancelIntent.setAction(ACTION_CMD_CANCEL);
        PendingIntent cancelPi = PendingIntent.getService(this, 7704, cancelIntent, piFlags);

        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? new Notification.Builder(this, CHANNEL_ID)
            : new Notification.Builder(this);

        String safeTitle = (title != null && !title.isEmpty()) ? title : "AuraSync";
        String safeSub = (subtitle != null && !subtitle.isEmpty()) ? subtitle : (percent + "%");

        builder.setSmallIcon(paused ? android.R.drawable.ic_media_pause : android.R.drawable.stat_sys_upload)
            .setContentTitle(safeTitle)
            .setContentText(safeSub)
            .setContentIntent(contentIntent)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setProgress(100, percent, !paused && percent <= 0)
            .addAction(new Notification.Action.Builder(
                paused ? android.R.drawable.ic_media_play : android.R.drawable.ic_media_pause,
                paused ? "▶" : "⏸",
                togglePi
            ).build())
            .addAction(new Notification.Action.Builder(
                android.R.drawable.ic_menu_close_clear_cancel,
                "✕",
                cancelPi
            ).build());

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        }
        return builder.build();
    }

    private void acquireLocks() {
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null && wakeLock == null) {
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "AuraSync:TransferWakeLock");
                wakeLock.setReferenceCounted(false);
                wakeLock.acquire(4L * 60L * 60L * 1000L);
            }
        } catch (Throwable ignored) {}
        try {
            WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            if (wm != null && wifiLock == null) {
                int mode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                    ? WifiManager.WIFI_MODE_FULL_LOW_LATENCY
                    : WifiManager.WIFI_MODE_FULL_HIGH_PERF;
                wifiLock = wm.createWifiLock(mode, "AuraSync:TransferWifiLock");
                wifiLock.setReferenceCounted(false);
                wifiLock.acquire();
            }
        } catch (Throwable ignored) {}
    }

    private void releaseLocks() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        } catch (Throwable ignored) {}
        wakeLock = null;
        try {
            if (wifiLock != null && wifiLock.isHeld()) wifiLock.release();
        } catch (Throwable ignored) {}
        wifiLock = null;
    }

    @Override
    public void onDestroy() {
        releaseLocks();
        foregroundStarted = false;
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
