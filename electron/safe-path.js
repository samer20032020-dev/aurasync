'use strict';

const fs = require('fs');
const path = require('path');

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i;

function validateRelativePath(value) {
  if (typeof value !== 'string' || value.length === 0 || value.includes('\0')) {
    throw new Error('Invalid relative path');
  }
  if (path.isAbsolute(value) || path.win32.isAbsolute(value) || /^[a-z]:/i.test(value)) {
    throw new Error('Absolute paths are not allowed');
  }
  if (value.includes('\\')) throw new Error('Backslashes are not allowed in cloud paths');

  const segments = value.split('/');
  for (const segment of segments) {
    if (!segment || segment === '.' || segment === '..' || segment.length > 255 || /[<>:"|?*\x00-\x1f]/.test(segment)) {
      throw new Error('Invalid path segment');
    }
    if (/[. ]$/.test(segment) || WINDOWS_RESERVED.test(segment)) {
      throw new Error('Unsupported path segment');
    }
  }
  return segments;
}

function resolveWithin(rootDir, relativePath) {
  const segments = validateRelativePath(relativePath);
  const root = path.resolve(rootDir);
  const destination = path.resolve(root, ...segments);
  const relative = path.relative(root, destination);
  if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error('Path is outside the destination folder');
  }
  if (destination.length > 32760) throw new Error('Destination path is too long');
  return destination;
}

function prepareSafeOutputPath(rootDir, relativePath) {
  const destination = resolveWithin(rootDir, relativePath);
  fs.mkdirSync(rootDir, { recursive: true });
  const realRoot = fs.realpathSync(rootDir);
  const relative = path.relative(path.resolve(rootDir), destination);
  const segments = relative.split(path.sep).filter(Boolean);
  let current = realRoot;

  for (const segment of segments.slice(0, -1)) {
    current = path.join(current, segment);
    try {
      const stat = fs.lstatSync(current);
      if (stat.isSymbolicLink() || !stat.isDirectory()) {
        throw new Error('Destination contains a symbolic link or non-directory component');
      }
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      fs.mkdirSync(current);
    }
  }

  // Preserve the path the caller selected (it may be a valid junction or
  // drive alias) while validating each component against the canonical root.
  const outputPath = path.resolve(rootDir, ...segments);
  try {
    const targetStat = fs.lstatSync(outputPath);
    if (targetStat.isSymbolicLink()) throw new Error('Destination file is a symbolic link');
    if (targetStat.isDirectory()) throw new Error('Destination file path is already a directory');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  return outputPath;
}

/**
 * Parse AuraSync CLI arguments safely even when Chromium injects internal flags
 * (e.g. `--allow-file-access-from-files`, `--disable-gpu`) between action flags
 * and Windows Explorer `%1` target paths on single-instance relaunches.
 */
function parseCliArgs(argv, opts = {}) {
  const result = {
    vaultMode: null,
    targetFile: null,
    openAuraFile: null,
    restoreAuraFile: null,
    restoreTarget: null,
    deleteBothFile: null,
    explicitAction: null,
    syncRequested: false,
    positionalPaths: []
  };
  if (!Array.isArray(argv) || argv.length === 0) return result;

  const ignoreSet = new Set();
  for (const p of [opts.appPath, opts.cwdPath, opts.execPath]) {
    if (typeof p === 'string' && p.trim()) {
      try { ignoreSet.add(path.resolve(p)); } catch (_) {}
    }
  }

  for (let i = 1; i < argv.length; i++) {
    const raw = argv[i];
    if (typeof raw !== 'string') continue;
    const arg = raw.trim().replace(/^"+|"+$/g, '');
    if (!arg) continue;

    if (arg.startsWith('--vault-open=')) {
      result.openAuraFile = arg.slice('--vault-open='.length).trim();
      result.explicitAction = 'open';
    } else if (arg === '--vault-open') {
      result.explicitAction = 'open';
    } else if (arg.startsWith('--vault-restore=')) {
      result.restoreAuraFile = arg.slice('--vault-restore='.length).trim();
      result.explicitAction = 'restore';
    } else if (arg === '--vault-restore') {
      result.explicitAction = 'restore';
    } else if (arg.startsWith('--vault-restore-target=')) {
      result.restoreTarget = arg.slice('--vault-restore-target='.length).trim();
      result.explicitAction = 'restore_target';
    } else if (arg === '--vault-restore-target') {
      result.explicitAction = 'restore_target';
    } else if (arg.startsWith('--delete-both=')) {
      result.deleteBothFile = arg.slice('--delete-both='.length).trim();
      result.explicitAction = 'delete_both';
    } else if (arg === '--delete-both') {
      result.explicitAction = 'delete_both';
    } else if (arg.startsWith('--vault-action=')) {
      result.vaultMode = arg.slice('--vault-action='.length).trim();
      result.explicitAction = 'vault';
    } else if (arg.startsWith('--vault-lock=')) {
      result.vaultMode = 'lock';
      result.targetFile = arg.slice('--vault-lock='.length).trim();
      result.explicitAction = 'vault';
    } else if (arg === '--vault-lock') {
      result.vaultMode = 'lock';
      result.explicitAction = 'vault';
    } else if (arg.startsWith('--vault-hide=')) {
      result.vaultMode = 'hide';
      result.targetFile = arg.slice('--vault-hide='.length).trim();
      result.explicitAction = 'vault';
    } else if (arg === '--vault-hide') {
      result.vaultMode = 'hide';
      result.explicitAction = 'vault';
    } else if (arg.startsWith('--vault-lock-hide=')) {
      result.vaultMode = 'lock_hide';
      result.targetFile = arg.slice('--vault-lock-hide='.length).trim();
      result.explicitAction = 'vault';
    } else if (arg === '--vault-lock-hide') {
      result.vaultMode = 'lock_hide';
      result.explicitAction = 'vault';
    } else if (arg === '--sync') {
      result.syncRequested = true;
    } else if (!arg.startsWith('-')) {
      if (arg === '.' || arg === '..') continue;
      let resolved;
      try { resolved = path.resolve(arg); } catch (_) { continue; }
      if (ignoreSet.has(resolved)) continue;
      result.positionalPaths.push(arg);
    }
  }

  const firstPath = result.positionalPaths[0] || null;
  if (result.explicitAction === 'open' && !result.openAuraFile) {
    result.openAuraFile = result.positionalPaths.find((p) => p.toLowerCase().endsWith('.aura')) || firstPath;
  } else if (result.explicitAction === 'restore' && !result.restoreAuraFile) {
    result.restoreAuraFile = result.positionalPaths.find((p) => p.toLowerCase().endsWith('.aura')) || firstPath;
  } else if (result.explicitAction === 'restore_target' && !result.restoreTarget) {
    result.restoreTarget = firstPath;
  } else if (result.explicitAction === 'delete_both' && !result.deleteBothFile) {
    result.deleteBothFile = firstPath;
  } else if (result.explicitAction === 'vault' && !result.targetFile) {
    result.targetFile = firstPath;
  } else if (!result.explicitAction && !result.syncRequested) {
    const auraCandidate = result.positionalPaths.find((p) => p.toLowerCase().endsWith('.aura'));
    if (auraCandidate) {
      result.openAuraFile = auraCandidate;
      result.explicitAction = 'open';
    }
  }

  return result;
}

module.exports = { validateRelativePath, resolveWithin, prepareSafeOutputPath, parseCliArgs };
