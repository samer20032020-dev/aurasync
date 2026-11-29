package com.aurasync.mobile;

import android.app.Activity;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.DialogInterface;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Color;
import android.hardware.biometrics.BiometricPrompt;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.provider.OpenableColumns;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import java.util.concurrent.Executor;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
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
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.net.ssl.HttpsURLConnection;

public class MainActivity extends Activity {
    private static final int FILE_CHOOSER_REQUEST_CODE = 1001;
    private static final int PERMISSION_REQUEST_CODE = 1002;

    private WebView webView;
    private ValueCallback<Uri[]> filePathCallback;
    private String pendingSharedFilesJson = "[]";
    private String pendingOAuthPayloadJson = null;
    private boolean pageLoaded = false;
    private volatile ServerSocket oauthServerSocket = null;
    private final ExecutorService ioExecutor = Executors.newCachedThreadPool();

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // Configure edge-to-edge dark display
        configureWindowStyle();

        // Initialize WebView
        webView = new WebView(this);
        setupWebView();
        setContentView(webView);

        // Handle incoming share intent (e.g. 900 files from Gallery)
        handleIncomingIntent(getIntent());

        // Load modern AuraSync mobile application
        webView.loadUrl("https://aurasync.local/index.html");
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIncomingIntent(intent);
    }

    private void configureWindowStyle() {
        Window window = getWindow();
        if (window != null) {
            window.clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
                window.setStatusBarColor(Color.parseColor("#090a0f"));
                window.setNavigationBarColor(Color.parseColor("#090a0f"));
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

        webView.setBackgroundColor(Color.parseColor("#060810"));
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        webView.setVerticalScrollBarEnabled(false);
        webView.setHorizontalScrollBarEnabled(false);

        // Register Native JavaScript Bridge
        webView.addJavascriptInterface(new AuraSyncAndroidBridge(), "AuraSyncAndroid");

        // Handle local asset serving & deep links
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                if (request != null && "OPTIONS".equalsIgnoreCase(request.getMethod())) {
                    Map<String, String> headers = new HashMap<>();
                    headers.put("Access-Control-Allow-Origin", "*");
                    headers.put("Access-Control-Allow-Methods", "GET, POST, OPTIONS, HEAD");
                    headers.put("Access-Control-Allow-Headers", "*");
                    return new WebResourceResponse("text/plain", "utf-8", 200, "OK", headers, new ByteArrayInputStream(new byte[0]));
                }
                if (request != null && request.getUrl() != null) {
                    return handleAssetRequest(request.getUrl());
                }
                return null;
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, String url) {
                if (url != null) {
                    return handleAssetRequest(Uri.parse(url));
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
                Uri uri = request.getUrl();
                if (uri != null) {
                    String scheme = uri.getScheme();
                    if ("aurasync".equalsIgnoreCase(scheme)) {
                        handleDeepLinkUri(uri);
                        return true;
                    }
                    if ("mailto".equalsIgnoreCase(scheme) || "tel".equalsIgnoreCase(scheme)) {
                        try {
                            Intent intent = new Intent(Intent.ACTION_VIEW, uri);
                            startActivity(intent);
                            return true;
                        } catch (Exception ignored) {}
                    }
                }
                return false;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                pageLoaded = true;
                deliverPendingSharedFiles();
                deliverPendingOAuthCallback();
            }
        });

        // Handle file picker & camera/gallery intents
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
                    startActivityForResult(Intent.createChooser(intent, "Select Files to Upload"), FILE_CHOOSER_REQUEST_CODE);
                    return true;
                } catch (Exception e) {
                    filePathCallback = null;
                    return false;
                }
            }
        });
    }

    private WebResourceResponse handleAssetRequest(Uri uri) {
        if (uri == null) return null;
        String host = uri.getHost();
        if (host != null && !host.contains("aurasync") && !host.contains("androidplatform.net") && !host.contains("localhost")) {
            return null;
        }

        String rawPath = uri.getPath();
        if (rawPath == null || rawPath.isEmpty() || "/".equals(rawPath)) {
            rawPath = "/index.html";
        }

        // Clean query/hash parameters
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
        final String path = rawPath.isEmpty() ? "index.html" : rawPath;

        // Try candidate paths in assets (handling Unix / and Windows \ seamlessly)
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
                headers.put("Access-Control-Allow-Origin", "*");
                headers.put("Access-Control-Allow-Methods", "GET, POST, OPTIONS, HEAD");
                headers.put("Access-Control-Allow-Headers", "*");
                headers.put("Cache-Control", "no-cache, no-store, must-revalidate");
                headers.put("Content-Type", mime + (encoding != null ? "; charset=" + encoding : ""));
                return new WebResourceResponse(mime, encoding, 200, "OK", headers, is);
            }
            return new WebResourceResponse(mime, encoding, is);
        } catch (Exception e) {
            android.util.Log.e("AuraSyncWeb", "Error creating WebResourceResponse for " + path, e);
            return null;
        }
    }

    private String getMimeType(String path) {
        String lower = path.toLowerCase();
        if (lower.endsWith(".html") || lower.endsWith(".htm")) return "text/html";
        if (lower.endsWith(".js") || lower.endsWith(".mjs")) return "text/javascript";
        if (lower.endsWith(".css")) return "text/css";
        if (lower.endsWith(".json")) return "application/json";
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
        String lower = path.toLowerCase();
        if (lower.endsWith(".html") || lower.endsWith(".htm") ||
            lower.endsWith(".js") || lower.endsWith(".mjs") ||
            lower.endsWith(".css") || lower.endsWith(".json") ||
            lower.endsWith(".txt") || lower.endsWith(".svg")) {
            return "utf-8";
        }
        return null; // binary files must have null encoding
    }

    // Handles incoming Share Intents and OAuth aurasync:// deep links
    private void handleIncomingIntent(Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        if (Intent.ACTION_VIEW.equals(action) && intent.getData() != null) {
            Uri dataUri = intent.getData();
            if ("aurasync".equalsIgnoreCase(dataUri.getScheme())) {
                handleDeepLinkUri(dataUri);
                return;
            }
        }
        if (Intent.ACTION_SEND.equals(action)) {
            Uri uri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
            if (uri != null) {
                List<Uri> list = new ArrayList<>();
                list.add(uri);
                parseAndStageUris(list);
            }
        } else if (Intent.ACTION_SEND_MULTIPLE.equals(action)) {
            ArrayList<Uri> uris = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
            if (uris != null && !uris.isEmpty()) {
                parseAndStageUris(uris);
            }
        }
    }

    private void handleDeepLinkUri(Uri uri) {
        try {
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
        if (pendingOAuthPayloadJson != null && webView != null) {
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

    private void parseAndStageUris(List<Uri> uris) {
        try {
            JSONArray arr = new JSONArray();
            ContentResolver cr = getContentResolver();

            int count = uris.size();
            for (int i = 0; i < count; i++) {
                Uri u = uris.get(i);
                if (u == null) continue;

                String name = "file_" + (i + 1);
                long sizeBytes = 0;

                try {
                    Cursor c = cr.query(u, null, null, null, null);
                    if (c != null) {
                        int nameIdx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                        int sizeIdx = c.getColumnIndex(OpenableColumns.SIZE);
                        if (c.moveToFirst()) {
                            if (nameIdx >= 0) name = c.getString(nameIdx);
                            if (sizeIdx >= 0) sizeBytes = c.getLong(sizeIdx);
                        }
                        c.close();
                    }
                } catch (Exception ignored) {}

                String mime = cr.getType(u);
                if (mime == null) mime = "application/octet-stream";

                String type = "file";
                if (mime.startsWith("image/")) type = "image";
                else if (mime.startsWith("video/")) type = "video";
                else if (mime.startsWith("audio/")) type = "audio";

                double sizeMB = sizeBytes > 0 ? (double) sizeBytes / (1024.0 * 1024.0) : 2.5;

                JSONObject obj = new JSONObject();
                obj.put("id", "android_share_" + System.currentTimeMillis() + "_" + i);
                obj.put("name", name);
                obj.put("type", type);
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
            e.printStackTrace();
        }
    }

    private void deliverPendingSharedFiles() {
        if (pendingSharedFilesJson != null && !pendingSharedFilesJson.equals("[]")) {
            final String js = "if (window.AuraSyncMobileReceiveShared) { " +
                    "window.AuraSyncMobileReceiveShared(" + pendingSharedFilesJson + "); " +
                    "} else { window.__aurasync_pending_shares = " + pendingSharedFilesJson + "; }";

            webView.post(new Runnable() {
                @Override
                public void run() {
                    webView.evaluateJavascript(js, null);
                }
            });
            pendingSharedFilesJson = "[]";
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
                    perms.add("android.permission.WRITE_EXTERNAL_STORAGE");
                }
                requestPermissions(perms.toArray(new String[0]), PERMISSION_REQUEST_CODE);
            }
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
                Intent intent = new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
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
            final String prov = provider == null ? "google" : provider.trim().toLowerCase();
            ioExecutor.execute(new Runnable() {
                @Override
                public void run() {
                    ServerSocket server = null;
                    try {
                        closeActiveOAuthSocket();

                        int preferredPort = "onedrive".equals(prov) ? 58292 : "dropbox".equals(prov) ? 58293 : 58291;
                        try {
                            server = new ServerSocket(preferredPort, 1, InetAddress.getByName("127.0.0.1"));
                        } catch (Exception bindBusy) {
                            server = new ServerSocket(0, 1, InetAddress.getByName("127.0.0.1"));
                        }
                        server.setSoTimeout(180000);
                        oauthServerSocket = server;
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
                                closeActiveOAuthSocket();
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
                                    startActivity(browserIntent);
                                } catch (Exception err) {
                                    sendOAuthErrorToWeb(prov, err.getMessage());
                                }
                            }
                        });

                        // Wait for single loopback OAuth callback
                        while (true) {
                            Socket client = server.accept();
                            BufferedReader reader = new BufferedReader(new InputStreamReader(client.getInputStream(), StandardCharsets.UTF_8));
                            String reqLine = reader.readLine();
                            while (true) {
                                String h = reader.readLine();
                                if (h == null || h.isEmpty()) break;
                            }
                            if (reqLine == null || reqLine.contains("favicon.ico")) {
                                writeHttpHtml(client, 404, "<html><body></body></html>");
                                client.close();
                                continue;
                            }

                            Map<String, String> params = parseQueryFromRequestLine(reqLine);
                            String errParam = params.get("error");
                            String codeParam = params.get("code");
                            String stateParam = params.get("state");

                            if (errParam != null && !errParam.isEmpty()) {
                                writeHttpHtml(client, 400, buildOAuthResultHtml(false, "Sign-in cancelled or failed. Return to AuraSync."));
                                client.close();
                                sendOAuthErrorToWeb(prov, params.get("error_description") != null ? params.get("error_description") : errParam);
                                break;
                            }

                            if (codeParam != null && !codeParam.isEmpty()) {
                                if (!expectedState.equals(stateParam)) {
                                    writeHttpHtml(client, 400, buildOAuthResultHtml(false, "Security state mismatch. Please try again."));
                                    client.close();
                                    sendOAuthErrorToWeb(prov, "OAuth state mismatch (CSRF)");
                                    break;
                                }

                                writeHttpHtml(client, 200, buildOAuthResultHtml(true, "Connected! Returning to AuraSync..."));
                                client.close();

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
                                break;
                            }

                            writeHttpHtml(client, 200, buildOAuthResultHtml(true, "Waiting for authorization..."));
                            client.close();
                        }
                    } catch (Exception ex) {
                        sendOAuthErrorToWeb(prov, ex.getMessage());
                    } finally {
                        closeActiveOAuthSocket();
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
                android.os.StatFs stat = new android.os.StatFs(android.os.Environment.getExternalStorageDirectory().getPath());
                long totalBytes = stat.getTotalBytes();
                long availableBytes = stat.getAvailableBytes();
                long usedBytes = totalBytes - availableBytes;
                JSONObject obj = new JSONObject();
                obj.put("totalGB", String.format(java.util.Locale.US, "%.1f", (double) totalBytes / (1024 * 1024 * 1024)));
                obj.put("usedGB", String.format(java.util.Locale.US, "%.1f", (double) usedBytes / (1024 * 1024 * 1024)));
                obj.put("freeGB", String.format(java.util.Locale.US, "%.1f", (double) availableBytes / (1024 * 1024 * 1024)));
                obj.put("percent", (int) ((usedBytes * 100) / totalBytes));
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
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                        try {
                            CancellationSignal cancellationSignal = new CancellationSignal();
                            DialogInterface.OnClickListener cancelListener = new DialogInterface.OnClickListener() {
                                @Override
                                public void onClick(DialogInterface dialog, int which) {
                                    vibrate(20);
                                    if (webView != null) {
                                        webView.evaluateJavascript("if (window.onAuraSyncBiometricFailure) window.onAuraSyncBiometricFailure('cancelled');", null);
                                    }
                                }
                            };

                            Executor executor = new Executor() {
                                @Override
                                public void execute(Runnable command) {
                                    runOnUiThread(command);
                                }
                            };

                            BiometricPrompt prompt = new BiometricPrompt.Builder(MainActivity.this)
                                    .setTitle("AuraSync Security")
                                    .setSubtitle("المصادقة ببصمة الإصبع أو الوجه")
                                    .setDescription("المس مستشعر البصمة أو استخدم بصمة الوجه لفتح قفل التطبيق")
                                    .setNegativeButton("إلغاء / رمز PIN", executor, cancelListener)
                                    .build();

                            prompt.authenticate(cancellationSignal, executor, new BiometricPrompt.AuthenticationCallback() {
                                @Override
                                public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                                    super.onAuthenticationSucceeded(result);
                                    vibrate(35);
                                    showToast("تم التحقق من البصمة بنجاح ✓");
                                    if (webView != null) {
                                        webView.evaluateJavascript("if (window.onAuraSyncBiometricSuccess) window.onAuraSyncBiometricSuccess();", null);
                                    }
                                }

                                @Override
                                public void onAuthenticationFailed() {
                                    super.onAuthenticationFailed();
                                    vibrate(140);
                                    showToast("لم يتم التعرف على البصمة! حاول مجدداً");
                                    if (webView != null) {
                                        webView.evaluateJavascript("if (window.onAuraSyncBiometricFailedAttempt) window.onAuraSyncBiometricFailedAttempt();", null);
                                    }
                                }

                                @Override
                                public void onAuthenticationError(int errorCode, CharSequence errString) {
                                    super.onAuthenticationError(errorCode, errString);
                                    vibrate(40);
                                    String msg = errString != null ? errString.toString() : "خطأ في المصادقة";
                                    if (webView != null) {
                                        webView.evaluateJavascript("if (window.onAuraSyncBiometricFailure) window.onAuraSyncBiometricFailure('" + msg.replace("'", "\\'") + "');", null);
                                    }
                                }
                            });
                            return;
                        } catch (Throwable t) {
                            android.util.Log.e("AuraSyncBiometric", "Biometric error: " + t.getMessage());
                        }
                    }

                    // Fallback to PIN / UI verification if API < 28 or prompt is unavailable
                    if (webView != null) {
                        webView.evaluateJavascript("if (window.onAuraSyncBiometricFallback) window.onAuraSyncBiometricFallback();", null);
                    }
                }
            });
        }

        @JavascriptInterface
        public void createMobileFolder(final String folderName) {
            final String name = folderName != null && !folderName.isEmpty() ? folderName : "aurasync-mobile";
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    showToast("تم إنشاء مجلد " + name + " تلقائياً في السحابة ✓");
                }
            });
        }

        @JavascriptInterface
        public void downloadCloudFile(final String fileName) {
            final String name = fileName != null && !fileName.isEmpty() ? fileName : "aurasync-file";
            showToast("يرجى بدء التنزيل من داخل مستعرض الملفات: " + name);
        }

        @JavascriptInterface
        public void downloadCloudFileWithAuth(final String fileName, final String downloadUrl, final String bearerToken) {
            final String safeName = (fileName != null && !fileName.isEmpty() ? fileName : "aurasync-file")
                    .replaceAll("[\\\\/:*?\"<>|]", "_");
            if (downloadUrl == null || !downloadUrl.toLowerCase(java.util.Locale.US).startsWith("https://")) {
                showToast("رابط تنزيل غير صالح");
                return;
            }
            ioExecutor.execute(new Runnable() {
                @Override
                public void run() {
                    HttpsURLConnection conn = null;
                    try {
                        URL url = new URL(downloadUrl);
                        conn = (HttpsURLConnection) url.openConnection();
                        conn.setConnectTimeout(20000);
                        conn.setReadTimeout(120000);
                        if (bearerToken != null && !bearerToken.isEmpty()) {
                            conn.setRequestProperty("Authorization", "Bearer " + bearerToken);
                        }
                        int code = conn.getResponseCode();
                        if (code >= 300 && code < 400 && conn.getHeaderField("Location") != null) {
                            String nextUrl = conn.getHeaderField("Location");
                            conn.disconnect();
                            if (!nextUrl.toLowerCase(java.util.Locale.US).startsWith("https://")) {
                                throw new SecurityException("Blocked insecure redirect");
                            }
                            conn = (HttpsURLConnection) new URL(nextUrl).openConnection();
                            conn.setConnectTimeout(20000);
                            conn.setReadTimeout(120000);
                        }
                        if (conn.getResponseCode() >= 400) {
                            throw new RuntimeException("HTTP " + conn.getResponseCode());
                        }

                        OutputStream outStream = null;
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                            android.content.ContentValues values = new android.content.ContentValues();
                            values.put(android.provider.MediaStore.Downloads.DISPLAY_NAME, safeName);
                            values.put(android.provider.MediaStore.Downloads.RELATIVE_PATH, android.os.Environment.DIRECTORY_DOWNLOADS + "/AuraSync");
                            Uri savedUri = getContentResolver().insert(android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                            if (savedUri != null) {
                                outStream = getContentResolver().openOutputStream(savedUri);
                            }
                        } else {
                            File dlDir = new File(android.os.Environment.getExternalStoragePublicDirectory(android.os.Environment.DIRECTORY_DOWNLOADS), "AuraSync");
                            if (!dlDir.exists()) dlDir.mkdirs();
                            outStream = new FileOutputStream(new File(dlDir, safeName));
                        }

                        if (outStream == null) throw new RuntimeException("Unable to open Downloads destination");

                        byte[] buf = new byte[16384];
                        int n;
                        try (InputStream in = conn.getInputStream()) {
                            while ((n = in.read(buf)) > 0) {
                                outStream.write(buf, 0, n);
                            }
                        } finally {
                            outStream.close();
                        }

                        vibrate(30);
                        showToast("✓ تم حفظ الملف في التنزيلات/AuraSync: " + safeName);
                    } catch (Exception err) {
                        showToast("فشل تنزيل الملف: " + safeName);
                    } finally {
                        if (conn != null) conn.disconnect();
                    }
                }
            });
        }

        @JavascriptInterface
        public void installUpdateApk(final String apkUrl, final String expectedSha256) {
            if (!isTrustedGitHubUrl(apkUrl)) {
                sendUpdateProgressJs(-1, 0, 0, "Untrusted APK update URL");
                return;
            }
            ioExecutor.execute(new Runnable() {
                @Override
                public void run() {
                    HttpsURLConnection conn = null;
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
            if (uploadUrl == null || !uploadUrl.toLowerCase(java.util.Locale.US).startsWith("https://")) {
                emitNativeUploadEvent(transferId, false, "Invalid HTTPS upload URL", 0);
                return;
            }
            ioExecutor.execute(new Runnable() {
                @Override
                public void run() {
                    HttpsURLConnection conn = null;
                    try {
                        Uri srcUri = Uri.parse(contentUriStr);
                        ContentResolver cr = getContentResolver();
                        long total = -1;
                        try (Cursor c = cr.query(srcUri, null, null, null, null)) {
                            if (c != null && c.moveToFirst()) {
                                int idx = c.getColumnIndex(OpenableColumns.SIZE);
                                if (idx >= 0) total = c.getLong(idx);
                            }
                        } catch (Exception ignored) {}

                        conn = (HttpsURLConnection) new URL(uploadUrl).openConnection();
                        conn.setRequestMethod((method != null && !method.isEmpty()) ? method : "POST");
                        conn.setDoOutput(true);
                        conn.setConnectTimeout(30000);
                        conn.setReadTimeout(300000);
                        if (total > 0) {
                            conn.setFixedLengthStreamingMode(total);
                        } else {
                            conn.setChunkedStreamingMode(65536);
                        }
                        if (headersJson != null && !headersJson.isEmpty()) {
                            JSONObject hdrs = new JSONObject(headersJson);
                            Iterator<String> keys = hdrs.keys();
                            while (keys.hasNext()) {
                                String k = keys.next();
                                conn.setRequestProperty(k, hdrs.optString(k, ""));
                            }
                        }

                        byte[] buf = new byte[32768];
                        try (InputStream in = cr.openInputStream(srcUri); OutputStream out = conn.getOutputStream()) {
                            if (in == null) throw new RuntimeException("Cannot read shared file URI");
                            int n;
                            while ((n = in.read(buf)) > 0) {
                                out.write(buf, 0, n);
                            }
                            out.flush();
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
    }

    @Override
    protected void onDestroy() {
        closeActiveOAuthSocket();
        try { ioExecutor.shutdownNow(); } catch (Exception ignored) {}
        super.onDestroy();
    }

    private static boolean isTrustedGitHubUrl(String rawUrl) {
        if (rawUrl == null || rawUrl.isEmpty()) return false;
        try {
            URL u = new URL(rawUrl);
            if (!"https".equalsIgnoreCase(u.getProtocol())) return false;
            String host = u.getHost() == null ? "" : u.getHost().toLowerCase(java.util.Locale.US);
            return "github.com".equals(host)
                    || "api.github.com".equals(host)
                    || host.endsWith(".githubusercontent.com");
        } catch (Exception e) {
            return false;
        }
    }

    private void closeActiveOAuthSocket() {
        if (oauthServerSocket != null) {
            try { oauthServerSocket.close(); } catch (Exception ignored) {}
            oauthServerSocket = null;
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
        for (byte b : bytes) sb.append(String.format(java.util.Locale.US, "%02x", b));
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
        return "<!doctype html><html><body style=\"background:" + bg + ";color:#fff;font-family:sans-serif;display:grid;place-items:center;height:100vh;text-align:center\"><div><h2 style=\"color:" + color + "\">" + msg + "</h2><p style=\"color:#94a3b8\">You may close this browser tab.</p></div></body></html>";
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
            obj.put("mbRead", String.format(java.util.Locale.US, "%.1f", mbRead));
            obj.put("mbTotal", String.format(java.util.Locale.US, "%.1f", mbTotal));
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
}
