const fs = require('fs');
const path = require('path');
const os = require('os');
const { app } = require('electron');
const { execFileSync } = require('child_process');
const db = require('./database');

class ContextMenuManager {
  getExePath() {
    if (process.env.PORTABLE_EXECUTABLE_FILE && fs.existsSync(process.env.PORTABLE_EXECUTABLE_FILE)) {
      return process.env.PORTABLE_EXECUTABLE_FILE;
    }
    if (app && app.isPackaged) {
      return app.getPath('exe');
    }
    try {
      const out = execFileSync(
        'reg',
        ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\AuraSync', '/v', 'InstallLocation'],
        { encoding: 'utf8', windowsHide: true }
      );
      const match = out.match(/InstallLocation\s+REG_SZ\s+(.+)/);
      if (match && match[1]) {
        const candidate = path.join(match[1].trim(), 'AuraSync.exe');
        if (fs.existsSync(candidate)) return candidate;
      }
    } catch (_) {}

    const localAppData = process.env.LOCALAPPDATA || '';
    const installedExe = path.join(localAppData, 'Programs', 'AuraSync', 'AuraSync.exe');
    if (fs.existsSync(installedExe)) {
      return installedExe;
    }
    const appDir = app ? app.getAppPath() : path.resolve(__dirname, '..');
    const portableExe = path.join(appDir, 'AuraSync-Portable.exe');
    if (fs.existsSync(portableExe)) {
      return portableExe;
    }
    const batPath = path.join(appDir, 'AuraSync.bat');
    if (fs.existsSync(batPath)) {
      return batPath;
    }
    return process.execPath;
  }

  getIconPath() {
    const appDir = app ? app.getAppPath() : path.resolve(__dirname, '..');
    const directIcon = path.join(appDir, 'icon.ico');
    if (fs.existsSync(directIcon)) return directIcon;

    const exeDir = process.env.PORTABLE_EXECUTABLE_DIR || (app && app.isPackaged ? path.dirname(app.getPath('exe')) : null);
    if (exeDir) {
      const besideExe = path.join(exeDir, 'icon.ico');
      if (fs.existsSync(besideExe)) return besideExe;
    }

    const localAppData = process.env.LOCALAPPDATA || '';
    const installedIcon = path.join(localAppData, 'Programs', 'AuraSync', 'icon.ico');
    if (fs.existsSync(installedIcon)) return installedIcon;

    return directIcon;
  }

  isRegistered() {
    if (process.platform !== 'win32') return false;
    try {
      const rootOut = execFileSync(
        'reg',
        ['query', 'HKCU\\Software\\Classes\\*\\shell\\AuraSyncVault'],
        { encoding: 'utf8', windowsHide: true }
      );
      const lockOut = execFileSync(
        'reg',
        ['query', 'HKCU\\Software\\Classes\\*\\shell\\AuraSyncVault\\shell\\2_VaultLock'],
        { encoding: 'utf8', windowsHide: true }
      );
      const hideOut = execFileSync(
        'reg',
        ['query', 'HKCU\\Software\\Classes\\*\\shell\\AuraSyncVault\\shell\\3_VaultHide'],
        { encoding: 'utf8', windowsHide: true }
      );
      const restoreOut = execFileSync(
        'reg',
        ['query', 'HKCU\\Software\\Classes\\*\\shell\\AuraSyncVault\\shell\\6_VaultRestore'],
        { encoding: 'utf8', windowsHide: true }
      );
      return Boolean(
        rootOut && rootOut.includes('AuraSyncVault') &&
        lockOut && lockOut.includes('2_VaultLock') &&
        hideOut && hideOut.includes('3_VaultHide') &&
        restoreOut && restoreOut.includes('6_VaultRestore')
      );
    } catch (_) {
      return false;
    }
  }

  getStatus() {
    const isSystemRegistered = this.isRegistered();
    const settingEnabled = db.getSetting('context_menu_enabled');
    return {
      enabled: settingEnabled !== 'false' && isSystemRegistered,
      isRegistered: isSystemRegistered
    };
  }

