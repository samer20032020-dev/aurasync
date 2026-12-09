package com.aurasync.mobile;

import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.Context;
import android.content.DialogInterface;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Color;
import android.hardware.biometrics.BiometricManager;
import android.hardware.biometrics.BiometricPrompt;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.provider.Settings;
import android.view.View;
import android.view.Window;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.MimeTypeMap;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.Executor;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.net.ssl.HttpsURLConnection;

public class MainActivity extends Activity {
    private static final int FILE_CHOOSER_REQUEST_CODE = 1001;
    private static final int PERMISSION_REQUEST_CODE = 1002;
    private static final String NOTIFICATION_CHANNEL_ID = "aurasync_transfers";

    private WebView webView;
    private ValueCallback<Uri[]> filePathCallback;
    private volatile String pendingSharedFilesJson = "[]";
    private volatile String pendingOAuthPayloadJson = null;
    private volatile boolean pendingOpenUpdateSheet = false;
    private volatile boolean pageLoaded = false;
    private volatile boolean activityResumed = false;
    private volatile boolean transferActiveInBg = false;
    private BroadcastReceiver transferCmdReceiver = null;
    private volatile ServerSocket oauthServerSocket = null;
    private final ExecutorService ioExecutor = Executors.newCachedThreadPool();

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        try {
            webView = new WebView(this);
            setupWebView();
            setContentView(webView);
        } catch (Throwable webViewErr) {
            android.util.Log.e("AuraSyncInit", "Failed to initialize WebView", webViewErr);
            webView = null;
            TextView fallback = new TextView(this);
            fallback.setBackgroundColor(Color.parseColor("#080b14"));
            fallback.setTextColor(Color.parseColor("#F3F6FC"));
            fallback.setPadding(48, 96, 48, 48);
            fallback.setTextSize(15f);
            fallback.setText("AuraSync WebView is unavailable on this device (" + webViewErr.getClass().getSimpleName() + "). Please enable/update Android System WebView or Chrome.");
            setContentView(fallback);
            configureWindowStyle(true);
        try {
            AuraSyncUpdateCheckJobService.schedule(this);
        } catch (Throwable ignored) {}
            return;
        }

        configureWindowStyle(true);
        try {
            AuraSyncUpdateCheckJobService.schedule(this);
        } catch (Throwable ignored) {}

