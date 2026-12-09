package com.aurasync.mobile;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.os.Build;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import javax.net.ssl.HttpsURLConnection;

/**
 * Periodic Android JobService that checks for new AuraSync APK updates in the
 * background even when the app is completely closed, firing a high-priority
 * system notification once a new release APK is live on GitHub.
 */
public class AuraSyncUpdateCheckJobService extends JobService {
    public static final int JOB_ID = 7801;
    public static final String PREFS_NAME = "aurasync_bg_prefs";
    public static final String KEY_NOTIF_ENABLED = "notifications_enabled";
    public static final String KEY_LANG = "app_lang";
    public static final String KEY_LAST_NOTIFIED_VER = "last_notified_mobile_ver";

    private static final String VERSION_JSON_URL = "https://raw.githubusercontent.com/samer20032020-dev/aurasync/main/version.json";
    private static final String UPDATE_CHANNEL_ID = "aurasync_updates_high";
    private static final int UPDATE_NOTIF_ID = 9102;

    private volatile boolean cancelled = false;

    public static void syncPreferenceAndSchedule(Context ctx, boolean enabled, String lang) {
        if (ctx == null) return;
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        SharedPreferences.Editor ed = prefs.edit().putBoolean(KEY_NOTIF_ENABLED, enabled);
        if (lang != null && !lang.isEmpty()) {
            ed.putString(KEY_LANG, lang);
        }
        ed.apply();

        if (enabled) {
            schedule(ctx);
        } else {
            cancel(ctx);
        }
    }

