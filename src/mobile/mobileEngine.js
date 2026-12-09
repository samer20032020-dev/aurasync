/**
 * AuraSync Mobile Engine
 * Core engine for AuraSync Android APK & Mobile Web / iOS PWA:
 * - Real OAuth 2.0 + PKCE token exchange & refresh (Google Drive, OneDrive, Dropbox)
 * - Chunked / resumable uploads & paginated REST cloud operations in "aurasync-mobile"
 * - Salted multi-round SHA-256 PIN (4-6 digits) + Android BiometricPrompt / WebAuthn lock
 * - Persistent in-memory Share queue + upload failure tracking & retry
 * - Native Android APK self-updater via GitHub Releases & AuraSyncFileProvider
 * - Local Android NotificationManager / Web Notification transfer alerts
 */

const STORAGE_KEY_SETTINGS  = 'aurasync_mobile_settings';
const STORAGE_KEY_ACCOUNTS  = 'aurasync_mobile_accounts';
const STORAGE_KEY_FILES     = 'aurasync_mobile_uploaded_files';
const STORAGE_KEY_STAGED    = 'aurasync_mobile_staged_share';
const STORAGE_KEY_FAILURES  = 'aurasync_mobile_upload_failures';
const STORAGE_KEY_TOKENS    = 'aurasync_mobile_tokens';
const STORAGE_KEY_PIN       = 'aurasync_mobile_pin_record';
const STORAGE_KEY_OAUTH_CFG = 'aurasync_mobile_oauth_cfg';
const STORAGE_KEY_PKCE_TMP  = 'aurasync_mobile_web_pkce';
const STORAGE_KEY_WEBAUTHN  = 'aurasync_mobile_webauthn_cred';
const STORAGE_KEY_PERMS_OK  = 'aurasync_mobile_perms_granted';
const STORAGE_KEY_NOTIFIED_UPD = 'aurasync_mobile_notified_update';
const STORAGE_KEY_PENDING_JOB = 'aurasync_mobile_pending_job';
const STORAGE_KEY_LAST_TRANSFER = 'aurasync_mobile_last_transfer';

const MOBILE_FOLDER_NAME    = 'aurasync-mobile';
const MOBILE_PWA_URL        = 'https://samer20032020-dev.github.io/aurasync/mobile/';
const GITHUB_RELEASES_API   = 'https://api.github.com/repos/samer20032020-dev/aurasync/releases?per_page=10';
const GITHUB_VERSION_JSON   = 'https://raw.githubusercontent.com/samer20032020-dev/aurasync/main/version.json';
const PKCE_TTL_MS           = 10 * 60 * 1000;
const PIN_KDF_ITERATIONS    = 10000;
const CHUNKED_THRESHOLD     = 4 * 1024 * 1024;
const GOOGLE_CHUNK_SIZE     = 4 * 1024 * 1024;    // 256 KiB multiple
const ONEDRIVE_CHUNK_SIZE   = 320 * 1024 * 10;    // 320 KiB multiple (3.2 MiB)
const DROPBOX_CHUNK_SIZE    = 4 * 1024 * 1024;
const NATIVE_WAIT_TIMEOUT   = 60000;

function detectLowEndDevice() {
  try {
    if (typeof navigator === 'undefined') return false;
    const mem = Number(navigator.deviceMemory || 0);
    const cores = Number(navigator.hardwareConcurrency || 0);
    if (mem > 0 && mem <= 3) return true;
    if (cores > 0 && cores <= 4) return true;
  } catch (_) {}
  return false;
}

function bytesToBase64Url(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(str) {
  const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4));
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/') + pad;
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function encodeDropboxArg(arg) {
  return JSON.stringify(arg).replace(/[^\x20-\x7E]/g, (ch) => {
    return '\\u' + ch.charCodeAt(0).toString(16).padStart(4, '0');
  });
}

async function createPkcePair() {
  const randomBytes = (len) => {
    const arr = new Uint8Array(len);
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      crypto.getRandomValues(arr);
    } else {
      for (let i = 0; i < len; i++) arr[i] = Math.floor(Math.random() * 256);
    }
    return arr;
  };
  const verifier = bytesToBase64Url(randomBytes(32));
  const state = bytesToBase64Url(randomBytes(16));
  let challenge = verifier;
  let method = 'plain';
  if (typeof crypto !== 'undefined' && crypto.subtle && typeof TextEncoder !== 'undefined') {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    challenge = bytesToBase64Url(new Uint8Array(digest));
    method = 'S256';
  }
  return { verifier, state, challenge, method };
}

const DEFAULT_OAUTH_CLIENTS = {
  google: '1039981538650-bu9bqsi2kj3pl1vuaef58ag75qlgka8m.apps.googleusercontent.com',
  googleWeb: '48612524381-re98ummp5v5ir13fdg21akgt91rkcc33.apps.googleusercontent.com',
  onedrive: 'a7a2023e-78b4-44a6-a92f-13265d31a89b',
  dropbox: ''
};
const DEFAULT_GOOGLE_INSTALLED_SECRET = (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_GOOGLE_CLIENT_SECRET)
  ? String(import.meta.env.VITE_GOOGLE_CLIENT_SECRET)
  : '';

// Pure-JS synchronous SHA-256 (works everywhere without requiring HTTPS WebCrypto)
function sha256HexSync(input) {
  const utf8 = unescape(encodeURIComponent(String(input)));
  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];
  const H = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
  ];
  const words = [];
  for (let i = 0; i < utf8.length; i++) {
    words[i >> 2] = (words[i >> 2] || 0) | ((utf8.charCodeAt(i) & 0xff) << (24 - (i % 4) * 8));
  }
  const bitLen = utf8.length * 8;
  words[bitLen >> 5] = (words[bitLen >> 5] || 0) | (0x80 << (24 - (bitLen % 32)));
  words[((bitLen + 64 >> 9) << 4) + 15] = bitLen;

  const rotr = (n, x) => (x >>> n) | (x << (32 - n));
  const w = new Array(64);
  for (let i = 0; i < words.length; i += 16) {
    let [a, b, c, d, e, f, g, h] = H;
    for (let t = 0; t < 64; t++) {
      if (t < 16) {
        w[t] = words[i + t] || 0;
      } else {
        const s0 = rotr(7, w[t - 15]) ^ rotr(18, w[t - 15]) ^ (w[t - 15] >>> 3);
        const s1 = rotr(17, w[t - 2]) ^ rotr(19, w[t - 2]) ^ (w[t - 2] >>> 10);
        w[t] = (w[t - 16] + s0 + w[t - 7] + s1) | 0;
      }
      const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[t] + w[t]) | 0;
      const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) | 0;
      h = g; g = f; f = e; e = (d + temp1) | 0;
      d = c; c = b; b = a; a = (temp1 + temp2) | 0;
    }
    H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
    H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
  }
  return H.map((x) => (x >>> 0).toString(16).padStart(8, '0')).join('');
}

function hashPinSync(salt, pin, iterations = PIN_KDF_ITERATIONS) {
  let acc = sha256HexSync(`${salt}:${pin}:0`);
  for (let i = 1; i < iterations; i++) {
    acc = sha256HexSync(`${acc}:${salt}`);
  }
  return acc;
}

function compareSemver(a, b) {
  const pa = String(a || '0').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '0').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) > (pb[i] || 0)) return 1;
    if ((pa[i] || 0) < (pb[i] || 0)) return -1;
  }
  return 0;
}

function sanitizeSettingsObject(obj) {
  if (!obj || typeof obj !== 'object') return {};
  const copy = { ...obj };
  delete copy.securityPin;
  delete copy.pin;
  return copy;
}

class MobileEngine {
  constructor() {
    this.listeners           = new Set();
    this.queuedStartupEvents = [];
    this.settings            = this.loadSettings();
    this.accounts            = this.loadAccounts();
    this.tokens              = this.loadTokens();
    this.uploadedFiles       = this.loadUploadedFiles();
    this.lastCompletedTransfer = this.loadLastCompletedTransfer();
    this.stagedShareFiles    = this.loadStagedShareFiles();
    this.uploadFailures      = this.loadUploadFailures();
    this.pickedFileMap       = new Map();
    this.cachedUpdate        = null;
    this.lastSyncError       = null;
    this.folderIdCache       = new Map();
    this.folderPromiseCache  = new Map();
    this.nativeUploadWaiters = new Map();
    this.nativeDownloadWaiters = new Map();
    this._activeTransfer     = null;
    this._lastCheckpointAt   = 0;
    this.isNative            = typeof window !== 'undefined' && Boolean(window.AuraSyncAndroid);
    this.isOnline            = typeof navigator !== 'undefined' ? navigator.onLine !== false : true;

    if (typeof window !== 'undefined') {
      const flushCheckpointOnExit = () => {
        try {
          if (this._activeTransfer && !this._activeTransfer.cancelled) {
            this._savePendingJobFromControl(this._activeTransfer);
          }
        } catch (_) {}
      };
      window.addEventListener('pagehide', flushCheckpointOnExit);
      window.addEventListener('beforeunload', flushCheckpointOnExit);
      window.addEventListener('online', () => {
        this.isOnline = true;
        this.notifyListeners('network_changed', { isOnline: true });
      });
      window.addEventListener('offline', () => {
        this.isOnline = false;
        this.notifyListeners('network_changed', { isOnline: false });
      });

      window.onAuraSyncOAuthCallback = (payload) => {
        this.completeOAuthCallback(payload).catch((err) => {
          this.notifyListeners('auth_error', err.message || 'OAuth callback failed');
        });
      };

      window.onAuraSyncNativeUploadProgress = (prog) => {
        if (!prog || !this._activeTransfer) return;
        const delta = Number(prog.deltaBytes || 0);
        if (delta > 0) this._recordTransferBytes(this._activeTransfer, delta);
      };

      window.onAuraSyncNativeDownloadProgress = (prog) => {
        if (!prog || !this._activeTransfer) return;
        const delta = Number(prog.deltaBytes || 0);
        if (delta > 0) {
          this._activeTransfer._hadNativeDlProgress = true;
          this._recordTransferBytes(this._activeTransfer, delta);
        }
      };

      window.onAuraSyncTransferCommand = (cmd) => {
        if (cmd === 'pause') this.pauseActiveTransfer();
        else if (cmd === 'resume') this.resumeActiveTransfer();
        else if (cmd === 'cancel') this.cancelActiveTransfer();
      };

      try {
        window.AuraSyncAndroid?.syncNotificationsPreference?.(
          this.isNotificationsEnabled(),
          this.settings?.language || 'ar'
        );
      } catch (_) {}

      window.onAuraSyncNativeUploadResult = (result) => {
        if (!result || !result.transferId) return;
        const waiter = this.nativeUploadWaiters.get(result.transferId);
        if (waiter) {
          clearTimeout(waiter.timer);
          this.nativeUploadWaiters.delete(result.transferId);
          if (result.success) waiter.resolve(result);
          else waiter.reject(new Error(result.payload || 'Native upload failed'));
        }
      };

      window.onAuraSyncNativeDownloadResult = (result) => {
        if (!result || !result.transferId) return;
        const waiter = this.nativeDownloadWaiters.get(result.transferId);
        if (waiter) {
          clearTimeout(waiter.timer);
          this.nativeDownloadWaiters.delete(result.transferId);
          if (result.success) waiter.resolve(result);
          else waiter.reject(new Error(result.error || 'Native download failed'));
        }
      };

      window.AuraSyncMobileReceiveShared = (incoming) => {
        if (Array.isArray(incoming) && incoming.length > 0) {
          this._mergeIncomingShareItems(incoming);
        }
      };

      const pendingOnBoot = [];
      if (Array.isArray(window.__aurasync_pending_shares)) {
        pendingOnBoot.push(...window.__aurasync_pending_shares);
        delete window.__aurasync_pending_shares;
      }
      if (Array.isArray(window.__aurasync_share_intent)) {
        pendingOnBoot.push(...window.__aurasync_share_intent);
        delete window.__aurasync_share_intent;
      }
      if (pendingOnBoot.length > 0) {
        this._mergeIncomingShareItems(pendingOnBoot);
      }

      // Automatically finish Web/iPhone Safari OAuth 2.0 PKCE / Implicit redirect if URL contains callback
      setTimeout(() => {
        this.handleWebOAuthRedirect().catch((err) => {
          if (!err?._notified) {
            this.notifyListeners('auth_error', err?.message || 'OAuth sign-in failed');
          }
        });
      }, 0);
    }
  }

  // ─── Settings ────────────────────────────────────────────────────────────────

  loadSettings() {
    const defaults = {
      theme:                    'dark',
      language:                 'ar',
      biometricLock:            false,
      liteMode:                 detectLowEndDevice(),
      syncMode:                 'mirror',
      deleteFromPhoneKeepsCloud: true,
      deleteFromCloudKeepsPhone: true,
      targetFolder:             MOBILE_FOLDER_NAME,
      permsGranted:             false,
      backupPhotos:             true,
      backupVideos:             true,
      backupAudio:              true,
      wifiOnly:                 false,
      chargingOnly:             false,
      notificationsEnabled:     true,
      updateNotifications:      true,
      selectedCloud:            'google',
      permissions: {
        photos:        false,
        videos:        false,
        audio:         false,
        allFiles:      false,
        notifications: true
      }
    };
    try {
      const saved = localStorage.getItem(STORAGE_KEY_SETTINGS);
      if (saved) {
        const parsed = sanitizeSettingsObject(JSON.parse(saved));
        // Migrate legacy plaintext securityPin out of settings storage
        if (JSON.parse(saved)?.securityPin) {
          localStorage.setItem(STORAGE_KEY_SETTINGS, JSON.stringify({ ...defaults, ...parsed }));
        }
        const resolvedNotif = typeof parsed.notificationsEnabled === 'boolean'
          ? parsed.notificationsEnabled
          : parsed.updateNotifications !== false;
        return {
          ...defaults,
          ...parsed,
          notificationsEnabled: resolvedNotif,
          updateNotifications: resolvedNotif,
          permissions: { ...defaults.permissions, ...(parsed.permissions || {}) }
        };
      }
    } catch (_) {}
    return defaults;
  }

  saveSettings(newSettings) {
    const cleanPatch = sanitizeSettingsObject(newSettings);
    this.settings = sanitizeSettingsObject({ ...this.settings, ...cleanPatch });
    try {
      localStorage.setItem(STORAGE_KEY_SETTINGS, JSON.stringify(this.settings));
      if (cleanPatch.theme) {
        localStorage.setItem('aurasync_mobile_theme', cleanPatch.theme);
      }
    } catch (_) {}
    this.notifyListeners('settings_updated', this.settings);
  }

  // ─── Security PIN & Biometric Auth ───────────────────────────────────────────

