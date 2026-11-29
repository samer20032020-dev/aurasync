// AuraSync Browser Extension Local HTTP Bridge Server
const http = require('http');

const PORT = 49721;
const MAX_BODY_BYTES = 64 * 1024;
const EXTENSION_ORIGIN_RE = /^(chrome-extension|moz-extension|extension|safari-web-extension):\/\/[a-z0-9-]+$/i;

function readJsonBodyLimited(req, maxBytes = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    let settled = false;
    req.on('data', (chunk) => {
      if (settled) return;
      size += chunk.length;
      if (size > maxBytes) {
        settled = true;
        const err = new Error('Payload too large');
        err.statusCode = 413;
        try { req.destroy(); } catch (_) {}
        reject(err);
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch (_) {
        const err = new Error('Invalid JSON');
        err.statusCode = 400;
        reject(err);
      }
    });
    req.on('error', (err) => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    });
  });
}

class BrowserExtensionServer {
  constructor() {
    this.server = null;
    this.port = PORT;
    this.liveTabs = [];
    this.lastTabsUpdate = 0;
    this.lockedDomains = [];
    this.pinAttemptsWindow = [];
    this.pinCooldownUntil = 0;
    this.onTabsChangeCallback = null;
    this.verifyPinCallback = null;
    this.onLockoutCallback = null;
    this.getRulesCallback = null;
  }

  setCallbacks({ verifyPin, onLockout, getRules, onTabsChange }) {
    this.verifyPinCallback = verifyPin;
    this.onLockoutCallback = onLockout;
    this.getRulesCallback = getRules;
    this.onTabsChangeCallback = onTabsChange;
  }

  setLockedDomains(domains) {
    this.lockedDomains = Array.isArray(domains) ? [...new Set(domains)] : [];
  }

  getLiveTabs() {
    // If no ping in last 30s, liveTabs may be stale
    const isAlive = Date.now() - this.lastTabsUpdate < 30000;
    return isAlive ? this.liveTabs : [];
  }

  isExtensionConnected() {
    return Date.now() - this.lastTabsUpdate < 30000;
  }

  start() {
    if (this.server) return;

    this.server = http.createServer(async (req, res) => {
      const origin = String(req.headers.origin || '');
      const secFetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
      const hasExtHeader = req.headers['x-aurasync-ext'] === '1';
      const isAllowedOrigin = !origin || EXTENSION_ORIGIN_RE.test(origin);

      // Block cross-site / web-origin CSRF & drive-by localhost probes completely
      if (!isAllowedOrigin || secFetchSite === 'cross-site' || (origin && !EXTENSION_ORIGIN_RE.test(origin))) {
        res.writeHead(403, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'forbidden origin' }));
        return;
      }

      if (origin && EXTENSION_ORIGIN_RE.test(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
      }
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-AuraSync-Ext');

      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }

      if (!hasExtHeader) {
        res.writeHead(403, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'extension header required' }));
        return;
      }

      const url = req.url || '';

      if (req.method === 'GET' && url === '/api/rules') {
        let rules = {
          enabled: true,
          lockedDomains: this.lockedDomains,
          hasPin: false,
          pinLength: 4
        };
        if (this.getRulesCallback) {
          try {
            const cbRules = this.getRulesCallback();
            rules = { ...rules, ...cbRules, lockedDomains: this.lockedDomains };
          } catch (_) {}
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(rules));
        return;
      }

      if (req.method === 'POST' && url === '/api/tabs') {
        try {
          const parsed = await readJsonBodyLimited(req);
          if (Array.isArray(parsed.tabs)) {
            this.liveTabs = parsed.tabs.slice(0, 200).map((t) => ({
              id: t && typeof t.id === 'number' ? t.id : 0,
              windowId: t && typeof t.windowId === 'number' ? t.windowId : 0,
              title: String((t && t.title) || '').slice(0, 300),
              url: String((t && t.url) || '').slice(0, 1024),
              domain: String((t && t.domain) || '').slice(0, 255),
              favIconUrl: String((t && t.favIconUrl) || '').slice(0, 512),
              active: Boolean(t && t.active)
            }));
            this.lastTabsUpdate = Date.now();
            if (this.onTabsChangeCallback) {
              this.onTabsChangeCallback(this.liveTabs);
            }
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true, count: this.liveTabs.length }));
        } catch (e) {
          res.writeHead(e.statusCode || 400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: e.message || 'invalid json' }));
        }
        return;
      }

      if (req.method === 'POST' && url === '/api/verify-pin') {
        const now = Date.now();
        if (now < this.pinCooldownUntil) {
          res.writeHead(429, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: 'Too many attempts, please wait', cooldown: true }));
          return;
        }
        this.pinAttemptsWindow = this.pinAttemptsWindow.filter((ts) => now - ts < 60000);
        if (this.pinAttemptsWindow.length >= 10) {
          this.pinCooldownUntil = now + 60000;
          res.writeHead(429, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: 'Rate limit exceeded', cooldown: true }));
          return;
        }

        try {
          const parsed = await readJsonBodyLimited(req);
          const pin = parsed && parsed.pin;
          let result = { success: false };
          if (this.verifyPinCallback) {
            result = this.verifyPinCallback(pin);
          }
          if (!result || !result.success) {
            this.pinAttemptsWindow.push(Date.now());
          } else {
            this.pinAttemptsWindow = [];
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(result));
        } catch (e) {
          res.writeHead(e.statusCode || 400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: e.message || 'invalid request' }));
        }
        return;
      }

      if (req.method === 'POST' && url === '/api/lockout') {
        // Explicit authenticated lockout trigger from the extension only
        res.writeHead(403, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'direct lockout disabled via HTTP' }));
        return;
      }

      if (req.method === 'GET' && url === '/api/status') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          running: true,
          connected: this.isExtensionConnected(),
          tabsCount: this.liveTabs.length
        }));
        return;
      }

      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'not found' }));
    });

    this.server.on('error', (err) => {
      console.warn('[BrowserExtensionServer] Error:', err.message);
    });

    this.server.listen(this.port, '127.0.0.1', () => {
      if (this.server && typeof this.server.unref === 'function') {
        this.server.unref();
      }
    });
  }

  stop() {
    if (this.server) {
      try {
        this.server.close();
      } catch (_) {}
      this.server = null;
    }
  }
}

module.exports = new BrowserExtensionServer();