        try {
            transferCmdReceiver = new BroadcastReceiver() {
                @Override
                public void onReceive(Context context, Intent intent) {
                    if (intent == null) return;
                    final String cmd = intent.getStringExtra(AuraSyncTransferService.EXTRA_CMD);
                    if (cmd == null || cmd.isEmpty() || webView == null) return;
                    webView.post(new Runnable() {
                        @Override
                        public void run() {
                            try {
                                if (webView != null) {
                                    webView.evaluateJavascript(
                                        "if (window.onAuraSyncTransferCommand) { window.onAuraSyncTransferCommand(" + JSONObject.quote(cmd) + "); }",
                                        null
                                    );
                                }
                            } catch (Throwable ignored) {}
                        }
                    });
                }
            };
            IntentFilter cmdFilter = new IntentFilter(AuraSyncTransferService.BROADCAST_TRANSFER_COMMAND);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                registerReceiver(transferCmdReceiver, cmdFilter, Context.RECEIVER_NOT_EXPORTED);
            } else {
                registerReceiver(transferCmdReceiver, cmdFilter);
            }
        } catch (Throwable ignored) {}

        try {
            handleIncomingIntent(getIntent());
        } catch (Throwable intentErr) {
            android.util.Log.e("AuraSyncInit", "Failed handling launch intent", intentErr);
        }

        try {
            webView.loadUrl("https://aurasync.local/index.html");
        } catch (Throwable loadErr) {
            android.util.Log.e("AuraSyncInit", "Failed loading app asset URL", loadErr);
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        try {
            handleIncomingIntent(intent);
        } catch (Throwable ignored) {}
    }

    @Override
    protected void onPause() {
        activityResumed = false;
        try {
            if (webView != null && !transferActiveInBg) {
                webView.onPause();
            }
        } catch (Throwable ignored) {}
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        activityResumed = true;
        try {
            if (webView != null) {
                webView.onResume();
                deliverPendingOAuthCallback();
                if (pageLoaded) {
                    webView.post(new Runnable() {
                        @Override
                        public void run() {
                            try {
                                if (webView != null) {
                                    webView.evaluateJavascript(
                                        "if (window.onAuraSyncAppResumed) window.onAuraSyncAppResumed();" +
                                        "if (window.onAuraSyncBrowserReturned) window.onAuraSyncBrowserReturned();",
                                        null
                                    );
                                }
                            } catch (Throwable ignored) {}
                        }
                    });
                }
            }
        } catch (Throwable ignored) {}
    }

    private void configureWindowStyle(final boolean isDark) {
        try {
            final Window window = getWindow();
            if (window == null) return;
            window.clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
                int barColor = Color.parseColor(isDark ? "#080b14" : "#f7f8fb");
                window.setStatusBarColor(barColor);
                window.setNavigationBarColor(barColor);
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                final View decor = window.getDecorView();
                if (decor != null) {
                    decor.post(new Runnable() {
                        @Override
                        public void run() {
                            try {
                                Api30WindowHelper.applySystemBarAppearance(window, isDark);
                            } catch (Throwable ignored) {}
                        }
                    });
                }
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                View decor = window.getDecorView();
                if (decor != null) {
                    int flags = decor.getSystemUiVisibility();
                    if (isDark) {
                        flags &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                            flags &= ~View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                        }
                    } else {
                        flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                            flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                        }
                    }
                    decor.setSystemUiVisibility(flags);
                }
            }
            if (webView != null) {
                webView.setBackgroundColor(Color.parseColor(isDark ? "#080b14" : "#f7f8fb"));
            }
        } catch (Throwable ignored) {}
    }

    private static final class Api30WindowHelper {
        static void applySystemBarAppearance(Window window, boolean isDark) {
            if (window == null) return;
            WindowInsetsController controller = window.getInsetsController();
            if (controller != null) {
                int mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                        | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                controller.setSystemBarsAppearance(isDark ? 0 : mask, mask);
            }
        }
    }

    private static final class Api26NotificationHelper {
        static Notification.Builder createBuilder(MainActivity activity, NotificationManager nm, String channelId, boolean openUpdateSheet) {
            String targetChannel = openUpdateSheet ? "aurasync_updates_high" : "aurasync_complete_high";
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                NotificationChannel ch = new NotificationChannel(
                    targetChannel,
                    openUpdateSheet ? "AuraSync Updates" : "AuraSync Completed Transfers",
                    NotificationManager.IMPORTANCE_HIGH
                );
                ch.enableVibration(true);
                nm.createNotificationChannel(ch);
                return new Notification.Builder(activity, targetChannel);
            }
            return new Notification.Builder(activity);
        }
    }

    private static final class Api29BiometricHelper {
        static boolean canAuthenticate(MainActivity activity) {
            try {
                BiometricManager bm = activity.getSystemService(BiometricManager.class);
                if (bm == null) return true;
                int status = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
                    ? bm.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_WEAK)
                    : bm.canAuthenticate();
                return status == BiometricManager.BIOMETRIC_SUCCESS;
            } catch (Throwable ignored) {
                return true;
            }
        }
    }

    private static final class Api28BiometricHelper {
        static boolean authenticate(final MainActivity activity, final Runnable onFallback, final WebView webViewRef) {
            try {
                CancellationSignal cancellationSignal = new CancellationSignal();
                DialogInterface.OnClickListener cancelListener = new DialogInterface.OnClickListener() {
                    @Override
                    public void onClick(DialogInterface dialog, int which) {
                        try {
                            android.os.Vibrator v = (android.os.Vibrator) activity.getSystemService(android.content.Context.VIBRATOR_SERVICE);
                            if (v != null) v.vibrate(15);
                        } catch (Throwable ignored) {}
                        onFallback.run();
                    }
                };

                Executor executor = new Executor() {
                    @Override
                    public void execute(Runnable command) {
                        activity.runOnUiThread(command);
                    }
                };

                BiometricPrompt prompt = new BiometricPrompt.Builder(activity)
                        .setTitle("AuraSync Security")
                        .setSubtitle("Biometric Authentication")
                        .setDescription("Verify fingerprint or face to unlock AuraSync")
                        .setNegativeButton("Use PIN", executor, cancelListener)
                        .build();

                prompt.authenticate(cancellationSignal, executor, new BiometricPrompt.AuthenticationCallback() {
                    @Override
                    public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                        super.onAuthenticationSucceeded(result);
                        try {
                            android.os.Vibrator v = (android.os.Vibrator) activity.getSystemService(android.content.Context.VIBRATOR_SERVICE);
                            if (v != null) v.vibrate(35);
                        } catch (Throwable ignored) {}
                        if (webViewRef != null) {
                            webViewRef.evaluateJavascript("if (window.onAuraSyncBiometricSuccess) window.onAuraSyncBiometricSuccess();", null);
                        }
                    }

                    @Override
                    public void onAuthenticationFailed() {
                        super.onAuthenticationFailed();
                        try {
                            android.os.Vibrator v = (android.os.Vibrator) activity.getSystemService(android.content.Context.VIBRATOR_SERVICE);
                            if (v != null) v.vibrate(100);
                        } catch (Throwable ignored) {}
                        if (webViewRef != null) {
                            webViewRef.evaluateJavascript("if (window.onAuraSyncBiometricFailedAttempt) window.onAuraSyncBiometricFailedAttempt();", null);
                        }
                    }

                    @Override
                    public void onAuthenticationError(int errorCode, CharSequence errString) {
                        super.onAuthenticationError(errorCode, errString);
                        if (errorCode == BiometricPrompt.BIOMETRIC_ERROR_CANCELED
                                || errorCode == BiometricPrompt.BIOMETRIC_ERROR_USER_CANCELED
                                || errorCode == BiometricPrompt.BIOMETRIC_ERROR_NO_BIOMETRICS
                                || errorCode == BiometricPrompt.BIOMETRIC_ERROR_HW_NOT_PRESENT
                                || errorCode == BiometricPrompt.BIOMETRIC_ERROR_HW_UNAVAILABLE) {
                            onFallback.run();
                            return;
                        }
                        String msg = errString != null ? errString.toString() : "Biometric error";
                        if (webViewRef != null) {
                            webViewRef.evaluateJavascript(
                                "if (window.onAuraSyncBiometricFailure) window.onAuraSyncBiometricFailure(" + JSONObject.quote(msg) + ");",
                                null
                            );
                        }
                    }
                });
                return true;
            } catch (Throwable t) {
                android.util.Log.e("AuraSyncBiometric", "Biometric error: " + t.getMessage());
                return false;
            }
        }
    }

    private void setupWebView() {
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setSupportZoom(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setSaveFormData(false);
        settings.setGeolocationEnabled(false);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        }

        webView.setBackgroundColor(Color.parseColor("#080b14"));
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        webView.setVerticalScrollBarEnabled(false);
        webView.setHorizontalScrollBarEnabled(false);

        webView.addJavascriptInterface(new AuraSyncAndroidBridge(), "AuraSyncAndroid");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                if (request == null || request.getUrl() == null) return null;
                Uri url = request.getUrl();
                if (!isLocalAppAssetUri(url)) return null;

                if ("OPTIONS".equalsIgnoreCase(request.getMethod())) {
                    Map<String, String> headers = new HashMap<>();
                    headers.put("Access-Control-Allow-Origin", "https://aurasync.local");
                    headers.put("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
                    headers.put("Access-Control-Allow-Headers", "*");
                    return new WebResourceResponse("text/plain", "utf-8", 200, "OK", headers, new ByteArrayInputStream(new byte[0]));
                }
                return handleAssetRequest(url);
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, String url) {
                if (url != null) {
                    Uri parsed = Uri.parse(url);
                    if (isLocalAppAssetUri(parsed)) {
                        return handleAssetRequest(parsed);
                    }
                }
                return null;
            }

            @Override
            public void onReceivedSslError(WebView view, android.webkit.SslErrorHandler handler, android.net.http.SslError error) {
                android.util.Log.e("AuraSyncWeb", "SSL error blocked: " + (error != null ? error.toString() : "unknown"));
                handler.cancel();
            }

            @Override
            public void onReceivedError(WebView view, int errorCode, String description, String failingUrl) {
                android.util.Log.e("AuraSyncWeb", "WebView Error [" + errorCode + "]: " + description + " URL: " + failingUrl);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request != null ? request.getUrl() : null;
                if (uri == null) return false;
                String scheme = uri.getScheme();
                if ("aurasync".equalsIgnoreCase(scheme)) {
                    handleDeepLinkUri(uri);
                    return true;
                }
                if (isLocalAppAssetUri(uri)) {
                    return false;
                }
                if ("http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme) || "mailto".equalsIgnoreCase(scheme) || "tel".equalsIgnoreCase(scheme)) {
                    try {
                        Intent intent = new Intent(Intent.ACTION_VIEW, uri);
                        startActivity(intent);
                    } catch (Exception ignored) {}
                    return true;
                }
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                pageLoaded = true;
                deliverPendingSharedFiles();
                deliverPendingOAuthCallback();
                deliverPendingUpdateTrigger();
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(android.webkit.ConsoleMessage consoleMessage) {
                android.util.Log.d("AuraSyncWeb", consoleMessage.message() + " [" + consoleMessage.sourceId() + ":" + consoleMessage.lineNumber() + "]");
                return true;
            }

            @Override
            public boolean onShowFileChooser(WebView webView, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                }
                filePathCallback = callback;

                Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);

                try {
                    startActivityForResult(Intent.createChooser(intent, "Select Files"), FILE_CHOOSER_REQUEST_CODE);
                    return true;
                } catch (Exception e) {
                    filePathCallback = null;
                    return false;
                }
            }
        });
    }

    private static boolean isLocalAppAssetUri(Uri uri) {
        if (uri == null) return false;
        String scheme = uri.getScheme();
        String host = uri.getHost();
        if (scheme == null || host == null) return false;
        if (!"https".equalsIgnoreCase(scheme)) return false;
        String lowerHost = host.toLowerCase(Locale.US);
        return "aurasync.local".equals(lowerHost) || "appassets.androidplatform.net".equals(lowerHost);
    }

    private WebResourceResponse handleAssetRequest(Uri uri) {
        if (!isLocalAppAssetUri(uri)) return null;

        String rawPath = uri.getPath();
        if (rawPath == null || rawPath.isEmpty() || "/".equals(rawPath)) {
            rawPath = "/index.html";
        }

        int qIdx = rawPath.indexOf('?');
        if (qIdx != -1) rawPath = rawPath.substring(0, qIdx);
        int hIdx = rawPath.indexOf('#');
        if (hIdx != -1) rawPath = rawPath.substring(0, hIdx);

        try {
            rawPath = URLDecoder.decode(rawPath, "UTF-8");
        } catch (Exception ignored) {}

        while (rawPath.startsWith("/")) {
            rawPath = rawPath.substring(1);
        }
        if (rawPath.contains("..")) return null;
        final String path = rawPath.isEmpty() ? "index.html" : rawPath;

        String[] candidates = new String[]{
            "www/" + path,
            path,
            "www\\" + path.replace('/', '\\'),
            path.replace('/', '\\')
        };

        InputStream is = null;
        for (String c : candidates) {
            try {
                is = getAssets().open(c);
                if (is != null) break;
            } catch (Exception ignored) {}
        }

        if (is == null) {
            android.util.Log.w("AuraSyncWeb", "Asset not found: " + path);
            return null;
        }

        try {
            String mime = getMimeType(path);
            String encoding = getEncoding(path);

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                Map<String, String> headers = new HashMap<>();
                headers.put("Access-Control-Allow-Origin", "https://aurasync.local");
                headers.put("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
                headers.put("Access-Control-Allow-Headers", "*");
                headers.put("Cache-Control", "no-cache, no-store, must-revalidate");
                headers.put("Content-Type", mime + (encoding != null ? "; charset=" + encoding : ""));
                return new WebResourceResponse(mime, encoding, 200, "OK", headers, is);
            }
            return new WebResourceResponse(mime, encoding, is);
        } catch (Exception e) {
            try { is.close(); } catch (Exception ignored) {}
            android.util.Log.e("AuraSyncWeb", "Error creating WebResourceResponse for " + path, e);
            return null;
        }
    }

    private String getMimeType(String path) {
        String lower = path.toLowerCase(Locale.US);
        if (lower.endsWith(".html") || lower.endsWith(".htm")) return "text/html";
        if (lower.endsWith(".js") || lower.endsWith(".mjs")) return "text/javascript";
        if (lower.endsWith(".css")) return "text/css";
        if (lower.endsWith(".json") || lower.endsWith(".webmanifest")) return "application/json";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
        if (lower.endsWith(".svg")) return "image/svg+xml";
        if (lower.endsWith(".webp")) return "image/webp";
        if (lower.endsWith(".ico")) return "image/x-icon";
        if (lower.endsWith(".wasm")) return "application/wasm";
        if (lower.endsWith(".woff2")) return "font/woff2";
        if (lower.endsWith(".woff")) return "font/woff";
        if (lower.endsWith(".ttf")) return "font/ttf";
        if (lower.endsWith(".txt")) return "text/plain";
        return "application/octet-stream";
    }

    private String getEncoding(String path) {
        String lower = path.toLowerCase(Locale.US);
        if (lower.endsWith(".html") || lower.endsWith(".htm") ||
            lower.endsWith(".js") || lower.endsWith(".mjs") ||
            lower.endsWith(".css") || lower.endsWith(".json") ||
            lower.endsWith(".webmanifest") || lower.endsWith(".txt") ||
            lower.endsWith(".svg")) {
            return "utf-8";
        }
        return null;
    }

    private void deliverPendingUpdateTrigger() {
        if (!pendingOpenUpdateSheet || !pageLoaded || webView == null) return;
        pendingOpenUpdateSheet = false;
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (webView != null) {
                    webView.evaluateJavascript(
                        "window.__aurasync_open_update_sheet = true;" +
                        "window.dispatchEvent(new CustomEvent('aurasync:open-update'));",
                        null
                    );
                }
            }
        });
    }

    private void handleIncomingIntent(final Intent intent) {
        if (intent == null) return;
        if (intent.getBooleanExtra("open_update_sheet", false)) {
            pendingOpenUpdateSheet = true;
            deliverPendingUpdateTrigger();
        }
        final String action = intent.getAction();
        if (Intent.ACTION_VIEW.equals(action) && intent.getData() != null) {
            Uri dataUri = intent.getData();
            if ("aurasync".equalsIgnoreCase(dataUri.getScheme())) {
                handleDeepLinkUri(dataUri);
                return;
            }
        }
        if (Intent.ACTION_SEND.equals(action)) {
            final Uri uri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
            final String sharedText = intent.getStringExtra(Intent.EXTRA_TEXT);
            final String sharedSubject = intent.getStringExtra(Intent.EXTRA_SUBJECT);
            if (uri != null) {
                final List<Uri> list = new ArrayList<>();
                list.add(uri);
                ioExecutor.execute(new Runnable() {
                    @Override
                    public void run() {
                        parseAndStageUris(list);
                    }
                });
            } else if (sharedText != null && !sharedText.trim().isEmpty()) {
                ioExecutor.execute(new Runnable() {
                    @Override
                    public void run() {
                        stageSharedTextItem(sharedText, sharedSubject);
                    }
                });
            }
        } else if (Intent.ACTION_SEND_MULTIPLE.equals(action)) {
            ArrayList<Uri> uris = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
            if ((uris == null || uris.isEmpty()) && intent.getClipData() != null) {
                ClipData clip = intent.getClipData();
                uris = new ArrayList<>();
                for (int i = 0; i < clip.getItemCount(); i++) {
                    Uri cu = clip.getItemAt(i).getUri();
                    if (cu != null) uris.add(cu);
                }
            }
            if (uris != null && !uris.isEmpty()) {
                final List<Uri> finalUris = uris;
                ioExecutor.execute(new Runnable() {
                    @Override
                    public void run() {
                        parseAndStageUris(finalUris);
                    }
                });
            }
        }
    }

    private void handleDeepLinkUri(Uri uri) {
        try {
            if ("/return".equalsIgnoreCase(uri.getPath())) {
                if (pageLoaded) {
                    deliverPendingOAuthCallback();
                }
                return;
            }
            JSONObject obj = new JSONObject();
            obj.put("source", "deeplink");
            String provider = uri.getQueryParameter("provider");
            String code = uri.getQueryParameter("code");
            String state = uri.getQueryParameter("state");
            String error = uri.getQueryParameter("error");
            if (provider != null) obj.put("provider", provider);
            if (code != null) obj.put("code", code);
            if (state != null) obj.put("state", state);
            if (error != null) obj.put("error", error);
            obj.put("redirectUri", "aurasync://auth/callback");
            pendingOAuthPayloadJson = obj.toString();
            if (pageLoaded) {
                deliverPendingOAuthCallback();
            }
        } catch (Exception ignored) {}
    }

    private void deliverPendingOAuthCallback() {
        if (pendingOAuthPayloadJson != null && pageLoaded && activityResumed && webView != null) {
            final String payload = pendingOAuthPayloadJson;
            pendingOAuthPayloadJson = null;
            final String js = "if (window.onAuraSyncOAuthCallback) { window.onAuraSyncOAuthCallback(" + payload + "); }";
            webView.post(new Runnable() {
                @Override
                public void run() {
                    webView.evaluateJavascript(js, null);
                }
            });
        }
    }

    private void stageSharedTextItem(String text, String subject) {
        try {
            String safeTitle = (subject != null && !subject.trim().isEmpty())
                ? subject.trim().replaceAll("[\\\\/:*?\"<>|]", "_").substring(0, Math.min(48, subject.trim().length()))
                : ("shared-note-" + System.currentTimeMillis());
            if (!safeTitle.toLowerCase(Locale.US).endsWith(".txt")) {
                safeTitle = safeTitle + ".txt";
            }
            byte[] bytes = text.getBytes(StandardCharsets.UTF_8);
            double sizeMB = Math.max(0.1, Math.round(((double) bytes.length / (1024.0 * 1024.0)) * 10.0) / 10.0);

            JSONObject obj = new JSONObject();
            obj.put("id", "android_text_" + System.currentTimeMillis());
            obj.put("name", safeTitle);
            obj.put("type", "doc");
            obj.put("sizeMB", sizeMB);
            obj.put("text", text);
            obj.put("selected", true);
            obj.put("status", "ready");

            JSONArray arr = new JSONArray();
            arr.put(obj);
            pendingSharedFilesJson = arr.toString();
            if (pageLoaded) {
                deliverPendingSharedFiles();
            }
        } catch (Exception ignored) {}
    }

    private void parseAndStageUris(List<Uri> uris) {
        try {
            JSONArray arr = new JSONArray();
            ContentResolver cr = getContentResolver();

            int count = uris.size();
            for (int i = 0; i < count; i++) {
                Uri u = uris.get(i);
                if (u == null) continue;

                try {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.KITKAT) {
                        cr.takePersistableUriPermission(u, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    }
                } catch (Exception ignored) {}

                String name = "file_" + (i + 1);
                long sizeBytes = 0;

                try (Cursor c = cr.query(u, null, null, null, null)) {
                    if (c != null) {
                        int nameIdx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                        int sizeIdx = c.getColumnIndex(OpenableColumns.SIZE);
                        if (c.moveToFirst()) {
                            if (nameIdx >= 0 && c.getString(nameIdx) != null) name = c.getString(nameIdx);
                            if (sizeIdx >= 0) sizeBytes = c.getLong(sizeIdx);
                        }
                    }
                } catch (Exception ignored) {}

                String mime = cr.getType(u);
                if (mime == null) mime = "application/octet-stream";

                String type = "doc";
                if (mime.startsWith("image/")) type = "image";
                else if (mime.startsWith("video/")) type = "video";
                else if (mime.startsWith("audio/")) type = "audio";

                double sizeMB = sizeBytes > 0 ? (double) sizeBytes / (1024.0 * 1024.0) : 0.1;

                JSONObject obj = new JSONObject();
                obj.put("id", "android_share_" + System.currentTimeMillis() + "_" + i);
                obj.put("name", name);
                obj.put("type", type);
                obj.put("mimeType", mime);
                obj.put("sizeMB", Math.round(sizeMB * 10.0) / 10.0);
                obj.put("uri", u.toString());
                obj.put("selected", true);
                obj.put("status", "ready");

                arr.put(obj);
            }

            pendingSharedFilesJson = arr.toString();
            if (pageLoaded) {
                deliverPendingSharedFiles();
            }
        } catch (Exception e) {
            android.util.Log.e("AuraSyncShare", "Failed parsing shared URIs", e);
        }
    }

    private void deliverPendingSharedFiles() {
        final String snapshot = pendingSharedFilesJson;
        if (snapshot != null && !snapshot.equals("[]") && webView != null) {
            pendingSharedFilesJson = "[]";
            final String js = "if (window.AuraSyncMobileReceiveShared) { " +
                    "window.AuraSyncMobileReceiveShared(" + snapshot + "); " +
                    "} else { window.__aurasync_pending_shares = " + snapshot + "; window.__aurasync_share_intent = " + snapshot + "; }";

            webView.post(new Runnable() {
                @Override
                public void run() {
                    webView.evaluateJavascript(js, null);
                }
            });
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == FILE_CHOOSER_REQUEST_CODE) {
            if (filePathCallback == null) return;

            Uri[] results = null;
            if (resultCode == Activity.RESULT_OK && data != null) {
                if (data.getClipData() != null) {
                    ClipData clip = data.getClipData();
                    int count = clip.getItemCount();
                    results = new Uri[count];
                    for (int i = 0; i < count; i++) {
                        results[i] = clip.getItemAt(i).getUri();
                    }
                } else if (data.getData() != null) {
                    results = new Uri[]{data.getData()};
                }
            }
            filePathCallback.onReceiveValue(results);
            filePathCallback = null;
        } else {
            super.onActivityResult(requestCode, resultCode, data);
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == PERMISSION_REQUEST_CODE && webView != null) {
            final String statusJson = buildPermissionsStatusJson();
            final String js = "if (window.onAuraSyncPermissionsResult) { window.onAuraSyncPermissionsResult(" + statusJson + "); }";
            webView.post(new Runnable() {
                @Override
                public void run() {
                    webView.evaluateJavascript(js, null);
                }
            });
        }
    }

    private String buildPermissionsStatusJson() {
        JSONObject obj = new JSONObject();
        try {
            boolean photos = true;
            boolean videos = true;
            boolean audio = true;
            boolean notifications = true;
            boolean allFiles = true;

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                photos = checkSelfPermission("android.permission.READ_MEDIA_IMAGES") == PackageManager.PERMISSION_GRANTED;
                videos = checkSelfPermission("android.permission.READ_MEDIA_VIDEO") == PackageManager.PERMISSION_GRANTED;
                audio = checkSelfPermission("android.permission.READ_MEDIA_AUDIO") == PackageManager.PERMISSION_GRANTED;
                notifications = checkSelfPermission("android.permission.POST_NOTIFICATIONS") == PackageManager.PERMISSION_GRANTED;
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                boolean readExt = checkSelfPermission("android.permission.READ_EXTERNAL_STORAGE") == PackageManager.PERMISSION_GRANTED;
                photos = readExt;
                videos = readExt;
                audio = readExt;
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                allFiles = Environment.isExternalStorageManager();
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                allFiles = checkSelfPermission("android.permission.READ_EXTERNAL_STORAGE") == PackageManager.PERMISSION_GRANTED;
            }

            obj.put("photos", photos);
            obj.put("videos", videos);
            obj.put("audio", audio);
            obj.put("allFiles", allFiles);
            obj.put("notifications", notifications);
        } catch (Exception ignored) {}
        return obj.toString();
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    // Native Android Javascript Interface
    public class AuraSyncAndroidBridge {
        @JavascriptInterface
        public String getPlatform() {
            return "android";
        }

        @JavascriptInterface
        public String getDeviceInfo() {
            try {
                JSONObject obj = new JSONObject();
                obj.put("platform", "Android");
                obj.put("version", Build.VERSION.RELEASE);
                obj.put("sdk", Build.VERSION.SDK_INT);
                obj.put("manufacturer", Build.MANUFACTURER);
                obj.put("model", Build.MODEL);
                return obj.toString();
            } catch (Exception e) {
                return "{}";
            }
        }

        @JavascriptInterface
        public void setSystemBarTheme(final boolean isDark) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    configureWindowStyle(isDark);
                }
            });
        }

        @JavascriptInterface
        public String checkPermissionsStatus() {
            return buildPermissionsStatusJson();
        }

        @JavascriptInterface
        public void requestStoragePermissions() {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                List<String> perms = new ArrayList<>();
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    perms.add("android.permission.READ_MEDIA_IMAGES");
                    perms.add("android.permission.READ_MEDIA_VIDEO");
                    perms.add("android.permission.READ_MEDIA_AUDIO");
                    perms.add("android.permission.POST_NOTIFICATIONS");
                } else {
                    perms.add("android.permission.READ_EXTERNAL_STORAGE");
                    if (Build.VERSION.SDK_INT <= Build.VERSION_CODES.Q) {
                        perms.add("android.permission.WRITE_EXTERNAL_STORAGE");
                    }
                }
                requestPermissions(perms.toArray(new String[0]), PERMISSION_REQUEST_CODE);
            }
        }

        @JavascriptInterface
        public void requestAllFilesPermission() {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                try {
                    Intent intent = new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION);
                    intent.setData(Uri.fromParts("package", getPackageName(), null));
                    startActivity(intent);
                    return;
                } catch (Exception ignored) {}
                try {
                    startActivity(new Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION));
                    return;
                } catch (Exception ignored) {}
            }
            try {
                Intent appDetails = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                appDetails.setData(Uri.fromParts("package", getPackageName(), null));
                startActivity(appDetails);
            } catch (Exception ignored) {}
        }

        private void dispatchNotification(final String title, final String body, final boolean openUpdateSheet) {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    if (checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) {
                        return;
                    }
                }
                NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
                if (nm == null) return;

                Intent launchIntent = new Intent(MainActivity.this, MainActivity.class);
                launchIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                if (openUpdateSheet) {
                    launchIntent.putExtra("open_update_sheet", true);
                }
                int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    piFlags |= PendingIntent.FLAG_IMMUTABLE;
                }
                PendingIntent contentIntent = PendingIntent.getActivity(
                    MainActivity.this,
                    openUpdateSheet ? 9102 : 9101,
                    launchIntent,
                    piFlags
                );

                Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                    ? Api26NotificationHelper.createBuilder(MainActivity.this, nm, NOTIFICATION_CHANNEL_ID, openUpdateSheet)
                    : new Notification.Builder(MainActivity.this);

                builder.setSmallIcon(openUpdateSheet ? android.R.drawable.stat_sys_download_done : android.R.drawable.stat_sys_upload_done)
                    .setContentTitle(title != null && !title.isEmpty() ? title : "AuraSync")
                    .setContentText(body != null ? body : "")
                    .setContentIntent(contentIntent)
                    .setAutoCancel(true);

                int notifId = openUpdateSheet ? 9102 : 9101;
                nm.notify(notifId, builder.build());
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public void showLocalNotification(final String title, final String body) {
            dispatchNotification(title, body, false);
        }

        @JavascriptInterface
        public void showUpdateNotification(final String title, final String body) {
            dispatchNotification(title, body, true);
        }

        @JavascriptInterface
        public void cancelAppNotifications() {
            try {
                NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
                if (nm != null) {
                    nm.cancel(9101);
                    nm.cancel(9102);
                }
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public void syncNotificationsPreference(final boolean enabled, final String lang) {
            try {
                AuraSyncUpdateCheckJobService.syncPreferenceAndSchedule(MainActivity.this, enabled, lang);
            } catch (Throwable ignored) {}
        }

        @JavascriptInterface
        public void openNotificationSettings() {
            try {
                Intent intent;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                    intent.putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName());
                } else {
                    intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                    intent.setData(Uri.fromParts("package", getPackageName(), null));
                }
                startActivity(intent);
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public void startBackgroundTransfer(final String title, final String subtitle, final int percent, final boolean paused) {
            transferActiveInBg = true;
            try {
                Intent svc = new Intent(MainActivity.this, AuraSyncTransferService.class);
                svc.setAction(AuraSyncTransferService.ACTION_START_OR_UPDATE);
                svc.putExtra(AuraSyncTransferService.EXTRA_TITLE, title != null ? title : "AuraSync");
                svc.putExtra(AuraSyncTransferService.EXTRA_SUBTITLE, subtitle != null ? subtitle : "");
                svc.putExtra(AuraSyncTransferService.EXTRA_PERCENT, percent);
                svc.putExtra(AuraSyncTransferService.EXTRA_PAUSED, paused);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    startForegroundService(svc);
                } else {
                    startService(svc);
                }
            } catch (Throwable ignored) {}
        }

        @JavascriptInterface
        public void updateBackgroundTransfer(final String title, final String subtitle, final int percent, final boolean paused) {
            if (!transferActiveInBg) return;
            try {
                Intent svc = new Intent(MainActivity.this, AuraSyncTransferService.class);
                svc.setAction(AuraSyncTransferService.ACTION_START_OR_UPDATE);
                svc.putExtra(AuraSyncTransferService.EXTRA_TITLE, title != null ? title : "AuraSync");
                svc.putExtra(AuraSyncTransferService.EXTRA_SUBTITLE, subtitle != null ? subtitle : "");
                svc.putExtra(AuraSyncTransferService.EXTRA_PERCENT, percent);
                svc.putExtra(AuraSyncTransferService.EXTRA_PAUSED, paused);
                startService(svc);
            } catch (Throwable ignored) {}
        }

        @JavascriptInterface
        public void stopBackgroundTransfer() {
            transferActiveInBg = false;
            try {
                Intent svc = new Intent(MainActivity.this, AuraSyncTransferService.class);
                stopService(svc);
            } catch (Throwable ignored) {}
        }

        @JavascriptInterface
        public void triggerNativeShare(final String title, final String text) {
            Intent sendIntent = new Intent();
            sendIntent.setAction(Intent.ACTION_SEND);
            sendIntent.putExtra(Intent.EXTRA_TEXT, text);
            sendIntent.putExtra(Intent.EXTRA_TITLE, title);
            sendIntent.setType("text/plain");

            Intent shareIntent = Intent.createChooser(sendIntent, title);
            startActivity(shareIntent);
        }

        @JavascriptInterface
        public void showToast(final String message) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    Toast.makeText(MainActivity.this, message, Toast.LENGTH_SHORT).show();
                }
            });
        }

        @JavascriptInterface
        public void vibrate(final long ms) {
            try {
                android.os.Vibrator v = (android.os.Vibrator) getSystemService(VIBRATOR_SERVICE);
                if (v != null && v.hasVibrator()) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        v.vibrate(android.os.VibrationEffect.createOneShot(ms, android.os.VibrationEffect.DEFAULT_AMPLITUDE));
                    } else {
                        v.vibrate(ms);
                    }
                }
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public void openAppSettings() {
            try {
                Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                intent.setData(Uri.fromParts("package", getPackageName(), null));
                startActivity(intent);
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public void startRealOAuth(final String provider) {
            startRealOAuthWithClient(provider, "");
        }

        @JavascriptInterface
        public void startRealOAuthWithClient(final String provider, final String customClientId) {
            final String prov = provider == null ? "google" : provider.trim().toLowerCase(Locale.US);
            ioExecutor.execute(new Runnable() {
                @Override
                public void run() {
                    ServerSocket server = null;
                    try {
                        closeActiveOAuthSocket();

                        int preferredPort = "onedrive".equals(prov) ? 58292 : "dropbox".equals(prov) ? 58293 : 58291;
                        if ("dropbox".equals(prov)) {
                            // Dropbox requires exact redirect URI port match (58293)
                            server = new ServerSocket(58293, 8);
                        } else {
                            try {
                                server = new ServerSocket(preferredPort, 8);
                            } catch (Exception bindBusy) {
                                server = new ServerSocket(0, 8);
                            }
                        }
                        server.setSoTimeout(180000);
                        oauthServerSocket = server;
                        final ServerSocket thisServer = server;
                        final int actualPort = server.getLocalPort();
                        final String redirectUri = "http://localhost:" + actualPort;

                        byte[] verifierBytes = new byte[32];
                        new SecureRandom().nextBytes(verifierBytes);
                        final String codeVerifier = base64UrlNoPad(verifierBytes);
                        MessageDigest md = MessageDigest.getInstance("SHA-256");
                        final String codeChallenge = base64UrlNoPad(md.digest(codeVerifier.getBytes(StandardCharsets.US_ASCII)));
                        byte[] stateBytes = new byte[16];
                        new SecureRandom().nextBytes(stateBytes);
                        final String expectedState = base64UrlNoPad(stateBytes);

                        String authUrl;
                        if ("onedrive".equals(prov) || "microsoft".equals(prov)) {
                            String cid = (customClientId != null && !customClientId.isEmpty()) ? customClientId : "a7a2023e-78b4-44a6-a92f-13265d31a89b";
                            authUrl = "https://login.microsoftonline.com/common/oauth2/v2.0/authorize?"
                                    + "client_id=" + urlEncode(cid)
                                    + "&response_type=code"
                                    + "&redirect_uri=" + urlEncode(redirectUri)
                                    + "&response_mode=query"
                                    + "&scope=" + urlEncode("offline_access Files.ReadWrite.All User.Read")
                                    + "&code_challenge=" + urlEncode(codeChallenge)
                                    + "&code_challenge_method=S256"
                                    + "&state=" + urlEncode(expectedState)
                                    + "&prompt=select_account";
                        } else if ("dropbox".equals(prov)) {
                            if (customClientId == null || customClientId.isEmpty()) {
                                sendOAuthErrorToWeb(prov, "Dropbox app key is required");
                                closeSocketIfCurrent(thisServer);
                                return;
                            }
                            authUrl = "https://www.dropbox.com/oauth2/authorize?"
                                    + "client_id=" + urlEncode(customClientId)
                                    + "&response_type=code"
                                    + "&token_access_type=offline"
                                    + "&redirect_uri=" + urlEncode(redirectUri)
                                    + "&code_challenge=" + urlEncode(codeChallenge)
                                    + "&code_challenge_method=S256"
                                    + "&state=" + urlEncode(expectedState);
                        } else {
                            String cid = (customClientId != null && !customClientId.isEmpty()) ? customClientId : "1039981538650-bu9bqsi2kj3pl1vuaef58ag75qlgka8m.apps.googleusercontent.com";
                            authUrl = "https://accounts.google.com/o/oauth2/v2/auth?"
                                    + "client_id=" + urlEncode(cid)
                                    + "&redirect_uri=" + urlEncode(redirectUri)
                                    + "&response_type=code"
                                    + "&scope=" + urlEncode("openid email profile https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/drive")
                                    + "&access_type=offline"
                                    + "&prompt=consent"
                                    + "&code_challenge=" + urlEncode(codeChallenge)
                                    + "&code_challenge_method=S256"
                                    + "&state=" + urlEncode(expectedState);
                        }

                        final Uri launchUri = Uri.parse(authUrl);
                        runOnUiThread(new Runnable() {
                            @Override
                            public void run() {
                                try {
                                    Intent browserIntent = new Intent(Intent.ACTION_VIEW, launchUri);
                                    // Launch as an in-app Chrome Custom Tab when supported (zero-dep Android API)
                                    Bundle customTabExtras = new Bundle();
                                    customTabExtras.putBinder("android.support.customtabs.extra.SESSION", null);
                                    browserIntent.putExtras(customTabExtras);
                                    browserIntent.putExtra("android.support.customtabs.extra.TOOLBAR_COLOR", Color.parseColor("#080b14"));
                                    browserIntent.putExtra("android.support.customtabs.extra.ENABLE_URLBAR_HIDING", true);
                                    startActivity(browserIntent);
                                } catch (Exception err) {
                                    sendOAuthErrorToWeb(prov, err.getMessage());
                                }
                            }
                        });

                        while (oauthServerSocket == thisServer && !thisServer.isClosed()) {
                            final Socket client = thisServer.accept();
                            if (client.getInetAddress() == null || !client.getInetAddress().isLoopbackAddress()) {
                                try { client.close(); } catch (Exception ignored) {}
                                continue;
                            }
                            // Handle each browser TCP socket concurrently with a short read timeout
                            // so Chrome speculative preconnect sockets never stall the GET /?code= request.
                            ioExecutor.execute(new Runnable() {
                                @Override
                                public void run() {
                                    handleOAuthClientSocket(
                                        client, thisServer, prov, expectedState,
                                        codeVerifier, redirectUri, customClientId
                                    );
                                }
                            });
                        }
                    } catch (Exception ex) {
                        if (server == null || oauthServerSocket == server) {
                            sendOAuthErrorToWeb(prov, ex.getMessage());
                        }
                    } finally {
                        closeSocketIfCurrent(server);
                    }
                }
            });
        }

        @JavascriptInterface
        public void openCloudLogin(final String provider) {
            startRealOAuth(provider);
        }

        @JavascriptInterface
        public String getStorageUsage() {
            try {
                android.os.StatFs stat = new android.os.StatFs(Environment.getExternalStorageDirectory().getPath());
                long totalBytes = stat.getTotalBytes();
                long availableBytes = stat.getAvailableBytes();
                long usedBytes = totalBytes - availableBytes;
                JSONObject obj = new JSONObject();
                obj.put("totalGB", String.format(Locale.US, "%.1f", (double) totalBytes / (1024 * 1024 * 1024)));
                obj.put("usedGB", String.format(Locale.US, "%.1f", (double) usedBytes / (1024 * 1024 * 1024)));
                obj.put("freeGB", String.format(Locale.US, "%.1f", (double) availableBytes / (1024 * 1024 * 1024)));
                obj.put("percent", (int) ((usedBytes * 100) / Math.max(1L, totalBytes)));
                return obj.toString();
            } catch (Exception e) {
                return "{\"totalGB\":\"128.0\",\"usedGB\":\"42.5\",\"freeGB\":\"85.5\",\"percent\":33}";
            }
        }

        @JavascriptInterface
        public String getPendingSharedFiles() {
            String res = pendingSharedFilesJson;
            pendingSharedFilesJson = "[]";
            return res;
        }

        @JavascriptInterface
        public void requestBiometricAuth() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        if (!Api29BiometricHelper.canAuthenticate(MainActivity.this)) {
                            emitBiometricFallback();
                            return;
                        }
                    }

                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                        final Runnable fallbackTask = new Runnable() {
                            @Override
                            public void run() {
                                emitBiometricFallback();
                            }
                        };
                        if (Api28BiometricHelper.authenticate(MainActivity.this, fallbackTask, webView)) {
                            return;
                        }
                    }

                    emitBiometricFallback();
                }
            });
        }

        private void emitBiometricFallback() {
            if (webView != null) {
                webView.evaluateJavascript("if (window.onAuraSyncBiometricFallback) window.onAuraSyncBiometricFallback();", null);
            }
        }

        @JavascriptInterface
        public void createMobileFolder(final String folderName) {
            final String name = folderName != null && !folderName.isEmpty() ? folderName : "aurasync-mobile";
            android.util.Log.d("AuraSyncFolder", "Native createMobileFolder invoked for: " + name);
        }

        @JavascriptInterface
        public void downloadCloudFile(final String fileName) {
            final String name = fileName != null && !fileName.isEmpty() ? fileName : "aurasync-file";
            showToast(name);
        }

        @JavascriptInterface
        public void downloadCloudFileWithAuth(final String fileName, final String downloadUrl, final String bearerToken) {
            String hdrJson = "{}";
            if (bearerToken != null && !bearerToken.isEmpty()) {
                try {
                    JSONObject h = new JSONObject();
                    h.put("Authorization", "Bearer " + bearerToken);
                    hdrJson = h.toString();
                } catch (Exception ignored) {}
            }
            downloadCloudFileReal("legacy_" + System.currentTimeMillis(), fileName, downloadUrl, "GET", hdrJson);
        }

        @JavascriptInterface
        public boolean hasAllFilesAccess() {
            return Build.VERSION.SDK_INT < Build.VERSION_CODES.R || Environment.isExternalStorageManager();
        }

        @JavascriptInterface
        public void downloadCloudFileReal(final String transferId, final String fileName, final String downloadUrl, final String method, final String headersJson) {
            downloadCloudFileExact(transferId, fileName, downloadUrl, method, headersJson, "", 0L);
        }

        @JavascriptInterface
        public void downloadCloudFileToDir(final String transferId, final String fileName, final String downloadUrl, final String method, final String headersJson, final String relativeDir) {
            downloadCloudFileExact(transferId, fileName, downloadUrl, method, headersJson, relativeDir, 0L);
        }

        @JavascriptInterface
        public void downloadCloudFileExact(final String transferId, final String fileName, final String downloadUrl, final String method, final String headersJson, final String relativeDir, final long originalMtimeMs) {
            final String safeName = (fileName != null && !fileName.isEmpty() ? fileName : "aurasync-file")
                    .replaceAll("[\\\\/:*?\"<>|]", "_");
            final String cleanRelDir = sanitizeRelativeDir(relativeDir);
            if (downloadUrl == null || !downloadUrl.toLowerCase(Locale.US).startsWith("https://")) {
                emitNativeDownloadEvent(transferId, false, "Invalid HTTPS download URL", safeName);
                return;
            }
            ioExecutor.execute(new Runnable() {
                @Override
                public void run() {
                    HttpsURLConnection conn = null;
                    File tempOutFile = null;
                    Uri mediaStorePendingUri = null;
                    boolean completedCleanly = false;
                    try {
                        URL initialUrl = new URL(downloadUrl);
                        String initialHost = initialUrl.getHost() != null ? initialUrl.getHost().toLowerCase(Locale.US) : "";
                        String currentUrl = downloadUrl;
                        String reqMethod = (method != null && !method.isEmpty()) ? method.toUpperCase(Locale.US) : "GET";

                        for (int hop = 0; hop < 6; hop++) {
                            if (!currentUrl.toLowerCase(Locale.US).startsWith("https://")) {
                                throw new SecurityException("Blocked non-HTTPS download redirect");
                            }
                            URL u = new URL(currentUrl);
                            String curHost = u.getHost() != null ? u.getHost().toLowerCase(Locale.US) : "";
                            conn = (HttpsURLConnection) u.openConnection();
                            conn.setInstanceFollowRedirects(false);
                            conn.setRequestMethod(hop == 0 ? reqMethod : "GET");
                            conn.setConnectTimeout(20000);
                            conn.setReadTimeout(180000);

                            if (headersJson != null && !headersJson.isEmpty()) {
                                JSONObject hdrs = new JSONObject(headersJson);
                                Iterator<String> keys = hdrs.keys();
                                while (keys.hasNext()) {
                                    String k = keys.next();
                                    // Strip Authorization on cross-host redirects (e.g., Graph -> CDN)
                                    if ("authorization".equalsIgnoreCase(k) && !curHost.equals(initialHost)) {
                                        continue;
                                    }
                                    conn.setRequestProperty(k, hdrs.optString(k, ""));
                                }
                            }

                            int code = conn.getResponseCode();
                            if (code >= 300 && code < 400 && conn.getHeaderField("Location") != null) {
                                currentUrl = conn.getHeaderField("Location");
                                conn.disconnect();
                                conn = null;
                                continue;
                            }
                            break;
                        }

                        if (conn == null || conn.getResponseCode() >= 400) {
                            throw new RuntimeException("HTTP " + (conn != null ? conn.getResponseCode() : 0));
                        }

                        long expectedLen = -1L;
                        try {
                            String cl = conn.getHeaderField("Content-Length");
                            if (cl != null && !cl.trim().isEmpty()) {
                                expectedLen = Long.parseLong(cl.trim());
                            }
                        } catch (Exception ignored) {}

                        boolean hasAllFiles = Build.VERSION.SDK_INT < Build.VERSION_CODES.R || Environment.isExternalStorageManager();
                        boolean isVoiceDir = isVoiceRecordingItem(safeName, cleanRelDir.toLowerCase(Locale.US));
                        OutputStream outStream = null;
                        File directOutFile = null;

                        if (hasAllFiles) {
                            File extRoot = Environment.getExternalStorageDirectory();
                            String effectiveRel = cleanRelDir;
                            if (effectiveRel.isEmpty()) {
                                String classified = classifyScannedFile(safeName, "");
                                if ("image".equals(classified)) effectiveRel = "Pictures/AuraSync";
                                else if ("video".equals(classified)) effectiveRel = "Movies/AuraSync";
                                else if ("audio".equals(classified)) effectiveRel = isVoiceDir ? "Recordings/AuraSync Voice" : "Music/AuraSync Songs";
                                else effectiveRel = "Download/AuraSync";
                            }
                            File targetDir = new File(extRoot, effectiveRel).getCanonicalFile();
                            if (targetDir.getPath().startsWith(extRoot.getCanonicalPath() + File.separator)) {
                                if (!targetDir.exists()) targetDir.mkdirs();
                                if (isVoiceDir) {
                                    try {
                                        File noMedia = new File(targetDir, ".nomedia");
                                        if (!noMedia.exists()) noMedia.createNewFile();
                                    } catch (Exception ignored) {}
                                }
                                directOutFile = new File(targetDir, safeName);
                                if (directOutFile.exists() && directOutFile.length() > 0L
                                        && (expectedLen <= 0L || directOutFile.length() == expectedLen)) {
                                    vibrate(15);
                                    emitNativeDownloadEvent(transferId, true, null, safeName);
                                    return;
                                }
                                tempOutFile = new File(targetDir, ".aurasync_tmp_" + Math.abs((transferId + safeName).hashCode()) + ".part");
                                outStream = new FileOutputStream(tempOutFile);
                            }
                        }

                        if (outStream == null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                            Uri[] pendingUriHolder = new Uri[1];
                            boolean[] alreadyExistsHolder = new boolean[1];
                            outStream = openScopedMediaStoreOutput(safeName, cleanRelDir, isVoiceDir, expectedLen, pendingUriHolder, alreadyExistsHolder);
                            if (alreadyExistsHolder[0]) {
                                vibrate(15);
                                emitNativeDownloadEvent(transferId, true, null, safeName);
                                return;
                            }
                            mediaStorePendingUri = pendingUriHolder[0];
                        }
                        if (outStream == null) {
                            File targetDir = !cleanRelDir.isEmpty()
                                ? new File(Environment.getExternalStorageDirectory(), cleanRelDir)
                                : new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "AuraSync");
                            if (!targetDir.exists()) targetDir.mkdirs();
                            directOutFile = new File(targetDir, safeName);
                            if (directOutFile.exists() && directOutFile.length() > 0L
                                    && (expectedLen <= 0L || directOutFile.length() == expectedLen)) {
                                vibrate(15);
                                emitNativeDownloadEvent(transferId, true, null, safeName);
                                return;
                            }
                            tempOutFile = new File(targetDir, ".aurasync_tmp_" + Math.abs((transferId + safeName).hashCode()) + ".part");
                            outStream = new FileOutputStream(tempOutFile);
                        }

                        if (outStream == null) throw new RuntimeException("Unable to open restore destination");

                        byte[] buf = new byte[131072];
                        long readBytes = 0;
                        long deltaBytes = 0;
                        long lastDlProgress = System.currentTimeMillis();
                        int n;
                        try (InputStream in = conn.getInputStream()) {
                            while ((n = in.read(buf)) > 0) {
                                outStream.write(buf, 0, n);
                                readBytes += n;
                                deltaBytes += n;
                                long nowMs = System.currentTimeMillis();
                                if (nowMs - lastDlProgress >= 250 && deltaBytes > 0) {
                                    emitNativeDownloadProgress(transferId, readBytes, deltaBytes);
                                    deltaBytes = 0;
                                    lastDlProgress = nowMs;
                                }
                            }
                            if (deltaBytes > 0) {
                                emitNativeDownloadProgress(transferId, readBytes, deltaBytes);
                            }
                        } finally {
                            try { outStream.close(); } catch (Exception ignored) {}
                        }

                        boolean sizeValid = readBytes > 0L && (expectedLen <= 0L || readBytes == expectedLen);
                        if (!sizeValid) {
                            if (tempOutFile != null && tempOutFile.exists()) {
                                try { tempOutFile.delete(); } catch (Exception ignored) {}
                            }
                            if (mediaStorePendingUri != null) {
                                try { getContentResolver().delete(mediaStorePendingUri, null, null); } catch (Exception ignored) {}
                            }
                            throw new RuntimeException("Incomplete download (" + readBytes + "/" + expectedLen + " bytes)");
                        }

                        if (tempOutFile != null && directOutFile != null) {
                            if (directOutFile.exists()) {
                                try { directOutFile.delete(); } catch (Exception ignored) {}
                            }
                            if (!tempOutFile.renameTo(directOutFile)) {
                                if (!moveFileSafely(tempOutFile, directOutFile)) {
                                    try { tempOutFile.delete(); } catch (Exception ignored) {}
                                    throw new RuntimeException("Failed committing restored file");
                                }
                            }
                        }

                        if (mediaStorePendingUri != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                            try {
                                android.content.ContentValues clr = new android.content.ContentValues();
                                clr.put(MediaStore.MediaColumns.IS_PENDING, 0);
                                getContentResolver().update(mediaStorePendingUri, clr, null, null);
                            } catch (Exception ignored) {}
                        }
                        completedCleanly = true;

                        if (directOutFile != null && directOutFile.exists()) {
                            if (originalMtimeMs > 0L) {
                                try { directOutFile.setLastModified(originalMtimeMs); } catch (Exception ignored) {}
                            }
                            if (!isVoiceDir) {
                                try {
                                    MediaScannerConnection.scanFile(MainActivity.this, new String[] { directOutFile.getAbsolutePath() }, null, null);
                                } catch (Exception ignored) {}
                            }
                        }

                        vibrate(30);
                        emitNativeDownloadEvent(transferId, true, null, safeName);
                    } catch (Exception err) {
                        emitNativeDownloadEvent(transferId, false, err.getMessage(), safeName);
                    } finally {
                        if (!completedCleanly) {
                            if (tempOutFile != null && tempOutFile.exists()) {
                                try { tempOutFile.delete(); } catch (Exception ignored) {}
                            }
                            if (mediaStorePendingUri != null) {
                                try { getContentResolver().delete(mediaStorePendingUri, null, null); } catch (Exception ignored) {}
                            }
                        }
                        if (conn != null) conn.disconnect();
                    }
                }
            });
        }

        private OutputStream openScopedMediaStoreOutput(String safeName, String cleanRelDir, boolean isVoiceDir, long expectedLen, Uri[] pendingUriOut, boolean[] alreadyExistsOut) {
            try {
                String classified = classifyScannedFile(safeName, "");
                ContentResolver cr = getContentResolver();
                Uri tableUri = android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI;
                String relTarget = Environment.DIRECTORY_DOWNLOADS + "/AuraSync";

                if ("image".equals(classified)) {
                    tableUri = MediaStore.Images.Media.EXTERNAL_CONTENT_URI;
                    if (!cleanRelDir.isEmpty()) {
                        String lower = cleanRelDir.toLowerCase(Locale.US);
                        relTarget = (lower.startsWith("pictures/") || lower.equals("pictures") || lower.startsWith("dcim/") || lower.equals("dcim"))
                            ? cleanRelDir
                            : (Environment.DIRECTORY_PICTURES + "/" + cleanRelDir);
                    } else {
                        relTarget = Environment.DIRECTORY_PICTURES + "/AuraSync";
                    }
                } else if ("video".equals(classified)) {
                    tableUri = MediaStore.Video.Media.EXTERNAL_CONTENT_URI;
                    if (!cleanRelDir.isEmpty()) {
                        String lower = cleanRelDir.toLowerCase(Locale.US);
                        relTarget = (lower.startsWith("movies/") || lower.equals("movies") || lower.startsWith("dcim/") || lower.equals("dcim") || lower.startsWith("pictures/"))
                            ? cleanRelDir
                            : (Environment.DIRECTORY_MOVIES + "/" + cleanRelDir);
                    } else {
                        relTarget = Environment.DIRECTORY_MOVIES + "/AuraSync";
                    }
                } else if ("audio".equals(classified)) {
                    tableUri = MediaStore.Audio.Media.EXTERNAL_CONTENT_URI;
                    if (!cleanRelDir.isEmpty()) {
                        String lower = cleanRelDir.toLowerCase(Locale.US);
                        boolean allowedAudioRoot = lower.startsWith("music") || lower.startsWith("podcasts") || lower.startsWith("ringtones") || lower.startsWith("alarms") || lower.startsWith("notifications")
                            || (Build.VERSION.SDK_INT >= 31 && lower.startsWith("recordings"));
                        relTarget = allowedAudioRoot
                            ? cleanRelDir
                            : ((isVoiceDir && Build.VERSION.SDK_INT >= 31) ? ("Recordings/" + cleanRelDir) : (Environment.DIRECTORY_MUSIC + "/" + cleanRelDir));
                    } else {
                        relTarget = isVoiceDir && Build.VERSION.SDK_INT >= 31 ? "Recordings/AuraSync" : (Environment.DIRECTORY_MUSIC + "/AuraSync");
                    }
                } else if (!cleanRelDir.isEmpty()) {
                    String lower = cleanRelDir.toLowerCase(Locale.US);
                    if (lower.startsWith("documents")) {
                        tableUri = MediaStore.Files.getContentUri("external");
                        relTarget = cleanRelDir;
                    } else if (lower.startsWith("download")) {
                        tableUri = MediaStore.Downloads.EXTERNAL_CONTENT_URI;
                        relTarget = cleanRelDir;
                    }
                }

                // Deduplicate in MediaStore before inserting: purge 0-byte incomplete rows & skip if valid copy exists
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    String normRel = relTarget.endsWith("/") ? relTarget : (relTarget + "/");
                    String[] proj = new String[] { MediaStore.MediaColumns._ID, MediaStore.MediaColumns.SIZE };
                    String sel = MediaStore.MediaColumns.DISPLAY_NAME + "=? AND " + MediaStore.MediaColumns.RELATIVE_PATH + "=?";
                    try (Cursor c = cr.query(tableUri, proj, sel, new String[] { safeName, normRel }, null)) {
                        if (c != null) {
                            while (c.moveToNext()) {
                                long existId = c.getLong(0);
                                long existSize = c.getLong(1);
                                if (existSize <= 0L) {
                                    try { cr.delete(ContentUris.withAppendedId(tableUri, existId), null, null); } catch (Exception ignored) {}
                                } else if (expectedLen <= 0L || existSize == expectedLen) {
                                    if (alreadyExistsOut != null) alreadyExistsOut[0] = true;
                                    return null;
                                }
                            }
                        }
                    } catch (Exception ignored) {}
                }

                android.content.ContentValues values = new android.content.ContentValues();
                values.put(MediaStore.MediaColumns.DISPLAY_NAME, safeName);
                values.put(MediaStore.MediaColumns.RELATIVE_PATH, relTarget);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    values.put(MediaStore.MediaColumns.IS_PENDING, 1);
                }
                Uri savedUri = cr.insert(tableUri, values);
                if (savedUri != null) {
                    OutputStream os = cr.openOutputStream(savedUri);
                    if (os != null) {
                        if (pendingUriOut != null) pendingUriOut[0] = savedUri;
                        return os;
                    }
                    try { cr.delete(savedUri, null, null); } catch (Exception ignored) {}
                }
            } catch (Exception ignored) {}
            try {
                android.content.ContentValues fallback = new android.content.ContentValues();
                fallback.put(MediaStore.MediaColumns.DISPLAY_NAME, safeName);
                fallback.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/AuraSync");
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    fallback.put(MediaStore.MediaColumns.IS_PENDING, 1);
                }
                Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, fallback);
                if (uri != null) {
                    OutputStream os = getContentResolver().openOutputStream(uri);
                    if (os != null) {
                        if (pendingUriOut != null) pendingUriOut[0] = uri;
                        return os;
                    }
                    try { getContentResolver().delete(uri, null, null); } catch (Exception ignored) {}
                }
                return null;
            } catch (Exception ignored) {
                return null;
            }
        }

        @JavascriptInterface
        public void installUpdateApk(final String apkUrl, final String expectedSha256) {
            if (!isTrustedGitHubUrl(apkUrl)) {
                sendUpdateProgressJs(-1, 0, 0, "Untrusted APK update URL");
                return;
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !getPackageManager().canRequestPackageInstalls()) {
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        try {
                            Intent permIntent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES);
                            permIntent.setData(Uri.parse("package:" + getPackageName()));
                            startActivity(permIntent);
                        } catch (Exception ignored) {}
                    }
                });
                sendUpdateProgressJs(-1, 0, 0, "Allow installing unknown apps in Settings and try again");
                return;
            }
            ioExecutor.execute(new Runnable() {
                @Override
                public void run() {
                    HttpsURLConnection conn = null;
                    File tempOutFile = null;
                    Uri mediaStorePendingUri = null;
                    boolean completedCleanly = false;
                    try {
                        String currentUrl = apkUrl;
                        for (int hop = 0; hop < 6; hop++) {
                            if (!isTrustedGitHubUrl(currentUrl)) {
                                throw new SecurityException("Blocked non-trusted update redirect");
                            }
                            conn = (HttpsURLConnection) new URL(currentUrl).openConnection();
                            conn.setInstanceFollowRedirects(false);
                            conn.setConnectTimeout(20000);
                            conn.setReadTimeout(120000);
                            int code = conn.getResponseCode();
                            if (code >= 300 && code < 400 && conn.getHeaderField("Location") != null) {
                                currentUrl = conn.getHeaderField("Location");
                                conn.disconnect();
                                conn = null;
                                continue;
                            }
                            break;
                        }
                        if (conn == null || conn.getResponseCode() != 200) {
                            throw new RuntimeException("Download failed");
                        }

                        long total = conn.getContentLengthLong();
                        File apkFile = new File(getCacheDir(), "aurasync-update.apk");
                        MessageDigest sha = MessageDigest.getInstance("SHA-256");
                        byte[] buf = new byte[16384];
                        long read = 0;
                        boolean checkedMagic = false;

                        try (InputStream in = conn.getInputStream(); FileOutputStream out = new FileOutputStream(apkFile)) {
                            int n;
                            while ((n = in.read(buf)) > 0) {
                                if (!checkedMagic) {
                                    checkedMagic = true;
                                    if (n < 2 || buf[0] != 0x50 || buf[1] != 0x4B) {
                                        throw new SecurityException("Downloaded update is not a valid APK");
                                    }
                                }
                                sha.update(buf, 0, n);
                                out.write(buf, 0, n);
                                read += n;
                                int pct = total > 0 ? (int) Math.min(100, (read * 100) / total) : 25;
                                sendUpdateProgressJs(pct, read / (1024.0 * 1024.0), total > 0 ? total / (1024.0 * 1024.0) : 0, null);
                            }
                        }

                        if (expectedSha256 != null && !expectedSha256.isEmpty()) {
                            String actualHex = toHex(sha.digest());
                            if (!expectedSha256.equalsIgnoreCase(actualHex)) {
                                apkFile.delete();
                                throw new SecurityException("APK SHA-256 checksum mismatch");
                            }
                        }

                        sendUpdateProgressJs(100, read / (1024.0 * 1024.0), total > 0 ? total / (1024.0 * 1024.0) : 0, null);

                        runOnUiThread(new Runnable() {
                            @Override
                            public void run() {
                                try {
                                    Uri uri = new Uri.Builder()
                                            .scheme("content")
                                            .authority(AuraSyncFileProvider.AUTHORITY)
                                            .appendPath("aurasync-update.apk")
                                            .build();
                                    Intent installIntent = new Intent(Intent.ACTION_VIEW);
                                    installIntent.setDataAndType(uri, "application/vnd.android.package-archive");
                                    installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                                    startActivity(installIntent);
                                } catch (Exception e) {
                                    sendUpdateProgressJs(-1, 0, 0, e.getMessage());
                                }
                            }
                        });
                    } catch (Exception err) {
                        sendUpdateProgressJs(-1, 0, 0, err.getMessage());
                    } finally {
                        if (conn != null) conn.disconnect();
                    }
                }
            });
        }

        @JavascriptInterface
        public void uploadContentUri(final String transferId, final String contentUriStr, final String uploadUrl, final String method, final String headersJson) {
            if (uploadUrl == null || !uploadUrl.toLowerCase(Locale.US).startsWith("https://")) {
                emitNativeUploadEvent(transferId, false, "Invalid HTTPS upload URL", 0);
                return;
            }
            ioExecutor.execute(new Runnable() {
                @Override
                public void run() {
                    HttpsURLConnection conn = null;
                    File tempOutFile = null;
                    Uri mediaStorePendingUri = null;
                    boolean completedCleanly = false;
                    try {
                        Uri srcUri = Uri.parse(contentUriStr);
                        boolean isFileScheme = "file".equalsIgnoreCase(srcUri.getScheme());
                        File rawFile = isFileScheme && srcUri.getPath() != null ? new File(srcUri.getPath()) : null;
                        ContentResolver cr = getContentResolver();
                        long total = -1;
                        if (rawFile != null && rawFile.isFile()) {
                            total = rawFile.length();
                        } else {
                            try (Cursor c = cr.query(srcUri, null, null, null, null)) {
                                if (c != null && c.moveToFirst()) {
                                    int idx = c.getColumnIndex(OpenableColumns.SIZE);
                                    if (idx >= 0) total = c.getLong(idx);
                                }
                            } catch (Exception ignored) {}
                        }

                        conn = (HttpsURLConnection) new URL(uploadUrl).openConnection();
                        conn.setRequestMethod((method != null && !method.isEmpty()) ? method : "POST");
                        conn.setDoOutput(true);
                        conn.setConnectTimeout(30000);
                        conn.setReadTimeout(300000);
                        if (total >= 0) {
                            conn.setFixedLengthStreamingMode(total);
                        } else {
                            conn.setChunkedStreamingMode(262144);
                        }
                        if (headersJson != null && !headersJson.isEmpty()) {
                            JSONObject hdrs = new JSONObject(headersJson);
                            Iterator<String> keys = hdrs.keys();
                            while (keys.hasNext()) {
                                String k = keys.next();
                                conn.setRequestProperty(k, hdrs.optString(k, ""));
                            }
                        }

                        byte[] buf = new byte[131072];
                        long sentBytes = 0;
                        long deltaBytes = 0;
                        long lastProgressAt = System.currentTimeMillis();
                        InputStream rawStream = (rawFile != null) ? new FileInputStream(rawFile) : cr.openInputStream(srcUri);
                        try (InputStream in = rawStream; OutputStream out = conn.getOutputStream()) {
                            if (in == null) throw new RuntimeException("Cannot read shared file URI");
                            int n;
                            while ((n = in.read(buf)) > 0) {
                                out.write(buf, 0, n);
                                sentBytes += n;
                                deltaBytes += n;
                                long nowMs = System.currentTimeMillis();
                                if (nowMs - lastProgressAt >= 250 && deltaBytes > 0) {
                                    emitNativeUploadProgress(transferId, sentBytes, deltaBytes);
                                    deltaBytes = 0;
                                    lastProgressAt = nowMs;
                                }
                            }
                            out.flush();
                            if (deltaBytes > 0) {
                                emitNativeUploadProgress(transferId, sentBytes, deltaBytes);
                            }
                        }

                        int status = conn.getResponseCode();
                        InputStream respStream = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
                        StringBuilder sb = new StringBuilder();
                        if (respStream != null) {
                            try (BufferedReader br = new BufferedReader(new InputStreamReader(respStream, StandardCharsets.UTF_8))) {
                                String line;
                                while ((line = br.readLine()) != null) sb.append(line);
                            }
                        }
                        if (status >= 200 && status < 300) {
                            emitNativeUploadEvent(transferId, true, sb.toString(), status);
                        } else {
                            emitNativeUploadEvent(transferId, false, "HTTP " + status + ": " + sb.toString(), status);
                        }
                    } catch (Exception ex) {
                        emitNativeUploadEvent(transferId, false, ex.getMessage(), 0);
                    } finally {
                        if (conn != null) conn.disconnect();
                    }
                }
            });
        }

        private String sanitizeRelativeDir(String raw) {
            if (raw == null || raw.trim().isEmpty()) return "";
            String cleaned = raw.replace('\\', '/').trim();
            String[] parts = cleaned.split("/");
            StringBuilder sb = new StringBuilder();
            for (String part : parts) {
                if (part == null) continue;
                String seg = part.trim();
                if (seg.isEmpty() || ".".equals(seg) || "..".equals(seg)) continue;
                if (sb.length() > 0) sb.append("/");
                sb.append(seg);
            }
            return sb.toString();
        }

        private String extractRelativeDirFromAbs(String absPath) {
            if (absPath == null || absPath.trim().isEmpty()) return "";
            String norm = absPath.replace('\\', '/');
            int slash = norm.lastIndexOf('/');
            if (slash <= 0) return "";
            String dir = norm.substring(0, slash);
            dir = dir.replaceFirst("(?i)^/storage/emulated/\\d+/?", "")
                     .replaceFirst("(?i)^/sdcard/?", "")
                     .replaceFirst("(?i)^/storage/[^/]+/?", "");
            return sanitizeRelativeDir(dir);
        }

        private boolean isVoiceRecordingItem(String name, String lowerPathOrDir) {
            String n = name != null ? name.toLowerCase(Locale.US) : "";
            String p = lowerPathOrDir != null ? lowerPathOrDir.toLowerCase(Locale.US) : "";
            if (n.endsWith(".opus") || n.endsWith(".amr")) return true;
            if (n.startsWith("ptt-") || n.startsWith("aud-") || n.startsWith("call_") || n.startsWith("voice_")) return true;
            return p.contains("whatsapp voice notes")
                || p.contains("whatsapp audio")
                || p.contains("telegram audio")
                || p.contains("callrecordings")
                || p.contains("call recordings")
                || p.contains("/call")
                || p.equals("recordings")
                || p.startsWith("recordings/")
                || p.contains("/recordings")
                || p.contains("sound_recorder")
                || p.contains("voicerecorder");
        }

        private String classifyScannedFile(String name, String mime) {
            String lower = name != null ? name.toLowerCase(Locale.US) : "";
            String m = mime != null ? mime.toLowerCase(Locale.US) : "";
            if (lower.endsWith(".apk") || lower.endsWith(".xapk") || lower.endsWith(".apkm") || lower.endsWith(".apks") || m.contains("android.package-archive")) {
                return "apk";
            }
            if (lower.endsWith(".zip") || lower.endsWith(".rar") || lower.endsWith(".7z") || lower.endsWith(".tar") || lower.endsWith(".gz") || lower.endsWith(".bz2") || lower.endsWith(".xz")) {
                return "archive";
            }
            if (m.startsWith("image/") || lower.endsWith(".jpg") || lower.endsWith(".jpeg") || lower.endsWith(".png") || lower.endsWith(".webp") || lower.endsWith(".heic") || lower.endsWith(".heif") || lower.endsWith(".gif") || lower.endsWith(".bmp") || lower.endsWith(".dng")) {
                return "image";
            }
            if (m.startsWith("video/") || lower.endsWith(".mp4") || lower.endsWith(".mov") || lower.endsWith(".mkv") || lower.endsWith(".avi") || lower.endsWith(".webm") || lower.endsWith(".3gp") || lower.endsWith(".m4v")) {
                return "video";
            }
            if (m.startsWith("audio/") || lower.endsWith(".mp3") || lower.endsWith(".m4a") || lower.endsWith(".wav") || lower.endsWith(".ogg") || lower.endsWith(".opus") || lower.endsWith(".aac") || lower.endsWith(".flac") || lower.endsWith(".amr")) {
                return "audio";
            }
            return "doc";
        }

        private void incrementScanStats(int[] stats, String classified, String pathLower) {
            if ("image".equals(classified)) stats[0]++;
            else if ("video".equals(classified)) stats[1]++;
            else if ("audio".equals(classified)) stats[2]++;
            else if ("archive".equals(classified)) stats[3]++;
            else if ("apk".equals(classified)) stats[4]++;
            else stats[5]++;
            if (pathLower != null && (pathLower.contains("/download/") || pathLower.contains("/downloads/"))) {
                stats[6]++;
            }
        }

        private void walkAllDeviceFiles(File dir, JSONArray out, int limit, java.util.Set<String> seen, int[] stats, int depth) {
            if (dir == null || !dir.isDirectory() || depth > 10 || out.length() >= limit) return;
            File[] children = dir.listFiles();
            if (children == null) return;
            for (File f : children) {
                if (out.length() >= limit) break;
                String name = f.getName();
                if (name == null || name.isEmpty() || name.startsWith(".") || name.startsWith(".trashed-")) continue;
                String abs = f.getAbsolutePath();
                String lower = abs.toLowerCase(Locale.US);
                if (lower.contains("/android/data") || lower.contains("/android/obb") || lower.contains("/.thumbnails")) continue;

                if (f.isDirectory()) {
                    walkAllDeviceFiles(f, out, limit, seen, stats, depth + 1);
                } else if (f.isFile()) {
                    long sizeBytes = f.length();
                    if (sizeBytes <= 0L) continue;
                    String dedupeAbs = abs;
                    try { dedupeAbs = f.getCanonicalPath(); } catch (Exception ignored) {}
                    if (!seen.add(dedupeAbs)) continue;
                    try {
                        String ext = "";
                        int dot = name.lastIndexOf('.');
                        if (dot >= 0 && dot < name.length() - 1) ext = name.substring(dot + 1).toLowerCase(Locale.US);
                        String mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
                        if (mime == null || mime.isEmpty()) mime = "application/octet-stream";
                        String classified = classifyScannedFile(name, mime);
                        incrementScanStats(stats, classified, lower);
                        String relDir = extractRelativeDirFromAbs(abs);

                        JSONObject obj = new JSONObject();
                        obj.put("id", "native_fs_" + out.length() + "_" + Math.abs(abs.hashCode()));
                        obj.put("name", name);
                        obj.put("type", classified);
                        if ("audio".equals(classified)) {
                            obj.put("audioKind", isVoiceRecordingItem(name, lower) ? "voice" : "music");
                        }
                        if (!relDir.isEmpty()) obj.put("relativeDir", relDir);
                        obj.put("mimeType", mime);
                        obj.put("sizeBytes", sizeBytes);
                        obj.put("sizeMB", Math.round(((double) sizeBytes / 1048576.0) * 100.0) / 100.0);
                        obj.put("uri", Uri.fromFile(f).toString());
                        obj.put("filePath", abs);
                        obj.put("dateModified", f.lastModified() / 1000L);
                        out.put(obj);
                    } catch (Exception ignored) {}
                }
            }
        }

        private void collectMediaUri(ContentResolver cr, Uri baseUri, String kind, JSONArray out, int limit, java.util.Set<String> seen, int[] stats) {
            if (out.length() >= limit) return;
            java.util.List<String> projList = new java.util.ArrayList<>(java.util.Arrays.asList(
                MediaStore.MediaColumns._ID,
                MediaStore.MediaColumns.DISPLAY_NAME,
                MediaStore.MediaColumns.MIME_TYPE,
                MediaStore.MediaColumns.SIZE,
                MediaStore.MediaColumns.DATA,
                MediaStore.MediaColumns.DATE_MODIFIED
            ));
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                projList.add(MediaStore.MediaColumns.RELATIVE_PATH);
            }
            String[] projection = projList.toArray(new String[0]);
            String sortOrder = MediaStore.MediaColumns.DATE_MODIFIED + " DESC";
            try (Cursor c = cr.query(baseUri, projection, null, null, sortOrder)) {
                if (c == null) return;
                int idCol = c.getColumnIndex(MediaStore.MediaColumns._ID);
                int nameCol = c.getColumnIndex(MediaStore.MediaColumns.DISPLAY_NAME);
                int mimeCol = c.getColumnIndex(MediaStore.MediaColumns.MIME_TYPE);
                int sizeCol = c.getColumnIndex(MediaStore.MediaColumns.SIZE);
                int dataCol = c.getColumnIndex(MediaStore.MediaColumns.DATA);
                int dateCol = c.getColumnIndex(MediaStore.MediaColumns.DATE_MODIFIED);
                int relCol = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q ? c.getColumnIndex(MediaStore.MediaColumns.RELATIVE_PATH) : -1;

                while (c.moveToNext() && out.length() < limit) {
                    long id = idCol >= 0 ? c.getLong(idCol) : -1L;
                    if (id < 0) continue;
                    String filePath = dataCol >= 0 ? c.getString(dataCol) : null;
                    String lowerPath = filePath != null ? filePath.toLowerCase(Locale.US) : "";
                    if (filePath != null) {
                        if (lowerPath.contains("/android/data/") || lowerPath.contains("/android/obb/") || lowerPath.contains("/.") || lowerPath.contains("/.trashed-")) {
                            continue;
                        }
                    }
                    Uri itemUri = ContentUris.withAppendedId(baseUri, id);
                    String uriStr = itemUri.toString();
                    String dedupeKey = uriStr;
                    if (filePath != null && !filePath.isEmpty()) {
                        try { dedupeKey = new File(filePath).getCanonicalPath(); } catch (Exception ignored) { dedupeKey = filePath; }
                    }
                    if (!seen.add(dedupeKey)) continue;

                    long sizeBytes = sizeCol >= 0 ? Math.max(0L, c.getLong(sizeCol)) : 0L;
                    if (sizeBytes <= 0L) continue;
                    String name = nameCol >= 0 ? c.getString(nameCol) : null;
                    if (name == null || name.isEmpty()) {
                        name = (filePath != null && !filePath.isEmpty()) ? new File(filePath).getName() : ("item_" + id);
                    }
                    String mime = mimeCol >= 0 ? c.getString(mimeCol) : null;
                    if (mime == null || mime.isEmpty()) mime = "application/octet-stream";

                    String relDir = (relCol >= 0 && c.getString(relCol) != null)
                        ? sanitizeRelativeDir(c.getString(relCol))
                        : extractRelativeDirFromAbs(filePath);
                    String pathForCheck = !lowerPath.isEmpty() ? lowerPath : relDir.toLowerCase(Locale.US);

                    String classified = classifyScannedFile(name, mime);
                    incrementScanStats(stats, classified, pathForCheck);

                    JSONObject obj = new JSONObject();
                    obj.put("id", "native_" + classified + "_" + id);
                    obj.put("name", name);
                    obj.put("type", classified);
                    if ("audio".equals(classified)) {
                        obj.put("audioKind", isVoiceRecordingItem(name, pathForCheck) ? "voice" : "music");
                    }
                    if (!relDir.isEmpty()) obj.put("relativeDir", relDir);
                    obj.put("mimeType", mime);
                    obj.put("sizeBytes", sizeBytes);
                    obj.put("sizeMB", Math.round(((double) sizeBytes / 1048576.0) * 100.0) / 100.0);
                    obj.put("uri", uriStr);
                    if (filePath != null) obj.put("filePath", filePath);
                    if (dateCol >= 0) obj.put("dateModified", c.getLong(dateCol));
                    out.put(obj);
                }
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public String scanDeviceMediaAndFiles() {
            JSONObject res = new JSONObject();
            try {
                boolean hasAllFiles = Build.VERSION.SDK_INT < Build.VERSION_CODES.R || Environment.isExternalStorageManager();
                JSONObject permsObj = new JSONObject(buildPermissionsStatusJson());
                boolean hasMediaPerm = permsObj.optBoolean("photos", false) || permsObj.optBoolean("videos", false) || permsObj.optBoolean("audio", false) || hasAllFiles;
                res.put("permissionGranted", hasMediaPerm);
                res.put("hasAllFilesAccess", hasAllFiles);

                JSONArray arr = new JSONArray();
                int[] stats = new int[7]; // [images, videos, audio, archives, apks, docs, downloads]
                if (hasMediaPerm) {
                    java.util.Set<String> seen = new java.util.HashSet<>();
                    int maxItems = 15000;
                    if (hasAllFiles) {
                        walkAllDeviceFiles(Environment.getExternalStorageDirectory(), arr, maxItems, seen, stats, 0);
                    }
                    ContentResolver cr = getContentResolver();
                    collectMediaUri(cr, MediaStore.Images.Media.EXTERNAL_CONTENT_URI, "image", arr, maxItems, seen, stats);
                    collectMediaUri(cr, MediaStore.Video.Media.EXTERNAL_CONTENT_URI, "video", arr, maxItems, seen, stats);
                    collectMediaUri(cr, MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, "audio", arr, maxItems, seen, stats);
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        collectMediaUri(cr, MediaStore.Downloads.EXTERNAL_CONTENT_URI, "doc", arr, maxItems, seen, stats);
                    }
                    collectMediaUri(cr, MediaStore.Files.getContentUri("external"), "doc", arr, maxItems, seen, stats);
                }
                long totalBytes = 0L;
                for (int i = 0; i < arr.length(); i++) {
                    totalBytes += arr.getJSONObject(i).optLong("sizeBytes", 0L);
                }
                JSONObject cats = new JSONObject();
                cats.put("images", stats[0]);
                cats.put("videos", stats[1]);
                cats.put("audio", stats[2]);
                cats.put("archives", stats[3]);
                cats.put("apks", stats[4]);
                cats.put("docs", stats[5]);
                cats.put("downloads", stats[6]);
                res.put("categories", cats);
                res.put("items", arr);
                res.put("count", arr.length());
                res.put("totalBytes", totalBytes);
                res.put("totalMB", Math.round(((double) totalBytes / 1048576.0) * 10.0) / 10.0);
            } catch (Exception e) {
                try {
                    res.put("permissionGranted", false);
                    res.put("items", new JSONArray());
                    res.put("error", e.getMessage());
                } catch (Exception ignored) {}
            }
            return res.toString();
        }

        @JavascriptInterface
        public String deleteLocalItem(final String contentUriStr, final String filePath) {
            JSONObject res = new JSONObject();
            boolean deleted = false;
            try {
                String effectivePath = filePath;
                if ((effectivePath == null || effectivePath.trim().isEmpty()) && contentUriStr != null && contentUriStr.startsWith("file://")) {
                    effectivePath = Uri.parse(contentUriStr).getPath();
                }
                if (effectivePath != null && !effectivePath.trim().isEmpty()) {
                    File extRoot = Environment.getExternalStorageDirectory();
                    File target = new File(effectivePath).getCanonicalFile();
                    if (extRoot != null && target.getPath().startsWith(extRoot.getCanonicalPath() + File.separator) && target.exists() && target.isFile()) {
                        if (target.delete()) {
                            deleted = true;
                            try {
                                MediaScannerConnection.scanFile(MainActivity.this, new String[] { target.getAbsolutePath() }, null, null);
                            } catch (Exception ignored) {}
                        }
                    }
                }
                if (!deleted && contentUriStr != null && !contentUriStr.trim().isEmpty() && !contentUriStr.startsWith("file://")) {
                    try {
                        int rows = getContentResolver().delete(Uri.parse(contentUriStr), null, null);
                        if (rows > 0) deleted = true;
                    } catch (SecurityException secEx) {
                        res.put("needsAllFilesAccess", Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && !Environment.isExternalStorageManager());
                        res.put("error", secEx.getMessage());
                    }
                }
                res.put("deleted", deleted);
                if (!res.has("needsAllFilesAccess")) {
                    res.put("needsAllFilesAccess", !deleted && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && !Environment.isExternalStorageManager());
                }
            } catch (Exception e) {
                try {
                    res.put("deleted", deleted);
                    res.put("error", e.getMessage());
                } catch (Exception ignored) {}
            }
            return res.toString();
        }

        private boolean moveFileSafely(File src, File dst) {
            try {
                if (src.equals(dst)) return true;
                File parent = dst.getParentFile();
                if (parent != null && !parent.exists()) parent.mkdirs();
                File target = dst;
                if (target.exists()) {
                    String name = dst.getName();
                    int dot = name.lastIndexOf('.');
                    String base = dot > 0 ? name.substring(0, dot) : name;
                    String ext = dot > 0 ? name.substring(dot) : "";
                    target = new File(parent, base + "_" + System.currentTimeMillis() + ext);
                }
                if (src.renameTo(target)) return true;
                try (InputStream in = new FileInputStream(src); OutputStream out = new FileOutputStream(target)) {
                    byte[] buf = new byte[131072];
                    int n;
                    while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                    out.flush();
                }
                if (target.exists() && target.length() == src.length()) {
                    src.delete();
                    return true;
                }
            } catch (Exception ignored) {}
            return false;
        }

        @JavascriptInterface
        public String organizeRestoredDownloads() {
            JSONObject res = new JSONObject();
            int movedMusic = 0;
            int movedVoice = 0;
            int movedPhotos = 0;
            int movedVideos = 0;
            try {
                boolean hasAllFiles = Build.VERSION.SDK_INT < Build.VERSION_CODES.R || Environment.isExternalStorageManager();
                res.put("hasAllFilesAccess", hasAllFiles);
                if (!hasAllFiles) {
                    res.put("success", false);
                    res.put("needsAllFilesAccess", true);
                    return res.toString();
                }

                File extRoot = Environment.getExternalStorageDirectory();
                File srcDir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "AuraSync");
                if (!srcDir.exists() || !srcDir.isDirectory()) {
                    res.put("success", true);
                    res.put("movedMusic", 0);
                    res.put("movedVoice", 0);
                    res.put("movedPhotos", 0);
                    res.put("movedVideos", 0);
                    return res.toString();
                }

                File voiceDir = new File(extRoot, "Recordings/AuraSync Voice");
                if (!voiceDir.exists()) voiceDir.mkdirs();
                try {
                    File noMedia = new File(voiceDir, ".nomedia");
                    if (!noMedia.exists()) noMedia.createNewFile();
                } catch (Exception ignored) {}

                File musicDir = new File(extRoot, "Music/AuraSync Songs");
                File picDir = new File(extRoot, "Pictures/AuraSync Restored");
                File vidDir = new File(extRoot, "Movies/AuraSync Restored");

                java.util.List<String> scanPaths = new java.util.ArrayList<>();
                File[] files = srcDir.listFiles();
                if (files != null) {
                    for (File f : files) {
                        if (!f.isFile()) continue;
                        String name = f.getName();
                        if (name.startsWith(".")) continue;
                        String lower = name.toLowerCase(Locale.US);
                        String classified = classifyScannedFile(name, "");
                        if ("audio".equals(classified)) {
                            if (isVoiceRecordingItem(name, lower)) {
                                File dst = new File(voiceDir, name);
                                String oldPath = f.getAbsolutePath();
                                if (moveFileSafely(f, dst)) {
                                    movedVoice++;
                                    scanPaths.add(oldPath);
                                }
                            } else {
                                File dst = new File(musicDir, name);
                                String oldPath = f.getAbsolutePath();
                                if (moveFileSafely(f, dst)) {
                                    movedMusic++;
                                    scanPaths.add(oldPath);
                                    scanPaths.add(dst.getAbsolutePath());
                                }
                            }
                        } else if ("image".equals(classified)) {
                            File dst = new File(picDir, name);
                            String oldPath = f.getAbsolutePath();
                            if (moveFileSafely(f, dst)) {
                                movedPhotos++;
                                scanPaths.add(oldPath);
                                scanPaths.add(dst.getAbsolutePath());
                            }
                        } else if ("video".equals(classified)) {
                            File dst = new File(vidDir, name);
                            String oldPath = f.getAbsolutePath();
                            if (moveFileSafely(f, dst)) {
                                movedVideos++;
                                scanPaths.add(oldPath);
                                scanPaths.add(dst.getAbsolutePath());
                            }
                        }
                    }
                }

                if (!scanPaths.isEmpty()) {
                    try {
                        MediaScannerConnection.scanFile(MainActivity.this, scanPaths.toArray(new String[0]), null, null);
                    } catch (Exception ignored) {}
                }

                res.put("success", true);
                res.put("movedMusic", movedMusic);
                res.put("movedVoice", movedVoice);
                res.put("movedPhotos", movedPhotos);
                res.put("movedVideos", movedVideos);
            } catch (Exception e) {
                try {
                    res.put("success", false);
                    res.put("error", e.getMessage());
                } catch (Exception ignored) {}
            }
            return res.toString();
        }

        private String stripMediaStoreCopySuffix(String fileName) {
            if (fileName == null) return "";
            return fileName.replaceFirst(" \\(\\d+\\)(?=\\.[^.]+$|$)", "");
        }

        @JavascriptInterface
        public String cleanupRestoredDuplicates() {
            JSONObject res = new JSONObject();
            int deletedCorrupt = 0;
            int deletedDuplicates = 0;
            int keptCount = 0;
            long freedBytes = 0L;
            try {
                boolean hasAllFiles = Build.VERSION.SDK_INT < Build.VERSION_CODES.R || Environment.isExternalStorageManager();
                res.put("hasAllFilesAccess", hasAllFiles);

                java.util.List<String> scanPaths = new java.util.ArrayList<>();
                ContentResolver cr = getContentResolver();

                // 1. Purge 0-byte / broken MediaStore rows & orphan stale entries inside AuraSync folders
                Uri[] mediaTables = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                    ? new Uri[] {
                        MediaStore.Video.Media.EXTERNAL_CONTENT_URI,
                        MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
                        MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,
                        MediaStore.Downloads.EXTERNAL_CONTENT_URI
                      }
                    : new Uri[] {
                        MediaStore.Video.Media.EXTERNAL_CONTENT_URI,
                        MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
                        MediaStore.Audio.Media.EXTERNAL_CONTENT_URI
                      };

                for (Uri tableUri : mediaTables) {
                    try {
                        java.util.Map<String, java.util.List<long[]>> msDupGroups = new java.util.LinkedHashMap<>();
                        java.util.Map<Long, String> idToName = new java.util.HashMap<>();
                        java.util.Map<Long, String> idToData = new java.util.HashMap<>();
                        String[] proj = new String[] {
                            MediaStore.MediaColumns._ID,
                            MediaStore.MediaColumns.DISPLAY_NAME,
                            MediaStore.MediaColumns.SIZE,
                            MediaStore.MediaColumns.DATA,
                            Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q ? MediaStore.MediaColumns.RELATIVE_PATH : MediaStore.MediaColumns.DATA
                        };
                        try (Cursor c = cr.query(tableUri, proj, null, null, null)) {
                            if (c != null) {
                                while (c.moveToNext()) {
                                    long id = c.getLong(0);
                                    String name = c.getString(1);
                                    long size = c.getLong(2);
                                    String dataPath = c.getString(3);
                                    String relPath = c.getString(4);
                                    String checkStr = ((relPath != null ? relPath : "") + " " + (dataPath != null ? dataPath : "")).toLowerCase(Locale.US);
                                    if (!checkStr.contains("aurasync")) continue;

                                    if (size <= 0L || (name != null && name.startsWith(".aurasync_tmp_"))) {
                                        try {
                                            if (cr.delete(ContentUris.withAppendedId(tableUri, id), null, null) > 0) {
                                                deletedCorrupt++;
                                            }
                                        } catch (Exception ignored) {}
                                        if (dataPath != null && !dataPath.isEmpty()) {
                                            File f = new File(dataPath);
                                            if (f.exists() && f.isFile() && f.length() <= 0L) {
                                                f.delete();
                                            }
                                            scanPaths.add(dataPath);
                                        }
                                        continue;
                                    }

                                    if (dataPath != null && !dataPath.isEmpty() && hasAllFiles && !(new File(dataPath).exists())) {
                                        try {
                                            if (cr.delete(ContentUris.withAppendedId(tableUri, id), null, null) > 0) {
                                                deletedCorrupt++;
                                            }
                                        } catch (Exception ignored) {}
                                        continue;
                                    }

                                    String baseStem = stripMediaStoreCopySuffix(name != null ? name : "").toLowerCase(Locale.US);
                                    String folderKey = (relPath != null ? relPath : (dataPath != null ? new File(dataPath).getParent() : "aurasync")).toLowerCase(Locale.US);
                                    String gKey = folderKey + "|" + baseStem + "|" + size;
                                    java.util.List<long[]> bucket = msDupGroups.get(gKey);
                                    if (bucket == null) {
                                        bucket = new java.util.ArrayList<>();
                                        msDupGroups.put(gKey, bucket);
                                    }
                                    idToName.put(id, name != null ? name : "");
                                    if (dataPath != null) idToData.put(id, dataPath);
                                    bucket.add(new long[] { id, size });
                                }
                            }
                        }

                        for (java.util.List<long[]> bucket : msDupGroups.values()) {
                            if (bucket.size() <= 1) {
                                keptCount += bucket.size();
                                continue;
                            }
                            int keepIdx = 0;
                            for (int idx = 0; idx < bucket.size(); idx++) {
                                String n = idToName.get(bucket.get(idx)[0]);
                                if (n != null && !n.matches(".* \\(\\d+\\)(\\.[^.]+)?$")) {
                                    keepIdx = idx;
                                    break;
                                }
                            }
                            keptCount++;
                            for (int idx = 0; idx < bucket.size(); idx++) {
                                if (idx == keepIdx) continue;
                                long delId = bucket.get(idx)[0];
                                long sz = bucket.get(idx)[1];
                                boolean removed = false;
                                try {
                                    removed = cr.delete(ContentUris.withAppendedId(tableUri, delId), null, null) > 0;
                                } catch (Exception ignored) {}
                                String dp = idToData.get(delId);
                                if (dp != null && !dp.isEmpty()) {
                                    File df = new File(dp);
                                    if (df.exists() && df.isFile() && df.delete()) {
                                        removed = true;
                                    }
                                    scanPaths.add(dp);
                                }
                                if (removed) {
                                    deletedDuplicates++;
                                    freedBytes += Math.max(0L, sz);
                                }
                            }
                        }
                    } catch (Exception ignored) {}
                }

                // 2. Also sweep physical AuraSync folders directly when All-Files Access is enabled
                if (hasAllFiles) {
                    File extRoot = Environment.getExternalStorageDirectory();
                    String[] auraDirs = new String[] {
                        "Movies/AuraSync",
                        "Movies/AuraSync Restored",
                        "Pictures/AuraSync",
                        "Pictures/AuraSync Restored",
                        "Download/AuraSync",
                        "Music/AuraSync Songs",
                        "Recordings/AuraSync Voice"
                    };
                    for (String rel : auraDirs) {
                        File dir = new File(extRoot, rel);
                        if (!dir.exists() || !dir.isDirectory()) continue;
                        File[] files = dir.listFiles();
                        if (files == null) continue;
                        java.util.Map<String, java.util.List<File>> groups = new java.util.LinkedHashMap<>();
                        for (File f : files) {
                            if (!f.isFile()) continue;
                            String n = f.getName();
                            if (n.equals(".nomedia")) continue;
                            long len = f.length();
                            if (len <= 0L || n.startsWith(".aurasync_tmp_")) {
                                if (f.delete()) {
                                    deletedCorrupt++;
                                    scanPaths.add(f.getAbsolutePath());
                                }
                                continue;
                            }
                            String key = stripMediaStoreCopySuffix(n).toLowerCase(Locale.US) + "|" + len;
                            java.util.List<File> list = groups.get(key);
                            if (list == null) {
                                list = new java.util.ArrayList<>();
                                groups.put(key, list);
                            }
                            list.add(f);
                        }
                        for (java.util.List<File> list : groups.values()) {
                            if (list.size() <= 1) continue;
                            int keepIdx = 0;
                            for (int i = 0; i < list.size(); i++) {
                                if (!list.get(i).getName().matches(".* \\(\\d+\\)(\\.[^.]+)?$")) {
                                    keepIdx = i;
                                    break;
                                }
                            }
                            for (int i = 0; i < list.size(); i++) {
                                if (i == keepIdx) continue;
                                File dup = list.get(i);
                                long sz = dup.length();
                                String abs = dup.getAbsolutePath();
                                if (dup.delete()) {
                                    deletedDuplicates++;
                                    freedBytes += sz;
                                    scanPaths.add(abs);
                                }
                            }
                        }
                    }
                }

                if (!scanPaths.isEmpty()) {
                    try {
                        MediaScannerConnection.scanFile(MainActivity.this, scanPaths.toArray(new String[0]), null, null);
                    } catch (Exception ignored) {}
                }

                res.put("success", true);
                res.put("deletedCorrupt", deletedCorrupt);
                res.put("deletedDuplicates", deletedDuplicates);
                res.put("keptCount", keptCount);
                res.put("freedMB", Math.round(((double) freedBytes / 1048576.0) * 10.0) / 10.0);
            } catch (Exception e) {
                try {
                    res.put("success", false);
                    res.put("error", e.getMessage());
                } catch (Exception ignored) {}
            }
            return res.toString();
        }
    }

    @Override
    protected void onDestroy() {
        transferActiveInBg = false;
        try {
            if (transferCmdReceiver != null) {
                unregisterReceiver(transferCmdReceiver);
                transferCmdReceiver = null;
            }
        } catch (Throwable ignored) {}
        try {
            stopService(new Intent(this, AuraSyncTransferService.class));
        } catch (Throwable ignored) {}
        closeActiveOAuthSocket();
        try { ioExecutor.shutdownNow(); } catch (Exception ignored) {}
        super.onDestroy();
    }

    private static boolean isTrustedGitHubUrl(String rawUrl) {
        if (rawUrl == null || rawUrl.isEmpty()) return false;
        try {
            URL u = new URL(rawUrl);
            if (!"https".equalsIgnoreCase(u.getProtocol())) return false;
            String host = u.getHost() == null ? "" : u.getHost().toLowerCase(Locale.US);
            return "github.com".equals(host)
                    || "api.github.com".equals(host)
                    || host.endsWith(".githubusercontent.com");
        } catch (Exception e) {
            return false;
        }
    }

    private void handleOAuthClientSocket(
            final Socket client,
            final ServerSocket thisServer,
            final String prov,
            final String expectedState,
            final String codeVerifier,
            final String redirectUri,
            final String customClientId
    ) {
        try {
            client.setSoTimeout(4000);
            BufferedReader reader = new BufferedReader(new InputStreamReader(client.getInputStream(), StandardCharsets.UTF_8));
            String reqLine = reader.readLine();
            while (true) {
                String h = reader.readLine();
                if (h == null || h.isEmpty()) break;
            }
            if (reqLine == null || reqLine.trim().isEmpty() || reqLine.contains("favicon.ico")) {
                if (reqLine != null && reqLine.contains("favicon.ico")) {
                    writeHttpHtml(client, 404, "<html><body></body></html>");
                }
                return;
            }

            Map<String, String> params = parseQueryFromRequestLine(reqLine);
            String errParam = params.get("error");
            String codeParam = params.get("code");
            String stateParam = params.get("state");

            if (errParam != null && !errParam.isEmpty()) {
                writeHttpHtml(client, 400, buildOAuthResultHtml(false, "Sign-in cancelled or failed. Return to AuraSync."));
                sendOAuthErrorToWeb(prov, params.get("error_description") != null ? params.get("error_description") : errParam);
                closeSocketIfCurrent(thisServer);
            } else if (codeParam != null && !codeParam.isEmpty()) {
                if (!expectedState.equals(stateParam)) {
                    writeHttpHtml(client, 400, buildOAuthResultHtml(false, "Security state mismatch. Please try again."));
                    sendOAuthErrorToWeb(prov, "OAuth state mismatch (CSRF)");
                    closeSocketIfCurrent(thisServer);
                } else {
                    writeHttpHtml(client, 200, buildOAuthResultHtml(true, "Connected! Returning to AuraSync..."));

                    JSONObject payload = new JSONObject();
                    payload.put("provider", prov);
                    payload.put("code", codeParam);
                    payload.put("codeVerifier", codeVerifier);
                    payload.put("redirectUri", redirectUri);
                    payload.put("state", expectedState);
                    if (customClientId != null && !customClientId.isEmpty()) {
                        payload.put("clientId", customClientId);
                    }

                    pendingOAuthPayloadJson = payload.toString();
                    closeSocketIfCurrent(thisServer);
                    runOnUiThread(new Runnable() {
                        @Override
                        public void run() {
                            try {
                                Intent resume = new Intent(MainActivity.this, MainActivity.class);
                                resume.addFlags(Intent.FLAG_ACTIVITY_REORDER_TO_FRONT | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                                startActivity(resume);
                            } catch (Exception ignored) {}
                            deliverPendingOAuthCallback();
                        }
                    });
                }
            } else {
                writeHttpHtml(client, 200, buildOAuthResultHtml(true, "Waiting for authorization..."));
            }
        } catch (Exception ignored) {
            // Speculative browser preconnect timeout / reset — keep listener alive
        } finally {
            try { client.close(); } catch (Exception ignored) {}
        }
    }

    private void closeActiveOAuthSocket() {
        if (oauthServerSocket != null) {
            try { oauthServerSocket.close(); } catch (Exception ignored) {}
            oauthServerSocket = null;
        }
    }

    private void closeSocketIfCurrent(ServerSocket server) {
        if (server != null) {
            try { server.close(); } catch (Exception ignored) {}
            if (oauthServerSocket == server) {
                oauthServerSocket = null;
            }
        }
    }

    private static String urlEncode(String val) {
        try {
            return URLEncoder.encode(val == null ? "" : val, "UTF-8");
        } catch (Exception e) {
            return "";
        }
    }

    private static String base64UrlNoPad(byte[] data) {
        return android.util.Base64.encodeToString(data, android.util.Base64.URL_SAFE | android.util.Base64.NO_WRAP | android.util.Base64.NO_PADDING);
    }

    private static String toHex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) sb.append(String.format(Locale.US, "%02x", b));
        return sb.toString();
    }

    private static Map<String, String> parseQueryFromRequestLine(String reqLine) {
        Map<String, String> map = new HashMap<>();
        try {
            String[] parts = reqLine.split(" ");
            if (parts.length < 2) return map;
            String target = parts[1];
            int q = target.indexOf('?');
            if (q == -1 || q + 1 >= target.length()) return map;
            String query = target.substring(q + 1);
            for (String pair : query.split("&")) {
                int eq = pair.indexOf('=');
                if (eq > 0) {
                    String k = URLDecoder.decode(pair.substring(0, eq), "UTF-8");
                    String v = URLDecoder.decode(pair.substring(eq + 1), "UTF-8");
                    map.put(k, v);
                }
            }
        } catch (Exception ignored) {}
        return map;
    }

    private static void writeHttpHtml(Socket client, int code, String html) throws Exception {
        byte[] body = html.getBytes(StandardCharsets.UTF_8);
        String hdr = "HTTP/1.1 " + code + " OK\r\n"
                + "Content-Type: text/html; charset=utf-8\r\n"
                + "Content-Length: " + body.length + "\r\n"
                + "Connection: close\r\n\r\n";
        OutputStream os = client.getOutputStream();
        os.write(hdr.getBytes(StandardCharsets.US_ASCII));
        os.write(body);
        os.flush();
    }

    private static String buildOAuthResultHtml(boolean ok, String msg) {
        String bg = "#090a0f";
        String color = ok ? "#34d399" : "#f87171";
        String returnBtn = "<a href=\"aurasync://auth/return\" style=\"display:inline-block;margin-top:14px;padding:12px 22px;border-radius:12px;background:#3b82f6;color:#fff;text-decoration:none;font-weight:700\">Return to AuraSync</a>";
        String autoBounce = ok ? "<script>setTimeout(function(){try{window.location.href='aurasync://auth/return';}catch(e){}},120);</script>" : "";
        return "<!doctype html><html><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><body style=\"background:" + bg + ";color:#fff;font-family:sans-serif;display:grid;place-items:center;height:100vh;margin:0;padding:24px;text-align:center\"><div><h2 style=\"color:" + color + "\">" + msg + "</h2>" + returnBtn + "<p style=\"color:#94a3b8;font-size:13px;margin-top:12px\">You may close this browser tab.</p>" + autoBounce + "</div></body></html>";
    }

    private void sendOAuthErrorToWeb(final String provider, final String errorMsg) {
        try {
            JSONObject obj = new JSONObject();
            obj.put("provider", provider);
            obj.put("error", errorMsg != null ? errorMsg : "Authorization failed");
            final String js = "if (window.onAuraSyncOAuthCallback) { window.onAuraSyncOAuthCallback(" + obj.toString() + "); }";
            if (webView != null) {
                webView.post(new Runnable() {
                    @Override
                    public void run() {
                        webView.evaluateJavascript(js, null);
                    }
                });
            }
        } catch (Exception ignored) {}
    }

    private void sendUpdateProgressJs(final int pct, final double mbRead, final double mbTotal, final String errMsg) {
        try {
            JSONObject obj = new JSONObject();
            obj.put("percent", pct);
            obj.put("mbRead", String.format(Locale.US, "%.1f", mbRead));
            obj.put("mbTotal", String.format(Locale.US, "%.1f", mbTotal));
            if (errMsg != null) obj.put("error", errMsg);
            final String js = "if (window.onAuraSyncUpdateProgress) { window.onAuraSyncUpdateProgress(" + obj.toString() + "); }";
            if (webView != null) {
                webView.post(new Runnable() {
                    @Override
                    public void run() {
                        webView.evaluateJavascript(js, null);
                    }
                });
            }
        } catch (Exception ignored) {}
    }

    private void emitNativeUploadProgress(final String transferId, final long sentBytes, final long deltaBytes) {
        try {
            JSONObject obj = new JSONObject();
            obj.put("transferId", transferId);
            obj.put("sentBytes", sentBytes);
            obj.put("deltaBytes", deltaBytes);
            final String js = "if (window.onAuraSyncNativeUploadProgress) { window.onAuraSyncNativeUploadProgress(" + obj.toString() + "); }";
            if (webView != null) {
                webView.post(new Runnable() {
                    @Override
                    public void run() {
                        webView.evaluateJavascript(js, null);
                    }
                });
            }
        } catch (Exception ignored) {}
    }

    private void emitNativeUploadEvent(final String transferId, final boolean success, final String payload, final int httpCode) {
        try {
            JSONObject obj = new JSONObject();
            obj.put("transferId", transferId);
            obj.put("success", success);
            obj.put("payload", payload != null ? payload : "");
            obj.put("status", httpCode);
            final String js = "if (window.onAuraSyncNativeUploadResult) { window.onAuraSyncNativeUploadResult(" + obj.toString() + "); }";
            if (webView != null) {
                webView.post(new Runnable() {
                    @Override
                    public void run() {
                        webView.evaluateJavascript(js, null);
                    }
                });
            }
        } catch (Exception ignored) {}
    }

    private void emitNativeDownloadProgress(final String transferId, final long readBytes, final long deltaBytes) {
        try {
            JSONObject obj = new JSONObject();
            obj.put("transferId", transferId);
            obj.put("readBytes", readBytes);
            obj.put("deltaBytes", deltaBytes);
            final String js = "if (window.onAuraSyncNativeDownloadProgress) { window.onAuraSyncNativeDownloadProgress(" + obj.toString() + "); }";
            if (webView != null) {
                webView.post(new Runnable() {
                    @Override
                    public void run() {
                        webView.evaluateJavascript(js, null);
                    }
                });
            }
        } catch (Exception ignored) {}
    }

    private void emitNativeDownloadEvent(final String transferId, final boolean success, final String errMsg, final String fileName) {
        try {
            JSONObject obj = new JSONObject();
            obj.put("transferId", transferId);
            obj.put("success", success);
            if (errMsg != null) obj.put("error", errMsg);
            if (fileName != null) obj.put("fileName", fileName);
            final String js = "if (window.onAuraSyncNativeDownloadResult) { window.onAuraSyncNativeDownloadResult(" + obj.toString() + "); }";
            if (webView != null) {
                webView.post(new Runnable() {
                    @Override
                    public void run() {
                        webView.evaluateJavascript(js, null);
                    }
                });
            }
        } catch (Exception ignored) {}
    }
}