  _readPinRecord() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_PIN);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  hasPin() {
    const rec = this._readPinRecord();
    return Boolean(rec && rec.salt && rec.hash);
  }

  isDefaultPin() {
    return !this.hasPin();
  }

  getPinLength() {
    const rec = this._readPinRecord();
    if (rec && Number(rec.length) >= 4 && Number(rec.length) <= 6) {
      return Number(rec.length);
    }
    return 4;
  }

  setSecurityPin(rawPin) {
    const clean = String(rawPin || '').trim();
    if (!/^\d{4,6}$/.test(clean)) {
      throw new Error('PIN must be 4 to 6 digits');
    }
    const saltBytes = new Uint8Array(16);
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      crypto.getRandomValues(saltBytes);
    } else {
      const seed = `${Date.now()}:${Math.random()}:${typeof performance !== 'undefined' ? performance.now() : 0}`;
      const hex = sha256HexSync(seed);
      for (let i = 0; i < 16; i++) {
        saltBytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16) || (i + 17);
      }
    }
    const salt = Array.from(saltBytes, (b) => b.toString(16).padStart(2, '0')).join('');
    const hash = hashPinSync(salt, clean, PIN_KDF_ITERATIONS);
    try {
      localStorage.setItem(STORAGE_KEY_PIN, JSON.stringify({
        version: 2,
        salt,
        iterations: PIN_KDF_ITERATIONS,
        hash,
        length: clean.length
      }));
    } catch (_) {}
    this.saveSettings({ hasCustomPin: true, pinLength: clean.length });
    return true;
  }

  verifyPin(inputPin) {
    const clean = String(inputPin || '').trim();
    if (!clean) return false;
    const rec = this._readPinRecord();
    if (rec && rec.salt && rec.hash) {
      if (rec.version === 2) {
        return hashPinSync(rec.salt, clean, rec.iterations || PIN_KDF_ITERATIONS) === rec.hash;
      }
      return sha256HexSync(`${rec.salt}:${clean}`) === rec.hash;
    }
    return clean === '1234';
  }

  hasRegisteredWebAuthn() {
    try {
      return Boolean(localStorage.getItem(STORAGE_KEY_WEBAUTHN));
    } catch (_) {
      return false;
    }
  }

  async registerBiometric() {
    if (typeof window === 'undefined' || !window.PublicKeyCredential || !navigator.credentials?.create) {
      return false;
    }
    try {
      const available = await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
      if (!available) return false;

      const challenge = new Uint8Array(32);
      const userId = new Uint8Array(16);
      window.crypto.getRandomValues(challenge);
      window.crypto.getRandomValues(userId);

      const cred = await navigator.credentials.create({
        publicKey: {
          challenge,
          rp: {
            name: 'AuraSync Mobile',
            id: window.location.hostname || 'localhost'
          },
          user: {
            id: userId,
            name: 'aurasync-mobile',
            displayName: 'AuraSync Vault'
          },
          pubKeyCredParams: [
            { alg: -7, type: 'public-key' },
            { alg: -257, type: 'public-key' }
          ],
          authenticatorSelection: {
            authenticatorAttachment: 'platform',
            userVerification: 'required',
            residentKey: 'preferred'
          },
          timeout: 60000
        }
      });

      if (cred && cred.rawId) {
        const rawIdB64 = bytesToBase64Url(new Uint8Array(cred.rawId));
        localStorage.setItem(STORAGE_KEY_WEBAUTHN, rawIdB64);
        return true;
      }
    } catch (_) {}
    return false;
  }

  async authenticateBiometric() {
    if (!this.settings.biometricLock) return true;

    if (typeof window !== 'undefined' && window.AuraSyncAndroid?.vibrate) {
      window.AuraSyncAndroid.vibrate(25);
    }

    // Native Android BiometricPrompt — strictly wait for real OS callback
    if (typeof window !== 'undefined' && window.AuraSyncAndroid?.requestBiometricAuth) {
      return await new Promise((resolve) => {
        let settled = false;
        const cleanup = () => {
          clearTimeout(timer);
          delete window.onAuraSyncBiometricSuccess;
          delete window.onAuraSyncBiometricFailure;
          delete window.onAuraSyncBiometricFallback;
        };
        const finish = (val) => {
          if (settled) return;
          settled = true;
          cleanup();
          resolve(val);
        };
        const timer = setTimeout(() => finish(null), 60000);

        window.onAuraSyncBiometricSuccess = () => {
          this.notifyListeners('biometric_success', true);
          finish(true);
        };
        window.onAuraSyncBiometricFailure = () => finish(false);
        window.onAuraSyncBiometricFallback = () => finish(null);

        try {
          window.AuraSyncAndroid.requestBiometricAuth();
        } catch (_) {
          finish(null);
        }
      });
    }

    // WebAuthn / Platform Biometric Authenticator (with registered credential)
    if (typeof window !== 'undefined' && window.PublicKeyCredential && navigator.credentials?.get) {
      try {
        const available = await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
        if (!available) return null;

        let savedCredB64 = null;
        try { savedCredB64 = localStorage.getItem(STORAGE_KEY_WEBAUTHN); } catch (_) {}

        if (!savedCredB64) {
          const enrolled = await this.registerBiometric();
          if (!enrolled) return null;
          return true;
        }

        const challenge = new Uint8Array(32);
        window.crypto.getRandomValues(challenge);
        const cred = await navigator.credentials.get({
          publicKey: {
            challenge,
            allowCredentials: [{
              id: base64UrlToBytes(savedCredB64),
              type: 'public-key'
            }],
            timeout: 60000,
            userVerification: 'required',
            rpId: window.location.hostname || 'localhost'
          }
        });
        if (cred) {
          this.notifyListeners('biometric_success', true);
          return true;
        }
        return false;
      } catch (err) {
        const name = err && err.name;
        if (name === 'InvalidStateError' || name === 'SecurityError' || name === 'NotSupportedError') {
          return null;
        }
        if (name === 'NotAllowedError') {
          return false;
        }
        return null;
      }
    }

    return null; // No biometric hardware -> prompt PIN entry
  }

  // ─── Tokens & OAuth 2.0 + PKCE ───────────────────────────────────────────────

  loadTokens() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_TOKENS);
      if (saved) return JSON.parse(saved);
    } catch (_) {}
    return {};
  }

  saveTokens(providerId, tokenData) {
    this.tokens = { ...this.tokens, [providerId]: tokenData };
    try {
      localStorage.setItem(STORAGE_KEY_TOKENS, JSON.stringify(this.tokens));
    } catch (_) {}
  }

  _markAccountNeedsReauth(providerId, reason = 'Authentication expired') {
    let changed = false;
    const updated = (this.accounts || []).map((acc) => {
      if (acc.id !== providerId) return acc;
      changed = true;
      return { ...acc, status: 'needs_reauth', needsReauth: true, authError: reason };
    });
    if (changed) {
      this.saveAccounts(updated);
    }
    this.notifyListeners('auth_error', reason);
  }

  async ensureValidToken(providerId) {
    const rec = this.tokens[providerId];
    if (!rec || !rec.accessToken) return null;
    const now = Date.now();
    const isNearExpiry = Boolean(rec.expiresAt && now > rec.expiresAt - 60000);
    const isHardExpired = Boolean(rec.expiresAt && now >= rec.expiresAt);

    if (isNearExpiry) {
      if (rec.refreshToken) {
        try {
          await this.refreshProviderToken(providerId, rec);
          return this.tokens[providerId]?.accessToken || null;
        } catch (err) {
          this._markAccountNeedsReauth(providerId, err?.message || 'Session expired — please sign in again');
          return null;
        }
      }
      if (isHardExpired) {
        this._markAccountNeedsReauth(providerId, 'Session expired — please sign in again');
        return null;
      }
    }
    return rec.accessToken;
  }

  async refreshProviderToken(providerId, rec) {
    const customCfg = this.getCustomOAuthConfig(providerId);
    const clientId = rec.clientId || customCfg.clientId || DEFAULT_OAUTH_CLIENTS[providerId] || '';
    const defaultGoogleSecret = (providerId === 'google' && clientId === DEFAULT_OAUTH_CLIENTS.google) ? DEFAULT_GOOGLE_INSTALLED_SECRET : '';
    const clientSecret = rec.clientSecret || customCfg.clientSecret || customCfg.dropboxSecret || defaultGoogleSecret;

    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: rec.refreshToken,
      client_id: clientId
    });
    if (clientSecret) {
      body.set('client_secret', clientSecret);
    }

    let tokenEndpoint = 'https://oauth2.googleapis.com/token';
    if (providerId === 'onedrive') tokenEndpoint = 'https://login.microsoftonline.com/common/oauth2/v2.0/token';
    else if (providerId === 'dropbox') tokenEndpoint = 'https://api.dropboxapi.com/oauth2/token';

    const res = await fetch(tokenEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString()
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Token refresh failed (${res.status}): ${errText.slice(0, 120)}`);
    }
    const json = await res.json();
    this.saveTokens(providerId, {
      ...rec,
      clientId,
      clientSecret: clientSecret || rec.clientSecret || undefined,
      accessToken: json.access_token || rec.accessToken,
      refreshToken: json.refresh_token || rec.refreshToken,
      expiresAt: json.expires_in ? Date.now() + Number(json.expires_in) * 1000 : rec.expiresAt
    });
  }

  async completeOAuthCallback(payload) {
    if (!payload) return;
    if (payload.error) {
      this.notifyListeners('auth_error', payload.error);
      throw new Error(payload.error);
    }
    const rawProv = String(payload.provider || 'google').toLowerCase();
    const prov = rawProv === 'microsoft' ? 'onedrive' : rawProv;
    const code = payload.code;
    if (!code) {
      throw new Error('Authorization code missing');
    }

    const customCfg = this.getCustomOAuthConfig(prov);
    const clientId = payload.clientId || customCfg.clientId || DEFAULT_OAUTH_CLIENTS[prov] || '';
    const defaultGoogleSecret = (prov === 'google' && clientId === DEFAULT_OAUTH_CLIENTS.google) ? DEFAULT_GOOGLE_INSTALLED_SECRET : '';
    const clientSecret = payload.clientSecret || customCfg.clientSecret || customCfg.dropboxSecret || defaultGoogleSecret;
    const params = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: payload.redirectUri || 'http://localhost:58291',
      client_id: clientId
    });
    if (clientSecret) {
      params.set('client_secret', clientSecret);
    }
    if (payload.codeVerifier) {
      params.set('code_verifier', payload.codeVerifier);
    }

    let tokenEndpoint = 'https://oauth2.googleapis.com/token';
    if (prov === 'onedrive') {
      tokenEndpoint = 'https://login.microsoftonline.com/common/oauth2/v2.0/token';
    } else if (prov === 'dropbox') {
      tokenEndpoint = 'https://api.dropboxapi.com/oauth2/token';
    }

    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 15000) : null;
    let res;
    try {
      res = await fetch(tokenEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: params.toString(),
        signal: ctrl ? ctrl.signal : undefined
      });
    } catch (netErr) {
      if (netErr?.name === 'AbortError') {
        throw new Error('OAuth token exchange timed out (15s)');
      }
      throw netErr;
    } finally {
      if (timer) clearTimeout(timer);
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      if (prov === 'google' && errText.includes('client_secret is missing')) {
        throw new Error('Google requires a Client Secret in Settings -> Custom OAuth Keys (or import session)');
      }
      throw new Error(`OAuth token exchange failed (${res.status}): ${errText.slice(0, 140)}`);
    }

    const tok = await res.json();
    const accessToken = tok.access_token;
    if (!accessToken) throw new Error('Access token missing in response');

    this.saveTokens(prov, {
      accessToken,
      refreshToken: tok.refresh_token || null,
      clientId,
      clientSecret: clientSecret || undefined,
      expiresAt: tok.expires_in ? Date.now() + Number(tok.expires_in) * 1000 : Date.now() + 3600000
    });

    const email = await this._fetchProviderEmail(prov, accessToken);
    const label = prov === 'onedrive' ? 'Microsoft OneDrive' : prov === 'dropbox' ? 'Dropbox' : 'Google Drive';
    const acc = this.addAccount(prov, email || `${prov} account`, label);
    this.notifyListeners('auth_success', acc);
    Promise.resolve().then(async () => {
      await this.ensureCloudFolder(prov).catch(() => {});
      await this.syncRemoteCloudFiles(prov).catch(() => {});
    });
    return acc;
  }

  async _fetchProviderEmail(prov, accessToken) {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 5000) : null;
    try {
      if (prov === 'google') {
        const uRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
          headers: { Authorization: `Bearer ${accessToken}` },
          signal: ctrl ? ctrl.signal : undefined
        });
        if (uRes.ok) {
          const u = await uRes.json();
          return u.email || u.name || '';
        }
      } else if (prov === 'onedrive') {
        const uRes = await fetch('https://graph.microsoft.com/v1.0/me', {
          headers: { Authorization: `Bearer ${accessToken}` },
          signal: ctrl ? ctrl.signal : undefined
        });
        if (uRes.ok) {
          const u = await uRes.json();
          return u.mail || u.userPrincipalName || u.displayName || '';
        }
      } else if (prov === 'dropbox') {
        const uRes = await fetch('https://api.dropboxapi.com/2/users/get_current_account', {
          method: 'POST',
          headers: { Authorization: `Bearer ${accessToken}` },
          signal: ctrl ? ctrl.signal : undefined
        });
        if (uRes.ok) {
          const u = await uRes.json();
          return u.email || (u.name && u.name.display_name) || '';
        }
      }
    } catch (_) {}
    finally {
      if (timer) clearTimeout(timer);
    }
    return '';
  }

  // ─── Free Web / iPhone (iOS PWA) OAuth & Session Import ─────────────────────

  getCustomOAuthConfig(providerId) {
    try {
      const all = JSON.parse(localStorage.getItem(STORAGE_KEY_OAUTH_CFG) || '{}');
      const rec = all[providerId] || {};
      const clientSecret = String(rec.clientSecret || rec.dropboxSecret || rec.appSecret || '').trim();
      return {
        ...rec,
        clientId: String(rec.clientId || rec.appKey || '').trim(),
        clientSecret,
        dropboxSecret: clientSecret
      };
    } catch (_) {
      return {};
    }
  }

  saveCustomOAuthConfig(providerId, cfg) {
    try {
      const all = JSON.parse(localStorage.getItem(STORAGE_KEY_OAUTH_CFG) || '{}');
      const clientId = String(cfg?.clientId || cfg?.appKey || '').trim();
      const clientSecret = String(cfg?.clientSecret || cfg?.dropboxSecret || cfg?.appSecret || '').trim();
      all[providerId] = {
        clientId,
        clientSecret,
        dropboxSecret: clientSecret
      };
      localStorage.setItem(STORAGE_KEY_OAUTH_CFG, JSON.stringify(all));
    } catch (_) {}
  }

  getPlatformRuntime() {
    if (typeof window === 'undefined') {
      return { isAndroidNative: false, isIOS: false, isStandalonePWA: false, isElectron: false };
    }
    const ua = String(navigator.userAgent || '');
    const isIOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isStandalonePWA = Boolean(window.navigator.standalone || window.matchMedia?.('(display-mode: standalone)')?.matches);
    return {
      isAndroidNative: Boolean(window.AuraSyncAndroid),
      isElectron: Boolean(window.electronAPI),
      isIOS,
      isStandalonePWA,
      pwaUrl: MOBILE_PWA_URL,
      redirectOriginUrl: `${window.location.origin}${window.location.pathname}`
    };
  }

  async startWebOAuth(providerId) {
    const prov = String(providerId || 'onedrive').toLowerCase();
    const custom = this.getCustomOAuthConfig(prov);
    const rawPath = String(window.location.pathname || '/');
    const cleanPath = rawPath.endsWith('/index.html') ? rawPath.slice(0, -'index.html'.length) : rawPath;
    const redirectUri = `${window.location.origin}${cleanPath}`;
    const pkce = await createPkcePair();

    const clientId = custom.clientId || (prov === 'google' ? DEFAULT_OAUTH_CLIENTS.googleWeb : DEFAULT_OAUTH_CLIENTS[prov]) || '';
    if (!clientId) {
      throw new Error(prov === 'dropbox' ? 'Dropbox App Key required in Settings' : 'Client ID required');
    }

    const pkcePayload = JSON.stringify({
      provider: prov,
      verifier: pkce.verifier,
      state: pkce.state,
      redirectUri,
      clientId,
      clientSecret: custom.clientSecret || '',
      createdAt: Date.now(),
      expiresAt: Date.now() + PKCE_TTL_MS
    });

    // Store in BOTH sessionStorage and localStorage (10m TTL) so iOS Standalone PWA <-> Safari redirect survives
    try { sessionStorage.setItem(STORAGE_KEY_PKCE_TMP, pkcePayload); } catch (_) {}
    try { localStorage.setItem(STORAGE_KEY_PKCE_TMP, pkcePayload); } catch (_) {}

    let authUrl = '';
    if (prov === 'onedrive') {
      const q = new URLSearchParams({
        client_id: clientId,
        response_type: 'code',
        redirect_uri: redirectUri,
        response_mode: 'query',
        scope: 'offline_access Files.ReadWrite.All User.Read',
        code_challenge: pkce.challenge,
        code_challenge_method: pkce.method,
        state: pkce.state,
        prompt: 'select_account'
      });
      authUrl = `https://login.microsoftonline.com/common/oauth2/v2.0/authorize?${q.toString()}`;
    } else if (prov === 'dropbox') {
      const q = new URLSearchParams({
        client_id: clientId,
        response_type: 'code',
        token_access_type: 'offline',
        redirect_uri: redirectUri,
        code_challenge: pkce.challenge,
        code_challenge_method: pkce.method,
        state: pkce.state
      });
      authUrl = `https://www.dropbox.com/oauth2/authorize?${q.toString()}`;
    } else if (custom.clientSecret) {
      const q = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: 'openid email profile https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/drive',
        access_type: 'offline',
        prompt: 'consent',
        code_challenge: pkce.challenge,
        code_challenge_method: pkce.method,
        state: pkce.state
      });
      authUrl = `https://accounts.google.com/o/oauth2/v2/auth?${q.toString()}`;
    } else {
      // Built-in secretless Web flow for iPhone Safari & PWA (no client_secret exposed in public bundle)
      const q = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'token',
        scope: 'openid email profile https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/drive',
        include_granted_scopes: 'true',
        prompt: 'select_account consent',
        state: pkce.state
      });
      authUrl = `https://accounts.google.com/o/oauth2/v2/auth?${q.toString()}`;
    }

    window.location.assign(authUrl);
    return { redirected: true };
  }

  async handleWebOAuthRedirect() {
    if (typeof window === 'undefined' || window.AuraSyncAndroid || window.electronAPI) return null;
    const url = new URL(window.location.href);
    const code = url.searchParams.get('code');
    const state = url.searchParams.get('state');
    const err = url.searchParams.get('error');
    const errDesc = url.searchParams.get('error_description');
    const hashParams = new URLSearchParams(String(url.hash || '').replace(/^#/, ''));
    const hashToken = hashParams.get('access_token');

    if (!code && !err && !hashToken) return null;

    let savedPkce = null;
    try {
      const rawSession = sessionStorage.getItem(STORAGE_KEY_PKCE_TMP);
      const rawLocal = localStorage.getItem(STORAGE_KEY_PKCE_TMP);
      savedPkce = JSON.parse(rawSession || rawLocal || 'null');
    } catch (_) {}
    try { sessionStorage.removeItem(STORAGE_KEY_PKCE_TMP); } catch (_) {}
    try { localStorage.removeItem(STORAGE_KEY_PKCE_TMP); } catch (_) {}

    // Strip query/hash tokens cleanly from URL bar right away
    try {
      const cleanUrl = `${url.origin}${url.pathname}?mobile=1`;
      window.history.replaceState({}, document.title, cleanUrl);
    } catch (_) {}

    if (err) {
      const msg = errDesc || err;
      this.notifyListeners('auth_error', msg);
      const e = new Error(msg);
      e._notified = true;
      throw e;
    }

    if (hashToken) {
      const hashState = hashParams.get('state');
      if (savedPkce?.state && hashState && hashState !== savedPkce.state) {
        this.notifyListeners('auth_error', 'OAuth state mismatch');
        const e = new Error('OAuth state mismatch');
        e._notified = true;
        throw e;
      }
      const prov = savedPkce?.provider || hashParams.get('provider') || 'google';
      const expiresIn = Number(hashParams.get('expires_in') || 3599);
      return this.importSessionToken({
        provider: prov,
        accessToken: hashToken,
        expires_in: expiresIn,
        clientId: savedPkce?.clientId || (prov === 'google' ? DEFAULT_OAUTH_CLIENTS.googleWeb : undefined)
      });
    }

    if (code) {
      if (!savedPkce) {
        const msg = 'OAuth session missing or expired — please try signing in again';
        this.notifyListeners('auth_error', msg);
        const e = new Error(msg);
        e._notified = true;
        throw e;
      }
      if (savedPkce.expiresAt && Date.now() > savedPkce.expiresAt) {
        const msg = 'OAuth session expired (10m timeout) — please sign in again';
        this.notifyListeners('auth_error', msg);
        const e = new Error(msg);
        e._notified = true;
        throw e;
      }
      if (savedPkce.state && state !== savedPkce.state) {
        this.notifyListeners('auth_error', 'OAuth state mismatch');
        const e = new Error('OAuth state mismatch');
        e._notified = true;
        throw e;
      }
      return this.completeOAuthCallback({
        provider: savedPkce.provider,
        code,
        codeVerifier: savedPkce.verifier,
        redirectUri: savedPkce.redirectUri,
        clientId: savedPkce.clientId,
        clientSecret: savedPkce.clientSecret || undefined
      });
    }
    return null;
  }

  async importSessionToken(input) {
    let parsed = input;
    if (typeof input === 'string') {
      const trimmed = input.trim();
      if (!trimmed) throw new Error('Token or session data is empty');
      try {
        parsed = JSON.parse(trimmed);
      } catch (_) {
        parsed = { provider: 'google', accessToken: trimmed };
      }
    }
    const rawProv = String(parsed?.provider || 'google').toLowerCase();
    const prov = rawProv === 'microsoft' ? 'onedrive' : rawProv;
    const accessToken = String(parsed?.accessToken || parsed?.access_token || '').trim();
    if (!accessToken) throw new Error('Access token missing');

    const customCfg = this.getCustomOAuthConfig(prov);
    this.saveTokens(prov, {
      accessToken,
      refreshToken: parsed.refreshToken || parsed.refresh_token || null,
      clientId: parsed.clientId || customCfg.clientId || DEFAULT_OAUTH_CLIENTS[prov] || '',
      clientSecret: parsed.clientSecret || customCfg.clientSecret || undefined,
      expiresAt: parsed.expiresAt || (parsed.expires_in ? Date.now() + Number(parsed.expires_in) * 1000 : Date.now() + 3600000)
    });

    let email = String(parsed.email || '').trim();
    if (!email) {
      email = await this._fetchProviderEmail(prov, accessToken);
    }

    const acc = this.addAccount(prov, email || `${prov} account`);
    await this.ensureCloudFolder(prov).catch(() => {});
    await this.syncRemoteCloudFiles(prov).catch(() => {});
    this.notifyListeners('auth_success', acc);
    return acc;
  }

  // ─── Accounts ────────────────────────────────────────────────────────────────

  loadAccounts() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_ACCOUNTS);
      if (saved) return JSON.parse(saved);
    } catch (_) {}
    return [];
  }

  saveAccounts(accounts) {
    this.accounts = accounts;
    try {
      localStorage.setItem(STORAGE_KEY_ACCOUNTS, JSON.stringify(accounts));
    } catch (_) {}
    this.notifyListeners('accounts_updated', accounts);
  }

  addAccount(providerId, email = null, label = null) {
    const existingIndex = this.accounts.findIndex(a => a.id === providerId);
    const accountObj = {
      id:           providerId,
      provider:     providerId,
      label:        label || (providerId === 'google' ? 'Google Drive' : providerId === 'onedrive' ? 'Microsoft OneDrive' : 'Dropbox'),
      email:        email || `${providerId} account`,
      connectedAt:  Date.now(),
      targetFolder: MOBILE_FOLDER_NAME,
      status:       'connected',
      needsReauth:  false,
      authError:    null
    };

    const updated = existingIndex >= 0
      ? this.accounts.map((a, idx) => (idx === existingIndex ? accountObj : a))
      : [...this.accounts, accountObj];

    this.saveAccounts(updated);
    return accountObj;
  }

  removeAccount(providerId) {
    const updated = this.accounts.filter(a => a.id !== providerId);
    this.saveAccounts(updated);
    if (this.tokens[providerId]) {
      const next = { ...this.tokens };
      delete next[providerId];
      this.tokens = next;
      try { localStorage.setItem(STORAGE_KEY_TOKENS, JSON.stringify(next)); } catch (_) {}
    }
    this.folderIdCache.delete(providerId);
    for (const k of Array.from(this.folderPromiseCache.keys())) {
      if (k.startsWith(`${providerId}:`)) this.folderPromiseCache.delete(k);
    }
  }

  _sanitizeRelDir(raw) {
    if (!raw || typeof raw !== 'string') return '';
    return raw
      .replace(/\\/g, '/')
      .split('/')
      .map((s) => s.trim())
      .filter((s) => s && s !== '.' && s !== '..')
      .join('/');
  }

  _extractRelativeDir(item) {
    if (!item) return '';
    if (item.relativeDir) return this._sanitizeRelDir(String(item.relativeDir));
    if (item.webkitRelativePath) {
      const norm = String(item.webkitRelativePath).replace(/\\/g, '/');
      const idx = norm.lastIndexOf('/');
      if (idx > 0) return this._sanitizeRelDir(norm.slice(0, idx));
    }
    if (item.filePath) {
      const norm = String(item.filePath).replace(/\\/g, '/');
      const idx = norm.lastIndexOf('/');
      if (idx > 0) {
        const stripped = norm
          .slice(0, idx)
          .replace(/^\/storage\/emulated\/\d+\/?/i, '')
          .replace(/^\/sdcard\/?/i, '')
          .replace(/^\/storage\/[^/]+\/?/i, '');
        return this._sanitizeRelDir(stripped);
      }
    }
    return '';
  }

  isVoiceRecording(itemOrName, relDir = '', mime = '') {
    if (itemOrName && typeof itemOrName === 'object') {
      if (itemOrName.audioKind === 'voice') return true;
      if (itemOrName.audioKind === 'music') return false;
      relDir = itemOrName.relativeDir || itemOrName.filePath || relDir;
      mime = itemOrName.mimeType || itemOrName.type || mime;
      itemOrName = itemOrName.name || '';
    }
    const n = String(itemOrName || '').toLowerCase();
    const p = String(relDir || '').replace(/\\/g, '/').toLowerCase();
    if (n.endsWith('.opus') || n.endsWith('.amr')) return true;
    if (n.startsWith('ptt-') || n.startsWith('aud-') || n.startsWith('call_') || n.startsWith('voice_')) return true;
    return (
      p.includes('whatsapp voice notes') ||
      p.includes('whatsapp audio') ||
      p.includes('telegram audio') ||
      p.includes('callrecordings') ||
      p.includes('call recordings') ||
      p.includes('/call') ||
      p === 'recordings' ||
      p.startsWith('recordings/') ||
      p.includes('/recordings') ||
      p.includes('sound_recorder') ||
      p.includes('voicerecorder')
    );
  }

  _truncateUtf8(str, maxBytes = 96) {
    const raw = String(str || '');
    if (!raw) return '';
    if (typeof TextEncoder !== 'function') return raw.slice(0, Math.floor(maxBytes / 2));
    const enc = new TextEncoder();
    if (enc.encode(raw).length <= maxBytes) return raw;
    let lo = 0;
    let hi = raw.length;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (enc.encode(raw.slice(0, mid)).length <= maxBytes) lo = mid;
      else hi = mid - 1;
    }
    return raw.slice(0, lo);
  }

  _extractMtimeMs(itemOrFile) {
    if (!itemOrFile || typeof itemOrFile !== 'object') return 0;
    if (itemOrFile.originalMtimeMs) return Number(itemOrFile.originalMtimeMs) || 0;
    if (itemOrFile.lastModified) return Number(itemOrFile.lastModified) || 0;
    if (itemOrFile.dateModifiedMs) return Number(itemOrFile.dateModifiedMs) || 0;
    if (itemOrFile.dateModified) return (Number(itemOrFile.dateModified) || 0) * 1000;
    return 0;
  }

  _buildGoogleFileMetadata(name, parentId, relDir, mimeType = '', mtimeMs = 0) {
    const meta = { name, parents: [parentId] };
    if (mimeType) meta.mimeType = mimeType;
    const appProps = {};
    if (relDir) appProps.aurasyncRelDir = this._truncateUtf8(relDir, 96);
    if (mtimeMs > 0) appProps.aurasyncMtime = String(Math.round(mtimeMs));
    if (Object.keys(appProps).length > 0) meta.appProperties = appProps;
    if (relDir || mtimeMs > 0) {
      meta.description = `aurasync_meta:${JSON.stringify({ r: relDir || '', m: mtimeMs > 0 ? Math.round(mtimeMs) : 0 })}`;
    }
    return meta;
  }

  _parseGoogleFileMetadata(fileObj, fallbackRelDir = '') {
    let rel = '';
    let mtimeMs = 0;
    const desc = String(fileObj?.description || '');
    if (desc.startsWith('aurasync_meta:')) {
      try {
        const parsed = JSON.parse(desc.slice('aurasync_meta:'.length));
        if (parsed?.r) rel = parsed.r;
        if (parsed?.m) mtimeMs = Number(parsed.m) || 0;
      } catch (_) {}
    } else if (desc.startsWith('aurasync_rel_dir:')) {
      rel = desc.slice('aurasync_rel_dir:'.length);
    }
    const cleanRel = this._sanitizeRelDir(rel || fallbackRelDir || fileObj?.appProperties?.aurasyncRelDir || '');
    if (!mtimeMs && fileObj?.appProperties?.aurasyncMtime) {
      mtimeMs = Number(fileObj.appProperties.aurasyncMtime) || 0;
    }
    return { relDir: cleanRel, originalMtimeMs: mtimeMs };
  }

  hasAllFilesAccess() {
    if (typeof window !== 'undefined' && typeof window.AuraSyncAndroid?.hasAllFilesAccess === 'function') {
      try {
        return Boolean(window.AuraSyncAndroid.hasAllFilesAccess());
      } catch (_) {}
    }
    return false;
  }

  _encodeDrivePathSegments(pathStr) {
    return String(pathStr || '')
      .split('/')
      .filter(Boolean)
      .map((s) => encodeURIComponent(s))
      .join('/');
  }

  async _ensureGoogleSubfolder(token, rootFolderId, relDir) {
    const clean = this._sanitizeRelDir(relDir);
    if (!clean) return rootFolderId;
    const segments = clean.split('/').filter(Boolean).slice(0, 12);
    let parentId = rootFolderId;
    let builtPath = '';

    for (const seg of segments) {
      builtPath = builtPath ? `${builtPath}/${seg}` : seg;
      const cacheKey = `google:sub:${rootFolderId}:${builtPath}`;
      if (this.folderIdCache.has(cacheKey)) {
        parentId = this.folderIdCache.get(cacheKey);
        continue;
      }
      if (this.folderPromiseCache.has(cacheKey)) {
        parentId = await this.folderPromiseCache.get(cacheKey);
        continue;
      }
      const p = (async (curParent, folderName) => {
        const safeQName = folderName.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
        const q = encodeURIComponent(`mimeType='application/vnd.google-apps.folder' and trashed=false and name='${safeQName}' and '${curParent}' in parents`);
        const listRes = await fetch(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (listRes.ok) {
          const data = await listRes.json();
          if (data.files && data.files[0]?.id) {
            this.folderIdCache.set(cacheKey, data.files[0].id);
            return data.files[0].id;
          }
        }
        const createRes = await fetch('https://www.googleapis.com/drive/v3/files?fields=id,name', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: folderName, mimeType: 'application/vnd.google-apps.folder', parents: [curParent] })
        });
        if (!createRes.ok) return curParent;
        const created = await createRes.json();
        if (created?.id) {
          this.folderIdCache.set(cacheKey, created.id);
          return created.id;
        }
        return curParent;
      })(parentId, seg);

      this.folderPromiseCache.set(cacheKey, p);
      try {
        parentId = await p;
      } finally {
        this.folderPromiseCache.delete(cacheKey);
      }
    }
    return parentId;
  }

  async ensureCloudFolder(providerId = 'google') {
    if (this.folderIdCache.has(providerId)) {
      return this.folderIdCache.get(providerId);
    }

    if (typeof window !== 'undefined' && window.electronAPI?.ensureMobileFolder) {
      try {
        const res = await window.electronAPI.ensureMobileFolder(providerId);
        if (res && res.folderId) this.folderIdCache.set(providerId, res.folderId);
      } catch (_) {}
    }

    const token = await this.ensureValidToken(providerId);
    if (!token) {
      if (typeof window !== 'undefined' && window.AuraSyncAndroid?.createMobileFolder) {
        try { window.AuraSyncAndroid.createMobileFolder(MOBILE_FOLDER_NAME); } catch (_) {}
      }
      return this.folderIdCache.get(providerId) || null;
    }

    if (providerId === 'google') {
      const q = encodeURIComponent(`mimeType='application/vnd.google-apps.folder' and trashed=false and name='${MOBILE_FOLDER_NAME}' and 'root' in parents`);
      const listRes = await fetch(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!listRes.ok) {
        throw new Error(`Google Drive folder lookup failed (${listRes.status})`);
      }
      const data = await listRes.json();
      if (data.files && data.files[0]) {
        this.folderIdCache.set(providerId, data.files[0].id);
        return data.files[0].id;
      }
      const createRes = await fetch('https://www.googleapis.com/drive/v3/files?fields=id,name', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: MOBILE_FOLDER_NAME, mimeType: 'application/vnd.google-apps.folder', parents: ['root'] })
      });
      if (!createRes.ok) {
        throw new Error(`Google Drive folder creation failed (${createRes.status})`);
      }
      const created = await createRes.json();
      this.folderIdCache.set(providerId, created.id);
      return created.id;
    }

    if (providerId === 'onedrive') {
      const checkRes = await fetch(`https://graph.microsoft.com/v1.0/me/drive/root:/${encodeURIComponent(MOBILE_FOLDER_NAME)}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (checkRes.ok) {
        const item = await checkRes.json();
        this.folderIdCache.set(providerId, item.id);
        return item.id;
      }
      if (checkRes.status !== 404) {
        throw new Error(`OneDrive folder check failed (${checkRes.status})`);
      }
      const createRes = await fetch('https://graph.microsoft.com/v1.0/me/drive/root/children', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: MOBILE_FOLDER_NAME, folder: {}, '@microsoft.graph.conflictBehavior': 'fail' })
      });
      if (createRes.ok) {
        const created = await createRes.json();
        this.folderIdCache.set(providerId, created.id);
        return created.id;
      }
      if (createRes.status === 409) {
        const retryRes = await fetch(`https://graph.microsoft.com/v1.0/me/drive/root:/${encodeURIComponent(MOBILE_FOLDER_NAME)}`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (retryRes.ok) {
          const item = await retryRes.json();
          this.folderIdCache.set(providerId, item.id);
          return item.id;
        }
      }
      throw new Error(`OneDrive folder creation failed (${createRes.status})`);
    }

    if (providerId === 'dropbox') {
      const pathStr = `/${MOBILE_FOLDER_NAME}`;
      const res = await fetch('https://api.dropboxapi.com/2/files/create_folder_v2', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: pathStr, autorename: false })
      });
      if (!res.ok && res.status !== 409) {
        const txt = await res.text().catch(() => '');
        if (!txt.includes('conflict')) {
          throw new Error(`Dropbox folder check failed (${res.status})`);
        }
      }
      this.folderIdCache.set(providerId, pathStr);
      return pathStr;
    }

    return null;
  }

  // ─── Real Cloud File Sync & Management ───────────────────────────────────────

  loadUploadedFiles() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_FILES);
      if (saved) return JSON.parse(saved);
    } catch (_) {}
    return [];
  }

  saveUploadedFiles(files) {
    this.uploadedFiles = Array.isArray(files) ? files : [];
    try {
      localStorage.setItem(STORAGE_KEY_FILES, JSON.stringify(this.uploadedFiles));
    } catch (_) {}
    this.notifyListeners('files_updated', this.uploadedFiles);
  }

  classifyFileType(name, mimeType = '') {
    const ext = String(name || '').split('.').pop().toLowerCase();
    if (mimeType.startsWith('image/') || ['jpg', 'jpeg', 'png', 'webp', 'gif', 'heic', 'svg'].includes(ext)) return 'image';
    if (mimeType.startsWith('video/') || ['mp4', 'mov', 'avi', 'mkv', 'webm', '3gp'].includes(ext)) return 'video';
    if (mimeType.startsWith('audio/') || ['mp3', 'm4a', 'wav', 'opus', 'aac'].includes(ext)) return 'audio';
    return 'doc';
  }

  _fileIdentityKey(rec) {
    const rel = this._sanitizeRelDir(rec?.relativeDir || '').toLowerCase();
    const rawName = String(rec?.name || '').trim().toLowerCase();
    const sz = Number(rec?.sizeMB);
    const sizeKey = Number.isFinite(sz) && sz > 0 ? Math.round(sz * 10) : 0;
    return `${rel}||${rawName}||${sizeKey}`;
  }

  _splitDuplicateCloudRecords(files = []) {
    const list = Array.isArray(files) ? files : [];
    const seenCloudIds = new Set();
    const byContent = new Map();
    const duplicates = [];

    const scoreRecord = (r) =>
      (r?.relativeDir ? 10 : 0) +
      (r?.originalMtimeMs ? 5 : 0) +
      (r?.downloadUrl ? 3 : 0) +
      (Number(r?.uploadedAt || 0) / 1e14);

    for (const item of list) {
      if (!item) continue;
      if (item.cloudFileId) {
        const cidKey = `${item.provider || 'cloud'}:${item.cloudFileId}`;
        if (seenCloudIds.has(cidKey)) {
          continue;
        }
        seenCloudIds.add(cidKey);
      }
      const rawName = String(item.name || '').trim();
      const sz = Number(item.sizeMB || 0);
      if (!rawName || sz <= 0) {
        const fallbackKey = `__raw_${item.id || Math.random()}`;
        byContent.set(fallbackKey, item);
        continue;
      }
      const key = `${item.provider || 'cloud'}||${this._fileIdentityKey(item)}`;
      const existing = byContent.get(key);
      if (!existing) {
        byContent.set(key, item);
      } else if (scoreRecord(item) > scoreRecord(existing)) {
        if (existing.cloudFileId) duplicates.push(existing);
        byContent.set(key, item);
      } else if (item.cloudFileId) {
        duplicates.push(item);
      }
    }
    return { unique: Array.from(byContent.values()), duplicates };
  }

  _dedupeFileRecords(files = []) {
    return this._splitDuplicateCloudRecords(files).unique;
  }

  async syncRemoteCloudFiles(providerId = null) {
    this.lastSyncError = null;
    const targetProv = providerId || this.settings.selectedCloud || (this.accounts[0] && this.accounts[0].id) || 'google';
    const token = await this.ensureValidToken(targetProv);
    if (!token) {
      const msg = `Authentication required for ${targetProv}`;
      this.lastSyncError = msg;
      throw new Error(msg);
    }

    const folderId = await this.ensureCloudFolder(targetProv);
    if (!folderId) {
      const msg = `Could not resolve ${MOBILE_FOLDER_NAME} folder`;
      this.lastSyncError = msg;
      throw new Error(msg);
    }

    const remoteItems = [];

    try {
      if (targetProv === 'google') {
        const folderQueue = [{ id: folderId, relDir: '' }];
        const visitedFolders = new Set();
        while (folderQueue.length > 0) {
          const cur = folderQueue.shift();
          if (!cur || !cur.id || visitedFolders.has(cur.id)) continue;
          visitedFolders.add(cur.id);
          const q = encodeURIComponent(`'${cur.id}' in parents and trashed=false`);
          let pageToken = null;
          do {
            const url = `https://www.googleapis.com/drive/v3/files?q=${q}&fields=nextPageToken,files(id,name,size,mimeType,createdTime,thumbnailLink,webContentLink,appProperties,description)&pageSize=200${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;
            const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
            if (!res.ok) {
              const errTxt = await res.text().catch(() => '');
              throw new Error(`Google Drive sync failed (${res.status}): ${errTxt.slice(0, 120)}`);
            }
            const data = await res.json();
            for (const f of (data.files || [])) {
              if (f.mimeType === 'application/vnd.google-apps.folder') {
                const subRel = cur.relDir ? `${cur.relDir}/${f.name}` : f.name;
                folderQueue.push({ id: f.id, relDir: subRel });
                continue;
              }
              const parsedMeta = this._parseGoogleFileMetadata(f, cur.relDir);
              const relDir = parsedMeta.relDir;
              const fType = this.classifyFileType(f.name, f.mimeType);
              remoteItems.push({
                id: `gd_${f.id}`,
                cloudFileId: f.id,
                provider: 'google',
                name: f.name,
                type: fType,
                audioKind: fType === 'audio' ? (this.isVoiceRecording(f.name, relDir, f.mimeType) ? 'voice' : 'music') : undefined,
                relativeDir: relDir,
                originalMtimeMs: parsedMeta.originalMtimeMs || undefined,
                sizeMB: Math.max(0.1, Number(((Number(f.size) || 0) / (1024 * 1024)).toFixed(1))),
                uploadedAt: f.createdTime ? new Date(f.createdTime).getTime() : Date.now(),
                cloudFolder: MOBILE_FOLDER_NAME,
                preview: f.thumbnailLink || null,
                downloadUrl: `https://www.googleapis.com/drive/v3/files/${f.id}?alt=media`,
                status: 'synced'
              });
            }
            pageToken = data.nextPageToken || null;
          } while (pageToken);
        }
      } else if (targetProv === 'onedrive') {
        const odQueue = [{ url: `https://graph.microsoft.com/v1.0/me/drive/items/${folderId}/children?$top=200`, relDir: '' }];
        while (odQueue.length > 0) {
          const cur = odQueue.shift();
          let nextUrl = cur.url;
          while (nextUrl) {
            const res = await fetch(nextUrl, { headers: { Authorization: `Bearer ${token}` } });
            if (!res.ok) {
              const errTxt = await res.text().catch(() => '');
              throw new Error(`OneDrive sync failed (${res.status}): ${errTxt.slice(0, 120)}`);
            }
            const data = await res.json();
            for (const f of (data.value || [])) {
              if (f.folder) {
                const subRel = cur.relDir ? `${cur.relDir}/${f.name}` : f.name;
                odQueue.push({ url: `https://graph.microsoft.com/v1.0/me/drive/items/${f.id}/children?$top=200`, relDir: subRel });
                continue;
              }
              const fType = this.classifyFileType(f.name, f.file && f.file.mimeType);
              remoteItems.push({
                id: `od_${f.id}`,
                cloudFileId: f.id,
                provider: 'onedrive',
                name: f.name,
                type: fType,
                audioKind: fType === 'audio' ? (this.isVoiceRecording(f.name, cur.relDir, f.file?.mimeType) ? 'voice' : 'music') : undefined,
                relativeDir: cur.relDir,
                sizeMB: Math.max(0.1, Number(((Number(f.size) || 0) / (1024 * 1024)).toFixed(1))),
                uploadedAt: f.createdDateTime ? new Date(f.createdDateTime).getTime() : Date.now(),
                cloudFolder: MOBILE_FOLDER_NAME,
                preview: null,
                downloadUrl: f['@microsoft.graph.downloadUrl'] || `https://graph.microsoft.com/v1.0/me/drive/items/${f.id}/content`,
                status: 'synced'
              });
            }
            nextUrl = data['@odata.nextLink'] || null;
          }
        }
      } else if (targetProv === 'dropbox') {
        let res = await fetch('https://api.dropboxapi.com/2/files/list_folder', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ path: folderId, recursive: true, limit: 500 })
        });
        if (!res.ok) {
          const errTxt = await res.text().catch(() => '');
          throw new Error(`Dropbox sync failed (${res.status}): ${errTxt.slice(0, 120)}`);
        }
        let data = await res.json();
        const rootPrefix = `${String(folderId || '').toLowerCase()}/`;
        while (true) {
          for (const f of (data.entries || [])) {
            if (f['.tag'] !== 'file') continue;
            const disp = String(f.path_display || f.path_lower || '');
            let relDir = '';
            const low = disp.toLowerCase();
            if (low.startsWith(rootPrefix)) {
              const afterRoot = disp.slice(rootPrefix.length);
              const lastSlash = afterRoot.lastIndexOf('/');
              if (lastSlash > 0) relDir = this._sanitizeRelDir(afterRoot.slice(0, lastSlash));
            }
            const fType = this.classifyFileType(f.name);
            remoteItems.push({
              id: `db_${f.id || f.path_lower}`,
              cloudFileId: f.path_display || f.path_lower,
              provider: 'dropbox',
              name: f.name,
              type: fType,
              audioKind: fType === 'audio' ? (this.isVoiceRecording(f.name, relDir) ? 'voice' : 'music') : undefined,
              relativeDir: relDir,
              sizeMB: Math.max(0.1, Number(((Number(f.size) || 0) / (1024 * 1024)).toFixed(1))),
              uploadedAt: f.server_modified ? new Date(f.server_modified).getTime() : Date.now(),
              cloudFolder: MOBILE_FOLDER_NAME,
              preview: null,
              downloadUrl: null,
              status: 'synced'
            });
          }
          if (!data.has_more || !data.cursor) break;
          res = await fetch('https://api.dropboxapi.com/2/files/list_folder/continue', {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ cursor: data.cursor })
          });
          if (!res.ok) {
            const errTxt = await res.text().catch(() => '');
            throw new Error(`Dropbox pagination failed (${res.status}): ${errTxt.slice(0, 120)}`);
          }
          data = await res.json();
        }
      }
    } catch (err) {
      this.lastSyncError = err?.message || 'Cloud sync failed';
      this.notifyListeners('sync_error', this.lastSyncError);
      throw err;
    }

    const { unique: dedupedRemote, duplicates: remoteDupes } = this._splitDuplicateCloudRecords(remoteItems);
    this._lastCloudDuplicates = remoteDupes;
    const otherProvFiles = this.uploadedFiles.filter((f) => {
      if (f.provider && f.provider !== targetProv && f.cloudFileId) return true;
      if (!f.cloudFileId && f.status === 'local_only') return true;
      return false;
    });
    const merged = this._dedupeFileRecords([...dedupedRemote, ...otherProvFiles]);
    this.saveUploadedFiles(merged);
    return merged;
  }

  async _uploadGoogleResumable(token, folderId, fileObj, onChunkProgress = null) {
    const name = fileObj.name || `upload_${Date.now()}`;
    const mimeType = fileObj.type || 'application/octet-stream';
    const total = fileObj.size || 0;
    const relDir = this._extractRelativeDir(fileObj);
    const mtimeMs = this._extractMtimeMs(fileObj);
    const targetParent = relDir ? await this._ensureGoogleSubfolder(token, folderId, relDir) : folderId;
    const bodyMeta = this._buildGoogleFileMetadata(name, targetParent, relDir, mimeType, mtimeMs);

    const initRes = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,size,mimeType,thumbnailLink', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': mimeType,
        'X-Upload-Content-Length': String(total)
      },
      body: JSON.stringify(bodyMeta)
    });
    if (!initRes.ok) {
      const text = await initRes.text().catch(() => '');
      throw new Error(`Google Drive resumable init failed (${initRes.status}): ${text.slice(0, 120)}`);
    }
    const sessionUrl = initRes.headers.get('Location');
    if (!sessionUrl) throw new Error('Google Drive resumable session URL missing');

    let offset = 0;
    let uploaded = null;
    const chunkBytes = this._resolveTransferProfile('upload').googleChunk;
    while (offset < total) {
      const end = Math.min(total, offset + chunkBytes);
      const chunk = fileObj.slice(offset, end);
      const putRes = await fetch(sessionUrl, {
        method: 'PUT',
        headers: {
          'Content-Type': mimeType,
          'Content-Range': `bytes ${offset}-${end - 1}/${total}`
        },
        body: chunk
      });
      if (putRes.status === 308) {
        const range = putRes.headers.get('Range');
        if (range && range.includes('-')) {
          offset = Number(range.split('-')[1]) + 1;
        } else {
          offset = end;
        }
        if (onChunkProgress) onChunkProgress(offset, total);
        continue;
      }
      if (!putRes.ok) {
        const text = await putRes.text().catch(() => '');
        throw new Error(`Google Drive chunk upload failed (${putRes.status}): ${text.slice(0, 120)}`);
      }
      uploaded = await putRes.json();
      offset = total;
      if (onChunkProgress) onChunkProgress(total, total);
    }

    if (!uploaded || !uploaded.id) {
      throw new Error('Google Drive resumable upload did not return file metadata');
    }

    const fType = this.classifyFileType(name, mimeType);
    return {
      id: `gd_${uploaded.id}`,
      cloudFileId: uploaded.id,
      provider: 'google',
      name: uploaded.name || name,
      type: fType,
      audioKind: fType === 'audio' ? (this.isVoiceRecording(name, relDir, mimeType) ? 'voice' : 'music') : undefined,
      relativeDir: relDir,
      originalMtimeMs: mtimeMs || undefined,
      sizeMB: Math.max(0.1, Number((((Number(uploaded.size) || total)) / (1024 * 1024)).toFixed(1))),
      uploadedAt: Date.now(),
      cloudFolder: MOBILE_FOLDER_NAME,
      preview: uploaded.thumbnailLink || null,
      downloadUrl: `https://www.googleapis.com/drive/v3/files/${uploaded.id}?alt=media`,
      status: 'synced'
    };
  }

  async _uploadOneDriveChunked(token, folderId, fileObj, onChunkProgress = null) {
    const name = fileObj.name || `upload_${Date.now()}`;
    const mimeType = fileObj.type || 'application/octet-stream';
    const total = fileObj.size || 0;
    const relDir = this._extractRelativeDir(fileObj);
    const nestedRel = this._encodeDrivePathSegments(relDir ? `${relDir}/${name}` : name);

    const initRes = await fetch(`https://graph.microsoft.com/v1.0/me/drive/items/${folderId}:/${nestedRel}:/createUploadSession`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        item: {
          '@microsoft.graph.conflictBehavior': 'replace',
          name
        }
      })
    });
    if (!initRes.ok) {
      const text = await initRes.text().catch(() => '');
      throw new Error(`OneDrive session init failed (${initRes.status}): ${text.slice(0, 120)}`);
    }
    const session = await initRes.json();
    if (!session.uploadUrl) throw new Error('OneDrive uploadUrl missing');

    let offset = 0;
    let uploaded = null;
    const chunkBytes = this._resolveTransferProfile('upload').onedriveChunk;
    while (offset < total) {
      const end = Math.min(total, offset + chunkBytes);
      const chunk = fileObj.slice(offset, end);
      const putRes = await fetch(session.uploadUrl, {
        method: 'PUT',
        headers: {
          'Content-Range': `bytes ${offset}-${end - 1}/${total}`
        },
        body: chunk
      });
      if (!putRes.ok && putRes.status !== 202) {
        const text = await putRes.text().catch(() => '');
        throw new Error(`OneDrive chunk upload failed (${putRes.status}): ${text.slice(0, 120)}`);
      }
      if (putRes.status === 200 || putRes.status === 201) {
        uploaded = await putRes.json();
      }
      offset = end;
      if (onChunkProgress) onChunkProgress(offset, total);
    }

    if (!uploaded || !uploaded.id) {
      throw new Error('OneDrive upload session did not return file metadata');
    }

    const fType = this.classifyFileType(name, mimeType);
    return {
      id: `od_${uploaded.id}`,
      cloudFileId: uploaded.id,
      provider: 'onedrive',
      name: uploaded.name || name,
      type: fType,
      audioKind: fType === 'audio' ? (this.isVoiceRecording(name, relDir, mimeType) ? 'voice' : 'music') : undefined,
      relativeDir: relDir,
      sizeMB: Math.max(0.1, Number((((Number(uploaded.size) || total)) / (1024 * 1024)).toFixed(1))),
      uploadedAt: Date.now(),
      cloudFolder: MOBILE_FOLDER_NAME,
      preview: null,
      downloadUrl: `https://graph.microsoft.com/v1.0/me/drive/items/${uploaded.id}/content`,
      status: 'synced'
    };
  }

  async _uploadDropboxChunked(token, folderId, fileObj, onChunkProgress = null) {
    const name = fileObj.name || `upload_${Date.now()}`;
    const mimeType = fileObj.type || 'application/octet-stream';
    const relDir = this._extractRelativeDir(fileObj);
    const pathStr = relDir ? `${folderId}/${relDir}/${name}` : `${folderId}/${name}`;
    const total = fileObj.size || 0;

    let offset = 0;
    let sessionId = null;
    let uploaded = null;
    const chunkBytes = this._resolveTransferProfile('upload').dropboxChunk;

    while (offset < total) {
      const end = Math.min(total, offset + chunkBytes);
      const chunk = fileObj.slice(offset, end);
      const isFirst = offset === 0;
      const isLast = end >= total;

      if (isFirst && isLast) {
        break;
      }

      if (isFirst) {
        const startRes = await fetch('https://content.dropboxapi.com/2/files/upload_session/start', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/octet-stream',
            'Dropbox-API-Arg': encodeDropboxArg({ close: false })
          },
          body: chunk
        });
        if (!startRes.ok) {
          const text = await startRes.text().catch(() => '');
          throw new Error(`Dropbox session start failed (${startRes.status}): ${text.slice(0, 120)}`);
        }
        const json = await startRes.json();
        sessionId = json.session_id;
      } else if (!isLast) {
        const appendRes = await fetch('https://content.dropboxapi.com/2/files/upload_session/append_v2', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/octet-stream',
            'Dropbox-API-Arg': encodeDropboxArg({ cursor: { session_id: sessionId, offset }, close: false })
          },
          body: chunk
        });
        if (!appendRes.ok) {
          const text = await appendRes.text().catch(() => '');
          throw new Error(`Dropbox chunk failed (${appendRes.status}): ${text.slice(0, 120)}`);
        }
      } else {
        const finishRes = await fetch('https://content.dropboxapi.com/2/files/upload_session/finish', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/octet-stream',
            'Dropbox-API-Arg': encodeDropboxArg({
              cursor: { session_id: sessionId, offset },
              commit: { path: pathStr, mode: 'overwrite', autorename: false, mute: true }
            })
          },
          body: chunk
        });
        if (!finishRes.ok) {
          const text = await finishRes.text().catch(() => '');
          throw new Error(`Dropbox finish failed (${finishRes.status}): ${text.slice(0, 120)}`);
        }
        uploaded = await finishRes.json();
      }

      offset = end;
      if (onChunkProgress) onChunkProgress(offset, total);
    }

    if (!uploaded) {
      throw new Error('Dropbox chunked upload did not return file metadata');
    }

    const fType = this.classifyFileType(name, mimeType);
    return {
      id: `db_${uploaded.id || uploaded.path_lower}`,
      cloudFileId: uploaded.path_display || uploaded.path_lower || pathStr,
      provider: 'dropbox',
      name: uploaded.name || name,
      type: fType,
      audioKind: fType === 'audio' ? (this.isVoiceRecording(name, relDir, mimeType) ? 'voice' : 'music') : undefined,
      relativeDir: relDir,
      sizeMB: Math.max(0.1, Number((((Number(uploaded.size) || total)) / (1024 * 1024)).toFixed(1))),
      uploadedAt: Date.now(),
      cloudFolder: MOBILE_FOLDER_NAME,
      preview: null,
      downloadUrl: null,
      status: 'synced'
    };
  }

  async _xhrUpload(url, { method = 'POST', headers = {}, body, signal = null, onDeltaBytes = null } = {}) {
    if (typeof XMLHttpRequest !== 'function') {
      const res = await fetch(url, { method, headers, body, signal: signal || undefined });
      const text = await res.text().catch(() => '');
      return { ok: res.ok, status: res.status, text };
    }

    return new Promise((resolve, reject) => {
      if (signal?.aborted) {
        const abortErr = new Error('The operation was aborted');
        abortErr.name = 'AbortError';
        reject(abortErr);
        return;
      }

      const xhr = new XMLHttpRequest();
      let lastLoaded = 0;

      const onAbort = () => {
        try { xhr.abort(); } catch (_) {}
      };
      if (signal) signal.addEventListener('abort', onAbort, { once: true });

      const cleanup = () => {
        if (signal) signal.removeEventListener('abort', onAbort);
      };

      if (xhr.upload && typeof onDeltaBytes === 'function') {
        xhr.upload.onprogress = (ev) => {
          const loaded = Number(ev?.loaded || 0);
          if (loaded > lastLoaded) {
            const delta = loaded - lastLoaded;
            lastLoaded = loaded;
            onDeltaBytes(delta);
          }
        };
      }

      xhr.open(method, url, true);
      for (const [k, v] of Object.entries(headers || {})) {
        if (v != null) xhr.setRequestHeader(k, String(v));
      }

      xhr.onload = () => {
        cleanup();
        resolve({
          ok: xhr.status >= 200 && xhr.status < 300,
          status: xhr.status,
          text: xhr.responseText || ''
        });
      };
      xhr.onerror = () => {
        cleanup();
        reject(new Error('Network error during upload'));
      };
      xhr.onabort = () => {
        cleanup();
        const abortErr = new Error('The operation was aborted');
        abortErr.name = 'AbortError';
        reject(abortErr);
      };
      xhr.send(body);
    });
  }

  async _uploadSingleBrowserFile(providerId, token, folderId, fileObj, onChunkProgress = null, signal = null, onByteDelta = null) {
    const name = fileObj.name || `upload_${Date.now()}`;
    const mimeType = fileObj.type || 'application/octet-stream';
    const size = Number(fileObj.size || 0);
    const relDir = this._extractRelativeDir(fileObj);
    const mtimeMs = this._extractMtimeMs(fileObj);
    const fType = this.classifyFileType(name, mimeType);
    const audioKind = fType === 'audio' ? (this.isVoiceRecording(name, relDir, mimeType) ? 'voice' : 'music') : undefined;

    if (providerId === 'google') {
      if (size > CHUNKED_THRESHOLD) {
        return this._uploadGoogleResumable(token, folderId, fileObj, onChunkProgress);
      }
      const targetParent = relDir ? await this._ensureGoogleSubfolder(token, folderId, relDir) : folderId;
      const metadata = this._buildGoogleFileMetadata(name, targetParent, relDir, '', mtimeMs);
      const form = new FormData();
      form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
      form.append('file', fileObj);
      const res = await this._xhrUpload('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,size,mimeType,thumbnailLink', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: form,
        signal,
        onDeltaBytes: onByteDelta
      });
      if (!res.ok) {
        throw new Error(`Google Drive upload failed (${res.status}): ${(res.text || '').slice(0, 120)}`);
      }
      const uploaded = res.text ? JSON.parse(res.text) : {};
      return {
        id: `gd_${uploaded.id}`,
        cloudFileId: uploaded.id,
        provider: 'google',
        name: uploaded.name || name,
        type: fType,
        audioKind,
        relativeDir: relDir,
        originalMtimeMs: mtimeMs || undefined,
        sizeMB: Math.max(0.1, Number((((Number(uploaded.size) || size)) / (1024 * 1024)).toFixed(1))),
        uploadedAt: Date.now(),
        cloudFolder: MOBILE_FOLDER_NAME,
        preview: uploaded.thumbnailLink || null,
        downloadUrl: `https://www.googleapis.com/drive/v3/files/${uploaded.id}?alt=media`,
        status: 'synced'
      };
    }

    if (providerId === 'onedrive') {
      if (size > CHUNKED_THRESHOLD) {
        return this._uploadOneDriveChunked(token, folderId, fileObj, onChunkProgress);
      }
      const nestedRel = this._encodeDrivePathSegments(relDir ? `${relDir}/${name}` : name);
      const endpoint = `https://graph.microsoft.com/v1.0/me/drive/items/${folderId}:/${nestedRel}:/content`;
      const res = await this._xhrUpload(endpoint, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': mimeType },
        body: fileObj,
        signal,
        onDeltaBytes: onByteDelta
      });
      if (!res.ok) {
        throw new Error(`OneDrive upload failed (${res.status}): ${(res.text || '').slice(0, 120)}`);
      }
      const uploaded = res.text ? JSON.parse(res.text) : {};
      return {
        id: `od_${uploaded.id}`,
        cloudFileId: uploaded.id,
        provider: 'onedrive',
        name: uploaded.name || name,
        type: fType,
        audioKind,
        relativeDir: relDir,
        originalMtimeMs: mtimeMs || undefined,
        sizeMB: Math.max(0.1, Number((((Number(uploaded.size) || size)) / (1024 * 1024)).toFixed(1))),
        uploadedAt: Date.now(),
        cloudFolder: MOBILE_FOLDER_NAME,
        preview: null,
        downloadUrl: `https://graph.microsoft.com/v1.0/me/drive/items/${uploaded.id}/content`,
        status: 'synced'
      };
    }

    if (providerId === 'dropbox') {
      if (size > CHUNKED_THRESHOLD) {
        return this._uploadDropboxChunked(token, folderId, fileObj, onChunkProgress);
      }
      const pathStr = relDir ? `${folderId}/${relDir}/${name}` : `${folderId}/${name}`;
      const res = await this._xhrUpload('https://content.dropboxapi.com/2/files/upload', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/octet-stream',
          'Dropbox-API-Arg': encodeDropboxArg({ path: pathStr, mode: 'overwrite', autorename: false, mute: true })
        },
        body: fileObj,
        signal,
        onDeltaBytes: onByteDelta
      });
      if (!res.ok) {
        throw new Error(`Dropbox upload failed (${res.status}): ${(res.text || '').slice(0, 120)}`);
      }
      const uploaded = res.text ? JSON.parse(res.text) : {};
      return {
        id: `db_${uploaded.id || uploaded.path_lower}`,
        cloudFileId: uploaded.path_display || uploaded.path_lower || pathStr,
        provider: 'dropbox',
        name: uploaded.name || name,
        type: fType,
        audioKind,
        relativeDir: relDir,
        originalMtimeMs: mtimeMs || undefined,
        sizeMB: Math.max(0.1, Number((((Number(uploaded.size) || size)) / (1024 * 1024)).toFixed(1))),
        uploadedAt: Date.now(),
        cloudFolder: MOBILE_FOLDER_NAME,
        preview: null,
        downloadUrl: null,
        status: 'synced'
      };
    }

    throw new Error(`Unsupported cloud provider: ${providerId}`);
  }

  async _uploadNativeContentUri(providerId, token, folderId, item, index, signal = null) {
    const transferId = `tx_${Date.now()}_${index}_${Math.random().toString(36).slice(2, 6)}`;
    const safeName = item.name || `shared_${Date.now()}_${index}`;
    const relDir = this._extractRelativeDir(item);
    const mtimeMs = this._extractMtimeMs(item);
    let uploadUrl = '';
    let method = 'POST';
    let headers = { Authorization: `Bearer ${token}` };

    if (providerId === 'onedrive') {
      const nestedRel = this._encodeDrivePathSegments(relDir ? `${relDir}/${safeName}` : safeName);
      uploadUrl = `https://graph.microsoft.com/v1.0/me/drive/items/${folderId}:/${nestedRel}:/content`;
      method = 'PUT';
      headers['Content-Type'] = 'application/octet-stream';
    } else if (providerId === 'dropbox') {
      uploadUrl = 'https://content.dropboxapi.com/2/files/upload';
      headers['Content-Type'] = 'application/octet-stream';
      const dbPath = relDir ? `${folderId}/${relDir}/${safeName}` : `${folderId}/${safeName}`;
      headers['Dropbox-API-Arg'] = encodeDropboxArg({
        path: dbPath,
        mode: 'overwrite',
        autorename: false,
        mute: true
      });
    } else {
      const targetParent = relDir ? await this._ensureGoogleSubfolder(token, folderId, relDir) : folderId;
      const bodyMeta = this._buildGoogleFileMetadata(safeName, targetParent, relDir, '', mtimeMs);
      const initRes = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,size,mimeType,thumbnailLink', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json; charset=UTF-8'
        },
        body: JSON.stringify(bodyMeta),
        signal: signal || undefined
      });
      if (!initRes.ok) {
        const t = await initRes.text().catch(() => '');
        throw new Error(`Google Drive session failed (${initRes.status}): ${t.slice(0, 120)}`);
      }
      uploadUrl = initRes.headers.get('Location') || '';
      if (!uploadUrl) throw new Error('Google Drive resumable Location missing');
      method = 'PUT';
      headers = { 'Content-Type': 'application/octet-stream' };
    }

    const nativeRes = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.nativeUploadWaiters.delete(transferId)) {
          reject(new Error(`Native upload timed out after ${NATIVE_WAIT_TIMEOUT / 1000}s`));
        }
      }, NATIVE_WAIT_TIMEOUT);
      this.nativeUploadWaiters.set(transferId, { resolve, reject, timer });
      try {
        window.AuraSyncAndroid.uploadContentUri(transferId, item.uri, uploadUrl, method, JSON.stringify(headers));
      } catch (err) {
        clearTimeout(timer);
        this.nativeUploadWaiters.delete(transferId);
        reject(err);
      }
    });

    const meta = nativeRes.payload ? JSON.parse(nativeRes.payload) : {};
    if (providerId === 'google' && meta.id) {
      // Safeguard against root parent if backend ignored session parent
      const parents = Array.isArray(meta.parents) ? meta.parents : [];
      if (parents.length > 0 && !parents.includes(folderId)) {
        await fetch(`https://www.googleapis.com/drive/v3/files/${meta.id}?addParents=${encodeURIComponent(folderId)}&removeParents=${encodeURIComponent(parents.join(','))}`, {
          method: 'PATCH',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: safeName })
        }).catch(() => {});
      }
    }

    const cloudFileId = meta.id || meta.path_display || meta.path_lower || null;
    const downloadUrl =
      providerId === 'google' && meta.id
        ? `https://www.googleapis.com/drive/v3/files/${meta.id}?alt=media`
        : providerId === 'onedrive' && meta.id
        ? `https://graph.microsoft.com/v1.0/me/drive/items/${meta.id}/content`
        : null;
    const fType = this.classifyFileType(safeName, meta.mimeType || item.mimeType || '');
    const audioKind = fType === 'audio' ? (item.audioKind || (this.isVoiceRecording(safeName, relDir, item.mimeType) ? 'voice' : 'music')) : undefined;

    return {
      id: `${providerId === 'google' ? 'gd' : providerId === 'onedrive' ? 'od' : 'db'}_${cloudFileId || Date.now()}`,
      cloudFileId,
      provider: providerId,
      name: meta.name || safeName,
      type: fType,
      audioKind,
      relativeDir: relDir,
      originalMtimeMs: mtimeMs || undefined,
      sizeMB: item.sizeMB != null ? Number(item.sizeMB) : (meta.size ? Math.max(0.1, Number((Number(meta.size) / 1048576).toFixed(1))) : 0),
      uploadedAt: Date.now(),
      cloudFolder: MOBILE_FOLDER_NAME,
      preview: meta.thumbnailLink || null,
      downloadUrl,
      status: 'synced'
    };
  }

  _serializeJobItem(entry, idx = 0) {
    if (!entry) return null;
    const isFile = typeof File !== 'undefined' && entry instanceof File;
    const isBlob = typeof Blob !== 'undefined' && entry instanceof Blob;
    return {
      key: entry._jobKey || `${entry.id || entry.uri || entry.cloudFileId || entry.name || 'item'}_${idx}`,
      id: entry.id || null,
      name: entry.name || `file_${idx + 1}`,
      type: entry.type || 'file',
      mimeType: entry.mimeType || (isFile ? entry.type : '') || 'application/octet-stream',
      sizeBytes: (isFile || isBlob) ? Number(entry.size || 0) : Number(entry.sizeBytes || Math.round((Number(entry.sizeMB) || 0) * 1048576)),
      sizeMB: (isFile || isBlob) ? Number((entry.size / 1048576).toFixed(2)) : Number(entry.sizeMB || 0),
      uri: entry.uri || null,
      filePath: entry.filePath || null,
      cloudFileId: entry.cloudFileId || null,
      provider: entry.provider || null,
      downloadUrl: entry.downloadUrl || null
    };
  }

  _savePendingJobFromControl(ctrl) {
    if (!ctrl || ctrl.cancelled) return;
    try {
      const remainingItems = Array.from(ctrl.remainingMap.values());
      if (remainingItems.length === 0) {
        localStorage.removeItem(STORAGE_KEY_PENDING_JOB);
        return;
      }
      const payload = {
        mode: ctrl.mode,
        totalCount: ctrl.total,
        completedCount: ctrl.done,
        remainingItems: remainingItems.slice(0, 3000),
        startedAt: ctrl.startedAt,
        updatedAt: Date.now()
      };
      localStorage.setItem(STORAGE_KEY_PENDING_JOB, JSON.stringify(payload));
    } catch (_) {}
  }

  getInterruptedJob() {
    if (this._activeTransfer) return null;
    try {
      const raw = localStorage.getItem(STORAGE_KEY_PENDING_JOB);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.remainingItems) || parsed.remainingItems.length === 0) {
        localStorage.removeItem(STORAGE_KEY_PENDING_JOB);
        return null;
      }
      return parsed;
    } catch (_) {
      return null;
    }
  }

  clearPendingJob() {
    try { localStorage.removeItem(STORAGE_KEY_PENDING_JOB); } catch (_) {}
    this.notifyListeners('pending_job_changed', null);
  }

  loadLastCompletedTransfer() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_LAST_TRANSFER);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && parsed.mode ? parsed : null;
    } catch (_) {
      return null;
    }
  }

  getLastCompletedTransfer() {
    return this.lastCompletedTransfer || null;
  }

  clearLastCompletedTransfer() {
    this.lastCompletedTransfer = null;
    try { localStorage.removeItem(STORAGE_KEY_LAST_TRANSFER); } catch (_) {}
    this.notifyListeners('last_transfer_updated', null);
  }

  recordCompletedTransfer(summary = {}) {
    const mode = summary.mode === 'move' || summary.mode === 'restore' ? summary.mode : 'copy';
    const total = Math.max(0, Number(summary.total) || 0);
    const succeeded = Math.max(0, Number(summary.succeeded) || 0);
    const failed = Math.max(0, Number(summary.failed) || 0);
    const record = {
      id: `done_${Date.now()}`,
      mode,
      total: Math.max(total, succeeded),
      succeeded,
      failed,
      uploadedMB: Number(Number(summary.uploadedMB || 0).toFixed(1)),
      freedMB: Number(Number(summary.freedMB || 0).toFixed(1)),
      deletedCount: Math.max(0, Number(summary.deletedCount) || 0),
      durationSec: Math.max(1, Math.round(Number(summary.durationSec) || 1)),
      completedAt: Date.now()
    };
    this.lastCompletedTransfer = record;
    try {
      localStorage.setItem(STORAGE_KEY_LAST_TRANSFER, JSON.stringify(record));
    } catch (_) {}
    try {
      if (typeof window !== 'undefined' && window.AuraSyncAndroid?.vibrate) {
        window.AuraSyncAndroid.vibrate(140);
      } else if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate([80, 60, 140]);
      }
    } catch (_) {}
    this.notifyListeners('transfer_completed', record);
    this.notifyListeners('last_transfer_updated', record);
    return record;
  }

  formatSpeed(bps) {
    const val = Number(bps || 0);
    if (!Number.isFinite(val) || val <= 0) return '';
    if (val >= 1048576) return `${(val / 1048576).toFixed(1)} MB/s`;
    if (val >= 1024) return `${Math.round(val / 1024)} KB/s`;
    return `${Math.round(val)} B/s`;
  }

  _getTransferSpeedBps(ctrl) {
    if (!ctrl || ctrl.paused || ctrl.cancelled || !Array.isArray(ctrl.speedSamples) || ctrl.speedSamples.length === 0) {
      return 0;
    }
    const now = Date.now();
    const cutoff = now - 2500;
    ctrl.speedSamples = ctrl.speedSamples.filter((s) => s.t >= cutoff);
    if (ctrl.speedSamples.length === 0) return 0;
    let totalBytes = 0;
    for (const s of ctrl.speedSamples) totalBytes += s.b;
    const elapsedSec = Math.max(0.5, (now - Math.min(ctrl.speedSamples[0].t, now - 500)) / 1000);
    return Math.round(totalBytes / elapsedSec);
  }

  _recordTransferBytes(ctrl, deltaBytes) {
    if (!ctrl || ctrl.cancelled || this._activeTransfer !== ctrl) return;
    const delta = Number(deltaBytes || 0);
    if (!Number.isFinite(delta) || delta <= 0) return;
    const now = Date.now();
    ctrl.speedSamples.push({ t: now, b: delta });
    if (ctrl.speedSamples.length > 200) {
      const cutoff = now - 2500;
      ctrl.speedSamples = ctrl.speedSamples.filter((s) => s.t >= cutoff);
    }
    if (now - (this._lastSpeedEmitAt || 0) >= 350) {
      this._lastSpeedEmitAt = now;
      this.notifyListeners('transfer_progress', this.getTransferState());
      this._syncNativeBackgroundNotification(ctrl, false);
    }
  }

  _buildBgNotifPayload(ctrl) {
    const isAr = (this.settings?.language || 'ar') === 'ar';
    const counts = `(${ctrl.done}/${ctrl.total})`;
    let title = `AuraSync ${counts}`;
    if (ctrl.paused) {
      title = isAr ? `⏸ متوقف مؤقتاً ${counts}` : `⏸ Paused ${counts}`;
    } else if (ctrl.mode === 'move') {
      title = isAr ? `🚀 نقل ومسح سريع ${counts}` : `🚀 Fast Move & Free ${counts}`;
    } else if (ctrl.mode === 'restore') {
      title = isAr ? `⬇️ استعادة للموبايل ${counts}` : `⬇️ Restoring Files ${counts}`;
    } else {
      title = isAr ? `☁️ نسخ سحابي شامل ${counts}` : `☁️ Cloud Backup ${counts}`;
    }
    const speed = ctrl.paused ? '' : this.formatSpeed(this._getTransferSpeedBps(ctrl));
    const subtitle = [`${ctrl.percent}%`, speed, ctrl.currentName || ''].filter(Boolean).join(' • ');
    return { title, subtitle, percent: Math.max(0, Math.min(100, Number(ctrl.percent || 0))), paused: Boolean(ctrl.paused) };
  }

  _syncNativeBackgroundNotification(ctrl, isStart = false) {
    if (!ctrl || typeof window === 'undefined') return;
    const bridge = window.AuraSyncAndroid;
    if (!bridge) return;
    const now = Date.now();
    if (!isStart && now - (this._lastBgNotifAt || 0) < 450) return;
    this._lastBgNotifAt = now;
    try {
      const { title, subtitle, percent, paused } = this._buildBgNotifPayload(ctrl);
      if (isStart && bridge.startBackgroundTransfer) {
        bridge.startBackgroundTransfer(title, subtitle, percent, paused);
      } else if (bridge.updateBackgroundTransfer) {
        bridge.updateBackgroundTransfer(title, subtitle, percent, paused);
      }
    } catch (_) {}
  }

  getTransferState() {
    const c = this._activeTransfer;
    if (!c) {
      return { active: false, mode: null, paused: false, cancelled: false, done: 0, total: 0, percent: 0, currentName: '', freedMB: 0, speedBps: 0, speedText: '' };
    }
    const speedBps = this._getTransferSpeedBps(c);
    return {
      active: true,
      mode: c.mode,
      paused: Boolean(c.paused),
      cancelled: Boolean(c.cancelled),
      done: c.done,
      total: c.total,
      percent: c.percent,
      currentName: c.currentName || '',
      freedMB: Number((c.freedBytes / 1048576).toFixed(1)),
      speedBps,
      speedText: this.formatSpeed(speedBps)
    };
  }

  _startTransferControl(mode, rawItems) {
    const list = Array.from(rawItems || []);
    const remainingMap = new Map();
    const keyedItems = list.map((item, idx) => {
      const ser = this._serializeJobItem(item, idx);
      if (ser) remainingMap.set(ser.key, ser);
      return { item, key: ser?.key || `k_${idx}`, ser };
    });

    const ctrl = {
      id: `job_${Date.now()}`,
      mode,
      paused: false,
      cancelled: false,
      abortController: typeof AbortController === 'function' ? new AbortController() : null,
      resumeWaiters: [],
      done: 0,
      total: list.length,
      percent: list.length > 0 ? 1 : 100,
      currentName: list[0]?.name || '',
      freedBytes: 0,
      speedSamples: [],
      startedAt: Date.now(),
      remainingMap
    };
    this._activeTransfer = ctrl;
    this._lastCheckpointAt = 0;
    this._lastSpeedEmitAt = 0;
    this._lastBgNotifAt = 0;
    this._savePendingJobFromControl(ctrl);
    this.notifyListeners('transfer_progress', this.getTransferState());
    this._syncNativeBackgroundNotification(ctrl, true);
    return { ctrl, keyedItems };
  }

  _emitTransferProgress(ctrl, force = false) {
    if (!ctrl || this._activeTransfer !== ctrl) return;
    const now = Date.now();
    if (force || now - this._lastCheckpointAt >= 900) {
      this._lastCheckpointAt = now;
      this._savePendingJobFromControl(ctrl);
    }
    this.notifyListeners('transfer_progress', this.getTransferState());
    if (force) this._lastBgNotifAt = 0;
    this._syncNativeBackgroundNotification(ctrl, false);
  }

  _finishTransferControl(ctrl) {
    if (!ctrl) return;
    if (!ctrl.cancelled && ctrl.remainingMap.size === 0) {
      this.clearPendingJob();
    } else if (ctrl.cancelled) {
      this.clearPendingJob();
    } else {
      this._savePendingJobFromControl(ctrl);
    }
    if (this._activeTransfer === ctrl) {
      this._activeTransfer = null;
      this.notifyListeners('transfer_progress', this.getTransferState());
      try {
        if (typeof window !== 'undefined' && window.AuraSyncAndroid?.stopBackgroundTransfer) {
          window.AuraSyncAndroid.stopBackgroundTransfer();
        }
      } catch (_) {}
    }
  }

  pauseActiveTransfer() {
    const c = this._activeTransfer;
    if (!c || c.cancelled) return false;
    c.paused = true;
    this._emitTransferProgress(c, true);
    return true;
  }

  resumeActiveTransfer() {
    const c = this._activeTransfer;
    if (!c || c.cancelled) return false;
    c.paused = false;
    const waiters = c.resumeWaiters.splice(0, c.resumeWaiters.length);
    for (const resolve of waiters) {
      try { resolve(); } catch (_) {}
    }
    this._emitTransferProgress(c, true);
    return true;
  }

  cancelActiveTransfer() {
    const c = this._activeTransfer;
    if (!c) {
      this.clearPendingJob();
      return false;
    }
    c.cancelled = true;
    c.paused = false;
    const waiters = c.resumeWaiters.splice(0, c.resumeWaiters.length);
    for (const resolve of waiters) {
      try { resolve(); } catch (_) {}
    }
    try { c.abortController?.abort(); } catch (_) {}
    this.clearPendingJob();
    this._activeTransfer = null;
    this.notifyListeners('transfer_progress', this.getTransferState());
    try {
      if (typeof window !== 'undefined' && window.AuraSyncAndroid?.stopBackgroundTransfer) {
        window.AuraSyncAndroid.stopBackgroundTransfer();
      }
    } catch (_) {}
    return true;
  }

  _resolveTransferProfile(mode = 'upload') {
    const conn = typeof navigator !== 'undefined'
      ? (navigator.connection || navigator.mozConnection || navigator.webkitConnection)
      : null;
    const eff = String(conn?.effectiveType || '').toLowerCase();
    const saveData = Boolean(conn?.saveData);
    const downlink = Number(conn?.downlink || 0);
    const isSlow = saveData || eff === 'slow-2g' || eff === '2g' || eff === '3g' || (downlink > 0 && downlink < 3);

    if (this.settings?.liteMode || isSlow) {
      return {
        initialConcurrency: mode === 'restore' ? 5 : 6,
        maxConcurrency: 8,
        googleChunk: GOOGLE_CHUNK_SIZE,
        onedriveChunk: ONEDRIVE_CHUNK_SIZE,
        dropboxChunk: DROPBOX_CHUNK_SIZE
      };
    }
    return {
      initialConcurrency: mode === 'restore' ? 10 : 12,
      maxConcurrency: mode === 'restore' ? 14 : 16,
      googleChunk: 16 * 1024 * 1024,
      onedriveChunk: 320 * 1024 * 30,
      dropboxChunk: 16 * 1024 * 1024
    };
  }

  async _waitIfPaused(ctrl) {
    if (!ctrl) return;
    if (ctrl.cancelled) {
      const e = new Error('TRANSFER_CANCELLED');
      e.isCancelled = true;
      throw e;
    }
    while (ctrl.paused && !ctrl.cancelled) {
      await new Promise((resolve) => ctrl.resumeWaiters.push(resolve));
    }
    if (ctrl.cancelled) {
      const e = new Error('TRANSFER_CANCELLED');
      e.isCancelled = true;
      throw e;
    }
  }

  async _runWithTransientRetry(fn, ctrl) {
    let lastErr;
    for (let attempt = 0; attempt < 3; attempt++) {
      await this._waitIfPaused(ctrl);
      try {
        const res = await fn();
        if (typeof ctrl?._onWorkerSuccess === 'function') ctrl._onWorkerSuccess();
        return res;
      } catch (err) {
        lastErr = err;
        if (ctrl?.cancelled || err?.name === 'AbortError' || err?.isCancelled) {
          throw err;
        }
        const msg = String(err?.message || '');
        const isRateLimit = /\b429\b|rate.?limit|userRateLimitExceeded/i.test(msg);
        const isTransient = isRateLimit || /\b(500|502|503|504)\b|network|fetch|timed out|reset/i.test(msg);
        if (isRateLimit && typeof ctrl?._onRateLimit === 'function') {
          ctrl._onRateLimit();
        }
        if (!isTransient || attempt === 2) throw err;
        const baseWait = isRateLimit ? (900 * (attempt + 1) + Math.floor(Math.random() * 400)) : (400 * (attempt + 1));
        await new Promise((r) => setTimeout(r, baseWait));
      }
    }
    throw lastErr;
  }

  async _runParallelQueue(keyedItems, concurrencyOrProfile, workerFn, ctrl) {
    const isProfile = concurrencyOrProfile && typeof concurrencyOrProfile === 'object';
    const initRaw = isProfile ? concurrencyOrProfile.initialConcurrency : concurrencyOrProfile;
    const maxRaw = isProfile ? concurrencyOrProfile.maxConcurrency : concurrencyOrProfile;
    const maxLimit = Math.max(1, Math.min(16, Number(maxRaw) || 16));
    let adaptiveCap = Math.max(1, Math.min(maxLimit, Number(initRaw) || 12));
    let inFlight = 0;
    let streak = 0;
    const capWaiters = [];
    const wakeAll = () => {
      while (capWaiters.length > 0 && inFlight < adaptiveCap) {
        const w = capWaiters.shift();
        try { w(); } catch (_) {}
      }
    };
    if (ctrl) {
      ctrl._onWorkerSuccess = () => {
        streak += 1;
        if (streak >= 8 && adaptiveCap < maxLimit) {
          streak = 0;
          adaptiveCap += 1;
          wakeAll();
        }
      };
      ctrl._onRateLimit = () => {
        streak = 0;
        adaptiveCap = Math.max(4, Math.floor(adaptiveCap * 0.65));
      };
    }

    let nextIdx = 0;
    const workerCount = Math.min(maxLimit, keyedItems.length);
    const workers = Array.from({ length: workerCount }, async () => {
      while (nextIdx < keyedItems.length) {
        while (inFlight >= adaptiveCap && !ctrl?.cancelled && nextIdx < keyedItems.length) {
          await new Promise((resolve) => capWaiters.push(resolve));
        }
        await this._waitIfPaused(ctrl);
        const currentIdx = nextIdx++;
        if (currentIdx >= keyedItems.length) break;
        const entry = keyedItems[currentIdx];
        inFlight += 1;
        try {
          await workerFn(entry, currentIdx);
        } finally {
          inFlight -= 1;
          wakeAll();
        }
      }
    });
    await Promise.all(workers);
    if (ctrl) {
      delete ctrl._onWorkerSuccess;
      delete ctrl._onRateLimit;
    }
  }

  async uploadFilesReal(rawFiles, onProgress = null, options = {}) {
    const fileArray = Array.from(rawFiles || []);
    if (fileArray.length === 0) return [];

    if (!this.isOnline) {
      throw new Error('Offline — uploads will retry when connection returns');
    }

    if (options.enforcePreconditions) {
      const check = await this.checkBackupPreconditions();
      if (!check.allowed) {
        throw new Error(check.reasons.join(', ') || 'Backup preconditions not met');
      }
    }

    const activeAccount = this.accounts.find((a) => a.id === this.settings.selectedCloud) || this.accounts[0];
    if (!activeAccount) {
      throw new Error('No connected cloud account');
    }
    const providerId = activeAccount.id || 'google';
    const token = await this.ensureValidToken(providerId);
    if (!token) {
      throw new Error('Authentication expired — please sign in again');
    }
    const folderId = await this.ensureCloudFolder(providerId);
    if (!folderId) {
      throw new Error(`Could not resolve ${MOBILE_FOLDER_NAME} folder`);
    }

    const ownsCtrl = !options._ctrl;
    const started = ownsCtrl
      ? this._startTransferControl(options.mode || 'copy', fileArray)
      : { ctrl: options._ctrl, keyedItems: fileArray.map((item, idx) => ({ item, key: options._keys?.[idx] || `k_${idx}` })) };
    const { ctrl, keyedItems } = started;

    const speedProfile = options.concurrency
      ? { initialConcurrency: Number(options.concurrency), maxConcurrency: Number(options.concurrency) }
      : this._resolveTransferProfile('upload');
    const uploadedResults = [];
    const failedResults = [];
    let pendingSaves = 0;
    let lastLocalFlush = Date.now();
    const existingByIdentity = new Map();
    if (!options.allowDuplicates) {
      for (const rec of (this.uploadedFiles || [])) {
        if (rec?.cloudFileId && (!rec.provider || rec.provider === providerId) && Number(rec.sizeMB || 0) > 0) {
          const ik = this._fileIdentityKey(rec);
          if (!existingByIdentity.has(ik)) existingByIdentity.set(ik, rec);
        }
      }
    }

    const flushUploadedBatch = (force = false) => {
      const now = Date.now();
      if (uploadedResults.length === 0) return;
      if (force || pendingSaves >= 6 || now - lastLocalFlush >= 1000) {
        pendingSaves = 0;
        lastLocalFlush = now;
        const existingIds = new Set(this.uploadedFiles.map((x) => x.id));
        const fresh = uploadedResults.filter((x) => !existingIds.has(x.id));
        if (fresh.length > 0) {
          this.saveUploadedFiles([...fresh, ...this.uploadedFiles]);
        }
      }
    };

    try {
      await this._runParallelQueue(keyedItems, speedProfile, async ({ item: f, key }, i) => {
        if (ctrl.cancelled) return;
        ctrl.currentName = f?.name || '';
        const emitProg = (pctOverride = null) => {
          const pct = pctOverride != null ? pctOverride : Math.round((ctrl.done / Math.max(1, ctrl.total)) * 100);
          ctrl.percent = Math.min(99, Math.max(ctrl.percent || 1, pct));
          if (onProgress) {
            onProgress({ done: ctrl.done, total: ctrl.total, percent: ctrl.percent, currentName: f?.name || '' });
          }
          this._emitTransferProgress(ctrl, false);
        };
        emitProg();

        try {
          const signal = ctrl.abortController?.signal || null;
          let prevChunkSent = 0;
          let streamedBytes = 0;
          let item = await this._runWithTransientRetry(async () => {
            const candidateSizeMB = f instanceof File || f instanceof Blob
              ? Number((f.size / 1048576).toFixed(1))
              : Number(f?.sizeMB || (f?.sizeBytes ? (f.sizeBytes / 1048576).toFixed(1) : 0));
            if (!options.allowDuplicates && f?.name && candidateSizeMB > 0) {
              const ik = this._fileIdentityKey({
                name: f.name,
                relativeDir: this._extractRelativeDir(f),
                sizeMB: candidateSizeMB
              });
              const existingCloud = existingByIdentity.get(ik);
              if (existingCloud?.cloudFileId) {
                return { ...existingCloud, status: 'synced' };
              }
            }
            if (f instanceof File || f instanceof Blob) {
              return this._uploadSingleBrowserFile(providerId, token, folderId, f, (sent, total) => {
                if (sent > prevChunkSent) {
                  const delta = sent - prevChunkSent;
                  prevChunkSent = sent;
                  streamedBytes += delta;
                  this._recordTransferBytes(ctrl, delta);
                }
                if (total > 0 && ctrl.total === 1) {
                  emitProg(Math.min(99, Math.round((sent / total) * 100)));
                }
              }, signal, (delta) => {
                streamedBytes += delta;
                this._recordTransferBytes(ctrl, delta);
              });
            }
            if (f && f.text && typeof f.text === 'string') {
              const noteName = f.name || `shared_note_${Date.now()}.txt`;
              const noteFile = typeof File === 'function'
                ? new File([f.text], noteName, { type: 'text/plain;charset=utf-8' })
                : Object.assign(new Blob([f.text], { type: 'text/plain;charset=utf-8' }), { name: noteName });
              return this._uploadSingleBrowserFile(providerId, token, folderId, noteFile, null, signal, (delta) => {
                streamedBytes += delta;
                this._recordTransferBytes(ctrl, delta);
              });
            }
            if (f && f.uri && typeof window !== 'undefined' && window.AuraSyncAndroid?.uploadContentUri) {
              return this._uploadNativeContentUri(providerId, token, folderId, f, i, signal);
            }
            throw new Error(`File "${f?.name || 'item'}" requires re-selection from device`);
          }, ctrl);

          if (item) {
            if (streamedBytes === 0 && !this.isNative) {
              const approxBytes = f instanceof File || f instanceof Blob ? f.size : Math.round((Number(item.sizeMB) || 0.1) * 1048576);
              if (approxBytes > 0) this._recordTransferBytes(ctrl, approxBytes);
            }
            uploadedResults.push(item);
            ctrl.done += 1;
            if (ownsCtrl) ctrl.remainingMap.delete(key);
            pendingSaves += 1;
            if (f.id) this._removeUploadFailureById(f.id);
            if (typeof options.onItemUploaded === 'function') {
              await options.onItemUploaded(item, f, key);
            }
            flushUploadedBatch(false);
            emitProg(Math.round((ctrl.done / Math.max(1, ctrl.total)) * 100));
          }
        } catch (err) {
          if (ctrl.cancelled || err?.isCancelled || err?.name === 'AbortError') return;
          const failId = f?.id || `fail_${Date.now()}_${i}`;
          if (f instanceof File || f instanceof Blob) {
            this.pickedFileMap.set(failId, f);
          }
          const failRec = {
            id: failId,
            name: f?.name || `File_${i + 1}`,
            sizeMB: f instanceof File || f instanceof Blob ? Number((f.size / 1048576).toFixed(1)) : (f?.sizeMB ?? 0),
            type: f?.type ? this.classifyFileType(f.name, f.type) : 'doc',
            uri: f?.uri || null,
            text: f?.text || null,
            provider: providerId,
            error: err?.message || 'Upload failed',
            failedAt: Date.now(),
            canRetry: Boolean(f instanceof File || f instanceof Blob || f?.uri || f?.text)
          };
          failedResults.push(failRec);
          this._recordUploadFailure(failRec);
        }
      }, ctrl);
    } finally {
      flushUploadedBatch(true);
      if (ownsCtrl) this._finishTransferControl(ctrl);
    }

    if (ctrl.cancelled) {
      const e = new Error('TRANSFER_CANCELLED');
      e.isCancelled = true;
      throw e;
    }

    if (onProgress) {
      onProgress({
        done: uploadedResults.length,
        total: fileArray.length,
        percent: 100,
        currentName: ''
      });
    }

    if (uploadedResults.length > 0 && this.isNotificationsEnabled()) {
      const isAr = (this.settings?.language || 'ar') === 'ar';
      const opLabel = (options.mode || 'copy') === 'move'
        ? (isAr ? 'اكتمل النقل والمسح بالكامل' : 'Full Move & Free Space Complete')
        : (isAr ? 'اكتمل النسخ السحابي بالكامل' : 'Full Cloud Backup Complete');
      this.notifyTransferComplete(
        'AuraSync ✅',
        isAr
          ? `${opLabel}: ${uploadedResults.length}/${fileArray.length} ملف في ${MOBILE_FOLDER_NAME}`
          : `${opLabel}: ${uploadedResults.length}/${fileArray.length} file(s) synced`
      ).catch(() => {});
    }

    if (options._ownsSummary !== false && uploadedResults.length > 0) {
      const uploadedMB = Number(
        uploadedResults.reduce((acc, item) => acc + (Number(item?.sizeMB) || 0), 0).toFixed(1)
      );
      const durationSec = Math.max(1, Math.round((Date.now() - (ctrl.startedAt || Date.now())) / 1000));
      this.recordCompletedTransfer({
        mode: options.mode || 'copy',
        total: fileArray.length,
        succeeded: uploadedResults.length,
        failed: failedResults.length,
        uploadedMB,
        freedMB: 0,
        deletedCount: 0,
        durationSec
      });
    }

    if (failedResults.length > 0) {
      const firstErr = failedResults[0].error || 'Upload error';
      throw new Error(
        uploadedResults.length > 0
          ? `${uploadedResults.length} uploaded, ${failedResults.length} failed (${firstErr})`
          : firstErr
      );
    }

    return uploadedResults;
  }

  addUploadedFiles(rawFiles) {
    const list = Array.isArray(rawFiles) ? rawFiles : [rawFiles];
    const newItems = list.map((f, i) => {
      const name = f instanceof File || f instanceof Blob ? f.name : (f.name || `File_${i + 1}`);
      return {
        id:          f.id || `mobile_file_${Date.now()}_${i}`,
        cloudFileId: f.cloudFileId || null,
        provider:    f.provider || null,
        name,
        type:        this.classifyFileType(name, f.type || ''),
        sizeMB:      f instanceof File || f instanceof Blob ? Math.max(0.1, Number((f.size / (1024 * 1024)).toFixed(1))) : (f.sizeMB || 1.0),
        uploadedAt:  Date.now(),
        cloudFolder: MOBILE_FOLDER_NAME,
        preview:     f.preview || null,
        status:      f.cloudFileId ? 'synced' : 'local_only'
      };
    });

    const updated = [...newItems, ...this.uploadedFiles];
    this.saveUploadedFiles(updated);
    return updated;
  }

  async deleteUploadedFile(fileId, options = {}) {
    const { localOnly = false, respectZeroDelete = false } = options || {};
    const target = this.uploadedFiles.find((f) => f.id === fileId);
    if (!target) return this.uploadedFiles;

    if (localOnly) {
      const updated = this.uploadedFiles.filter((f) => f.id !== fileId);
      this.saveUploadedFiles(updated);
      return updated;
    }

    if (
      respectZeroDelete &&
      (
        this.settings?.deleteFromPhoneKeepsCloud ||
        this.settings?.syncMode === 'zero_delete' ||
        this.settings?.syncMode === 'safe'
      )
    ) {
      return this.uploadedFiles;
    }

    if (target.cloudFileId && target.provider) {
      const token = await this.ensureValidToken(target.provider);
      if (!token) {
        throw new Error(`Authentication required to delete "${target.name}" from ${target.provider}`);
      }
      let res = null;
      if (target.provider === 'google') {
        res = await fetch(`https://www.googleapis.com/drive/v3/files/${target.cloudFileId}`, {
          method: 'PATCH',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ trashed: true })
        });
      } else if (target.provider === 'onedrive') {
        res = await fetch(`https://graph.microsoft.com/v1.0/me/drive/items/${target.cloudFileId}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` }
        });
      } else if (target.provider === 'dropbox') {
        res = await fetch('https://api.dropboxapi.com/2/files/delete_v2', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ path: target.cloudFileId })
        });
      }
      if (res && !res.ok && res.status !== 404) {
        const txt = await res.text().catch(() => '');
        throw new Error(`Cloud delete failed (${res.status}): ${txt.slice(0, 120)}`);
      }
    }

    const updated = this.uploadedFiles.filter((f) => f.id !== fileId);
    this.saveUploadedFiles(updated);
    return updated;
  }

  async _downloadNative(fileName, url, method, headersObj, relativeDir = '', originalMtimeMs = 0) {
    const transferId = `dl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    if (window.AuraSyncAndroid?.downloadCloudFileExact || window.AuraSyncAndroid?.downloadCloudFileToDir || window.AuraSyncAndroid?.downloadCloudFileReal) {
      return await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          if (this.nativeDownloadWaiters.delete(transferId)) {
            reject(new Error(`Native download timed out for ${fileName}`));
          }
        }, NATIVE_WAIT_TIMEOUT);
        this.nativeDownloadWaiters.set(transferId, { resolve, reject, timer });
        try {
          if (window.AuraSyncAndroid.downloadCloudFileExact) {
            window.AuraSyncAndroid.downloadCloudFileExact(
              transferId,
              fileName,
              url,
              method || 'GET',
              JSON.stringify(headersObj || {}),
              this._sanitizeRelDir(relativeDir || ''),
              Math.max(0, Math.round(Number(originalMtimeMs || 0)))
            );
          } else if (window.AuraSyncAndroid.downloadCloudFileToDir) {
            window.AuraSyncAndroid.downloadCloudFileToDir(
              transferId,
              fileName,
              url,
              method || 'GET',
              JSON.stringify(headersObj || {}),
              this._sanitizeRelDir(relativeDir || '')
            );
          } else {
            window.AuraSyncAndroid.downloadCloudFileReal(
              transferId,
              fileName,
              url,
              method || 'GET',
              JSON.stringify(headersObj || {})
            );
          }
        } catch (err) {
          clearTimeout(timer);
          this.nativeDownloadWaiters.delete(transferId);
          reject(err);
        }
      });
    }
    if (window.AuraSyncAndroid?.downloadCloudFileWithAuth) {
      const auth = headersObj?.Authorization || '';
      const bearer = auth.startsWith('Bearer ') ? auth.slice(7) : '';
      window.AuraSyncAndroid.downloadCloudFileWithAuth(fileName, url, bearer);
      return true;
    }
    return false;
  }

  async downloadCloudFile(file) {
    if (!file) throw new Error('File missing');
    const prov = file.provider || 'google';
    const token = await this.ensureValidToken(prov);
    if (!token) throw new Error('Authentication expired — please sign in again');
    const targetRelDir = this._sanitizeRelDir(file.relativeDir || '');
    const targetMtimeMs = this._extractMtimeMs(file);

    if (prov === 'dropbox' && file.cloudFileId) {
      const dropboxHeaders = {
        Authorization: `Bearer ${token}`,
        'Dropbox-API-Arg': encodeDropboxArg({ path: file.cloudFileId })
      };
      if (typeof window !== 'undefined' && (window.AuraSyncAndroid?.downloadCloudFileExact || window.AuraSyncAndroid?.downloadCloudFileToDir || window.AuraSyncAndroid?.downloadCloudFileReal)) {
        await this._downloadNative(file.name, 'https://content.dropboxapi.com/2/files/download', 'POST', dropboxHeaders, targetRelDir, targetMtimeMs);
        return true;
      }
      const res = await fetch('https://content.dropboxapi.com/2/files/download', {
        method: 'POST',
        headers: dropboxHeaders
      });
      if (!res.ok) throw new Error(`Dropbox download failed (${res.status})`);
      const blob = await res.blob();
      this._triggerBrowserBlobDownload(blob, file.name);
      return true;
    }

    if (file.downloadUrl) {
      const sendAuth = !(prov === 'onedrive' && !String(file.downloadUrl).startsWith('https://graph.microsoft.com/'));
      const headers = sendAuth ? { Authorization: `Bearer ${token}` } : {};
      if (typeof window !== 'undefined' && (window.AuraSyncAndroid?.downloadCloudFileExact || window.AuraSyncAndroid?.downloadCloudFileToDir || window.AuraSyncAndroid?.downloadCloudFileReal || window.AuraSyncAndroid?.downloadCloudFileWithAuth)) {
        await this._downloadNative(file.name, file.downloadUrl, 'GET', headers, targetRelDir, targetMtimeMs);
        return true;
      }
      const res = await fetch(file.downloadUrl, { headers });
      if (!res.ok) throw new Error(`Download failed (${res.status})`);
      const blob = await res.blob();
      this._triggerBrowserBlobDownload(blob, file.name);
      return true;
    }

    throw new Error('Download URL unavailable for this file');
  }

  _triggerBrowserBlobDownload(blob, fileName) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  async downloadAllCloudFiles(onProgress = null, subsetFiles = null) {
    const rawList = Array.isArray(subsetFiles) && subsetFiles.length > 0 ? subsetFiles : (this.uploadedFiles || []);
    const files = this._dedupeFileRecords(rawList);
    if (files.length === 0) return 0;

    const { ctrl, keyedItems } = this._startTransferControl('restore', files);
    let succeeded = 0;
    let restoredBytes = 0;
    let lastErr = null;
    const restoreProfile = this._resolveTransferProfile('restore');
    try {
      await this._runParallelQueue(keyedItems, restoreProfile, async ({ item: file, key }) => {
        if (ctrl.cancelled) return;
        ctrl.currentName = file?.name || '';
        ctrl.percent = Math.min(99, Math.max(1, Math.round((ctrl.done / Math.max(1, ctrl.total)) * 100)));
        if (onProgress) onProgress(ctrl.percent);
        this._emitTransferProgress(ctrl, false);
        try {
          await this._runWithTransientRetry(() => this.downloadCloudFile(file), ctrl);
          const estBytes = Math.round((Number(file?.sizeMB) || 0) * 1048576);
          restoredBytes += estBytes;
          if (!ctrl._hadNativeDlProgress) {
            this._recordTransferBytes(ctrl, Math.max(Math.round(0.25 * 1048576), estBytes));
          }
          succeeded++;
          ctrl.done++;
          ctrl.remainingMap.delete(key);
          ctrl.percent = Math.min(99, Math.round((ctrl.done / Math.max(1, ctrl.total)) * 100));
          if (onProgress) onProgress(ctrl.percent);
          this._emitTransferProgress(ctrl, false);
        } catch (err) {
          if (err?.isCancelled || err?.name === 'AbortError') return;
          lastErr = err;
        }
      }, ctrl);
    } finally {
      this._finishTransferControl(ctrl);
    }

    if (ctrl.cancelled) {
      const e = new Error('TRANSFER_CANCELLED');
      e.isCancelled = true;
      throw e;
    }

    if (onProgress) onProgress(100);
    if (succeeded > 0) {
      const restoredMB = Number((restoredBytes / 1048576).toFixed(1));
      const durationSec = Math.max(1, Math.round((Date.now() - (ctrl.startedAt || Date.now())) / 1000));
      this.recordCompletedTransfer({
        mode: 'restore',
        total: files.length,
        succeeded,
        failed: Math.max(0, files.length - succeeded),
        uploadedMB: restoredMB,
        freedMB: 0,
        deletedCount: 0,
        durationSec
      });
      if (this.isNotificationsEnabled()) {
        const isAr = (this.settings?.language || 'ar') === 'ar';
        this.notifyTransferComplete(
          'AuraSync ✅',
          isAr
            ? `اكتملت الاستعادة الكاملة: ${succeeded}/${files.length} ملف إلى مساراتهم الأصلية`
            : `Full Restore Complete: ${succeeded}/${files.length} file(s) restored`
        ).catch(() => {});
      }
    }
    if (succeeded === 0 && lastErr) {
      throw lastErr;
    }
    return succeeded;
  }

  async clearMobileCloudFiles(options = {}) {
    const { localOnly = false, respectZeroDelete = false } = options || {};
    if (localOnly) {
      this.saveUploadedFiles([]);
      return [];
    }

    const existing = [...(this.uploadedFiles || [])];
    const failures = [];
    for (const file of existing) {
      try {
        await this.deleteUploadedFile(file.id, { localOnly: false, respectZeroDelete });
      } catch (err) {
        failures.push({ name: file.name, error: err?.message || 'Delete failed' });
      }
    }
    if (failures.length > 0) {
      throw new Error(`Failed to delete ${failures.length} cloud file(s): ${failures[0].error}`);
    }
    this.saveUploadedFiles([]);
    return [];
  }

  getDeviceStorageInfo() {
    try {
      if (typeof window !== 'undefined' && window.AuraSyncAndroid?.getStorageUsage) {
        const raw = JSON.parse(window.AuraSyncAndroid.getStorageUsage() || '{}');
        return { nativeSupported: true, ...raw };
      }
    } catch (_) {}
    return { nativeSupported: false };
  }

  scanDeviceMediaAndFiles() {
    try {
      if (typeof window !== 'undefined' && window.AuraSyncAndroid?.scanDeviceMediaAndFiles) {
        const raw = JSON.parse(window.AuraSyncAndroid.scanDeviceMediaAndFiles() || '{}');
        return {
          nativeSupported: true,
          permissionGranted: Boolean(raw.permissionGranted),
          hasAllFilesAccess: Boolean(raw.hasAllFilesAccess),
          categories: raw.categories || null,
          items: Array.isArray(raw.items) ? raw.items : [],
          count: Number(raw.count || 0),
          totalBytes: Number(raw.totalBytes || 0),
          totalMB: Number(raw.totalMB || 0)
        };
      }
    } catch (_) {}
    return { nativeSupported: false, permissionGranted: false, hasAllFilesAccess: false, categories: null, items: [], count: 0, totalBytes: 0, totalMB: 0 };
  }

  organizeRestoredDownloads() {
    try {
      if (typeof window !== 'undefined' && window.AuraSyncAndroid?.organizeRestoredDownloads) {
        return JSON.parse(window.AuraSyncAndroid.organizeRestoredDownloads() || '{}');
      }
    } catch (_) {}
    return { success: false, unsupported: true };
  }

  async cleanupDuplicatesEverywhere() {
    let localRes = { success: false, deletedCorrupt: 0, deletedDuplicates: 0, freedMB: 0 };
    try {
      if (typeof window !== 'undefined' && window.AuraSyncAndroid?.cleanupRestoredDuplicates) {
        localRes = JSON.parse(window.AuraSyncAndroid.cleanupRestoredDuplicates() || '{}');
      }
    } catch (_) {}

    let cloudDeletedDuplicates = 0;
    const activeAccount = this.accounts.find((a) => a.id === this.settings.selectedCloud) || this.accounts[0];
    if (activeAccount && this.isOnline) {
      const targetProv = activeAccount.id || 'google';
      try {
        await this.syncRemoteCloudFiles(targetProv);
        const dupes = Array.isArray(this._lastCloudDuplicates) ? [...this._lastCloudDuplicates] : [];
        if (dupes.length > 0) {
          const token = await this.ensureValidToken(targetProv);
          if (token) {
            await this._runParallelQueue(dupes, 6, async (dup) => {
              try {
                if (targetProv === 'google' && dup.cloudFileId) {
                  const res = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(dup.cloudFileId)}`, {
                    method: 'PATCH',
                    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
                    body: JSON.stringify({ trashed: true })
                  });
                  if (res.ok) cloudDeletedDuplicates++;
                } else if (targetProv === 'onedrive' && dup.cloudFileId) {
                  const res = await fetch(`https://graph.microsoft.com/v1.0/me/drive/items/${encodeURIComponent(dup.cloudFileId)}`, {
                    method: 'DELETE',
                    headers: { Authorization: `Bearer ${token}` }
                  });
                  if (res.ok || res.status === 204) cloudDeletedDuplicates++;
                } else if (targetProv === 'dropbox' && dup.cloudFileId) {
                  const res = await fetch('https://api.dropboxapi.com/2/files/delete_v2', {
                    method: 'POST',
                    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
                    body: JSON.stringify({ path: dup.cloudFileId })
                  });
                  if (res.ok) cloudDeletedDuplicates++;
                }
              } catch (_) {}
            });
            await this.syncRemoteCloudFiles(targetProv).catch(() => {});
          }
        }
      } catch (_) {}
    }

    return {
      ...localRes,
      cloudDeletedDuplicates,
      remainingUnique: (this.uploadedFiles || []).length
    };
  }

  groupScannedItemsByFolder(scanResult) {
    const items = Array.isArray(scanResult?.items) ? scanResult.items : [];
    const map = new Map();
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (!it) continue;
      const relDir = this._extractRelativeDir(it);
      let folderKey = 'device';
      let folderName = 'ملفات عامة';
      if (relDir) {
        const parts = relDir.split('/').filter(Boolean);
        if (parts[0].toLowerCase() === 'android' && parts[1]?.toLowerCase() === 'media' && parts.length >= 3) {
          folderKey = parts.slice(0, Math.min(5, parts.length)).join('/');
          folderName = parts.slice(2, Math.min(5, parts.length)).join('/');
        } else if (parts.length >= 2) {
          // Preserve exact gallery/album subfolders like Pictures/1, Pictures/2, DCIM/Camera
          folderKey = `${parts[0]}/${parts[1]}`;
          folderName = folderKey;
        } else {
          folderKey = parts[0];
          folderName = parts[0];
        }
      } else if (it.type) {
        folderKey = `cat_${it.type}`;
        folderName = it.type.toUpperCase();
      }

      let group = map.get(folderKey);
      if (!group) {
        group = { key: folderKey, name: folderName, count: 0, totalBytes: 0, totalMB: 0, items: [] };
        map.set(folderKey, group);
      }
      const bytes = Number(it.sizeBytes || Math.round((Number(it.sizeMB) || 0) * 1048576));
      group.count += 1;
      group.totalBytes += bytes;
      group.items.push(it);
    }

    const result = Array.from(map.values()).map((g) => ({
      ...g,
      totalMB: Math.round((g.totalBytes / 1048576) * 10) / 10
    }));
    result.sort((a, b) => b.totalBytes - a.totalBytes);
    return result;
  }

  async moveAndFreeSpace(rawItems = null, onProgress = null, options = {}) {
    let sourceList = rawItems ? Array.from(rawItems) : [];
    const hasNativeDelete = typeof window !== 'undefined' && Boolean(window.AuraSyncAndroid?.deleteLocalItem);

    if (sourceList.length === 0 && hasNativeDelete) {
      const scanned = this.scanDeviceMediaAndFiles();
      if (!scanned.permissionGranted) {
        throw new Error('PERMISSION_REQUIRED');
      }
      sourceList = scanned.items;
    }

    if (sourceList.length === 0) {
      return {
        uploadedCount: 0,
        deletedCount: 0,
        freedBytes: 0,
        freedMB: 0,
        uploadedMB: 0,
        failedCount: 0,
        needsAllFilesAccess: false,
        manualCleanupRequired: !hasNativeDelete
      };
    }

    const { ctrl, keyedItems } = this._startTransferControl('move', sourceList);
    let uploadedCount = 0;
    let deletedCount = 0;
    let freedBytes = 0;
    let uploadedBytes = 0;
    let failedCount = 0;
    let needsAllFilesAccess = false;

    try {
      await this.uploadFilesReal(sourceList, (prog) => {
        if (onProgress) {
          onProgress({
            ...prog,
            deletedCount,
            freedMB: Number((freedBytes / 1048576).toFixed(1))
          });
        }
      }, {
        ...options,
        mode: 'move',
        _ownsSummary: false,
        _ctrl: ctrl,
        _keys: keyedItems.map((k) => k.key),
        onItemUploaded: async (rec, entry, key) => {
          const entrySizeBytes = entry instanceof File || entry instanceof Blob
            ? entry.size
            : Number(entry?.sizeBytes || Math.round((Number(entry?.sizeMB) || 0) * 1048576));

          if (!rec || rec.status !== 'synced' || !rec.cloudFileId) {
            failedCount++;
            return;
          }
          uploadedCount++;
          uploadedBytes += entrySizeBytes;
          ctrl.remainingMap.delete(key);

          if (hasNativeDelete && (entry?.uri || entry?.filePath)) {
            try {
              const delRaw = window.AuraSyncAndroid.deleteLocalItem(entry.uri || '', entry.filePath || '');
              const delRes = JSON.parse(delRaw || '{}');
              if (delRes.deleted) {
                deletedCount++;
                freedBytes += entrySizeBytes;
                ctrl.freedBytes = freedBytes;
              } else if (delRes.needsAllFilesAccess) {
                needsAllFilesAccess = true;
              }
            } catch (_) {}
          }
        }
      });
    } catch (err) {
      if (err?.isCancelled || ctrl.cancelled) {
        return {
          cancelled: true,
          uploadedCount,
          deletedCount,
          freedBytes,
          freedMB: Number((freedBytes / 1048576).toFixed(1)),
          uploadedMB: Number((uploadedBytes / 1048576).toFixed(1)),
          failedCount,
          needsAllFilesAccess,
          manualCleanupRequired: !hasNativeDelete
        };
      }
      if (uploadedCount === 0) throw err;
      failedCount = Math.max(failedCount, sourceList.length - uploadedCount);
    } finally {
      this._finishTransferControl(ctrl);
    }

    if (onProgress) {
      onProgress({
        done: uploadedCount,
        total: sourceList.length,
        percent: 100,
        currentName: '',
        deletedCount,
        freedMB: Number((freedBytes / 1048576).toFixed(1))
      });
    }

    this.clearStagedShare();
    const freedMB = Number((freedBytes / 1048576).toFixed(1));
    const uploadedMB = Number((uploadedBytes / 1048576).toFixed(1));
    if (uploadedCount > 0) {
      const durationSec = Math.max(1, Math.round((Date.now() - (ctrl.startedAt || Date.now())) / 1000));
      this.recordCompletedTransfer({
        mode: 'move',
        total: sourceList.length,
        succeeded: uploadedCount,
        failed: failedCount,
        uploadedMB,
        freedMB,
        deletedCount,
        durationSec
      });
    }
    return {
      uploadedCount,
      deletedCount,
      freedBytes,
      freedMB,
      uploadedMB,
      failedCount,
      needsAllFilesAccess,
      manualCleanupRequired: !hasNativeDelete || (uploadedCount > 0 && deletedCount === 0)
    };
  }

  async resumeInterruptedJob(onProgress = null) {
    const job = this.getInterruptedJob();
    if (!job || !Array.isArray(job.remainingItems) || job.remainingItems.length === 0) {
      this.clearPendingJob();
      return { empty: true };
    }
    if (job.mode === 'restore') {
      const count = await this.downloadAllCloudFiles(onProgress, job.remainingItems);
      return { resumed: true, mode: 'restore', count };
    }
    const hasNativeOrCloudHandle = job.remainingItems.every((it) => Boolean(it.uri || it.text));
    if (!hasNativeOrCloudHandle) {
      return {
        requiresManualPick: true,
        mode: job.mode,
        remainingCount: job.remainingItems.length,
        totalCount: job.totalCount
      };
    }
    if (job.mode === 'move') {
      const res = await this.moveAndFreeSpace(job.remainingItems, onProgress);
      return { resumed: true, mode: 'move', ...res };
    }
    const uploaded = await this.uploadFilesReal(job.remainingItems, onProgress);
    return { resumed: true, mode: 'copy', uploadedCount: uploaded.length };
  }

  async freeSpaceCleanup() {
    const backedUpFiles = (this.uploadedFiles || []).filter((f) => f.status === 'synced' || Boolean(f.cloudFileId));
    const backedUpMB = Number(backedUpFiles.reduce((acc, f) => acc + (Number(f.sizeMB) || 0), 0).toFixed(1));

    const stagedCount = (this.stagedShareFiles || []).length;
    const stagedBytes = (this.stagedShareFiles || []).reduce((acc, f) => {
      const picked = this.pickedFileMap.get(f.id);
      if (picked && typeof picked.size === 'number') return acc + picked.size;
      return acc + Math.round((Number(f.sizeMB) || 0) * 1048576);
    }, 0);

    this.clearStagedShare();
    this.clearUploadFailures();

    return {
      success: true,
      freedCount: stagedCount,
      freedBytes: stagedBytes,
      freedMB: Number((stagedBytes / 1048576).toFixed(2)),
      backedUpCount: backedUpFiles.length,
      backedUpMB,
      manualGalleryCleanupRequired: true
    };
  }

  // ─── Offline Queue & Backup Preconditions ────────────────────────────────────

  loadUploadFailures() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_FAILURES);
      if (saved) return JSON.parse(saved);
    } catch (_) {}
    return [];
  }

  saveUploadFailures(list) {
    this.uploadFailures = Array.isArray(list) ? list : [];
    try {
      localStorage.setItem(STORAGE_KEY_FAILURES, JSON.stringify(this.uploadFailures));
    } catch (_) {}
    this.notifyListeners('files_updated', this.uploadedFiles);
  }

  _recordUploadFailure(rec) {
    const filtered = (this.uploadFailures || []).filter((f) => f.id !== rec.id);
    this.saveUploadFailures([rec, ...filtered].slice(0, 200));
  }

  _removeUploadFailureById(id) {
    if (!id || !this.uploadFailures || this.uploadFailures.length === 0) return;
    const next = this.uploadFailures.filter((f) => f.id !== id);
    if (next.length !== this.uploadFailures.length) {
      this.saveUploadFailures(next);
    }
  }

  clearUploadFailures() {
    this.saveUploadFailures([]);
  }

  async retryFailedUploads(onProgress = null) {
    const failures = [...(this.uploadFailures || [])];
    if (failures.length === 0) {
      return { attempted: 0, succeeded: 0, failed: 0, remainingFailures: [] };
    }
    const payload = failures.map((item) => this.pickedFileMap.get(item.id) || item).filter((item) => (
      (item instanceof File) || (item instanceof Blob) || Boolean(item.uri) || Boolean(item.text)
    ));
    if (payload.length === 0) {
      throw new Error('Failed files require re-selection from your device');
    }

    let succeeded = 0;
    try {
      const res = await this.uploadFilesReal(payload, onProgress);
      succeeded = res.length;
    } catch (err) {
      const remaining = this.uploadFailures || [];
      return {
        attempted: payload.length,
        succeeded: Math.max(0, payload.length - remaining.length),
        failed: remaining.length,
        remainingFailures: remaining,
        error: err?.message
      };
    }
    return {
      attempted: payload.length,
      succeeded,
      failed: (this.uploadFailures || []).length,
      remainingFailures: this.uploadFailures || []
    };
  }

  async checkBackupPreconditions() {
    const reasons = [];
    const warnings = [];
    const online = typeof navigator !== 'undefined' ? navigator.onLine !== false : true;
    this.isOnline = online;
    if (!online) reasons.push('offline');

    let wifiStatus = 'unknown';
    const conn = typeof navigator !== 'undefined'
      ? (navigator.connection || navigator.mozConnection || navigator.webkitConnection)
      : null;
    if (conn) {
      wifiStatus = conn.type || conn.effectiveType || 'available';
      if (this.settings.wifiOnly && conn.type === 'cellular') {
        reasons.push('wifi_required');
      }
    } else {
      wifiStatus = 'unavailable';
      if (this.settings.wifiOnly) warnings.push('network_type_unavailable');
    }

    let batteryChecked = false;
    let charging = null;
    let batteryLevel = null;
    if (typeof navigator !== 'undefined' && typeof navigator.getBattery === 'function') {
      try {
        const bat = await navigator.getBattery();
        batteryChecked = true;
        charging = Boolean(bat.charging);
        batteryLevel = typeof bat.level === 'number' ? Math.round(bat.level * 100) : null;
        if (this.settings.chargingOnly && !charging) {
          reasons.push('charging_required');
        }
      } catch (_) {
        warnings.push('battery_api_blocked');
      }
    } else {
      warnings.push('battery_api_unavailable');
    }

    return {
      allowed: reasons.length === 0,
      reasons,
      warnings,
      isOnline: online,
      wifiStatus,
      batteryChecked,
      charging,
      batteryLevel
    };
  }

  // ─── In-App APK & PWA Auto-Update ────────────────────────────────────────────

  async checkForMobileUpdates(currentVersion = '1.0.74', options = {}) {
    const shouldNotify = options.notify !== false;
    const forceNotify = Boolean(options.forceNotify);

    // Best-effort ServiceWorker check so iPhone / Web PWA immediately detects new deploys
    try {
      if (typeof navigator !== 'undefined' && navigator.serviceWorker?.getRegistration) {
        navigator.serviceWorker.getRegistration().then((reg) => reg?.update?.()).catch(() => {});
      }
    } catch (_) {}

    let info = null;
    try {
      const res = await fetch(GITHUB_RELEASES_API, {
        cache: 'no-store',
        headers: { Accept: 'application/vnd.github.v3+json' }
      });
      if (res.ok) {
        const releases = await res.json();
        if (Array.isArray(releases)) {
          const mobileRelease = releases.find((r) => {
            const tag = String(r.tag_name || '').toLowerCase();
            const assets = r.assets || [];
            return (tag.startsWith('v1.0.') || String(r.name || '').toLowerCase().includes('mobile'))
              && assets.some((a) => /\.apk$/i.test(a.name));
          });
          if (mobileRelease) {
            const latest = String(mobileRelease.tag_name || '').replace(/^v/i, '').trim();
            const apkAsset = (mobileRelease.assets || []).find((a) => /\.apk$/i.test(a.name));
            if (apkAsset) {
              if (compareSemver(latest, currentVersion) <= 0) {
                this.cachedUpdate = null;
                return { hasUpdate: false, latestVersion: latest };
              }
              info = {
                hasUpdate: true,
                latestVersion: latest,
                apkUrl: apkAsset.browser_download_url,
                sha256: typeof apkAsset.digest === 'string' && apkAsset.digest.startsWith('sha256:')
                  ? apkAsset.digest.slice('sha256:'.length).trim()
                  : '',
                releaseNotes: mobileRelease.body || ''
              };
            }
          }
        }
      }
    } catch (_) {}

    // Fallback to raw version.json if GitHub Releases API is rate-limited
    if (!info) {
      try {
        const vRes = await fetch(`${GITHUB_VERSION_JSON}?t=${Date.now()}`, { cache: 'no-store' });
        if (vRes.ok) {
          const manifest = await vRes.json();
          const latest = String(manifest?.mobileVersion || '').replace(/^v/i, '').trim();
          if (latest) {
            if (compareSemver(latest, currentVersion) <= 0) {
              this.cachedUpdate = null;
              return { hasUpdate: false, latestVersion: latest };
            }
            info = {
              hasUpdate: true,
              latestVersion: latest,
              apkUrl: manifest.apkUrl || `https://github.com/samer20032020-dev/aurasync/releases/download/v${latest}/AuraSync-v${latest}.apk`,
              sha256: '',
              releaseNotes: ''
            };
          }
        }
      } catch (_) {}
    }

    if (!info) return null;

    this.cachedUpdate = info;
    this.notifyListeners('update_available', info);
    if (shouldNotify) {
      this.notifyUpdateAvailable(info, { force: forceNotify }).catch(() => {});
    }
    return info;
  }

  async notifyUpdateAvailable(info, { force = false } = {}) {
    if (!info || !info.hasUpdate || !info.latestVersion) return false;
    try {
      if (!force && typeof localStorage !== 'undefined') {
        const prev = localStorage.getItem(STORAGE_KEY_NOTIFIED_UPD);
        if (prev === info.latestVersion) return false;
      }
      const isAr = (this.settings?.language || 'ar') === 'ar';
      const title = isAr
        ? `تحديث AuraSync متوفر v${info.latestVersion}`
        : `AuraSync Update Available v${info.latestVersion}`;
      const body = isAr
        ? 'اضغط هنا لتنزيل وتثبيت التحديث الجديد بسهولة'
        : 'Tap to download and install the latest update';

      let sent = false;
      if (this.isNotificationsEnabled()) {
        if (typeof window !== 'undefined' && window.AuraSyncAndroid?.showUpdateNotification) {
          window.AuraSyncAndroid.showUpdateNotification(title, body);
          sent = true;
        } else if (typeof window !== 'undefined' && window.AuraSyncAndroid?.showLocalNotification) {
          window.AuraSyncAndroid.showLocalNotification(title, body);
          sent = true;
        } else if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
          if (navigator.serviceWorker?.ready) {
            const reg = await navigator.serviceWorker.ready;
            if (reg?.showNotification) {
              await reg.showNotification(title, {
                body,
                icon: './pwa-icon.png',
                tag: 'aurasync-update',
                data: { openUpdate: true }
              });
              sent = true;
            }
          }
          if (!sent) {
            const notif = new Notification(title, { body, icon: './pwa-icon.png', tag: 'aurasync-update' });
            notif.onclick = () => {
              try { window.focus(); } catch (_) {}
              window.dispatchEvent(new CustomEvent('aurasync:open-update'));
            };
            sent = true;
          }
        }
      }

      if (sent && typeof localStorage !== 'undefined') {
        localStorage.setItem(STORAGE_KEY_NOTIFIED_UPD, info.latestVersion);
      }
      return sent;
    } catch (_) {
      return false;
    }
  }

  async applyPwaUpdate() {
    try {
      if (typeof caches !== 'undefined' && caches.keys) {
        const keys = await caches.keys();
        await Promise.all(keys.filter((k) => k.startsWith('aurasync-pwa-')).map((k) => caches.delete(k)));
      }
      if (typeof navigator !== 'undefined' && navigator.serviceWorker?.getRegistration) {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg?.waiting) {
          reg.waiting.postMessage({ type: 'SKIP_WAITING' });
        }
        await reg?.update?.().catch(() => {});
      }
      if (typeof window !== 'undefined') {
        const base = window.location.pathname || '/';
        window.location.replace(`${base}?mobile=1&v=${Date.now()}`);
      }
      return true;
    } catch (_) {
      if (typeof window !== 'undefined') window.location.reload();
      return true;
    }
  }

  cancelUpdateInstallation() {
    if (typeof window !== 'undefined') {
      delete window.onAuraSyncUpdateProgress;
    }
  }

  triggerUpdateInstallation(updateInfo, onProgress, onDone, onError) {
    if (!updateInfo || !updateInfo.apkUrl) {
      if (onError) onError(new Error('No APK URL'));
      return;
    }

    if (typeof window !== 'undefined' && window.AuraSyncAndroid?.installUpdateApk) {
      window.onAuraSyncUpdateProgress = (prog) => {
        if (prog && prog.percent < 0) {
          delete window.onAuraSyncUpdateProgress;
          if (onError) onError(new Error(prog.error || 'Update download failed'));
          return;
        }
        if (onProgress) onProgress(prog);
        if (prog && prog.percent >= 100) {
          delete window.onAuraSyncUpdateProgress;
          if (onDone) onDone();
        }
      };
      try {
        window.AuraSyncAndroid.installUpdateApk(updateInfo.apkUrl, updateInfo.sha256 || '');
      } catch (err) {
        delete window.onAuraSyncUpdateProgress;
        if (onError) onError(err);
      }
      return;
    }

    // Fallback for web preview: open direct GitHub APK link
    try {
      window.open(updateInfo.apkUrl, '_blank', 'noopener,noreferrer');
      if (onDone) onDone();
    } catch (err) {
      if (onError) onError(err);
    }
  }

  // ─── Staged Share Queue ──────────────────────────────────────────────────────

  loadStagedShareFiles() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_STAGED);
      if (saved) return JSON.parse(saved);
    } catch (_) {}
    return [];
  }

  saveStagedShareFiles(files) {
    this.stagedShareFiles = Array.isArray(files) ? files : [];
    try {
      localStorage.setItem(STORAGE_KEY_STAGED, JSON.stringify(this.stagedShareFiles));
    } catch (_) {}
    this.notifyListeners('share_staged', this.stagedShareFiles);
  }

  _mergeIncomingShareItems(incoming) {
    const existing = this.stagedShareFiles || [];
    const seen = new Set(existing.map((f) => f.uri || f.id));
    const uniqueNew = incoming.filter((f) => f && !seen.has(f.uri || f.id));
    if (uniqueNew.length > 0) {
      this.saveStagedShareFiles([...uniqueNew, ...existing]);
    }
  }

  stagePickedFiles(fileList) {
    const files = Array.from(fileList || []);
    if (files.length === 0) return [];
    const now = Date.now();
    const newItems = files.map((file, idx) => {
      const itemId = `local_${now}_${idx}_${Math.random().toString(36).slice(2, 6)}`;
      this.pickedFileMap.set(itemId, file);
      return {
        id: itemId,
        name: file.name || `file_${idx + 1}`,
        type: this.classifyFileType(file.name, file.type || ''),
        sizeMB: Number((Number(file.size || 0) / 1048576).toFixed(1)),
        status: 'ready',
        hasLocalPayload: true
      };
    });
    const combined = [...newItems, ...(this.stagedShareFiles || [])];
    this.saveStagedShareFiles(combined);
    return newItems;
  }

  getPickedFile(id) {
    return this.pickedFileMap.get(id) || null;
  }

  removeStagedShare(id) {
    const failedIds = new Set((this.uploadFailures || []).map((f) => f.id));
    if (!failedIds.has(id)) {
      this.pickedFileMap.delete(id);
    }
    const next = (this.stagedShareFiles || []).filter((f) => f.id !== id);
    this.saveStagedShareFiles(next);
    return next;
  }

  clearStagedShare() {
    const failedIds = new Set((this.uploadFailures || []).map((f) => f.id));
    for (const key of this.pickedFileMap.keys()) {
      if (!failedIds.has(key)) {
        this.pickedFileMap.delete(key);
      }
    }
    this.saveStagedShareFiles([]);
  }

  receiveShareIntent() {
    const collected = [];
    if (typeof window !== 'undefined') {
      if (Array.isArray(window.__aurasync_share_intent)) {
        collected.push(...window.__aurasync_share_intent);
        delete window.__aurasync_share_intent;
      }
      if (Array.isArray(window.__aurasync_pending_shares)) {
        collected.push(...window.__aurasync_pending_shares);
        delete window.__aurasync_pending_shares;
      }
      if (window.AuraSyncAndroid?.getPendingSharedFiles) {
        try {
          const raw = window.AuraSyncAndroid.getPendingSharedFiles();
          if (raw && raw !== '[]') {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) collected.push(...parsed);
          }
        } catch (_) {}
      }
    }
    if (collected.length > 0) {
      this._mergeIncomingShareItems(collected);
    }
    return this.stagedShareFiles || [];
  }

  // ─── Notifications & Permissions ─────────────────────────────────────────────

  isNotificationsEnabled() {
    if (typeof this.settings?.notificationsEnabled === 'boolean') {
      return this.settings.notificationsEnabled;
    }
    return this.settings?.updateNotifications !== false && this.settings?.permissions?.notifications !== false;
  }

  setNotificationsEnabled(enabled) {
    const next = Boolean(enabled);
    const updatedPerms = {
      ...(this.settings.permissions || {}),
      notifications: next
    };
    this.saveSettings({
      notificationsEnabled: next,
      updateNotifications: next,
      permissions: updatedPerms
    });
    if (!next && typeof window !== 'undefined' && window.AuraSyncAndroid?.cancelAppNotifications) {
      try { window.AuraSyncAndroid.cancelAppNotifications(); } catch (_) {}
    }
    try {
      if (typeof window !== 'undefined' && window.AuraSyncAndroid?.syncNotificationsPreference) {
        window.AuraSyncAndroid.syncNotificationsPreference(next, this.settings?.language || 'ar');
      }
    } catch (_) {}
    return updatedPerms;
  }

  openSystemNotificationSettings() {
    if (typeof window !== 'undefined' && window.AuraSyncAndroid?.openNotificationSettings) {
      try {
        window.AuraSyncAndroid.openNotificationSettings();
        return true;
      } catch (_) {}
    }
    return false;
  }

  async notifyTransferComplete(title = 'AuraSync', body = '') {
    try {
      if (!this.isNotificationsEnabled()) return false;
      if (typeof window !== 'undefined' && window.AuraSyncAndroid?.showLocalNotification) {
        window.AuraSyncAndroid.showLocalNotification(String(title || 'AuraSync'), String(body || ''));
        return true;
      }
      if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
        if (navigator.serviceWorker?.ready) {
          const reg = await navigator.serviceWorker.ready;
          if (reg && reg.showNotification) {
            await reg.showNotification(title, { body, icon: './pwa-icon.png' });
            return true;
          }
        }
        new Notification(title, { body, icon: './pwa-icon.png' });
        return true;
      }
    } catch (_) {}
    return false;
  }

  async getPermissionsStatus() {
    if (typeof window !== 'undefined' && window.AuraSyncAndroid?.checkPermissionsStatus) {
      try {
        const parsed = JSON.parse(window.AuraSyncAndroid.checkPermissionsStatus() || '{}');
        return {
          photos: Boolean(parsed.photos),
          videos: Boolean(parsed.videos),
          audio: Boolean(parsed.audio),
          allFiles: Boolean(parsed.allFiles),
          notifications: Boolean(parsed.notifications)
        };
      } catch (_) {}
    }
    const webNotif = typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission === 'granted'
      : Boolean(this.settings.permissions?.notifications);
    return {
      ...(this.settings.permissions || {}),
      notifications: webNotif
    };
  }

  requestAllFilesPermission() {
    if (typeof window !== 'undefined' && window.AuraSyncAndroid?.requestAllFilesPermission) {
      try { window.AuraSyncAndroid.requestAllFilesPermission(); } catch (_) {}
    }
  }

  async requestAllPermissions() {
    let updatedPerms = null;

    if (typeof window !== 'undefined' && window.AuraSyncAndroid?.requestStoragePermissions) {
      updatedPerms = await new Promise((resolve) => {
        let done = false;
        const finish = (perms) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          delete window.onAuraSyncPermissionsResult;
          resolve(perms);
        };
        const timer = setTimeout(async () => {
          finish(await this.getPermissionsStatus());
        }, 12000);

        window.onAuraSyncPermissionsResult = (res) => {
          finish({
            photos: Boolean(res?.photos),
            videos: Boolean(res?.videos),
            audio: Boolean(res?.audio),
            allFiles: Boolean(res?.allFiles),
            notifications: Boolean(res?.notifications)
          });
        };

        try {
          window.AuraSyncAndroid.requestStoragePermissions();
        } catch (_) {
          finish({ photos: false, videos: false, audio: false, allFiles: false, notifications: false });
        }
      });
    } else {
      let notifGranted = false;
      if (typeof window !== 'undefined' && 'Notification' in window) {
        if (Notification.permission === 'granted') notifGranted = true;
        else if (Notification.permission === 'default') {
          try {
            const p = await Notification.requestPermission();
            notifGranted = p === 'granted';
          } catch (_) {}
        }
      }
      updatedPerms = {
        photos:        true,
        videos:        true,
        audio:         true,
        allFiles:      false,
        notifications: notifGranted
      };
    }

    const granted = Boolean(updatedPerms.photos || updatedPerms.videos || updatedPerms.audio || updatedPerms.allFiles);
    try {
      localStorage.setItem(STORAGE_KEY_PERMS_OK, granted ? 'true' : 'false');
    } catch (_) {}
    const effectivePerms = {
      ...updatedPerms,
      notifications: this.settings?.notificationsEnabled === false ? false : Boolean(updatedPerms.notifications)
    };
    this.saveSettings({ permsGranted: granted, permissions: effectivePerms });
    return updatedPerms;
  }

  // ─── Event Bus ───────────────────────────────────────────────────────────────

  subscribe(listener) {
    this.listeners.add(listener);
    if (this.queuedStartupEvents.length > 0) {
      const pending = [...this.queuedStartupEvents];
      this.queuedStartupEvents = [];
      for (const item of pending) {
        try { listener(item.event, item.data); } catch (_) {}
      }
    }
    return () => this.listeners.delete(listener);
  }

  notifyListeners(event, data) {
    if (this.listeners.size === 0 && (event === 'auth_error' || event === 'auth_success')) {
      this.queuedStartupEvents.push({ event, data });
    }
    for (const listener of this.listeners) {
      try { listener(event, data); } catch (_) {}
    }
  }
}

export const mobileEngine = new MobileEngine();
export const AURASYNC_MOBILE_FOLDER = MOBILE_FOLDER_NAME;
