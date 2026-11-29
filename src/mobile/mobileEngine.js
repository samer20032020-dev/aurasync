/**
 * AuraSync Mobile Engine
 * Core engine for AuraSync Android APK & Mobile Web preview:
 * - Real OAuth 2.0 + PKCE token exchange & refresh (Google Drive, OneDrive, Dropbox)
 * - Real REST cloud operations inside the dedicated "aurasync-mobile" cloud folder
 * - Salted SHA-256 PIN verification + true async BiometricPrompt / WebAuthn lock
 * - Native Android APK self-updater via GitHub Releases & AuraSyncFileProvider
 * - Native Content URI share intake & upload queue
 */

const STORAGE_KEY_SETTINGS = 'aurasync_mobile_settings';
const STORAGE_KEY_ACCOUNTS = 'aurasync_mobile_accounts';
const STORAGE_KEY_FILES    = 'aurasync_mobile_uploaded_files';
const STORAGE_KEY_STAGED   = 'aurasync_mobile_staged_share';
const STORAGE_KEY_TOKENS   = 'aurasync_mobile_tokens';
const STORAGE_KEY_PIN      = 'aurasync_mobile_pin_record';
const STORAGE_KEY_OAUTH_CFG = 'aurasync_mobile_oauth_cfg';
const STORAGE_KEY_PKCE_TMP = 'aurasync_mobile_web_pkce';
const MOBILE_FOLDER_NAME   = 'aurasync-mobile';
const MOBILE_PWA_URL       = 'https://samer20032020-dev.github.io/aurasync/mobile/';
const GITHUB_RELEASES_API  = 'https://api.github.com/repos/samer20032020-dev/aurasync/releases?per_page=10';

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
  const b64url = (bytes) => {
    let s = '';
    for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  };
  const verifier = b64url(randomBytes(32));
  const state = b64url(randomBytes(16));
  let challenge = verifier;
  let method = 'plain';
  if (typeof crypto !== 'undefined' && crypto.subtle && typeof TextEncoder !== 'undefined') {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    challenge = b64url(new Uint8Array(digest));
    method = 'S256';
  }
  return { verifier, state, challenge, method };
}

const DEFAULT_OAUTH_CLIENTS = {
  google: '1039981538650-bu9bqsi2kj3pl1vuaef58ag75qlgka8m.apps.googleusercontent.com',
  onedrive: 'a7a2023e-78b4-44a6-a92f-13265d31a89b',
  dropbox: ''
};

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

function compareSemver(a, b) {
  const pa = String(a || '0').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '0').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) > (pb[i] || 0)) return 1;
    if ((pa[i] || 0) < (pb[i] || 0)) return -1;
  }
  return 0;
}

class MobileEngine {
  constructor() {
    this.listeners        = new Set();
    this.settings         = this.loadSettings();
    this.accounts         = this.loadAccounts();
    this.tokens           = this.loadTokens();
    this.uploadedFiles    = this.loadUploadedFiles();
    this.stagedShareFiles = this.loadStagedShareFiles();
    this.cachedUpdate     = null;
    this.folderIdCache    = new Map();
    this.nativeUploadWaiters = new Map();
    this.isNative         = typeof window !== 'undefined' && Boolean(window.AuraSyncAndroid);

    if (typeof window !== 'undefined') {
      window.onAuraSyncOAuthCallback = (payload) => {
        this.completeOAuthCallback(payload).catch((err) => {
          this.notifyListeners('auth_error', err.message || 'OAuth callback failed');
        });
      };

      window.onAuraSyncNativeUploadResult = (result) => {
        if (!result || !result.transferId) return;
        const waiter = this.nativeUploadWaiters.get(result.transferId);
        if (waiter) {
          this.nativeUploadWaiters.delete(result.transferId);
          if (result.success) waiter.resolve(result);
          else waiter.reject(new Error(result.payload || 'Native upload failed'));
        }
      };

      window.AuraSyncMobileReceiveShared = (incoming) => {
        if (Array.isArray(incoming) && incoming.length > 0) {
          const merged = [...incoming, ...(this.stagedShareFiles || [])];
          this.saveStagedShareFiles(merged);
        }
      };

      if (window.__aurasync_pending_shares) {
        const merged = [...window.__aurasync_pending_shares, ...(this.stagedShareFiles || [])];
        this.saveStagedShareFiles(merged);
        delete window.__aurasync_pending_shares;
      }

      // Automatically finish Web/iPhone Safari OAuth 2.0 PKCE / Implicit redirect if URL contains callback
      setTimeout(() => {
        this.handleWebOAuthRedirect().catch(() => {});
      }, 0);
    }
  }

