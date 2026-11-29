const fs = require('fs');
const path = require('path');
const { execFileSync, execSync } = require('child_process');

function getShortPath(p) {
  try {
    return execSync(`cmd.exe /c "for %I in (\"${p}\") do @echo %~sI"`, { encoding: 'utf8' }).trim();
  } catch (_) {
    return p;
  }
}

const rootDir = path.resolve(__dirname, '..');
const shortRoot = getShortPath(rootDir);
const testDir = path.join(shortRoot, 'test-android');

if (fs.existsSync(testDir)) fs.rmSync(testDir, { recursive: true, force: true });
fs.mkdirSync(path.join(testDir, 'src', 'com', 'aurasync', 'mobile'), { recursive: true });
fs.mkdirSync(path.join(testDir, 'classes'), { recursive: true });
fs.mkdirSync(path.join(testDir, 'bin'), { recursive: true });
fs.mkdirSync(path.join(testDir, 'res', 'values'), { recursive: true });

const javaCode = `package com.aurasync.mobile;

import android.app.Activity;
import android.os.Bundle;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.JavascriptInterface;
import android.content.Intent;
import android.net.Uri;
import android.content.res.AssetManager;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

public class MainActivity extends Activity {
    private WebView webView;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        webView = new WebView(this);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        webView.addJavascriptInterface(new WebAppInterface(), "AuraSyncAndroid");
        setContentView(webView);
    }

    public class WebAppInterface {
        @JavascriptInterface
        public String getPlatform() {
            return "android";
        }
    }
}
`;

function findJavaTools() {
  const candidates = [process.env.JAVA_HOME].filter(Boolean);
  try {
    const whereOut = execSync('where javac', { encoding: 'utf8', windowsHide: true }).trim();
    for (const line of whereOut.split(/\r?\n/)) {
      const p = line.trim();
      if (p) candidates.push(path.dirname(path.dirname(p)));
    }
  } catch (_) {}

  const roots = [
    'C:\\Program Files\\Eclipse Adoptium',
    'C:\\Program Files\\Java',
    'C:\\Program Files\\Microsoft',
    'C:\\Program Files\\Android\\Android Studio',
    path.join(process.env.USERPROFILE || '', 'Desktop', 'SDN Program', 'tools', 'jdk17'),
    path.join(process.env.USERPROFILE || '', 'Desktop', 'SDN Program', 'tools')
  ];
  for (const r of roots) {
    if (!fs.existsSync(r)) continue;
    candidates.push(r);
    try {
      for (const entry of fs.readdirSync(r, { withFileTypes: true })) {
        if (entry.isDirectory()) candidates.push(path.join(r, entry.name));
      }
    } catch (_) {}
  }

  for (const c of candidates) {
    const javac = path.join(c, 'bin', 'javac.exe');
    if (c && fs.existsSync(javac)) {
      return { javaHome: c, javac };
    }
  }
  return null;
}

function findAndroidTools() {
  const sdkRoots = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk')
  ].filter(Boolean);

  const sdkRoot = sdkRoots.find((r) => fs.existsSync(r));
  if (!sdkRoot) return null;

  const platformsDir = path.join(sdkRoot, 'platforms');
  const platforms = fs.existsSync(platformsDir) ? fs.readdirSync(platformsDir).sort().reverse() : [];
  const chosenPlatform = platforms.find((p) => p.includes('34')) || platforms[0];
  if (!chosenPlatform) return null;

  const androidJar = path.join(platformsDir, chosenPlatform, 'android.jar');
  const buildToolsDir = path.join(sdkRoot, 'build-tools');
  const versions = fs.existsSync(buildToolsDir) ? fs.readdirSync(buildToolsDir).sort().reverse() : [];
  const d8 = versions[0] ? path.join(buildToolsDir, versions[0], 'd8.bat') : null;
  if (!fs.existsSync(androidJar) || !d8 || !fs.existsSync(d8)) return null;

  return { sdkRoot, androidJar, d8 };
}

const javaTools = findJavaTools();
const androidTools = findAndroidTools();
if (!javaTools || !androidTools) {
  if (fs.existsSync(testDir)) fs.rmSync(testDir, { recursive: true, force: true });
  console.error('Android compile test requires JDK (javac.exe) and Android SDK (android.jar + d8.bat).');
  if (!javaTools) console.error(' - Missing JDK: install JDK 17 or set JAVA_HOME.');
  if (!androidTools) console.error(' - Missing Android SDK: install Android SDK or set ANDROID_HOME.');
  process.exit(1);
}

fs.writeFileSync(path.join(testDir, 'src', 'com', 'aurasync', 'mobile', 'MainActivity.java'), javaCode, 'utf8');

const srcShort = path.join(testDir, 'src', 'com', 'aurasync', 'mobile', 'MainActivity.java');
const outShort = path.join(testDir, 'classes');

try {
  console.log('1. Compiling Java with javac...');
  execFileSync(javaTools.javac, [
    '-cp', androidTools.androidJar,
    '-d', outShort,
    '-source', '1.8',
    '-target', '1.8',
    srcShort
  ], { stdio: 'inherit' });
  console.log('Class compiled successfully!');

  console.log('2. Running d8 to produce DEX...');
  const env = {
    ...process.env,
    JAVA_HOME: javaTools.javaHome,
    PATH: `${path.join(javaTools.javaHome, 'bin')};${process.env.PATH}`
  };

  const classFile = path.join(testDir, 'classes', 'com', 'aurasync', 'mobile', 'MainActivity.class');
  const classInner = path.join(testDir, 'classes', 'com', 'aurasync', 'mobile', 'MainActivity$WebAppInterface.class');
  const binDir = path.join(testDir, 'bin');

  execFileSync('cmd.exe', ['/c', androidTools.d8, '--output', binDir, '--lib', androidTools.androidJar, '--min-api', '26', classFile, classInner], { env, stdio: 'inherit' });
  console.log('DEX generated successfully! Files in bin:', fs.readdirSync(binDir));
} finally {
  if (fs.existsSync(testDir)) fs.rmSync(testDir, { recursive: true, force: true });
}
