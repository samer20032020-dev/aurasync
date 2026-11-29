'use strict';

const https = require('https');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { app, shell } = require('electron');
const { spawn } = require('child_process');

const REPO_OWNER = 'samer20032020-dev';
const REPO_NAME = 'aurasync';
const ALLOWED_GITHUB_HOSTS = /^(github\.com|api\.github\.com|codeload\.github\.com|objects\.githubusercontent\.com|release-assets\.githubusercontent\.com|github-releases\.githubusercontent\.com)$/i;

function getFallbackAppVersion() {
  try {
    return require('../package.json').version;
  } catch (_) {
    return '0.0.0';
  }
}

function assertTrustedHttpsUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || ''));
  } catch (_) {
    throw new Error('Invalid download URL');
  }
  if (parsed.protocol !== 'https:' || !ALLOWED_GITHUB_HOSTS.test(parsed.hostname)) {
    throw new Error(`Untrusted update URL host: ${parsed.hostname || parsed.protocol}`);
  }
  return parsed.toString();
}

class UpdaterEngine {
  constructor() {
    this.currentVersion = app ? app.getVersion() : getFallbackAppVersion();
    this.isChecking = false;
    this.isDownloading = false;
    this.lastCheckResult = null;
  }

  // Parse semver into numeric tuple [major, minor, patch]
  parseSemver(v) {
    if (!v) return [0, 0, 0];
    const clean = String(v).replace(/^v/i, '').trim();
    return clean.split('.').map((n) => parseInt(n, 10) || 0);
  }

  // Compare v1 and v2: returns 1 if v1 > v2, -1 if v1 < v2, 0 if equal
  compareVersions(v1, v2) {
    const p1 = this.parseSemver(v1);
    const p2 = this.parseSemver(v2);
    for (let i = 0; i < 3; i++) {
      const a = p1[i] || 0;
      const b = p2[i] || 0;
      if (a > b) return 1;
      if (a < b) return -1;
    }
    return 0;
  }