  buildShellMenuBlock(baseKey, targetToken, escExe, escIcon, labels) {
    return `[${baseKey}]
"MUIVerb"="AuraSync ☁️"
"SubCommands"=""
"Icon"="${escIcon}"

[${baseKey}\\shell\\1_Sync]
"MUIVerb"="${labels.sync}"
"Icon"="${escIcon}"

[${baseKey}\\shell\\1_Sync\\command]
@="\\"${escExe}\\" --sync \\"${targetToken}\\""

[${baseKey}\\shell\\2_VaultLock]
"MUIVerb"="${labels.lock}"
"Icon"="${escIcon}"

[${baseKey}\\shell\\2_VaultLock\\command]
@="\\"${escExe}\\" --vault-lock \\"${targetToken}\\""

[${baseKey}\\shell\\3_VaultHide]
"MUIVerb"="${labels.hide}"
"Icon"="${escIcon}"

[${baseKey}\\shell\\3_VaultHide\\command]
@="\\"${escExe}\\" --vault-hide \\"${targetToken}\\""

[${baseKey}\\shell\\4_VaultLockHide]
"MUIVerb"="${labels.lockHide}"
"Icon"="${escIcon}"

[${baseKey}\\shell\\4_VaultLockHide\\command]
@="\\"${escExe}\\" --vault-lock-hide \\"${targetToken}\\""

[${baseKey}\\shell\\5_DeleteBoth]
"MUIVerb"="${labels.deleteBoth}"

[${baseKey}\\shell\\5_DeleteBoth\\command]
@="\\"${escExe}\\" --delete-both \\"${targetToken}\\""

[${baseKey}\\shell\\6_VaultRestore]
"MUIVerb"="${labels.restore}"
"Icon"="${escIcon}"

[${baseKey}\\shell\\6_VaultRestore\\command]
@="\\"${escExe}\\" --vault-restore-target \\"${targetToken}\\""`;
  }

  async register() {
    if (process.platform !== 'win32') return { success: false, error: 'Not Windows' };

    const exePath = this.getExePath();
    const iconPath = this.getIconPath();

    const escExe = exePath.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    const escIcon = iconPath.replace(/\\/g, '\\\\');

    const fileBlock = this.buildShellMenuBlock(
      'HKEY_CURRENT_USER\\Software\\Classes\\*\\shell\\AuraSyncVault',
      '%1',
      escExe,
      escIcon,
      {
        sync: '☁️ مزامنة سريعة مع السحابة',
        lock: '🔒 قفل وتشفير الملف في الخزنة',
        hide: '👁️ إخفاء الملف في الخزنة',
        lockHide: '🛡️ قفل وإخفاء نهائي (الحماية القصوى)',
        deleteBoth: '🗑️ حذف نهائي (من الجهاز والسحابة معاً)',
        restore: '🔓 إلغاء القفل أو الإخفاء (إرجاع لطبيعي)'
      }
    );

    const dirBlock = this.buildShellMenuBlock(
      'HKEY_CURRENT_USER\\Software\\Classes\\Directory\\shell\\AuraSyncVault',
      '%1',
      escExe,
      escIcon,
      {
        sync: '☁️ مزامنة المجلد مع AuraSync',
        lock: '🔒 قفل وتشفير المجلد في الخزنة',
        hide: '👁️ إخفاء المجلد في الخزنة',
        lockHide: '🛡️ قفل وإخفاء المجلد نهائياً (الحماية القصوى)',
        deleteBoth: '🗑️ حذف نهائي (من الجهاز والسحابة معاً)',
        restore: '🔓 إلغاء القفل أو الإخفاء (إرجاع لطبيعي)'
      }
    );

    const bgBlock = this.buildShellMenuBlock(
      'HKEY_CURRENT_USER\\Software\\Classes\\Directory\\Background\\shell\\AuraSyncVault',
      '%V',
      escExe,
      escIcon,
      {
        sync: '☁️ مزامنة هذا المجلد مع AuraSync',
        lock: '🔒 قفل وتشفير هذا المجلد',
        hide: '👁️ إخفاء هذا المجلد في الخزنة',
        lockHide: '🛡️ قفل وإخفاء هذا المجلد نهائياً',
        deleteBoth: '🗑️ حذف نهائي لهذا المجلد (من الجهاز والسحابة معاً)',
        restore: '🔓 إلغاء القفل أو استعادة المخفي (فتح الخزنة)'
      }
    );

    this.cleanLegacyVaultKeys();

    const regContent = `Windows Registry Editor Version 5.00

${fileBlock}

${dirBlock}

${bgBlock}

[HKEY_CURRENT_USER\\Software\\Classes\\.aura]
@="AuraSync.VaultFile"
"Content Type"="application/x-aurasync-vault"
"PerceivedType"="document"

[HKEY_CURRENT_USER\\Software\\Classes\\AuraSync.VaultFile]
@="ملف AuraSync مقفل ومحمي"
"FriendlyTypeName"="ملف AuraSync مقفل ومحمي"

[HKEY_CURRENT_USER\\Software\\Classes\\AuraSync.VaultFile\\DefaultIcon]
@="${escIcon},0"

[HKEY_CURRENT_USER\\Software\\Classes\\AuraSync.VaultFile\\shell\\open]
@="فك قفل وتشغيل الملف"
"MUIVerb"="🔓 فك قفل وتشغيل الملف"

[HKEY_CURRENT_USER\\Software\\Classes\\AuraSync.VaultFile\\shell\\open\\command]
@="\\"${escExe}\\" --vault-open \\"%1\\""

[HKEY_CURRENT_USER\\Software\\Classes\\AuraSync.VaultFile\\shell\\restore]
@="إلغاء القفل وإرجاعه لطبيعي"
"MUIVerb"="🔓 إلغاء القفل وإرجاعه لطبيعي"

[HKEY_CURRENT_USER\\Software\\Classes\\AuraSync.VaultFile\\shell\\restore\\command]
@="\\"${escExe}\\" --vault-restore \\"%1\\""
`;

    const tempDir = (app && typeof app.getPath === 'function') ? app.getPath('temp') : os.tmpdir();
    const regFilePath = path.join(tempDir, `aurasync_vault_${Date.now()}.reg`);

    try {
      // Windows reg import expects UTF-16LE with BOM (\ufeff)
      fs.writeFileSync(regFilePath, '\ufeff' + regContent, { encoding: 'utf16le' });
      execFileSync('reg', ['import', regFilePath], { windowsHide: true });
      try { fs.unlinkSync(regFilePath); } catch (_) {}
      db.setSetting('context_menu_enabled', 'true');
      this.refreshShellIcons();
      return { success: true };
    } catch (e) {
      try { fs.unlinkSync(regFilePath); } catch (_) {}
      console.error('[ContextMenu] Failed to import reg file:', e.message);
      return { success: false, error: e.message };
    }
  }