  // ─── Settings ────────────────────────────────────────────────────────────────

  loadSettings() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_SETTINGS);
      if (saved) return JSON.parse(saved);
    } catch (_) {}

    return {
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
      selectedCloud:            'google',
      permissions: {
        photos:        false,
        videos:        false,
        audio:         false,
        allFiles:      false,
        notifications: false
      }
    };
  }

  saveSettings(newSettings) {
    this.settings = { ...this.settings, ...newSettings };
    try {
      localStorage.setItem(STORAGE_KEY_SETTINGS, JSON.stringify(this.settings));
      if (newSettings.theme) {
        localStorage.setItem('aurasync_mobile_theme', newSettings.theme);
      }
    } catch (_) {}
    this.notifyListeners('settings_updated', this.settings);
  }

  // ─── Security PIN & Biometric Auth ───────────────────────────────────────────

  hasPin() {
    try {
      return Boolean(localStorage.getItem(STORAGE_KEY_PIN));
    } catch (_) {
      return false;
    }
  }

  setSecurityPin(rawPin) {
    const clean = String(rawPin || '').trim();
    if (!/^\d{4,8}$/.test(clean)) {
      throw new Error('PIN must be 4 to 8 digits');
    }
    const saltBytes = new Uint8Array(12);
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      crypto.getRandomValues(saltBytes);
    }
    const salt = Array.from(saltBytes, (b) => b.toString(16).padStart(2, '0')).join('');
    const hash = sha256HexSync(`${salt}:${clean}`);
    try {
      localStorage.setItem(STORAGE_KEY_PIN, JSON.stringify({ salt, hash, length: clean.length }));
    } catch (_) {}
    this.saveSettings({ hasCustomPin: true });
    return true;
  }

  verifyPin(inputPin) {
    const clean = String(inputPin || '').trim();
    if (!clean) return false;
    try {
      const raw = localStorage.getItem(STORAGE_KEY_PIN);
      if (raw) {
        const rec = JSON.parse(raw);
        if (rec && rec.salt && rec.hash) {
          return sha256HexSync(`${rec.salt}:${clean}`) === rec.hash;
        }
      }
    } catch (_) {}
    // Default initial PIN when user enabled lock before setting a custom PIN
    return clean === '1234';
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
        const timer = setTimeout(() => finish(false), 60000);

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

    // WebAuthn / Platform Biometric Authenticator
    if (typeof window !== 'undefined' && window.PublicKeyCredential && navigator.credentials?.get) {
      try {
        const available = await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
        if (!available) return null;
        const challenge = new Uint8Array(32);
        window.crypto.getRandomValues(challenge);
        const cred = await navigator.credentials.get({
          publicKey: {
            challenge,
            timeout: 60000,
            userVerification: 'required',
            rpId: window.location.hostname || 'localhost'
          }
        });
        return Boolean(cred);
      } catch (_) {
        return false;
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

  async ensureValidToken(providerId) {
    const rec = this.tokens[providerId];
    if (!rec || !rec.accessToken) return null;
    if (rec.expiresAt && Date.now() > rec.expiresAt - 60000 && rec.refreshToken) {
      try {
        await this.refreshProviderToken(providerId, rec);
        return this.tokens[providerId]?.accessToken || null;
      } catch (_) {
        return rec.accessToken;
      }
    }
    return rec.accessToken;
  }

  async refreshProviderToken(providerId, rec) {
    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: rec.refreshToken,
      client_id: rec.clientId || DEFAULT_OAUTH_CLIENTS[providerId] || ''
    });
    let tokenEndpoint = 'https://oauth2.googleapis.com/token';
    if (providerId === 'onedrive') tokenEndpoint = 'https://login.microsoftonline.com/common/oauth2/v2.0/token';
    else if (providerId === 'dropbox') tokenEndpoint = 'https://api.dropboxapi.com/oauth2/token';

    const res = await fetch(tokenEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString()
    });
    if (!res.ok) throw new Error(`Token refresh failed (${res.status})`);
    const json = await res.json();
    this.saveTokens(providerId, {
      ...rec,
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
    const prov = String(payload.provider || 'google').toLowerCase();
    const code = payload.code;
    if (!code) {
      throw new Error('Authorization code missing');
    }

    const customCfg = this.getCustomOAuthConfig(prov);
    const clientId = payload.clientId || customCfg.clientId || DEFAULT_OAUTH_CLIENTS[prov] || '';
    const clientSecret = payload.clientSecret || customCfg.clientSecret || '';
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
    if (prov === 'onedrive' || prov === 'microsoft') {
      tokenEndpoint = 'https://login.microsoftonline.com/common/oauth2/v2.0/token';
    } else if (prov === 'dropbox') {
      tokenEndpoint = 'https://api.dropboxapi.com/oauth2/token';
    }

    const res = await fetch(tokenEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.toString()
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`OAuth token exchange failed (${res.status}): ${errText.slice(0, 140)}`);
    }

    const tok = await res.json();
    const accessToken = tok.access_token;
    if (!accessToken) throw new Error('Access token missing in response');

    const normalizedProv = prov === 'microsoft' ? 'onedrive' : prov;
    this.saveTokens(normalizedProv, {
      accessToken,
      refreshToken: tok.refresh_token || null,
      clientId,
      clientSecret: clientSecret || undefined,
      expiresAt: tok.expires_in ? Date.now() + Number(tok.expires_in) * 1000 : Date.now() + 3600000
    });

    // Fetch real user identity from the provider
    let email = '';
    let label = normalizedProv === 'onedrive' ? 'Microsoft OneDrive' : normalizedProv === 'dropbox' ? 'Dropbox' : 'Google Drive';
    try {
      if (normalizedProv === 'google') {
        const uRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
          headers: { Authorization: `Bearer ${accessToken}` }
        });
        if (uRes.ok) {
          const u = await uRes.json();
          email = u.email || u.name || '';
        }
      } else if (normalizedProv === 'onedrive') {
        const uRes = await fetch('https://graph.microsoft.com/v1.0/me', {
          headers: { Authorization: `Bearer ${accessToken}` }
        });
        if (uRes.ok) {
          const u = await uRes.json();
          email = u.mail || u.userPrincipalName || u.displayName || '';
        }
      } else if (normalizedProv === 'dropbox') {
        const uRes = await fetch('https://api.dropboxapi.com/2/users/get_current_account', {
          method: 'POST',
          headers: { Authorization: `Bearer ${accessToken}` }
        });
        if (uRes.ok) {
          const u = await uRes.json();
          email = u.email || (u.name && u.name.display_name) || '';
        }
      }
    } catch (_) {}

    if (!email) {
      email = `${normalizedProv} account`;
    }

    const acc = this.addAccount(normalizedProv, email, label);
    await this.ensureCloudFolder(normalizedProv);
    await this.syncRemoteCloudFiles(normalizedProv).catch(() => {});
    this.notifyListeners('auth_success', acc);
    return acc;
  }

  // ─── Free Web / iPhone (iOS PWA) OAuth & Session Import ─────────────────────

  getCustomOAuthConfig(providerId) {
    try {
      const all = JSON.parse(localStorage.getItem(STORAGE_KEY_OAUTH_CFG) || '{}');
      return all[providerId] || {};
    } catch (_) {
      return {};
    }
  }

  saveCustomOAuthConfig(providerId, cfg) {
    try {
      const all = JSON.parse(localStorage.getItem(STORAGE_KEY_OAUTH_CFG) || '{}');
      all[providerId] = {
        clientId: String(cfg?.clientId || '').trim(),
        clientSecret: String(cfg?.clientSecret || '').trim()
      };
      localStorage.setItem(STORAGE_KEY_OAUTH_CFG, JSON.stringify(all));
    } catch (_) {}
  }

  getPlatformRuntime() {
    if (typeof window === 'undefined') return { isAndroidNative: false, isIOS: false, isStandalonePWA: false, isElectron: false };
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
    const redirectUri = `${window.location.origin}${window.location.pathname}`;
    const pkce = await createPkcePair();

    let clientId = custom.clientId || DEFAULT_OAUTH_CLIENTS[prov] || '';
    if (!clientId) {
      throw new Error(prov === 'dropbox' ? 'أدخل Dropbox App Key في الإعدادات أولاً' : 'Client ID required');
    }
    if (prov === 'google' && !custom.clientId) {
      throw new Error('Google_WEB_CLIENT_REQUIRED');
    }

    try {
      sessionStorage.setItem(STORAGE_KEY_PKCE_TMP, JSON.stringify({
        provider: prov,
        verifier: pkce.verifier,
        state: pkce.state,
        redirectUri,
        clientId
      }));
    } catch (_) {}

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
    } else {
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
    const hashParams = new URLSearchParams(String(url.hash || '').replace(/^#/, ''));
    const hashToken = hashParams.get('access_token');

    if (!code && !err && !hashToken) return null;

    let savedPkce = null;
    try {
      savedPkce = JSON.parse(sessionStorage.getItem(STORAGE_KEY_PKCE_TMP) || 'null');
      sessionStorage.removeItem(STORAGE_KEY_PKCE_TMP);
    } catch (_) {}

    // Strip query/hash tokens cleanly from URL bar right away
    try {
      const cleanUrl = `${url.origin}${url.pathname}?mobile=1`;
      window.history.replaceState({}, document.title, cleanUrl);
    } catch (_) {}

    if (err) {
      this.notifyListeners('auth_error', err);
      throw new Error(err);
    }

    if (hashToken) {
      const prov = savedPkce?.provider || hashParams.get('provider') || 'google';
      return this.importSessionToken({ provider: prov, accessToken: hashToken });
    }

    if (code && savedPkce) {
      if (savedPkce.state && state !== savedPkce.state) {
        this.notifyListeners('auth_error', 'OAuth state mismatch');
        throw new Error('OAuth state mismatch');
      }
      return this.completeOAuthCallback({
        provider: savedPkce.provider,
        code,
        codeVerifier: savedPkce.verifier,
        redirectUri: savedPkce.redirectUri,
        clientId: savedPkce.clientId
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
    const prov = String(parsed?.provider || 'google').toLowerCase();
    const accessToken = String(parsed?.accessToken || parsed?.access_token || '').trim();
    if (!accessToken) throw new Error('Access token missing');

    this.saveTokens(prov, {
      accessToken,
      refreshToken: parsed.refreshToken || parsed.refresh_token || null,
      clientId: parsed.clientId || DEFAULT_OAUTH_CLIENTS[prov] || '',
      expiresAt: parsed.expiresAt || (Date.now() + 3600000)
    });

    let email = String(parsed.email || '').trim();
    if (!email) {
      try {
        if (prov === 'google') {
          const r = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
            headers: { Authorization: `Bearer ${accessToken}` }
          });
          if (r.ok) { const u = await r.json(); email = u.email || u.name || ''; }
        } else if (prov === 'onedrive') {
          const r = await fetch('https://graph.microsoft.com/v1.0/me', {
            headers: { Authorization: `Bearer ${accessToken}` }
          });
          if (r.ok) { const u = await r.json(); email = u.mail || u.userPrincipalName || ''; }
        }
      } catch (_) {}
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
      status:       'connected'
    };

    const updated = existingIndex >= 0
      ? this.accounts.map((a, idx) => (idx === existingIndex ? accountObj : a))
      : [...this.accounts, accountObj];

    this.saveAccounts(updated);
    this.ensureCloudFolder(providerId);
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
  }

  async ensureCloudFolder(providerId = 'google') {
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
      if (listRes.ok) {
        const data = await listRes.json();
        if (data.files && data.files[0]) {
          this.folderIdCache.set(providerId, data.files[0].id);
          return data.files[0].id;
        }
      }
      const createRes = await fetch('https://www.googleapis.com/drive/v3/files?fields=id,name', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: MOBILE_FOLDER_NAME, mimeType: 'application/vnd.google-apps.folder', parents: ['root'] })
      });
      if (createRes.ok) {
        const created = await createRes.json();
        this.folderIdCache.set(providerId, created.id);
        return created.id;
      }
    } else if (providerId === 'onedrive') {
      const checkRes = await fetch(`https://graph.microsoft.com/v1.0/me/drive/root:/${encodeURIComponent(MOBILE_FOLDER_NAME)}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (checkRes.ok) {
        const item = await checkRes.json();
        this.folderIdCache.set(providerId, item.id);
        return item.id;
      }
      const createRes = await fetch('https://graph.microsoft.com/v1.0/me/drive/root/children', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: MOBILE_FOLDER_NAME, folder: {}, '@microsoft.graph.conflictBehavior': 'rename' })
      });
      if (createRes.ok) {
        const created = await createRes.json();
        this.folderIdCache.set(providerId, created.id);
        return created.id;
      }
    } else if (providerId === 'dropbox') {
      const pathStr = `/${MOBILE_FOLDER_NAME}`;
      await fetch('https://api.dropboxapi.com/2/files/create_folder_v2', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: pathStr, autorename: false })
      }).catch(() => {});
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
    this.uploadedFiles = files;
    try {
      localStorage.setItem(STORAGE_KEY_FILES, JSON.stringify(files));
    } catch (_) {}
    this.notifyListeners('files_updated', files);
  }

  classifyFileType(name, mimeType = '') {
    const ext = String(name || '').split('.').pop().toLowerCase();
    if (mimeType.startsWith('image/') || ['jpg', 'jpeg', 'png', 'webp', 'gif', 'heic', 'svg'].includes(ext)) return 'image';
    if (mimeType.startsWith('video/') || ['mp4', 'mov', 'avi', 'mkv', 'webm', '3gp'].includes(ext)) return 'video';
    if (mimeType.startsWith('audio/') || ['mp3', 'm4a', 'wav', 'opus', 'aac'].includes(ext)) return 'audio';
    return 'doc';
  }

  async syncRemoteCloudFiles(providerId = null) {
    const targetProv = providerId || this.settings.selectedCloud || (this.accounts[0] && this.accounts[0].id) || 'google';
    const token = await this.ensureValidToken(targetProv);
    if (!token) return this.uploadedFiles;

    const folderId = await this.ensureCloudFolder(targetProv);
    if (!folderId) return this.uploadedFiles;

    let remoteItems = [];
    if (targetProv === 'google') {
      const q = encodeURIComponent(`'${folderId}' in parents and trashed=false and mimeType!='application/vnd.google-apps.folder'`);
      const res = await fetch(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,size,mimeType,createdTime,thumbnailLink,webContentLink)&pageSize=200`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        remoteItems = (data.files || []).map((f) => ({
          id: `gd_${f.id}`,
          cloudFileId: f.id,
          provider: 'google',
          name: f.name,
          type: this.classifyFileType(f.name, f.mimeType),
          sizeMB: Math.max(0.1, Number(((Number(f.size) || 0) / (1024 * 1024)).toFixed(1))),
          uploadedAt: f.createdTime ? new Date(f.createdTime).getTime() : Date.now(),
          cloudFolder: MOBILE_FOLDER_NAME,
          preview: f.thumbnailLink || null,
          downloadUrl: `https://www.googleapis.com/drive/v3/files/${f.id}?alt=media`,
          status: 'synced'
        }));
      }
    } else if (targetProv === 'onedrive') {
      const res = await fetch(`https://graph.microsoft.com/v1.0/me/drive/items/${folderId}/children?$top=200`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        remoteItems = (data.value || []).filter((f) => !f.folder).map((f) => ({
          id: `od_${f.id}`,
          cloudFileId: f.id,
          provider: 'onedrive',
          name: f.name,
          type: this.classifyFileType(f.name, f.file && f.file.mimeType),
          sizeMB: Math.max(0.1, Number(((Number(f.size) || 0) / (1024 * 1024)).toFixed(1))),
          uploadedAt: f.createdDateTime ? new Date(f.createdDateTime).getTime() : Date.now(),
          cloudFolder: MOBILE_FOLDER_NAME,
          preview: null,
          downloadUrl: f['@microsoft.graph.downloadUrl'] || `https://graph.microsoft.com/v1.0/me/drive/items/${f.id}/content`,
          status: 'synced'
        }));
      }
    } else if (targetProv === 'dropbox') {
      const res = await fetch('https://api.dropboxapi.com/2/files/list_folder', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: folderId, limit: 200 })
      });
      if (res.ok) {
        const data = await res.json();
        remoteItems = (data.entries || []).filter((e) => e['.tag'] === 'file').map((f) => ({
          id: `db_${f.id || f.path_lower}`,
          cloudFileId: f.path_display || f.path_lower,
          provider: 'dropbox',
          name: f.name,
          type: this.classifyFileType(f.name),
          sizeMB: Math.max(0.1, Number(((Number(f.size) || 0) / (1024 * 1024)).toFixed(1))),
          uploadedAt: f.server_modified ? new Date(f.server_modified).getTime() : Date.now(),
          cloudFolder: MOBILE_FOLDER_NAME,
          preview: null,
          downloadUrl: null,
          status: 'synced'
        }));
      }
    }

    const otherProvFiles = this.uploadedFiles.filter((f) => f.provider && f.provider !== targetProv && f.cloudFileId);
    const merged = [...remoteItems, ...otherProvFiles];
    this.saveUploadedFiles(merged);
    return merged;
  }

  async _uploadSingleBrowserFile(providerId, token, folderId, fileObj) {
    const name = fileObj.name || `upload_${Date.now()}`;
    const mimeType = fileObj.type || 'application/octet-stream';

    if (providerId === 'google') {
      const metadata = { name, parents: [folderId] };
      const form = new FormData();
      form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
      form.append('file', fileObj);
      const res = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,size,mimeType,thumbnailLink', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: form
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`Google Drive upload failed (${res.status}): ${text.slice(0, 120)}`);
      }
      const uploaded = await res.json();
      return {
        id: `gd_${uploaded.id}`,
        cloudFileId: uploaded.id,
        provider: 'google',
        name: uploaded.name || name,
        type: this.classifyFileType(name, mimeType),
        sizeMB: Math.max(0.1, Number((((Number(uploaded.size) || fileObj.size || 0)) / (1024 * 1024)).toFixed(1))),
        uploadedAt: Date.now(),
        cloudFolder: MOBILE_FOLDER_NAME,
        preview: uploaded.thumbnailLink || null,
        downloadUrl: `https://www.googleapis.com/drive/v3/files/${uploaded.id}?alt=media`,
        status: 'synced'
      };
    }

    if (providerId === 'onedrive') {
      const endpoint = `https://graph.microsoft.com/v1.0/me/drive/items/${folderId}:/${encodeURIComponent(name)}:/content`;
      const res = await fetch(endpoint, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': mimeType },
        body: fileObj
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`OneDrive upload failed (${res.status}): ${text.slice(0, 120)}`);
      }
      const uploaded = await res.json();
      return {
        id: `od_${uploaded.id}`,
        cloudFileId: uploaded.id,
        provider: 'onedrive',
        name: uploaded.name || name,
        type: this.classifyFileType(name, mimeType),
        sizeMB: Math.max(0.1, Number((((Number(uploaded.size) || fileObj.size || 0)) / (1024 * 1024)).toFixed(1))),
        uploadedAt: Date.now(),
        cloudFolder: MOBILE_FOLDER_NAME,
        preview: null,
        downloadUrl: `https://graph.microsoft.com/v1.0/me/drive/items/${uploaded.id}/content`,
        status: 'synced'
      };
    }

    if (providerId === 'dropbox') {
      const pathStr = `${folderId}/${name}`;
      const res = await fetch('https://content.dropboxapi.com/2/files/upload', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/octet-stream',
          'Dropbox-API-Arg': JSON.stringify({ path: pathStr, mode: 'overwrite', autorename: false, mute: true })
        },
        body: fileObj
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`Dropbox upload failed (${res.status}): ${text.slice(0, 120)}`);
      }
      const uploaded = await res.json();
      return {
        id: `db_${uploaded.id || uploaded.path_lower}`,
        cloudFileId: uploaded.path_display || uploaded.path_lower || pathStr,
        provider: 'dropbox',
        name: uploaded.name || name,
        type: this.classifyFileType(name, mimeType),
        sizeMB: Math.max(0.1, Number((((Number(uploaded.size) || fileObj.size || 0)) / (1024 * 1024)).toFixed(1))),
        uploadedAt: Date.now(),
        cloudFolder: MOBILE_FOLDER_NAME,
        preview: null,
        downloadUrl: null,
        status: 'synced'
      };
    }

    throw new Error(`Unsupported cloud provider: ${providerId}`);
  }

  async uploadFilesReal(rawFiles, onProgress = null) {
    const fileArray = Array.from(rawFiles || []);
    if (fileArray.length === 0) return [];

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

    const uploadedResults = [];
    for (let i = 0; i < fileArray.length; i++) {
      const f = fileArray[i];
      if (onProgress) {
        onProgress({
          done: i,
          total: fileArray.length,
          percent: Math.round((i / fileArray.length) * 100),
          currentName: f.name || ''
        });
      }

      if (f instanceof File || f instanceof Blob) {
        const item = await this._uploadSingleBrowserFile(providerId, token, folderId, f);
        uploadedResults.push(item);
      } else if (f && f.uri && typeof window !== 'undefined' && window.AuraSyncAndroid?.uploadContentUri) {
        const transferId = `tx_${Date.now()}_${i}`;
        let uploadUrl = '';
        let method = 'POST';
        let headers = { Authorization: `Bearer ${token}` };

        if (providerId === 'onedrive') {
          uploadUrl = `https://graph.microsoft.com/v1.0/me/drive/items/${folderId}:/${encodeURIComponent(f.name)}:/content`;
          method = 'PUT';
          headers['Content-Type'] = 'application/octet-stream';
        } else if (providerId === 'dropbox') {
          uploadUrl = 'https://content.dropboxapi.com/2/files/upload';
          headers['Content-Type'] = 'application/octet-stream';
          headers['Dropbox-API-Arg'] = JSON.stringify({ path: `${folderId}/${f.name}`, mode: 'overwrite', autorename: false, mute: true });
        } else {
          uploadUrl = 'https://www.googleapis.com/upload/drive/v3/files?uploadType=media';
          headers['Content-Type'] = 'application/octet-stream';
        }

        const nativeRes = await new Promise((resolve, reject) => {
          this.nativeUploadWaiters.set(transferId, { resolve, reject });
          window.AuraSyncAndroid.uploadContentUri(transferId, f.uri, uploadUrl, method, JSON.stringify(headers));
        });
        const meta = nativeRes.payload ? JSON.parse(nativeRes.payload) : {};
        if (providerId === 'google' && meta.id && f.name) {
          await fetch(`https://www.googleapis.com/drive/v3/files/${meta.id}?addParents=${encodeURIComponent(folderId)}`, {
            method: 'PATCH',
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: f.name })
          }).catch(() => {});
        }
        uploadedResults.push({
          id: `${providerId}_${meta.id || Date.now()}_${i}`,
          cloudFileId: meta.id || meta.path_display || null,
          provider: providerId,
          name: f.name,
          type: this.classifyFileType(f.name),
          sizeMB: f.sizeMB || 1.0,
          uploadedAt: Date.now(),
          cloudFolder: MOBILE_FOLDER_NAME,
          preview: null,
          status: 'synced'
        });
      }
    }

    const updated = [...uploadedResults, ...this.uploadedFiles];
    this.saveUploadedFiles(updated);

    if (onProgress) {
      onProgress({
        done: fileArray.length,
        total: fileArray.length,
        percent: 100,
        currentName: ''
      });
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

  async deleteUploadedFile(fileId) {
    const target = this.uploadedFiles.find((f) => f.id === fileId);
    if (target && target.cloudFileId && target.provider) {
      const token = await this.ensureValidToken(target.provider);
      if (token) {
        try {
          if (target.provider === 'google') {
            await fetch(`https://www.googleapis.com/drive/v3/files/${target.cloudFileId}`, {
              method: 'PATCH',
              headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
              body: JSON.stringify({ trashed: true })
            });
          } else if (target.provider === 'onedrive') {
            await fetch(`https://graph.microsoft.com/v1.0/me/drive/items/${target.cloudFileId}`, {
              method: 'DELETE',
              headers: { Authorization: `Bearer ${token}` }
            });
          } else if (target.provider === 'dropbox') {
            await fetch('https://api.dropboxapi.com/2/files/delete_v2', {
              method: 'POST',
              headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
              body: JSON.stringify({ path: target.cloudFileId })
            });
          }
        } catch (_) {}
      }
    }
    const updated = this.uploadedFiles.filter(f => f.id !== fileId);
    this.saveUploadedFiles(updated);
    return updated;
  }

  async downloadCloudFile(file) {
    if (!file) throw new Error('File missing');
    const prov = file.provider || 'google';
    const token = await this.ensureValidToken(prov);

    if (file.downloadUrl && token) {
      const sendAuth = !(prov === 'onedrive' && !String(file.downloadUrl).startsWith('https://graph.microsoft.com/'));
      if (typeof window !== 'undefined' && window.AuraSyncAndroid?.downloadCloudFileWithAuth) {
        window.AuraSyncAndroid.downloadCloudFileWithAuth(file.name, file.downloadUrl, sendAuth ? token : '');
        return true;
      }
      const res = await fetch(file.downloadUrl, {
        headers: sendAuth ? { Authorization: `Bearer ${token}` } : {}
      });
      if (!res.ok) throw new Error(`Download failed (${res.status})`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = file.name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      return true;
    }

    if (prov === 'dropbox' && token && file.cloudFileId) {
      const res = await fetch('https://content.dropboxapi.com/2/files/download', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Dropbox-API-Arg': JSON.stringify({ path: file.cloudFileId })
        }
      });
      if (!res.ok) throw new Error(`Dropbox download failed (${res.status})`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = file.name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      return true;
    }

    throw new Error('Cloud token or download URL unavailable for this file');
  }

  async downloadAllCloudFiles(onProgress = null) {
    const files = this.uploadedFiles || [];
    for (let i = 0; i < files.length; i++) {
      if (onProgress) onProgress(Math.round(((i + 0.5) / files.length) * 100));
      await this.downloadCloudFile(files[i]).catch(() => {});
    }
    if (onProgress) onProgress(100);
    return files.length;
  }

  async clearMobileCloudFiles() {
    const existing = [...(this.uploadedFiles || [])];
    for (const file of existing) {
      if (file.cloudFileId && file.provider) {
        await this.deleteUploadedFile(file.id).catch(() => {});
      }
    }
    this.saveUploadedFiles([]);
    return [];
  }

  // ─── In-App APK Auto-Update ──────────────────────────────────────────────────

  async checkForMobileUpdates(currentVersion = '1.0.65') {
    try {
      const res = await fetch(GITHUB_RELEASES_API, {
        headers: { Accept: 'application/vnd.github.v3+json' }
      });
      if (!res.ok) return null;
      const releases = await res.json();
      if (!Array.isArray(releases)) return null;

      const mobileRelease = releases.find((r) => {
        const tag = String(r.tag_name || '').toLowerCase();
        const assets = r.assets || [];
        return (tag.startsWith('v1.0.') || String(r.name || '').toLowerCase().includes('mobile'))
          && assets.some((a) => /\.apk$/i.test(a.name));
      });
      if (!mobileRelease) return null;

      const latest = String(mobileRelease.tag_name || '').replace(/^v/i, '').trim();
      const apkAsset = (mobileRelease.assets || []).find((a) => /\.apk$/i.test(a.name));
      if (!apkAsset || compareSemver(latest, currentVersion) <= 0) {
        return { hasUpdate: false, latestVersion: latest };
      }

      const info = {
        hasUpdate: true,
        latestVersion: latest,
        apkUrl: apkAsset.browser_download_url,
        sha256: typeof apkAsset.digest === 'string' && apkAsset.digest.startsWith('sha256:')
          ? apkAsset.digest.slice('sha256:'.length).trim()
          : '',
        releaseNotes: mobileRelease.body || ''
      };
      this.cachedUpdate = info;
      this.notifyListeners('update_available', info);
      return info;
    } catch (_) {
      return null;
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
      window.AuraSyncAndroid.installUpdateApk(updateInfo.apkUrl, updateInfo.sha256 || '');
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

  clearStagedShare() {
    this.saveStagedShareFiles([]);
  }

  receiveShareIntent() {
    if (typeof window !== 'undefined' && window.__aurasync_share_intent) {
      const files = window.__aurasync_share_intent;
      delete window.__aurasync_share_intent;
      if (Array.isArray(files) && files.length > 0) {
        this.saveStagedShareFiles(files);
        return files;
      }
    }
    return this.stagedShareFiles || [];
  }

  // ─── Permissions ─────────────────────────────────────────────────────────────

  async requestAllPermissions() {
    if (typeof window !== 'undefined' && window.AuraSyncAndroid?.requestStoragePermissions) {
      try { window.AuraSyncAndroid.requestStoragePermissions(); } catch (_) {}
    }

    const updatedPerms = {
      photos:        true,
      videos:        true,
      audio:         true,
      allFiles:      true,
      notifications: true
    };

    this.saveSettings({ permsGranted: true, permissions: updatedPerms });
    return updatedPerms;
  }

  // ─── Event Bus ───────────────────────────────────────────────────────────────

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  notifyListeners(event, data) {
    for (const listener of this.listeners) {
      try { listener(event, data); } catch (_) {}
    }
  }
}

export const mobileEngine = new MobileEngine();
export const AURASYNC_MOBILE_FOLDER = MOBILE_FOLDER_NAME;