    public static void schedule(Context ctx) {
        if (ctx == null) return;
        try {
            SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            if (!prefs.getBoolean(KEY_NOTIF_ENABLED, true)) {
                return;
            }
            JobScheduler js = (JobScheduler) ctx.getSystemService(Context.JOB_SCHEDULER_SERVICE);
            if (js == null) return;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N && js.getPendingJob(JOB_ID) != null) {
                return;
            }
            JobInfo.Builder b = new JobInfo.Builder(JOB_ID, new ComponentName(ctx, AuraSyncUpdateCheckJobService.class));
            b.setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY);
            b.setPeriodic(15L * 60L * 1000L);
            try {
                b.setPersisted(true);
            } catch (Throwable ignored) {}
            js.schedule(b.build());
        } catch (Throwable ignored) {}
    }

    public static void cancel(Context ctx) {
        if (ctx == null) return;
        try {
            JobScheduler js = (JobScheduler) ctx.getSystemService(Context.JOB_SCHEDULER_SERVICE);
            if (js != null) {
                js.cancel(JOB_ID);
            }
        } catch (Throwable ignored) {}
    }

    @Override
    public boolean onStartJob(final JobParameters params) {
        cancelled = false;
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        if (!prefs.getBoolean(KEY_NOTIF_ENABLED, true)) {
            jobFinished(params, false);
            return false;
        }

        new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    checkAndNotifyIfNeeded();
                } catch (Throwable ignored) {
                } finally {
                    if (!cancelled) {
                        jobFinished(params, false);
                    }
                }
            }
        }).start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        cancelled = true;
        return false;
    }

    private void checkAndNotifyIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) {
                return;
            }
        }

        String installedVer = "1.0.0";
        try {
            PackageInfo pi = getPackageManager().getPackageInfo(getPackageName(), 0);
            if (pi != null && pi.versionName != null) {
                installedVer = pi.versionName.replaceFirst("^[vV]", "").trim();
            }
        } catch (Throwable ignored) {}

        String latestVer = fetchLatestMobileVersion();
        if (latestVer == null || latestVer.isEmpty()) return;
        if (compareSemver(latestVer, installedVer) <= 0) return;

        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        if (!prefs.getBoolean(KEY_NOTIF_ENABLED, true)) return;
        String prevNotified = prefs.getString(KEY_LAST_NOTIFIED_VER, "");
        if (latestVer.equals(prevNotified)) return;

        // Verify APK download asset is actually built & live before notifying user
        if (!isApkAssetAvailable(latestVer)) return;

        String lang = prefs.getString(KEY_LANG, "ar");
        boolean isAr = "ar".equalsIgnoreCase(lang);
        String title = isAr
            ? ("تحديث AuraSync متوفر v" + latestVer)
            : ("AuraSync Update Available v" + latestVer);
        String body = isAr
            ? "تم إصدار تحديث جديد — اضغط هنا للتحديث الآن"
            : "A new version is ready — tap to update now";

        showUpdateNotification(title, body);
        prefs.edit().putString(KEY_LAST_NOTIFIED_VER, latestVer).apply();
    }

    private String fetchLatestMobileVersion() {
        HttpsURLConnection conn = null;
        try {
            URL url = new URL(VERSION_JSON_URL + "?t=" + System.currentTimeMillis());
            conn = (HttpsURLConnection) url.openConnection();
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(10000);
            conn.setRequestProperty("Cache-Control", "no-cache");
            if (conn.getResponseCode() != 200) return null;
            StringBuilder sb = new StringBuilder();
            try (BufferedReader br = new BufferedReader(new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8))) {
                String line;
                while ((line = br.readLine()) != null) sb.append(line);
            }
            JSONObject obj = new JSONObject(sb.toString());
            return obj.optString("mobileVersion", "").replaceFirst("^[vV]", "").trim();
        } catch (Throwable ignored) {
            return null;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private boolean isApkAssetAvailable(String latestVer) {
        HttpsURLConnection conn = null;
        try {
            URL apkUrl = new URL("https://github.com/samer20032020-dev/aurasync/releases/download/v" + latestVer + "/AuraSync-v" + latestVer + ".apk");
            conn = (HttpsURLConnection) apkUrl.openConnection();
            conn.setRequestMethod("HEAD");
            conn.setInstanceFollowRedirects(true);
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(10000);
            int code = conn.getResponseCode();
            return code >= 200 && code < 400;
        } catch (Throwable ignored) {
            return false;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private void showUpdateNotification(String title, String body) {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (nm == null) return;

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel ch = new NotificationChannel(
                UPDATE_CHANNEL_ID,
                "AuraSync Updates",
                NotificationManager.IMPORTANCE_HIGH
            );
            ch.setDescription("Alerts when a new AuraSync update is released");
            ch.enableVibration(true);
            nm.createNotificationChannel(ch);
        }

        Intent launchIntent = new Intent(this, MainActivity.class);
        launchIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        launchIntent.putExtra("open_update_sheet", true);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            piFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent contentIntent = PendingIntent.getActivity(this, UPDATE_NOTIF_ID, launchIntent, piFlags);

        Notification.Builder b = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? new Notification.Builder(this, UPDATE_CHANNEL_ID)
            : new Notification.Builder(this);

        b.setSmallIcon(android.R.drawable.stat_sys_download_done)
            .setContentTitle(title)
            .setContentText(body)
            .setContentIntent(contentIntent)
            .setAutoCancel(true);

        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            b.setPriority(Notification.PRIORITY_HIGH);
        }

        nm.notify(UPDATE_NOTIF_ID, b.build());
    }

    public static int compareSemver(String a, String b) {
        String[] pa = (a != null ? a : "0").split("\\.");
        String[] pb = (b != null ? b : "0").split("\\.");
        int len = Math.max(pa.length, pb.length);
        for (int i = 0; i < len; i++) {
            int na = i < pa.length ? parseIntSafe(pa[i]) : 0;
            int nb = i < pb.length ? parseIntSafe(pb[i]) : 0;
            if (na != nb) return na > nb ? 1 : -1;
        }
        return 0;
    }

    private static int parseIntSafe(String s) {
        try {
            return Integer.parseInt(s.replaceAll("[^0-9]", ""));
        } catch (Throwable ignored) {
            return 0;
        }
    }
}