  // Fetch JSON from a URL with redirect handling
  fetchJson(url) {
    return new Promise((resolve, reject) => {
      const options = {
        headers: {
          'User-Agent': 'AuraSync-Desktop-App',
          'Accept': 'application/vnd.github.v3+json'
        }
      };
      https.get(url, options, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          return this.fetchJson(res.headers.location).then(resolve, reject);
        }
        if (res.statusCode !== 200) {
          res.resume();
          return reject(new Error(`GitHub API error: HTTP ${res.statusCode}`));
        }
        let data = '';
        res.on('data', (chunk) => { data += chunk; });
        res.on('end', () => {
          try {
            resolve(JSON.parse(data));
          } catch (e) {
            reject(new Error('Invalid JSON from GitHub API: ' + e.message));
          }
        });
      }).on('error', reject);
    });
  }

  // Check for updates from GitHub Releases
  async checkForUpdates() {
    if (this.isChecking) return this.lastCheckResult;
    this.isChecking = true;
    try {
      // 100% Platform Independence: Fetch recent releases and isolate desktop releases
      let releases = [];
      try {
        const list = await this.fetchJson(`https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/releases?per_page=10`);
        if (Array.isArray(list)) releases = list;
      } catch (_) {}

      if (releases.length === 0) {
        try {
          const single = await this.fetchJson(`https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/releases/latest`);
          if (single) releases = [single];
        } catch (_) {}
      }

      if (releases.length === 0) {
        throw new Error('No releases found on GitHub');
      }

      // Pick the newest release that contains a Windows desktop installer
      const release = releases.find((r) => {
        const rName = String(r.name || '').toLowerCase();
        const rBody = String(r.body || '').toLowerCase();
        const tag = String(r.tag_name || '').toLowerCase();
        const isMobile =
          rName.includes('[mobile]') ||
          rName.includes('mobile edition') ||
          rName.includes('apk') ||
          rBody.includes('<!-- target: mobile -->') ||
          rBody.includes('تطبيق الهاتف') ||
          tag.startsWith('v1.0.');
        if (isMobile) return false;
        const assets = r.assets || [];
        return assets.some((a) => /\.exe$/i.test(a.name));
      }) || releases[0];

      const latestTag = release.tag_name || release.name || '';
      const cleanLatest = latestTag.replace(/^v/i, '').trim();
      const current = (this.currentVersion || (app ? app.getVersion() : getFallbackAppVersion())).replace(/^v/i, '').trim();

      const releaseName = String(release.name || '').toLowerCase();
      const releaseBody = String(release.body || '').toLowerCase();
      const isMobileRelease =
        releaseName.includes('[mobile]') ||
        releaseName.includes('mobile edition') ||
        releaseName.includes('apk') ||
        releaseBody.includes('<!-- target: mobile -->') ||
        releaseBody.includes('تطبيق الهاتف') ||
        latestTag.startsWith('v1.0.');

      // Find installer executable asset for desktop
      const assets = release.assets || [];
      let installerAsset = assets.find((a) =>
        /setup.*\.exe$/i.test(a.name) || /AuraSync.*\.exe$/i.test(a.name)
      );
      if (!installerAsset && assets.length > 0) {
        installerAsset = assets.find((a) => /\.exe$/i.test(a.name));
      }

      let updateAvailable = this.compareVersions(cleanLatest, current) > 0;
      if (isMobileRelease || !installerAsset) {
        updateAvailable = false;
      }

      this.lastCheckResult = {
        success: true,
        updateAvailable,
        isMobileRelease: Boolean(isMobileRelease),
        currentVersion: current,
        latestVersion: cleanLatest,
        releaseName: release.name || latestTag,
        releaseNotes: release.body || '',
        publishedAt: release.published_at || '',
        htmlUrl: release.html_url || '',
        downloadUrl: installerAsset ? installerAsset.browser_download_url : null,
        assetName: installerAsset ? installerAsset.name : null,
        assetSize: installerAsset ? installerAsset.size : null,
        assetDigest: installerAsset ? installerAsset.digest || null : null,
        assetSizeMB: installerAsset ? (installerAsset.size / 1024 / 1024).toFixed(1) : null
      };
      return this.lastCheckResult;
    } catch (err) {
      console.warn('[UpdaterEngine] Check failed:', err.message);
      this.lastCheckResult = {
        success: false,
        updateAvailable: false,
        currentVersion: this.currentVersion,
        error: err.message
      };
      return this.lastCheckResult;
    } finally {
      this.isChecking = false;
    }
  }

  // Download and automatically launch the update
  downloadAndInstall(downloadUrl, onProgress) {
    if (this.isDownloading) throw new Error('Download already in progress');
    if (!downloadUrl) throw new Error('No download URL provided');

    const safeInitialUrl = assertTrustedHttpsUrl(downloadUrl);
    const expectedSha256 =
      this.lastCheckResult &&
      this.lastCheckResult.downloadUrl === downloadUrl &&
      typeof this.lastCheckResult.assetDigest === 'string' &&
      this.lastCheckResult.assetDigest.startsWith('sha256:')
        ? this.lastCheckResult.assetDigest.slice('sha256:'.length).trim().toLowerCase()
        : null;
    const expectedSize =
      this.lastCheckResult && this.lastCheckResult.downloadUrl === downloadUrl
        ? Number(this.lastCheckResult.assetSize || 0)
        : 0;

    this.isDownloading = true;

    return new Promise((resolve, reject) => {
      const tempDir = app ? app.getPath('temp') : (process.env.TEMP || process.env.TMP || '.');
      const targetPath = path.join(tempDir, `AuraSync-Update-Setup-${Date.now()}.exe`);
      const fileStream = fs.createWriteStream(targetPath);
      const hasher = crypto.createHash('sha256');
      let settled = false;

      const cleanupAndFail = (err) => {
        if (settled) return;
        settled = true;
        this.isDownloading = false;
        try { fileStream.destroy(); } catch (_) {}
        try { if (fs.existsSync(targetPath)) fs.unlinkSync(targetPath); } catch (_) {}
        reject(err);
      };

      fileStream.on('error', (err) => {
        cleanupAndFail(err);
      });

      const downloadFile = (fileUrl, redirectDepth = 0) => {
        if (redirectDepth > 8) {
          return cleanupAndFail(new Error('Too many redirects while downloading update'));
        }
        let verifiedUrl;
        try {
          verifiedUrl = assertTrustedHttpsUrl(fileUrl);
        } catch (urlErr) {
          return cleanupAndFail(urlErr);
        }

        https.get(verifiedUrl, {
          headers: {
            'User-Agent': 'AuraSync-Desktop-App'
          }
        }, (res) => {
          if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
            res.resume();
            return downloadFile(res.headers.location, redirectDepth + 1);
          }
          if (res.statusCode !== 200) {
            res.resume();
            return cleanupAndFail(new Error(`Failed to download update: HTTP ${res.statusCode}`));
          }

          const totalBytes = parseInt(res.headers['content-length'], 10) || expectedSize || 0;
          let downloadedBytes = 0;
          const startTime = Date.now();

          res.on('data', (chunk) => {
            downloadedBytes += chunk.length;
            hasher.update(chunk);
            if (!fileStream.write(chunk)) {
              res.pause();
              fileStream.once('drain', () => res.resume());
            }
            if (totalBytes > 0 && typeof onProgress === 'function') {
              const percent = Math.min(100, Math.round((downloadedBytes / totalBytes) * 100));
              const elapsedSec = (Date.now() - startTime) / 1000 || 1;
              const speedMBs = ((downloadedBytes / 1024 / 1024) / elapsedSec).toFixed(2);
              onProgress({
                percent,
                transferredMB: (downloadedBytes / 1024 / 1024).toFixed(1),
                totalMB: (totalBytes / 1024 / 1024).toFixed(1),
                speedMBs
              });
            }
          });

          res.on('error', cleanupAndFail);

          res.on('end', () => {
            fileStream.once('close', async () => {
              this.isDownloading = false;
              console.log(`[UpdaterEngine] Update downloaded and file descriptor closed: ${targetPath}`);

              // Verify file size, PE header magic bytes ('MZ'), and SHA-256 digest when provided
              try {
                const stat = fs.statSync(targetPath);
                if (stat.size < 1024 * 1024) {
                  throw new Error(`Downloaded installer size too small (${stat.size} bytes)`);
                }
                if (expectedSize > 0 && stat.size !== expectedSize) {
                  throw new Error(`Update size mismatch (${stat.size} != ${expectedSize})`);
                }
                const actualSha256 = hasher.digest('hex').toLowerCase();
                if (expectedSha256 && actualSha256 !== expectedSha256) {
                  throw new Error('Update SHA-256 checksum mismatch — download may be corrupted');
                }
                const headerBuf = Buffer.alloc(2);
                const fd = fs.openSync(targetPath, 'r');
                try {
                  fs.readSync(fd, headerBuf, 0, 2, 0);
                } finally {
                  fs.closeSync(fd);
                }
                if (headerBuf[0] !== 0x4d || headerBuf[1] !== 0x5a) {
                  throw new Error('Downloaded update is not a valid Windows executable');
                }
              } catch (statErr) {
                try { fs.unlinkSync(targetPath); } catch (_) {}
                if (!settled) {
                  settled = true;
                  return reject(statErr);
                }
                return;
              }

              // Launch via direct quoted spawn / PowerShell Start-Process / Electron shell.openPath
              const launchInstaller = async () => {
                let lastError = null;
                for (let attempt = 1; attempt <= 5; attempt++) {
                  try {
                    await new Promise((r) => setTimeout(r, attempt === 1 ? 500 : 700));
                    const directChild = spawn(targetPath, ['--setup', '--auto-update'], {
                      detached: true,
                      stdio: 'ignore',
                      windowsHide: false
                    });
                    directChild.unref();
                    console.log(`[UpdaterEngine] Installer launched directly on attempt ${attempt}`);
                    return true;
                  } catch (err) {
                    lastError = err;
                    console.warn(`[UpdaterEngine] Launch attempt ${attempt} failed with: ${err.message}`);
                  }
                }

                if (shell && typeof shell.openPath === 'function') {
                  const openErr = await shell.openPath(targetPath);
                  if (!openErr) return true;
                  lastError = new Error(openErr);
                }

                throw lastError || new Error('Failed to launch installer');
              };

              try {
                await launchInstaller();
                setTimeout(() => {
                  try { if (app) app.isQuitting = true; } catch (_) {}
                  if (app) app.quit();
                }, 800);

                if (!settled) {
                  settled = true;
                  resolve({ success: true, targetPath });
                }
              } catch (launchErr) {
                console.error('[UpdaterEngine] Installer launch error:', launchErr.message);
                if (!settled) {
                  settled = true;
                  reject(launchErr);
                }
              }
            });

            fileStream.end();
          });
        }).on('error', (err) => {
          cleanupAndFail(err);
        });
      };

      downloadFile(safeInitialUrl);
    });
  }
}

module.exports = new UpdaterEngine();
