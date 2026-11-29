/**
 * Isolated Dynamic Electron Builder Pipeline
 * ==========================================
 * Packages Windows executables into a fresh isolated directory on every run,
 * preventing Windows Defender / SmartScreen file locks (EBUSY on app.asar)
 * from ever interrupting or failing the build process.
 */

'use strict';

const { execFileSync, execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
const timestamp = Date.now();
const targetDir = `build-${timestamp}`;
const targetPath = path.join(rootDir, targetDir);

console.log(`\n🚀 [Build-Electron] Packaging binaries into fresh isolated target: ${targetDir}...`);

try {
  const [major, minor] = process.versions.node.split('.').map(Number);
  const supportsRequireEsm = major > 22 || (major === 22 && minor >= 12);

  if (!supportsRequireEsm) {
    const electronExe = require('electron');
    const inlineRunner = [
      'process.noAsar = true;',
      "const eb = require('electron-builder');",
      'eb.build({ config: { directories: { output: process.env.EB_OUT_DIR } } })',
      '.then(() => process.exit(0))',
      '.catch((err) => { console.error(err); process.exit(1); });'
    ].join(' ');
    execFileSync(
      electronExe,
      ['-e', inlineRunner],
      {
        cwd: rootDir,
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', EB_OUT_DIR: targetDir },
        stdio: 'inherit',
        windowsHide: true
      }
    );
  } else {
    execSync(`npx electron-builder --config.directories.output=${targetDir}`, {
      cwd: rootDir,
      stdio: 'inherit',
      windowsHide: true
    });
  }
  console.log(`✅ [Build-Electron] Isolated compilation complete: ${targetDir}\n`);
} catch (err) {
  try {
    if (fs.existsSync(targetPath)) fs.rmSync(targetPath, { recursive: true, force: true });
  } catch (_) {}
  console.error('❌ [Build-Electron] Error during packaging:', err.message);
  process.exit(1);
}