  refreshShellIcons() {
    if (process.platform !== 'win32') return;
    try {
      const psScript = `
$code = @'
using System;
using System.Runtime.InteropServices;
public class ShellNotifier {
    [DllImport("shell32.dll")]
    public static extern void SHChangeNotify(int wEventId, int uFlags, IntPtr dwItem1, IntPtr dwItem2);
}
'@
Add-Type -TypeDefinition $code -ErrorAction SilentlyContinue
[ShellNotifier]::SHChangeNotify(0x08000000, 0x0000, [IntPtr]::Zero, [IntPtr]::Zero)
`;
      execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-InputFormat', 'None', '-Command', psScript], {
        windowsHide: true,
        timeout: 4000
      });
    } catch (_) {}
  }

  async unregister() {
    if (process.platform !== 'win32') return { success: false };

    try {
      execFileSync('reg', ['delete', 'HKCU\\Software\\Classes\\*\\shell\\AuraSyncVault', '/f'], { windowsHide: true });
    } catch (_) {}

    try {
      execFileSync('reg', ['delete', 'HKCU\\Software\\Classes\\Directory\\shell\\AuraSyncVault', '/f'], { windowsHide: true });
    } catch (_) {}

    try {
      execFileSync('reg', ['delete', 'HKCU\\Software\\Classes\\Directory\\Background\\shell\\AuraSyncVault', '/f'], { windowsHide: true });
    } catch (_) {}

    try {
      execFileSync('reg', ['delete', 'HKCU\\Software\\Classes\\.aura', '/f'], { windowsHide: true });
    } catch (_) {}

    try {
      execFileSync('reg', ['delete', 'HKCU\\Software\\Classes\\AuraSync.VaultFile', '/f'], { windowsHide: true });
    } catch (_) {}

    db.setSetting('context_menu_enabled', 'false');
    this.refreshShellIcons();
    return { success: true };
  }

  cleanLegacyVaultKeys() {
    if (process.platform !== 'win32') return;
    const legacySubKeys = ['1' + '_Lock', '2' + '_Hide', '3' + '_LockHide', '2' + '_Lock', '4' + '_Hide', '2_DeleteBoth'];
    const roots = [
      'HKCU\\Software\\Classes\\*\\shell\\AuraSyncVault\\shell',
      'HKCU\\Software\\Classes\\Directory\\shell\\AuraSyncVault\\shell',
      'HKCU\\Software\\Classes\\Directory\\Background\\shell\\AuraSyncVault\\shell'
    ];
    for (const root of roots) {
      for (const sub of legacySubKeys) {
        try {
          execFileSync('reg', ['delete', `${root}\\${sub}`, '/f'], { windowsHide: true, stdio: 'ignore' });
        } catch (_) {}
      }
    }
  }

  async setEnabled(enable) {
    if (enable) {
      return this.register();
    } else {
      return this.unregister();
    }
  }
}

module.exports = new ContextMenuManager();
