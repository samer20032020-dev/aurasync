// Visual + error check for the marketing website (loads it like a browser).
const path = require('path');
const fs = require('fs');
const os = require('os');

if (!process.versions.electron) {
  const { execFileSync } = require('child_process');
  const electronExe = require('electron');
  const cleanEnv = { ...process.env };
  delete cleanEnv.ELECTRON_RUN_AS_NODE;
  try {
    execFileSync(electronExe, [__filename, ...process.argv.slice(2)], {
      stdio: 'inherit',
      env: cleanEnv
    });
    process.exit(0);
  } catch (err) {
    process.exit(typeof err.status === 'number' ? err.status : 1);
  }
}

const { app, BrowserWindow } = require('electron');

app.whenReady().then(async () => {
  const outDir = path.join(os.tmpdir(), 'aurasync-web-shots');
  fs.mkdirSync(outDir, { recursive: true });

  const showWindow = process.argv.includes('--show');
  const errors = [];
  const win = new BrowserWindow({
    show: showWindow,
    width: 1440,
    height: 900,
    webPreferences: { contextIsolation: true, nodeIntegration: false }
  });
  win.webContents.setBackgroundThrottling(false);
  if (showWindow) win.setAlwaysOnTop(true);

  win.webContents.on('console-message', (arg1, levelArg, messageArg) => {
    const level = typeof levelArg === 'number' ? levelArg : (arg1 && arg1.level) || 0;
    const text = String(typeof messageArg === 'string' ? messageArg : ((arg1 && arg1.message) || ''));
    if (level >= 2 && !text.includes('net::ERR')) errors.push(`[L${level}] ${text}`);
  });

  const file = 'file:///' + path.join(__dirname, '..', 'website', 'index.html').replace(/\\/g, '/');
  await win.loadURL(file);
  await new Promise((r) => setTimeout(r, 3200));

  const shot = async (name, scrollY) => {
    if (scrollY != null) {
      await win.webContents.executeJavaScript(`window.scrollTo(0, ${scrollY}); true`);
      await new Promise((r) => setTimeout(r, 1400));
    }
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(outDir, `${name}.png`), img.toPNG());
    console.log(`SHOT ${name}`);
  };

  await shot('web-hero', 0);
  await shot('web-features', 1200);
  await shot('web-how', 2600);
  await shot('web-shots', 4200);
  await shot('web-cta', 5600);

  console.log('ERRORS:', errors.length ? errors.join(' || ') : 'none');
  console.log('SHOTS_DIR: ' + outDir);
  app.quit();
});
