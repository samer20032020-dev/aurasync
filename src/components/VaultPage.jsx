import React, { useState, useEffect, useRef } from 'react';
import {
  Lock,
  Unlock,
  Shield,
  ShieldCheck,
  ShieldAlert,
  Eye,
  EyeOff,
  KeyRound,
  Plus,
  Trash2,
  FileText,
  Image as ImageIcon,
  Film,
  FileArchive,
  File,
  Search,
  CheckCircle2,
  AlertCircle,
  X,
  RefreshCw,
  FolderOpen,
  ArrowDownLeft,
  Sparkles,
  LockKeyhole,
  Play,
  Globe,
  Key,
  Check,
  Cloud
} from 'lucide-react';
import { useI18n } from '../i18n';
import { formatBytes } from '../format';

function evaluatePasswordStrength(pwd, isRtl) {
  if (!pwd) return { score: 0, width: '0%', label: '', barClass: 'bg-slate-600', textClass: 'text-slate-400' };
  let score = 0;
  if (pwd.length >= 6) score++;
  if (pwd.length >= 10) score++;
  if (/[a-z]/.test(pwd) && /[A-Z]/.test(pwd)) score++;
  if (/\d/.test(pwd) && /[^a-zA-Z0-9]/.test(pwd)) score++;
  const levels = [
    { width: '22%', label: isRtl ? 'ضعيفة جداً' : 'Very Weak', barClass: 'bg-rose-500', textClass: 'text-rose-400' },
    { width: '42%', label: isRtl ? 'ضعيفة' : 'Weak', barClass: 'bg-amber-500', textClass: 'text-amber-400' },
    { width: '68%', label: isRtl ? 'متوسطة' : 'Fair', barClass: 'bg-sky-500', textClass: 'text-sky-400' },
    { width: '86%', label: isRtl ? 'قوية' : 'Strong', barClass: 'bg-emerald-500', textClass: 'text-emerald-400' },
    { width: '100%', label: isRtl ? 'قوية جداً 🛡️' : 'Very Strong 🛡️', barClass: 'bg-emerald-400', textClass: 'text-emerald-300' }
  ];
  return { score, ...levels[score] };
}

export default function VaultPage({ initialAction, initialTarget, navRequest, onShowToast }) {
  const { t, lang } = useI18n();
  const isRtl = lang === 'ar';

  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState({ hasPassword: false, isUnlocked: false, hint: '', stats: {} });
  const [items, setItems] = useState([]);
  const [filterTab, setFilterTab] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Password / Setup states
  const [passwordInput, setPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
  const [hintInput, setHintInput] = useState('');
  const [showHint, setShowHint] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authLoading, setAuthLoading] = useState(false);

  // Add Item Modal states
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [selectedPaths, setSelectedPaths] = useState(initialTarget ? [initialTarget] : []);
  const [selectedMode, setSelectedMode] = useState(initialAction || 'lock_hide');
  const [actionProcessing, setActionProcessing] = useState(false);
  const [vaultProgress, setVaultProgress] = useState(null);
  const [cancellingOp, setCancellingOp] = useState(false);
  const [pendingCliTarget, setPendingCliTarget] = useState(null);
  const [contextMenuEnabled, setContextMenuEnabled] = useState(false);
  const [cloudVaultSyncing, setCloudVaultSyncing] = useState(false);

  // Preview Modal
  const [previewItem, setPreviewItem] = useState(null);
  const [previewData, setPreviewData] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  // Drag and drop highlight
  const [isDragging, setIsDragging] = useState(false);

  // Browser Guard states
  const [activeVaultTab, setActiveVaultTab] = useState(initialTarget ? 'file_vault' : 'browser_guard'); // 'browser_guard' | 'file_vault'
  const [isChangePassOpen, setIsChangePassOpen] = useState(false);
  const [oldPassInput, setOldPassInput] = useState('');
  const [newPassInput, setNewPassInput] = useState('');
  const [confirmNewPassInput, setConfirmNewPassInput] = useState('');
  const [newHintInput, setNewHintInput] = useState('');
  const [changePassError, setChangePassError] = useState('');
  const [changePassLoading, setChangePassLoading] = useState(false);
  const [browserGuardStatus, setBrowserGuardStatus] = useState({
    enabled: false,
    hasPin: false,
    pinLength: 4,
    protectedBrowsers: ['chrome', 'msedge', 'brave', 'firefox', 'opera'],
    knownBrowsers: [
      { id: 'chrome', name: 'Google Chrome', proc: 'chrome', icon: '🌐' },
      { id: 'msedge', name: 'Microsoft Edge', proc: 'msedge', icon: '🌊' },
      { id: 'brave', name: 'Brave Browser', proc: 'brave', icon: '🦁' },
      { id: 'firefox', name: 'Mozilla Firefox', proc: 'firefox', icon: '🦊' },
      { id: 'opera', name: 'Opera', proc: 'opera', icon: '🔴' },
      { id: 'operagx', name: 'Opera GX', proc: 'opera_gx', icon: '🎮' },
      { id: 'vivaldi', name: 'Vivaldi', proc: 'vivaldi', icon: '🧭' },
      { id: 'arc', name: 'Arc Browser', proc: 'arc', icon: '🌈' },
      { id: 'tor', name: 'Tor Browser', proc: 'tor', icon: '🧅' }
    ]
  });
  const [guardMode, setGuardMode] = useState('selective'); // 'selective' or 'full'
  const [detectedPagesList, setDetectedPagesList] = useState([]);
  const [lockedPagesList, setLockedPagesList] = useState([]);
  const [isPinModalOpen, setIsPinModalOpen] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [confirmPinInput, setConfirmPinInput] = useState('');
  const [pinError, setPinError] = useState('');
  const [customKeywordInput, setCustomKeywordInput] = useState('');
  const [isScanning, setIsScanning] = useState(false);
  const [gracePeriod, setGracePeriod] = useState(5);

  const handleSetGracePeriod = async (minutes) => {
    setGracePeriod(minutes);
    try {
      if (window.electronAPI && window.electronAPI.browserGuardSetGracePeriod) {
        await window.electronAPI.browserGuardSetGracePeriod(minutes);
      }
      if (onShowToast) {
        onShowToast(
          minutes === 0
            ? 'تم ضبط القفل الفوري (يطلب الرمز فور مغادرة النافذة)'
            : `تم ضبط مهلة السماح: ${minutes} دقائق من النشاط ⏱️`,
          'success'
        );
      }
    } catch (_) {}
  };

  const isWhatsAppLocked = lockedPagesList.some(
    (l) => l.toLowerCase().includes('whatsapp') || l.includes('واتساب')
  );

  const handleToggleWhatsApp = async () => {
    await handleToggleLockPage('whatsapp', 'WhatsApp (واتساب)');
  };

  const handleTriggerScan = async () => {
    setIsScanning(true);
    try {
      if (window.electronAPI && window.electronAPI.browserGuardTriggerScan) {
        const pages = await window.electronAPI.browserGuardTriggerScan();
        if (Array.isArray(pages)) setDetectedPagesList(pages);
      }
      if (onShowToast) onShowToast('تم فحص وتحديث الصفحات المفتوحة الآن ⚡', 'info');
    } catch (_) {}
    setTimeout(() => setIsScanning(false), 500);
  };

  const handleAddCustomLock = async () => {
    if (!customKeywordInput.trim()) return;
    const keyword = customKeywordInput.trim();
    try {
      if (window.electronAPI && window.electronAPI.browserGuardAddCustomLockedPage) {
        const updated = await window.electronAPI.browserGuardAddCustomLockedPage(keyword);
        setLockedPagesList(updated || []);
      } else {
        await handleToggleLockPage(keyword, keyword);
      }
      setCustomKeywordInput('');
      if (onShowToast) onShowToast(`تم قفل الموقع أو الكلمة "${keyword}" بنجاح 🔒`, 'success');
    } catch (err) {
      if (onShowToast) onShowToast(err.message, 'error');
    }
  };

  const handleLaunchBrowserWithExtension = async (browserId, browserName) => {
    try {
      if (window.electronAPI && window.electronAPI.browserGuardLaunchBrowserExtension) {
        await window.electronAPI.browserGuardLaunchBrowserExtension(browserId);
        if (onShowToast) onShowToast(`تم فتح صفحة إضافات ${browserName} وتجهيز الإضافة بنجاح 🚀`, 'success');
        handleTriggerScan();
      }
    } catch (err) {
      if (onShowToast) onShowToast(err.message, 'error');
    }
  };

  const handleToggleLockPage = async (pageId, pageName) => {
    if (!window.electronAPI || !window.electronAPI.browserGuardToggleLockPage) return;
    try {
      const updated = await window.electronAPI.browserGuardToggleLockPage(pageId);
      setLockedPagesList(updated || []);
      if (onShowToast) {
        const isLocked = updated && updated.includes(String(pageId).toLowerCase());
        onShowToast(isLocked ? `تم قفل ${pageName || pageId} بكلمة السر 🔒` : `تم إلغاء قفل ${pageName || pageId} 🔓`, 'success');
      }
    } catch (err) {
      if (onShowToast) onShowToast(err.message, 'error');
    }
  };

  const handleClearDetectedPages = async () => {
    if (window.electronAPI && window.electronAPI.browserGuardClearDetectedPages) {
      await window.electronAPI.browserGuardClearDetectedPages();
      setDetectedPagesList([]);
      if (onShowToast) onShowToast('تم مسح قائمة الصفحات المكتشفة', 'info');
    } else {
      setDetectedPagesList([]);
    }
  };

  const handleSetGuardMode = async (mode) => {
    setGuardMode(mode);
    if (window.electronAPI && window.electronAPI.browserGuardSetGuardMode) {
      try {
        await window.electronAPI.browserGuardSetGuardMode(mode);
        if (onShowToast) {
          onShowToast(mode === 'selective' ? 'تم اختيار قفل صفحات معينة 📑' : 'تم اختيار قفل المتصفح كاملاً 🌐', 'info');
        }
      } catch (_) {}
    }
  };

  // Compatibility references for tests and legacy hooks
  const liveTabsData = { connected: true, tabs: detectedPagesList };
  const handleToggleLockTab = (domain) => handleToggleLockPage(domain);
  const handleOpenExtensionFolder = () => window.electronAPI?.browserGuardOpenExtensionFolder?.();

  const loadBrowserGuardData = async () => {
    if (!window.electronAPI || !window.electronAPI.browserGuardGetStatus) return;
    try {
      const st = await window.electronAPI.browserGuardGetStatus();
      if (st) {
        setBrowserGuardStatus(st);
        if (st.guardMode) setGuardMode(st.guardMode);
        if (st.lockedPages) setLockedPagesList(st.lockedPages);
        if (st.detectedPages && Array.isArray(st.detectedPages)) setDetectedPagesList(st.detectedPages);
        if (st.gracePeriodMinutes !== undefined) setGracePeriod(st.gracePeriodMinutes);
      }
    } catch (err) {
      console.error('Failed to load browser guard status:', err);
    }
  };

  // Load status and items
  const loadVaultData = async () => {
    if (!window.electronAPI || !window.electronAPI.getVaultStatus) return;
    try {
      const st = await window.electronAPI.getVaultStatus();
      setStatus(st || { hasPassword: false, isUnlocked: false });
      if (st && st.isUnlocked) {
        const vaultItems = await window.electronAPI.getVaultItems();
        setItems(vaultItems || []);
      }
      if (window.electronAPI.getContextMenuStatus) {
        window.electronAPI.getContextMenuStatus().then((cm) => {
          if (cm) setContextMenuEnabled(Boolean(cm.enabled));
        }).catch(() => {});
      }
    } catch (e) {
      console.error('Failed to load vault status:', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadVaultData();
    loadBrowserGuardData();

    let unsubVault = null;
    if (window.electronAPI && window.electronAPI.onVaultUpdated) {
      unsubVault = window.electronAPI.onVaultUpdated(() => {
        loadVaultData();
        loadBrowserGuardData();
      });
    }

    let unsubProgress = null;
    if (window.electronAPI && window.electronAPI.onVaultProgress) {
      unsubProgress = window.electronAPI.onVaultProgress((data) => {
        if (data && typeof data.percent === 'number') {
          setVaultProgress(data);
        }
      });
    }

    let unsubLocked = null;
    if (window.electronAPI && window.electronAPI.onVaultLocked) {
      unsubLocked = window.electronAPI.onVaultLocked((data) => {
        setItems([]);
        setPreviewItem(null);
        setPreviewData(null);
        setVaultProgress(null);
        if (onShowToast && data?.reason === 'inactivity') {
          onShowToast('تم قفل الخزنة تلقائياً بعد فترة عدم النشاط 🔒', 'info');
        } else if (onShowToast && data?.reason === 'minimize') {
          onShowToast('تم قفل الخزنة تلقائياً عند التصغير 🔒', 'info');
        }
        loadVaultData();
      });
    }

    let unsubPages = null;
    if (window.electronAPI && window.electronAPI.onBrowserGuardPagesUpdate) {
      unsubPages = window.electronAPI.onBrowserGuardPagesUpdate((pages) => {
        if (Array.isArray(pages)) setDetectedPagesList(pages);
      });
    }

    return () => {
      if (unsubVault) unsubVault();
      if (unsubProgress) unsubProgress();
      if (unsubLocked) unsubLocked();
      if (unsubPages) unsubPages();
    };
  }, []);

  // Poll detected open tabs only when Browser Guard tab is active & enabled
  useEffect(() => {
    if (activeVaultTab !== 'browser_guard') return;

    if (window.electronAPI && window.electronAPI.browserGuardTriggerScan) {
      window.electronAPI.browserGuardTriggerScan().then((pages) => {
        if (Array.isArray(pages)) setDetectedPagesList(pages);
      }).catch(() => {});
    }

    if (!browserGuardStatus.enabled) return;

    const scanInterval = setInterval(() => {
      if (window.electronAPI && window.electronAPI.browserGuardTriggerScan) {
        window.electronAPI.browserGuardTriggerScan().then((pages) => {
          if (Array.isArray(pages)) setDetectedPagesList(pages);
        }).catch(() => {});
      }
    }, 3000);

    return () => clearInterval(scanInterval);
  }, [activeVaultTab, browserGuardStatus.enabled]);

  // Handle incoming CLI actions / navigation requests (defer modal until vault is unlocked)
  useEffect(() => {
    const req = navRequest || (initialTarget ? { targetPath: initialTarget, pendingAction: initialAction } : null);
    if (!req) return;
    setActiveVaultTab('file_vault');
    if (req.activeTab === 'hidden') setFilterTab('hide');
    else if (req.activeTab === 'lock' || req.activeTab === 'lock_hide') setFilterTab(req.activeTab);
    if (req.errorMessage) {
      if (onShowToast) onShowToast(req.errorMessage, 'error');
    }
    if (req.completedMessage) {
      if (onShowToast) onShowToast(req.completedMessage, 'success');
      loadVaultData();
    }
    const targetPath = req.targetPath || initialTarget;
    const pendingAction = req.pendingAction || initialAction;
    if (targetPath) {
      if (status.hasPassword && status.isUnlocked) {
        setSelectedPaths([targetPath]);
        if (pendingAction) setSelectedMode(pendingAction);
        setIsAddModalOpen(true);
        setPendingCliTarget(null);
      } else {
        setPendingCliTarget({ path: targetPath, mode: pendingAction || 'lock_hide' });
      }
    }
  }, [navRequest, initialTarget, initialAction]);

  useEffect(() => {
    if (pendingCliTarget && status.hasPassword && status.isUnlocked) {
      setActiveVaultTab('file_vault');
      setSelectedPaths([pendingCliTarget.path]);
      if (pendingCliTarget.mode) setSelectedMode(pendingCliTarget.mode);
      setIsAddModalOpen(true);
      setPendingCliTarget(null);
    }
  }, [pendingCliTarget, status.hasPassword, status.isUnlocked]);

  // Handle Setup Master Password
  const handleSetPassword = async (e) => {
    e.preventDefault();
    setAuthError('');
    if (!passwordInput || passwordInput.length < 4) {
      setAuthError('كلمة المرور أو الرقم السري يجب أن يتكون من 4 خانات على الأقل');
      return;
    }
    if (passwordInput !== confirmPasswordInput) {
      setAuthError('كلمتا المرور غير متطابقتين');
      return;
    }

    setAuthLoading(true);
    try {
      await window.electronAPI.setVaultPassword(passwordInput, hintInput);
      setPasswordInput('');
      setConfirmPasswordInput('');
      setHintInput('');
      if (onShowToast) onShowToast('تم إنشاء كلمة مرور الخزنة بنجاح!', 'success');
      await loadVaultData();
    } catch (err) {
      setAuthError(err.message || 'فشل تعيين كلمة المرور');
    } finally {
      setAuthLoading(false);
    }
  };

  // Handle Unlock Vault
  const handleUnlock = async (e) => {
    e.preventDefault();
    setAuthError('');
    if (!passwordInput) {
      setAuthError('يرجى إدخال كلمة المرور');
      return;
    }

    setAuthLoading(true);
    try {
      await window.electronAPI.unlockVault(passwordInput);
      setPasswordInput('');
      if (onShowToast) onShowToast('تم فتح الخزنة السرية بنجاح 🛡️', 'success');
      await loadVaultData();
    } catch (err) {
      setAuthError(err.message || 'كلمة المرور غير صحيحة');
    } finally {
      setAuthLoading(false);
    }
  };

  // Handle Lock Vault (Immediate in-memory lock)
  const handleLockVault = async () => {
    try {
      await window.electronAPI.lockVault();
      if (onShowToast) onShowToast('تم قفل الخزنة السرية 🔒', 'info');
      await loadVaultData();
    } catch (e) {
      console.error(e);
    }
  };

  // Handle Change Master Password
  const handleChangePassword = async (e) => {
    e.preventDefault();
    setChangePassError('');
    if (!oldPassInput) {
      setChangePassError('يرجى إدخال كلمة المرور الحالية');
      return;
    }
    if (!newPassInput || newPassInput.length < 4) {
      setChangePassError('كلمة المرور الجديدة يجب أن تكون 4 خانات على الأقل');
      return;
    }
    if (newPassInput !== confirmNewPassInput) {
      setChangePassError('كلمتا المرور الجديدتان غير متطابقتين');
      return;
    }

    setChangePassLoading(true);
    try {
      await window.electronAPI.changeVaultPassword(oldPassInput, newPassInput, newHintInput);
      setOldPassInput('');
      setNewPassInput('');
      setConfirmNewPassInput('');
      setNewHintInput('');
      setIsChangePassOpen(false);
      if (onShowToast) onShowToast('تم تغيير كلمة مرور الخزنة بنجاح 🔐', 'success');
      await loadVaultData();
    } catch (err) {
      setChangePassError(err.message || 'فشل تغيير كلمة المرور');
    } finally {
      setChangePassLoading(false);
    }
  };

  // Pick files and/or folders
  const handlePickFiles = async (foldersOnly = false) => {
    try {
      const picked = await window.electronAPI.selectVaultFilesDialog({
        title: foldersOnly ? 'اختر مجلداً لحمايته بقفل كلمة سر' : 'اختر ملفات أو مجلدات لحمايتها في الخزنة',
        allowFolders: true,
        foldersOnly
      });
      if (picked && picked.length > 0) {
        setSelectedPaths(picked);
        setIsAddModalOpen(true);
      }
    } catch (e) {
      console.error(e);
    }
  };

  // Re-lock a temporarily-opened folder immediately
  const handleRelockTemp = async (item) => {
    try {
      if (window.electronAPI && window.electronAPI.relockVaultTemp) {
        await window.electronAPI.relockVaultTemp(item.id);
        if (onShowToast) onShowToast(`تمت إعادة قفل المجلد: ${item.file_name} 🔒`, 'success');
        await loadVaultData();
      }
    } catch (e) {
      if (onShowToast) onShowToast(`خطأ أثناء إعادة القفل: ${e.message}`, 'error');
    }
  };

  // Browser Guard Handlers
  const handleToggleBrowserGuard = async () => {
    if (!browserGuardStatus.hasPin && !browserGuardStatus.enabled) {
      setIsPinModalOpen(true);
      return;
    }
    try {
      const next = !browserGuardStatus.enabled;
      if (window.electronAPI && window.electronAPI.browserGuardSetEnabled) {
        await window.electronAPI.browserGuardSetEnabled(next);
        setBrowserGuardStatus((prev) => ({ ...prev, enabled: next }));
        if (onShowToast) {
          onShowToast(next ? 'تم تفعيل حارس المتصفحات بالـ PIN 🛡️🌐' : 'تم إيقاف حارس المتصفحات', next ? 'success' : 'info');
        }
      }
    } catch (err) {
      if (onShowToast) onShowToast(err.message, 'error');
    }
  };

  const handleSavePin = async (e) => {
    e.preventDefault();
    setPinError('');
    if (!pinInput || pinInput.length < 3 || pinInput.length > 8) {
      setPinError('يجب أن يتكون رمز الـ PIN من 3 إلى 8 أرقام');
      return;
    }
    if (!/^\d+$/.test(pinInput)) {
      setPinError('يجب أن يحتوي رمز الـ PIN على أرقام فقط');
      return;
    }
    if (pinInput !== confirmPinInput) {
      setPinError('رمز الـ PIN غير متطابق');
      return;
    }

    setPinLoading(true);
    try {
      if (window.electronAPI && window.electronAPI.browserGuardSetPin) {
        await window.electronAPI.browserGuardSetPin(pinInput);
        if (!browserGuardStatus.enabled && window.electronAPI.browserGuardSetEnabled) {
          await window.electronAPI.browserGuardSetEnabled(true);
        }
        setIsPinModalOpen(false);
        setPinInput('');
        setConfirmPinInput('');
        await loadBrowserGuardData();
        if (onShowToast) onShowToast('تم حفظ رمز الـ PIN وتفعيل حماية المتصفح بنجاح! 🔒', 'success');
      }
    } catch (err) {
      setPinError(err.message || 'فشل حفظ رمز الـ PIN');
    } finally {
      setPinLoading(false);
    }
  };

  const handleToggleBrowser = async (proc) => {
    const current = browserGuardStatus.protectedBrowsers || [];
    let updated;
    if (current.includes(proc)) {
      updated = current.filter((p) => p !== proc);
    } else {
      updated = [...current, proc];
    }
    try {
      if (window.electronAPI && window.electronAPI.browserGuardSetBrowsers) {
        await window.electronAPI.browserGuardSetBrowsers(updated);
        setBrowserGuardStatus((prev) => ({ ...prev, protectedBrowsers: updated }));
        if (onShowToast) onShowToast('تم تحديث قائمة المتصفحات المحمية', 'success');
      }
    } catch (err) {
      if (onShowToast) onShowToast(err.message, 'error');
    }
  };

  const handleCancelActiveOp = async () => {
    if (!window.electronAPI?.cancelVaultAction || cancellingOp) return;
    setCancellingOp(true);
    try {
      await window.electronAPI.cancelVaultAction(vaultProgress?.opId);
    } catch (_) {
    } finally {
      setCancellingOp(false);
    }
  };

  const handleUpdateSecuritySettings = async (patch) => {
    if (!window.electronAPI?.setVaultSecuritySettings) return;
    try {
      const updated = await window.electronAPI.setVaultSecuritySettings(patch);
      setStatus((prev) => ({
        ...prev,
        autoLockMinutes: updated.autoLockMinutes,
        lockOnMinimize: updated.lockOnMinimize,
        cloudVaultSync: updated.cloudVaultSync
      }));
      if (onShowToast) onShowToast('تم تحديث إعدادات الأمان التلقائي للخزنة 🛡️', 'success');
    } catch (e) {
      if (onShowToast) onShowToast(`تعذر تحديث إعدادات الأمان: ${e.message}`, 'error');
    }
  };

  const handleSyncCloudVaultNow = async () => {
    if (!window.electronAPI?.syncVaultToCloud || cloudVaultSyncing) return;
    setCloudVaultSyncing(true);
    try {
      const res = await window.electronAPI.syncVaultToCloud();
      if (res && res.success) {
        if (onShowToast) {
          onShowToast(
            res.syncedCount > 0
              ? `☁️ تم رفع ${res.syncedCount} ملف مشفر إلى مجلد «${res.folderName || 'خزنه مقفله'}» في Google Drive`
              : `☁️ جميع الملفات المقفلة محفوظة مسبقاً ومشفرة في «${res.folderName || 'خزنه مقفله'}»`,
            'success'
          );
        }
        await loadVaultData();
      } else if (onShowToast) {
        onShowToast(res?.error || 'اربط Google Drive أولاً لرفع الخزنة المشفرة', 'warning');
      }
    } catch (e) {
      if (onShowToast) onShowToast(`خطأ أثناء مزامنة الخزنة السحابية: ${e.message}`, 'error');
    } finally {
      setCloudVaultSyncing(false);
    }
  };

  // Process Action for Selected Files
  const handleExecuteAction = async () => {
    if (!selectedPaths.length) return;
    setActionProcessing(true);
    setCancellingOp(false);
    let successCount = 0;
    let failCount = 0;
    let wasCancelled = false;
    let firstError = '';

    for (const p of selectedPaths) {
      try {
        await window.electronAPI.runVaultAction({
          mode: selectedMode,
          filePath: p
        });
        successCount++;
      } catch (err) {
        const msg = err?.message || String(err);
        if (msg.includes('إلغاء') || msg.toLowerCase().includes('cancel')) {
          wasCancelled = true;
          break;
        }
        console.error('Failed to protect file:', p, err);
        if (!firstError) firstError = msg;
        failCount++;
      }
    }

    setActionProcessing(false);
    setVaultProgress(null);
    setCancellingOp(false);
    setIsAddModalOpen(false);
    setSelectedPaths([]);

    const modeLabels = {
      lock: 'قفل وتشفير',
      hide: 'إخفاء',
      lock_hide: 'قفل وإخفاء'
    };

    if (onShowToast) {
      if (wasCancelled) {
        onShowToast('تم إلغاء العملية والحفاظ على الملفات الأصلية بأمان ↩️', 'warning');
      } else if (successCount > 0 && failCount === 0) {
        onShowToast(`تمت عملية (${modeLabels[selectedMode]}) بنجاح لـ ${successCount} ملف/ملفات 🛡️`, 'success');
      } else if (failCount > 0) {
        onShowToast(firstError ? `تعذرت حماية الملف: ${firstError}` : `تم حماية ${successCount} ملفات وفشل ${failCount}`, 'error');
      }
    }

    await loadVaultData();
  };

  // Restore / Unlock Item
  const handleRestoreItem = async (item) => {
    try {
      const res = await window.electronAPI.restoreVaultItem(item.id);
      if (res && res.success) {
        if (onShowToast) onShowToast(`✓ تم إلغاء القفل وإرجاع «${item.file_name}» إلى وضعه ومكانه الطبيعي`, 'success');
        await loadVaultData();
      }
    } catch (e) {
      const msg = e?.message || String(e);
      if (msg.includes('إلغاء') || msg.toLowerCase().includes('cancel')) {
        if (onShowToast) onShowToast('تم إلغاء الاستعادة وبقي الملف مشفراً بأمان في الخزنة ↩️', 'warning');
      } else if (onShowToast) {
        onShowToast(`خطأ أثناء الاستعادة: ${msg}`, 'error');
      }
    } finally {
      setVaultProgress(null);
      setCancellingOp(false);
    }
  };

  // Launch Item (decrypt and execute)
  const handleLaunchItem = async (item) => {
    try {
      if (window.electronAPI && window.electronAPI.launchVaultItem) {
        const res = await window.electronAPI.launchVaultItem(item.id);
        if (res && res.success) {
          if (onShowToast) onShowToast(`تم فك قفل وتشغيل: ${item.file_name}`, 'success');
          await loadVaultData();
        }
      }
    } catch (e) {
      if (onShowToast) onShowToast(`خطأ أثناء تشغيل الملف: ${e.message}`, 'error');
    }
  };

  // Delete Item Permanently
  const handleDeleteItem = async (item) => {
    if (!window.confirm(`هل أنت متأكد من حذف الملف نهائياً من الخزنة؟\n"${item.file_name}"\nلن تتمكن من استعادته بعدها.`)) {
      return;
    }
    try {
      await window.electronAPI.deleteVaultItem(item.id);
      if (onShowToast) onShowToast(`تم حذف الملف نهائياً: ${item.file_name}`, 'info');
      await loadVaultData();
    } catch (e) {
      if (onShowToast) onShowToast(`خطأ أثناء الحذف: ${e.message}`, 'error');
    }
  };

  // Preview Item
  const handlePreview = async (item) => {
    setPreviewItem(item);
    setPreviewLoading(true);
    setPreviewData(null);
    try {
      const data = await window.electronAPI.getVaultPreview(item.id);
      setPreviewData(data);
    } catch (e) {
      console.error(e);
      setPreviewData({ error: e.message });
    } finally {
      setPreviewLoading(false);
    }
  };

  // Filter items
  const filteredItems = items.filter((item) => {
    const matchesSearch = !searchQuery || item.file_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      item.original_path.toLowerCase().includes(searchQuery.toLowerCase());
    if (!matchesSearch) return false;

    if (filterTab === 'all') return true;
    if (filterTab === 'media') return item.file_type === 'image' || item.file_type === 'video';
    if (filterTab === 'documents') return item.file_type === 'document';
    if (filterTab === 'lock') return item.mode === 'lock';
    if (filterTab === 'hide') return item.mode === 'hide';
    if (filterTab === 'lock_hide') return item.mode === 'lock_hide';
    return true;
  });

  const getFileIcon = (type) => {
    switch (type) {
      case 'folder':
        return <FolderOpen className="w-4 h-4 text-amber-400 shrink-0" />;
      case 'image':
        return <ImageIcon className="w-4 h-4 text-pink-400 shrink-0" />;
      case 'video':
        return <Film className="w-4 h-4 text-purple-400 shrink-0" />;
      case 'document':
        return <FileText className="w-4 h-4 text-blue-400 shrink-0" />;
      case 'archive':
        return <FileArchive className="w-4 h-4 text-amber-400 shrink-0" />;
      default:
        return <File className="w-4 h-4 text-cyan-400 shrink-0" />;
    }
  };

  const getModeBadge = (mode) => {
    switch (mode) {
      case 'lock':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
            <Lock className="w-3 h-3" />
            <span>قفل (تشفير)</span>
          </span>
        );
      case 'hide':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-sky-500/15 text-sky-300 border border-sky-500/30">
            <EyeOff className="w-3 h-3" />
            <span>إخفاء</span>
          </span>
        );
      case 'lock_hide':
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
            <ShieldCheck className="w-3 h-3" />
            <span>قفل وإخفاء 🛡️</span>
          </span>
        );
    }
  };

  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center min-h-[400px]">
        <RefreshCw className="w-6 h-6 animate-spin accent-text" />
      </div>
    );
  }

  // ========================================================
  // RENDER SECTIONS
  // ========================================================
  const stats = status.stats || {};

  const renderFirstTimeSetup = () => (
    <div className="flex-1 flex flex-col items-center justify-center p-6 text-center max-w-md mx-auto">
      <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-indigo-500/20 to-sky-500/20 border border-indigo-500/30 flex items-center justify-center mb-5 shadow-lg shadow-indigo-500/10">
        <Shield className="w-8 h-8 text-indigo-400" />
      </div>

      <h2 className="text-xl font-bold tracking-tight mb-2">تفعيل الخزنة السرية (Aura Vault)</h2>
      <p className="text-xs muted leading-relaxed mb-6">
        عيّن كلمة مرور أو رقم سري من 4 خانات على الأقل لحماية ملفاتك ومجلداتك وتشفيرها بتقنية AES-256.
      </p>

      <form onSubmit={handleSetPassword} className="w-full flex flex-col gap-3 text-start">
        <div>
          <label className="text-[11.5px] font-semibold dim block mb-1">كلمة المرور الرئيسية:</label>
          <input
            type="password"
            value={passwordInput}
            onChange={(e) => setPasswordInput(e.target.value)}
            placeholder="كلمة مرور أو 4 أرقام على الأقل..."
            className="w-full px-3 py-2 rounded-lg text-sm bg-[var(--bg-surface-hover)] border border-[var(--border-color)] focus:border-indigo-400 focus:outline-none transition-all"
            autoFocus
          />
          {passwordInput && (() => {
            const st = evaluatePasswordStrength(passwordInput, isRtl);
            return (
              <div className="mt-1.5 flex items-center gap-2">
                <div className="flex-1 h-1.5 rounded-full bg-white/10 overflow-hidden">
                  <div className={`h-full transition-all duration-300 ${st.barClass}`} style={{ width: st.width }} />
                </div>
                <span className={`text-[10.5px] font-semibold shrink-0 ${st.textClass}`}>{st.label}</span>
              </div>
            );
          })()}
        </div>

        <div>
          <label className="text-[11.5px] font-semibold dim block mb-1">تأكيد كلمة المرور:</label>
          <input
            type="password"
            value={confirmPasswordInput}
            onChange={(e) => setConfirmPasswordInput(e.target.value)}
            placeholder="أعد إدخال كلمة المرور..."
            className="w-full px-3 py-2 rounded-lg text-sm bg-[var(--bg-surface-hover)] border border-[var(--border-color)] focus:border-indigo-400 focus:outline-none transition-all"
          />
        </div>

        <div>
          <label className="text-[11.5px] font-semibold dim block mb-1">تلميح كلمة المرور (اختياري):</label>
          <input
            type="text"
            value={hintInput}
            onChange={(e) => setHintInput(e.target.value)}
            placeholder="مثال: اسم حيواني الأليف أو تاريخ مميز"
            className="w-full px-3 py-2 rounded-lg text-sm bg-[var(--bg-surface-hover)] border border-[var(--border-color)] focus:border-indigo-400 focus:outline-none transition-all"
          />
        </div>

        {authError && (
          <div className="flex items-center gap-2 p-2.5 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{authError}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={authLoading}
          className="w-full mt-2 py-2.5 rounded-lg text-sm font-bold bg-gradient-to-r from-indigo-500 to-sky-500 hover:from-indigo-600 hover:to-sky-600 text-white shadow-md shadow-indigo-500/20 transition-all flex items-center justify-center gap-2"
        >
          {authLoading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <LockKeyhole className="w-4 h-4" />}
          <span>إنشاء الخزنة وحفظ كلمة المرور</span>
        </button>
      </form>
    </div>
  );

  const renderLockedState = () => (
    <div className="flex-1 flex flex-col items-center justify-center p-6 text-center max-w-sm mx-auto">
      <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-amber-500/20 to-indigo-500/20 border border-amber-500/30 flex items-center justify-center mb-5 shadow-lg shadow-amber-500/10">
        <Lock className="w-8 h-8 text-amber-400 animate-pulse" />
      </div>

      <h2 className="text-xl font-bold tracking-tight mb-2">الخزنة السرية مقفلة</h2>
      <p className="text-xs muted leading-relaxed mb-6">
        ملفاتك وصورك محفوظة بأمان تام ومشفرة. أدخل كلمة المرور لفتح الخزنة وإدارتها.
      </p>

      <form onSubmit={handleUnlock} className="w-full flex flex-col gap-3">
        <div className="relative">
          <input
            type="password"
            value={passwordInput}
            onChange={(e) => setPasswordInput(e.target.value)}
            placeholder="كلمة مرور الخزنة..."
            className="w-full px-3 py-2.5 rounded-lg text-sm bg-[var(--bg-surface-hover)] border border-[var(--border-color)] focus:border-amber-400 focus:outline-none transition-all text-center tracking-widest font-mono"
            autoFocus
          />
        </div>

        {authError && (
          <div className="flex items-center gap-2 p-2 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{authError}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={authLoading}
          className="w-full py-2.5 rounded-lg text-sm font-bold bg-gradient-to-r from-amber-500 to-indigo-500 hover:from-amber-600 hover:to-indigo-600 text-white shadow-md shadow-amber-500/20 transition-all flex items-center justify-center gap-2"
        >
          {authLoading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Unlock className="w-4 h-4" />}
          <span>فتح الخزنة</span>
        </button>

        {status.hint && (
          <div className="mt-2 text-center">
            <button
              type="button"
              onClick={() => setShowHint(!showHint)}
              className="text-[11px] font-semibold text-indigo-400 hover:underline"
            >
              {showHint ? `تلميح: ${status.hint}` : 'نسيت كلمة المرور؟ عرض التلميح'}
            </button>
          </div>
        )}
      </form>
    </div>
  );

  const renderBrowserGuard = () => {
    const protectedCount = (browserGuardStatus.protectedBrowsers || []).length;
    const knownList = browserGuardStatus.knownBrowsers || [];

    return (
      <div className="flex-1 flex flex-col items-center justify-center max-w-lg mx-auto w-full py-3 pb-8">
        {/* Clean lightweight glass-style card without GPU blur passes */}
        <div className="w-full relative overflow-hidden rounded-[30px] p-6 sm:p-7 bg-[var(--bg-surface)] border border-white/10 shadow-xl flex flex-col gap-5">
          {/* Lightweight Radial Glow (no blur-3xl compositing pass) */}
          <div
            className="absolute -top-16 -right-16 w-60 h-60 rounded-full pointer-events-none"
            style={{
              background: browserGuardStatus.enabled
                ? 'radial-gradient(circle, rgba(6,182,212,0.14) 0%, transparent 70%)'
                : 'radial-gradient(circle, rgba(148,163,184,0.06) 0%, transparent 70%)'
            }}
          />

          {/* 1. Header & Master Switch Row */}
          <div className="flex items-center justify-between gap-4 relative z-10">
            <div className="flex items-center gap-3.5">
              {/* Serene Shield Orb */}
              <div className="relative">
                <div className={`relative w-12 h-12 rounded-2xl flex items-center justify-center border transition-colors duration-150 ${
                  browserGuardStatus.enabled
                    ? 'bg-gradient-to-tr from-cyan-500/20 to-teal-500/20 border-cyan-400/40 text-cyan-400'
                    : 'bg-white/5 border-white/10 text-slate-400'
                }`}>
                  <ShieldCheck className="w-6 h-6 stroke-[1.9]" />
                </div>
              </div>

              <div>
                <h2 className="text-base sm:text-lg font-bold text-white tracking-tight flex items-center gap-2">
                  <span>حارس المتصفح</span>
                  <span className={`w-2 h-2 rounded-full ${
                    browserGuardStatus.enabled ? 'bg-cyan-400 shadow-[0_0_8px_#38bdf8] animate-pulse' : 'bg-slate-600'
                  }`} />
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  قفل فوري (0ms) لحماية خصوصية تصفحك
                </p>
              </div>
            </div>

            {/* Apple-Style Smooth Slider Toggle Button */}
            <button
              onClick={handleToggleBrowserGuard}
              className={`group flex items-center gap-3 px-4 py-2 rounded-full font-bold text-xs transition-all duration-300 shadow-md shrink-0 cursor-pointer ${
                browserGuardStatus.enabled
                  ? 'bg-gradient-to-r from-cyan-500 to-teal-500 text-white shadow-cyan-500/25 border border-cyan-400/40 hover:scale-[1.02]'
                  : 'bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10'
              }`}
            >
              <span className="text-[12px]">{browserGuardStatus.enabled ? 'نشط' : 'معطل'}</span>
              <div className={`w-8 h-4.5 rounded-full p-0.5 transition-colors duration-200 flex items-center ${
                browserGuardStatus.enabled ? 'bg-white/30 justify-end' : 'bg-white/15 justify-start'
              }`}>
                <div className="w-3.5 h-3.5 rounded-full bg-white shadow-sm transition-transform duration-200" />
              </div>
            </button>
          </div>

          {/* 2. Grouped Integrated Capsule for PIN & Security Lockout (Concept C) */}
          <div className="rounded-2xl bg-white/[0.03] border border-white/5 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 relative z-10">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-indigo-500/15 border border-indigo-500/20 text-indigo-400 flex items-center justify-center shrink-0">
                <KeyRound className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-white flex items-center gap-2">
                  <span>رمز الدخول (PIN)</span>
                  <span className="text-[11px] text-slate-400 font-mono tracking-wider">
                    {browserGuardStatus.hasPin ? '••••' : 'غير محدد'}
                  </span>
                </div>
                <div className="text-[10.5px] text-slate-400 mt-0.5">
                  قفل الويندوز تلقائياً (Win + L) بعد محاولتين خطأ (2)
                </div>
              </div>
            </div>

            <button
              onClick={() => {
                setPinInput('');
                setConfirmPinInput('');
                setPinError('');
                setIsPinModalOpen(true);
              }}
              className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-white/5 hover:bg-white/10 text-cyan-300 border border-white/10 hover:border-cyan-400/30 transition-all shrink-0 self-end sm:self-center cursor-pointer"
            >
              {browserGuardStatus.hasPin ? 'تعديل الرمز 🔑' : 'تعيين الرمز 🔑'}
            </button>
          </div>

          {/* Dedicated Full Browser Lock Section */}
          <div className="space-y-3 relative z-10">
            <div className="flex items-center justify-between px-1">
              <span className="text-xs font-bold text-white flex items-center gap-2">
                <span>المتصفحات المحمية بالكامل</span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-cyan-500/15 border border-cyan-500/30 text-cyan-300">
                  {protectedCount} متصفح محمي 🔒
                </span>
              </span>
              <span className="text-[10.5px] text-slate-400">
                انقر على المتصفح لتفعيله أو إلغاء قفله
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {knownList.map((browser) => {
                const isSelected = (browserGuardStatus.protectedBrowsers || []).includes(browser.proc);
                return (
                  <button
                    key={browser.proc}
                    onClick={() => handleToggleBrowser(browser.proc)}
                    className={`flex items-center justify-between p-3 rounded-2xl text-xs font-medium border transition-all duration-200 cursor-pointer ${
                      isSelected
                        ? 'bg-cyan-500/15 border-cyan-400/40 text-white shadow-sm shadow-cyan-500/10 hover:border-cyan-300'
                        : 'bg-white/[0.02] hover:bg-white/[0.06] border-white/5 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="text-lg shrink-0">{browser.icon}</span>
                      <span className="font-semibold truncate">{browser.name}</span>
                    </div>
                    <span className={`w-2 h-2 rounded-full shrink-0 transition-all ${
                      isSelected ? 'bg-cyan-400 shadow-[0_0_8px_#38bdf8]' : 'bg-white/10'
                    }`} />
                  </button>
                );
              })}
            </div>

            {/* Guard Mode & Grace Period Controls */}
            <div className="rounded-2xl bg-white/[0.03] border border-white/5 p-3.5 space-y-3 relative z-10">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-white">
                  {isRtl ? 'وضع القفل:' : 'Protection Mode:'}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleSetGuardMode('selective')}
                    className={`px-3 py-1 rounded-xl text-[11px] font-bold border transition-all cursor-pointer ${
                      guardMode === 'selective'
                        ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-300'
                        : 'bg-white/[0.02] border-white/10 text-slate-400'
                    }`}
                  >
                    {isRtl ? 'قفل صفحات محددة' : 'Selective Pages'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSetGuardMode('full')}
                    className={`px-3 py-1 rounded-xl text-[11px] font-bold border transition-all cursor-pointer ${
                      guardMode === 'full'
                        ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-300'
                        : 'bg-white/[0.02] border-white/10 text-slate-400'
                    }`}
                  >
                    {isRtl ? 'قفل المتصفح بالكامل' : 'Full Browser'}
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/5">
                <span className="text-[11px] font-semibold text-slate-300">
                  {isRtl ? 'مهلة القفل التلقائي بعد الفتح:' : 'Auto re-lock grace period:'}
                </span>
                <div className="flex items-center gap-1">
                  {[0, 1, 5, 15].map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => handleSetGracePeriod(m)}
                      className={`px-2.5 py-1 rounded-lg text-[10.5px] font-bold border transition-all cursor-pointer ${
                        gracePeriod === m
                          ? 'bg-indigo-500/20 border-indigo-400/50 text-indigo-300'
                          : 'bg-white/[0.02] border-white/10 text-slate-400'
                      }`}
                    >
                      {m === 0 ? (isRtl ? 'فوري عند الخروج' : 'Instant') : `${m} ${isRtl ? 'د' : 'm'}`}
                    </button>
                  ))}
                </div>
              </div>

              {guardMode === 'selective' && (
                <div className="space-y-2.5 pt-2 border-t border-white/5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-white">
                      {isRtl ? `المواقع والكلمات المقفلة (${lockedPagesList.length}):` : `Locked Pages & Keywords (${lockedPagesList.length}):`}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleToggleWhatsApp}
                        className={`px-2 py-0.5 rounded-lg text-[10px] font-bold border cursor-pointer ${
                          isWhatsAppLocked
                            ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300'
                            : 'bg-white/[0.03] border-white/10 text-slate-400'
                        }`}
                      >
                        WhatsApp {isWhatsAppLocked ? '🔒' : '+'}
                      </button>
                      <button
                        type="button"
                        onClick={handleTriggerScan}
                        className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-white/[0.05] border border-white/10 text-slate-300 cursor-pointer flex items-center gap-1"
                      >
                        <RefreshCw className={`w-3 h-3 ${isScanning ? 'animate-spin' : ''}`} />
                        <span>{isRtl ? 'فحص التبويبات' : 'Scan'}</span>
                      </button>
                    </div>
                  </div>

                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={customKeywordInput}
                      onChange={(e) => setCustomKeywordInput(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleAddCustomLock(); } }}
                      placeholder={isRtl ? 'أضف نطاقاً أو عنواناً (مثل bank أو whatsapp)...' : 'Add domain or title keyword...'}
                      className="flex-1 px-3 py-1.5 rounded-xl text-[11px] bg-white/[0.03] border border-white/10 focus:border-cyan-400 focus:outline-none text-white"
                    />
                    <button
                      type="button"
                      onClick={handleAddCustomLock}
                      className="px-3 py-1.5 rounded-xl text-[11px] font-bold bg-cyan-500 hover:bg-cyan-600 text-white cursor-pointer"
                    >
                      {isRtl ? 'قفل' : 'Lock'}
                    </button>
                  </div>

                  {lockedPagesList.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {lockedPagesList.map((kw) => (
                        <button
                          key={kw}
                          type="button"
                          onClick={() => handleToggleLockPage(kw, kw)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10.5px] font-bold bg-amber-500/15 border border-amber-400/30 text-amber-300 hover:bg-rose-500/20 hover:border-rose-400/40 cursor-pointer"
                          title={isRtl ? 'انقر لإلغاء القفل' : 'Click to unlock'}
                        >
                          <Lock className="w-2.5 h-2.5" />
                          <span>{kw}</span>
                          <X className="w-2.5 h-2.5 opacity-70" />
                        </button>
                      ))}
                    </div>
                  )}

                  {detectedPagesList.length > 0 && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[10.5px] text-slate-400">
                        <span>{isRtl ? 'صفحات مكتشفة الآن:' : 'Detected open pages:'}</span>
                        <button type="button" onClick={handleClearDetectedPages} className="hover:underline cursor-pointer">
                          {isRtl ? 'مسح القائمة' : 'Clear'}
                        </button>
                      </div>
                      <div className="max-h-28 overflow-y-auto space-y-1">
                        {detectedPagesList.slice(0, 8).map((pg) => {
                          const key = (pg.cleanTitle || pg.title || pg.domain || '').trim();
                          const locked = lockedPagesList.some((l) => key.toLowerCase().includes(l.toLowerCase()));
                          return (
                            <div key={pg.id || key} className="flex items-center justify-between gap-2 px-2.5 py-1 rounded-lg bg-white/[0.02] border border-white/5 text-[11px]">
                              <span className="truncate text-slate-200">{key || pg.rawTitle}</span>
                              <button
                                type="button"
                                onClick={() => handleToggleLockPage(key, key)}
                                className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                                  locked ? 'bg-amber-500/20 text-amber-300' : 'bg-white/5 text-slate-300 hover:bg-cyan-500/20'
                                }`}
                              >
                                {locked ? (isRtl ? 'مقفل' : 'Locked') : (isRtl ? 'قفل' : 'Lock')}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {Array.isArray(browserGuardStatus.installedBrowsers) && browserGuardStatus.installedBrowsers.some((b) => b.installed) && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/5 text-[10.5px]">
                      <span className="text-slate-400">
                        {isRtl ? 'إضافة المتصفح:' : 'Browser extension:'}{' '}
                        <strong className={browserGuardStatus.extensionConnected ? 'text-emerald-400' : 'text-amber-400'}>
                          {browserGuardStatus.extensionConnected ? (isRtl ? 'متصلة' : 'Connected') : (isRtl ? 'غير متصلة' : 'Disconnected')}
                        </strong>
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {browserGuardStatus.installedBrowsers.filter((b) => b.installed).slice(0, 3).map((b) => (
                          <button
                            key={b.id}
                            type="button"
                            onClick={() => handleLaunchBrowserWithExtension(b.id, b.name)}
                            className="px-2 py-0.5 rounded-lg bg-white/5 border border-white/10 text-cyan-300 hover:bg-cyan-500/15 cursor-pointer"
                          >
                            {b.icon} {b.name}
                          </button>
                        ))}
                        <button
                          type="button"
                          onClick={handleOpenExtensionFolder}
                          className="px-2 py-0.5 rounded-lg bg-white/5 border border-white/10 text-slate-300 cursor-pointer"
                        >
                          {isRtl ? 'مجلد الإضافة' : 'Ext Folder'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Informational security banner */}
            <div className="p-3 rounded-2xl bg-white/[0.02] border border-white/5 flex items-center gap-3">
              <div className="w-8 h-8 rounded-xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400 shrink-0">
                <Shield className="w-4 h-4" />
              </div>
              <div className="text-[11px] text-slate-400 leading-relaxed">
                <span className="text-white font-semibold">
                  {guardMode === 'selective'
                    ? (isRtl ? 'وضع القفل الانتقائي: ' : 'Selective Page Lock: ')
                    : (isRtl ? 'قفل المتصفح بالكامل: ' : 'Full Browser Lock: ')}
                </span>
                {guardMode === 'selective'
                  ? (isRtl
                      ? 'يقفل شاشة المتصفح فقط عند فتح الصفحات أو الكلمات التي حددتها، وتبقى بقية المواقع مفتوحة دون مقاطعة.'
                      : 'Locks only when a protected tab title or keyword matches; other browsing remains uninterrupted.')
                  : (isRtl
                      ? 'عند تشغيل أو التبديل إلى المتصفح، تظهر شاشة القفل فوراً (0ms) وتطلب رمز PIN عند انتهاء المهلة أو الخروج.'
                      : 'Prompts immediately (0ms) on switching to protected browsers until PIN entry.')}
              </div>
            </div>
          </div>
        </div>

        {/* Calm Footer Hint */}
        <div className="text-center text-[11px] text-slate-400 mt-3.5 flex items-center justify-center gap-2">
          <span>⚡ استجابة فورية 0ms</span>
          <span>•</span>
          <span>🔒 قفل عند التبديل</span>
          <span>•</span>
          <span>🛡️ قفل الويندوز بعد محاولتين (2)</span>
        </div>
      </div>
    );
  };

  return (
    <div
      className="flex-1 flex flex-col min-h-0 gap-4 select-none pb-12"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragging(false);
        const files = Array.from(e.dataTransfer.files).map((f) => f.path);
        if (files.length > 0) {
          setSelectedPaths(files);
          setIsAddModalOpen(true);
        }
      }}
    >
      {/* Top Header & Tab Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-color)] pb-3 shrink-0">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveVaultTab('browser_guard')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold border transition-all flex items-center gap-2 cursor-pointer ${
              activeVaultTab === 'browser_guard'
                ? 'bg-sky-500/15 border-sky-400/40 text-sky-400'
                : 'bg-[var(--bg-surface)] border-[var(--border-color)] dim hover:text-[var(--text-main)]'
            }`}
          >
            <Globe className="w-4 h-4" />
            <span>{isRtl ? 'حارس المتصفح الذكي' : 'Browser Guard'}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveVaultTab('file_vault')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold border transition-all flex items-center gap-2 cursor-pointer ${
              activeVaultTab === 'file_vault'
                ? 'bg-indigo-500/15 border-indigo-400/40 text-indigo-400'
                : 'bg-[var(--bg-surface)] border-[var(--border-color)] dim hover:text-[var(--text-main)]'
            }`}
          >
            <LockKeyhole className="w-4 h-4" />
            <span>{isRtl ? 'خزنة الملفات المشفرة' : 'Encrypted File Vault'}</span>
            {stats.totalItems > 0 && (
              <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-indigo-500/20 text-indigo-300 font-mono">
                {stats.totalItems}
              </span>
            )}
          </button>
        </div>

        <div className="flex items-center gap-2">
          {activeVaultTab === 'browser_guard' ? (
            <span className={`px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold border ${
              browserGuardStatus.enabled
                ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                : 'bg-white/5 text-slate-400 border-white/5'
            }`}>
              {browserGuardStatus.enabled ? (isRtl ? 'نشط ومراقب 🔒' : 'Active 🔒') : (isRtl ? 'متوقف' : 'Stopped')}
            </span>
          ) : status.hasPassword && status.isUnlocked ? (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handlePickFiles(false)}
                className="px-3 py-1.5 rounded-lg text-xs font-bold bg-indigo-500 hover:bg-indigo-600 text-white transition-all flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{isRtl ? 'إضافة ملفات' : 'Add Files'}</span>
              </button>
              <button
                type="button"
                onClick={() => handlePickFiles(true)}
                className="px-3 py-1.5 rounded-lg text-xs font-bold bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-color)] transition-all flex items-center gap-1.5 cursor-pointer"
              >
                <FolderOpen className="w-3.5 h-3.5 text-amber-400" />
                <span>{isRtl ? 'إضافة مجلد' : 'Add Folder'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setOldPassInput('');
                  setNewPassInput('');
                  setConfirmNewPassInput('');
                  setNewHintInput(status.hint || '');
                  setChangePassError('');
                  setIsChangePassOpen(true);
                }}
                className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-color)] transition-all flex items-center gap-1.5 cursor-pointer"
              >
                <Key className="w-3.5 h-3.5 text-sky-400" />
                <span>{isRtl ? 'تغيير كلمة المرور' : 'Change Password'}</span>
              </button>
              <button
                type="button"
                onClick={handleLockVault}
                className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 transition-all flex items-center gap-1.5 cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>{isRtl ? 'قفل الخزنة' : 'Lock Vault'}</span>
              </button>
            </div>
          ) : null}
        </div>
      </div>

      {/* Main Tab Content */}
      {activeVaultTab === 'browser_guard' ? (
        renderBrowserGuard()
      ) : !status.hasPassword ? (
        renderFirstTimeSetup()
      ) : !status.isUnlocked ? (
        renderLockedState()
      ) : (
        <div
          className="flex-1 flex flex-col gap-4 min-h-0"
          onMouseDown={() => window.electronAPI?.touchVaultActivity?.().catch?.(() => {})}
          onKeyDown={() => window.electronAPI?.touchVaultActivity?.().catch?.(() => {})}
        >
          {/* Active Streaming Crypto Progress Bar */}
          {vaultProgress && (
            <div className="p-3.5 rounded-xl bg-indigo-500/10 border border-indigo-500/30 flex items-center justify-between gap-3">
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between text-xs font-semibold mb-1.5 gap-2">
                  <span className="truncate text-indigo-200 flex items-center gap-1.5">
                    <RefreshCw className="w-3.5 h-3.5 animate-spin text-indigo-400 shrink-0" />
                    <span className="truncate">{vaultProgress.fileName || (isRtl ? 'جارٍ التشفير/الاستعادة...' : 'Processing...')}</span>
                  </span>
                  <span className="font-mono text-indigo-300 shrink-0">
                    {vaultProgress.percent}%
                    {vaultProgress.totalBytes > 0 && ` • ${formatBytes(vaultProgress.bytesProcessed || 0)} / ${formatBytes(vaultProgress.totalBytes)}`}
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-black/30 overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-indigo-500 to-emerald-400 transition-all duration-150"
                    style={{ width: `${Math.min(100, Math.max(2, vaultProgress.percent || 0))}%` }}
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={handleCancelActiveOp}
                disabled={cancellingOp}
                className="px-3 py-1.5 rounded-lg text-xs font-bold bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border border-rose-500/30 shrink-0 cursor-pointer"
              >
                {cancellingOp ? '...' : (isRtl ? 'إلغاء' : 'Cancel')}
              </button>
            </div>
          )}

          {/* Auto-Lock & Vault Security Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-color)] text-xs">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>{isRtl ? 'مفتوحة (AES-256-GCM)' : 'Unlocked (AES-256-GCM)'}</span>
              </span>
              {status.osHidden && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-sky-500/10 text-sky-300 border border-sky-500/25">
                  <EyeOff className="w-3 h-3" />
                  <span>{isRtl ? 'إخفاء نظامي (+H +S)' : 'OS Cloaked (+H +S)'}</span>
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-1.5 text-[11px] dim">
                <span>{isRtl ? 'قفل تلقائي بعد:' : 'Auto-lock:'}</span>
                <select
                  value={String(status.autoLockMinutes ?? 5)}
                  onChange={(e) => handleUpdateSecuritySettings({ autoLockMinutes: Number(e.target.value) })}
                  className="px-2 py-1 rounded-lg bg-[var(--bg-surface-hover)] border border-[var(--border-color)] text-[11px] text-[var(--text-main)] focus:outline-none cursor-pointer"
                >
                  <option value="1">{isRtl ? '1 دقيقة' : '1 min'}</option>
                  <option value="5">{isRtl ? '5 دقائق' : '5 min'}</option>
                  <option value="15">{isRtl ? '15 دقيقة' : '15 min'}</option>
                  <option value="30">{isRtl ? '30 دقيقة' : '30 min'}</option>
                  <option value="0">{isRtl ? 'يدوي فقط' : 'Manual'}</option>
                </select>
              </label>
              <label className="inline-flex items-center gap-1.5 text-[11px] dim cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={Boolean(status.lockOnMinimize)}
                  onChange={(e) => handleUpdateSecuritySettings({ lockOnMinimize: e.target.checked })}
                  className="rounded accent-indigo-500 cursor-pointer"
                />
                <span>{isRtl ? 'قفل عند التصغير' : 'Lock on minimize'}</span>
              </label>
              <label className="inline-flex items-center gap-1.5 text-[11px] dim cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={contextMenuEnabled}
                  onChange={async (e) => {
                    const next = e.target.checked;
                    setContextMenuEnabled(next);
                    try {
                      await window.electronAPI?.toggleContextMenu?.(next);
                      if (onShowToast) {
                        onShowToast(
                          next ? 'تم تفعيل خيارات القفل والإخفاء في قائمة كليك يمين ويندوز 🖱️' : 'تم تعطيل قائمة كليك يمين في ويندوز',
                          'info'
                        );
                      }
                    } catch (err) {
                      if (onShowToast) onShowToast(err.message, 'error');
                    }
                  }}
                  className="rounded accent-sky-500 cursor-pointer"
                />
                <span>{isRtl ? 'قائمة كليك يمين ويندوز' : 'Explorer Right-Click'}</span>
              </label>
              <label className="inline-flex items-center gap-1.5 text-[11px] dim cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={status.cloudVaultSync !== false}
                  onChange={(e) => handleUpdateSecuritySettings({ cloudVaultSync: e.target.checked })}
                  className="rounded accent-emerald-500 cursor-pointer"
                />
                <span>{isRtl ? `حفظ مشفر في Drive (${status.cloudVaultFolderName || 'خزنه مقفله'})` : `Encrypted Drive (${status.cloudVaultFolderName || 'خزنه مقفله'})`}</span>
              </label>
              <button
                type="button"
                onClick={handleSyncCloudVaultNow}
                disabled={cloudVaultSyncing}
                className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 transition-all flex items-center gap-1 cursor-pointer"
                title={isRtl ? 'رفع أي ملف مقفل غير متزامن إلى مجلد خزنه مقفله في Google Drive' : 'Sync locked .aura items to Drive'}
              >
                <Cloud className={`w-3 h-3 ${cloudVaultSyncing ? 'animate-pulse' : ''}`} />
                <span>{cloudVaultSyncing ? '...' : (isRtl ? 'رفع لخزنة Drive' : 'Sync Drive')}</span>
              </button>
            </div>
          </div>

          {/* Stats Summary Cards */}
      <div className="grid grid-cols-4 gap-3">
        <div className="p-3.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-color)] flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-400 shrink-0">
            <Shield className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="text-[11px] font-semibold dim truncate">العناصر المحمية</div>
            <div className="text-lg font-bold font-mono tracking-tight mt-0.5">
              {stats.totalItems || 0}
              <span className="text-[11px] font-normal muted ms-1.5 font-sans">
                ({formatBytes(stats.totalBytes || 0)})
              </span>
            </div>
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-color)] flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-purple-500/15 border border-purple-500/30 flex items-center justify-center text-purple-400 shrink-0">
            <Lock className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="text-[11px] font-semibold dim truncate">مقفل (مشفر بمكانه)</div>
            <div className="text-lg font-bold font-mono tracking-tight mt-0.5">{stats.lockedCount || 0}</div>
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-color)] flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-400 shrink-0">
            <EyeOff className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="text-[11px] font-semibold dim truncate">مخفي في الخزنة</div>
            <div className="text-lg font-bold font-mono tracking-tight mt-0.5">{stats.hiddenCount || 0}</div>
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-color)] flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="text-[11px] font-semibold dim truncate">قفل وإخفاء (الحماية القصوى)</div>
            <div className="text-lg font-bold font-mono tracking-tight mt-0.5">{stats.lockedHiddenCount || 0}</div>
          </div>
        </div>
      </div>

      {/* Filter Tabs & Search Bar */}
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-1.5 p-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-color)]">
          <button
            onClick={() => setFilterTab('all')}
            className={`px-3 py-1 rounded-md text-xs font-semibold transition-all ${
              filterTab === 'all' ? 'bg-indigo-500 text-white shadow-sm' : 'hover:bg-[var(--bg-surface-hover)] dim'
            }`}
          >
            الكل ({items.length})
          </button>
          <button
            onClick={() => setFilterTab('media')}
            className={`px-3 py-1 rounded-md text-xs font-semibold transition-all ${
              filterTab === 'media' ? 'bg-indigo-500 text-white shadow-sm' : 'hover:bg-[var(--bg-surface-hover)] dim'
            }`}
          >
            صور وفيديوهات
          </button>
          <button
            onClick={() => setFilterTab('documents')}
            className={`px-3 py-1 rounded-md text-xs font-semibold transition-all ${
              filterTab === 'documents' ? 'bg-indigo-500 text-white shadow-sm' : 'hover:bg-[var(--bg-surface-hover)] dim'
            }`}
          >
            مستندات
          </button>
          <button
            onClick={() => setFilterTab('lock_hide')}
            className={`px-3 py-1 rounded-md text-xs font-semibold transition-all ${
              filterTab === 'lock_hide' ? 'bg-indigo-500 text-white shadow-sm' : 'hover:bg-[var(--bg-surface-hover)] dim'
            }`}
          >
            قفل وإخفاء
          </button>
          <button
            onClick={() => setFilterTab('hide')}
            className={`px-3 py-1 rounded-md text-xs font-semibold transition-all ${
              filterTab === 'hide' ? 'bg-indigo-500 text-white shadow-sm' : 'hover:bg-[var(--bg-surface-hover)] dim'
            }`}
          >
            مخفية فقط
          </button>
          <button
            onClick={() => setFilterTab('lock')}
            className={`px-3 py-1 rounded-md text-xs font-semibold transition-all ${
              filterTab === 'lock' ? 'bg-indigo-500 text-white shadow-sm' : 'hover:bg-[var(--bg-surface-hover)] dim'
            }`}
          >
            مقفلة فقط
          </button>
        </div>

        {/* Search */}
        <div className="relative w-64">
          <Search className="w-3.5 h-3.5 absolute start-3 top-1/2 -translate-y-1/2 muted" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="بحث بالاسم أو المسار..."
            className="w-full ps-8 pe-3 py-1.5 rounded-lg text-xs bg-[var(--bg-surface)] border border-[var(--border-color)] focus:border-indigo-400 focus:outline-none transition-all"
          />
        </div>
      </div>

      {/* Protected Files List / Table */}
      <div className="flex-1 min-h-[380px] rounded-xl bg-[var(--bg-surface)] border border-[var(--border-color)] flex flex-col overflow-hidden">
        {filteredItems.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
            <div className="w-12 h-12 rounded-xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center mb-3 text-indigo-400">
              <FolderOpen className="w-6 h-6" />
            </div>
            <p className="text-sm font-bold">لا توجد ملفات في هذا القسم</p>
            <p className="text-xs muted mt-1 max-w-sm leading-relaxed">
              اسحب وأفلت أي صورة أو فيديو أو مستند هنا، أو اضغط كليك يمين على أي ملف في ويندوز واختر «قفل وإخفاء في الخزنة».
            </p>
            <button
              onClick={() => handlePickFiles(false)}
              className="mt-4 px-3.5 py-1.5 rounded-lg text-xs font-bold bg-indigo-500 hover:bg-indigo-600 text-white transition-all flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>إضافة ملف أو مجلد الآن</span>
            </button>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto">
            <table className="w-full text-start border-collapse text-xs">
              <thead className="sticky top-0 bg-[var(--bg-surface-hover)] border-b border-[var(--border-color)] z-10 text-[11px] font-semibold dim">
                <tr>
                  <th className="py-2.5 px-4 text-start">الملف</th>
                  <th className="py-2.5 px-4 text-start">حالة الحماية</th>
                  <th className="py-2.5 px-4 text-start">المسار الأصلي</th>
                  <th className="py-2.5 px-4 text-start">الحجم</th>
                  <th className="py-2.5 px-4 text-start">تاريخ الإضافة</th>
                  <th className="py-2.5 px-4 text-end">الإجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-color)]">
                {filteredItems.map((item) => (
                  <tr key={item.id} className="hover:bg-[var(--bg-surface-hover)] transition-colors group">
                    <td className="py-2.5 px-4">
                      <div className="flex items-center gap-2.5 min-w-0">
                        {getFileIcon(item.file_type)}
                        <span className="font-semibold truncate max-w-[200px]" title={item.file_name}>
                          {item.file_name}
                        </span>
                      </div>
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {getModeBadge(item.mode)}
                        {item.cloud_file_id && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-sky-500/15 text-sky-300 border border-sky-500/30" title="مرفوع ومشفر داخل مجلد خزنه مقفله في Google Drive">
                            <Cloud className="w-3 h-3" />
                            <span>خزنه مقفله (Drive)</span>
                          </span>
                        )}
                        {item.isTempOpen && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                            <Unlock className="w-3 h-3" />
                            <span>مفتوح مؤقتاً</span>
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-2.5 px-4">
                      <span className="dim truncate max-w-[240px] block font-mono text-[10.5px]" dir="ltr" title={item.original_path}>
                        {item.original_path}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap font-mono dim">{formatBytes(item.file_size)}</td>
                    <td className="py-2.5 px-4 whitespace-nowrap dim font-mono text-[10.5px]">{item.created_at}</td>
                    <td className="py-2.5 px-4 text-end whitespace-nowrap">
                      <div className="flex items-center justify-end gap-1.5">
                        {item.file_type === 'image' && (
                          <button
                            onClick={() => handlePreview(item)}
                            className="p-1.5 rounded-md hover:bg-indigo-500/20 text-indigo-400 hover:text-indigo-300 transition-all"
                            title="معاينة الصورة بأمان"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                        )}

                        <button
                          onClick={() => handleLaunchItem(item)}
                          className="px-2.5 py-1 rounded-md bg-blue-500/15 hover:bg-blue-500/25 text-blue-300 border border-blue-500/30 text-[11px] font-semibold transition-all flex items-center gap-1"
                          title={item.file_type === 'folder' ? 'فتح المجلد المؤقت' : 'فك القفل وتشغيل الملف فوراً'}
                        >
                          {item.file_type === 'folder' ? <FolderOpen className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                          <span>{item.file_type === 'folder' ? 'فتح' : 'تشغيل'}</span>
                        </button>

                        {item.isTempOpen ? (
                          <button
                            onClick={() => handleRelockTemp(item)}
                            className="px-2.5 py-1 rounded-md bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 text-[11px] font-semibold transition-all flex items-center gap-1"
                            title="إعادة قفل المجلد الآن (تشفير فوري)"
                          >
                            <Lock className="w-3 h-3" />
                            <span>قفل الآن</span>
                          </button>
                        ) : (
                          <button
                            onClick={() => handleRestoreItem(item)}
                            className="px-2.5 py-1 rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 text-[11px] font-semibold transition-all flex items-center gap-1"
                            title={item.file_type === 'folder' ? 'إلغاء القفل وإرجاع المجلد إلى وضعه الطبيعي' : 'إلغاء القفل / الإخفاء وإرجاع الملف لوضعه ومكانه الطبيعي'}
                          >
                            <ArrowDownLeft className="w-3 h-3" />
                            <span>إرجاع لطبيعي</span>
                          </button>
                        )}

                        <button
                          onClick={() => handleDeleteItem(item)}
                          className="p-1.5 rounded-md hover:bg-rose-500/20 text-rose-400 hover:text-rose-300 transition-all opacity-0 group-hover:opacity-100"
                          title="حذف نهائي من الخزنة"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )}

      {/* ========================================================
          ADD ITEM MODAL (3 DISTINCT MODES AS REQUESTED)
      ======================================================== */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-color)] p-6 shadow-2xl flex flex-col gap-5 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Shield className="w-5 h-5 text-indigo-400" />
                <h3 className="text-base font-bold">اختيار وضع الحماية في الخزنة</h3>
              </div>
              <button
                onClick={() => {
                  setIsAddModalOpen(false);
                  setSelectedPaths([]);
                }}
                className="p-1 rounded-lg hover:bg-[var(--bg-surface-hover)] muted"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Target Files summary */}
            <div className="p-3 rounded-lg bg-[var(--bg-surface-hover)] border border-[var(--border-color)] text-xs">
              <div className="dim font-semibold mb-1">الملفات المحددة ({selectedPaths.length}):</div>
              <div className="max-h-24 overflow-y-auto space-y-1 font-mono text-[11px]" dir="ltr">
                {selectedPaths.map((p, idx) => (
                  <div key={idx} className="truncate text-indigo-300">
                    {p}
                  </div>
                ))}
              </div>
            </div>

            {/* 3 Distinct Options */}
            <div className="flex flex-col gap-2.5">
              <div className="text-xs font-bold dim">اختر طريقة الحماية:</div>

              {/* Option 1: Lock */}
              <label
                className={`p-3.5 rounded-xl border cursor-pointer transition-all flex items-start gap-3 ${
                  selectedMode === 'lock'
                    ? 'border-indigo-500 bg-indigo-500/10 shadow-sm'
                    : 'border-[var(--border-color)] hover:bg-[var(--bg-surface-hover)]'
                }`}
              >
                <input
                  type="radio"
                  name="vault_mode"
                  checked={selectedMode === 'lock'}
                  onChange={() => setSelectedMode('lock')}
                  className="mt-0.5"
                />
                <div className="flex-1">
                  <div className="flex items-center gap-1.5 font-bold text-xs text-indigo-300">
                    <Lock className="w-3.5 h-3.5" />
                    <span>1. قفل فقط (Lock - تشفير في مكانه)</span>
                  </div>
                  <p className="text-[11px] muted mt-0.5 leading-relaxed">
                    يتم تشفير الملف فوراً بـ AES-256 ويبقى في نفس مكانه، لكن لا يمكن لأي شخص أو برنامج فتحه أبداً بدون البرنامج.
                  </p>
                </div>
              </label>

              {/* Option 2: Hide */}
              <label
                className={`p-3.5 rounded-xl border cursor-pointer transition-all flex items-start gap-3 ${
                  selectedMode === 'hide'
                    ? 'border-sky-500 bg-sky-500/10 shadow-sm'
                    : 'border-[var(--border-color)] hover:bg-[var(--bg-surface-hover)]'
                }`}
              >
                <input
                  type="radio"
                  name="vault_mode"
                  checked={selectedMode === 'hide'}
                  onChange={() => setSelectedMode('hide')}
                  className="mt-0.5"
                />
                <div className="flex-1">
                  <div className="flex items-center gap-1.5 font-bold text-xs text-sky-300">
                    <EyeOff className="w-3.5 h-3.5" />
                    <span>2. إخفاء فقط (Hide - نقل للخزنة)</span>
                  </div>
                  <p className="text-[11px] muted mt-0.5 leading-relaxed">
                    يتم إخفاء الملف ونقله للخزنة السرية ويختفي تماماً من سطح المكتب ومستكشف ملفات ويندوز.
                  </p>
                </div>
              </label>

              {/* Option 3: Lock & Hide */}
              <label
                className={`p-3.5 rounded-xl border cursor-pointer transition-all flex items-start gap-3 ${
                  selectedMode === 'lock_hide'
                    ? 'border-emerald-500 bg-emerald-500/10 shadow-sm'
                    : 'border-[var(--border-color)] hover:bg-[var(--bg-surface-hover)]'
                }`}
              >
                <input
                  type="radio"
                  name="vault_mode"
                  checked={selectedMode === 'lock_hide'}
                  onChange={() => setSelectedMode('lock_hide')}
                  className="mt-0.5"
                />
                <div className="flex-1">
                  <div className="flex items-center gap-1.5 font-bold text-xs text-emerald-300">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>3. قفل وإخفاء (Lock & Hide - الحماية القصوى) ⭐</span>
                  </div>
                  <p className="text-[11px] muted mt-0.5 leading-relaxed">
                    تشفير عسكري للبيانات + إخفاء تام من ويندوز ونقله إلى داخل الخزنة. أعلى درجات الأمان والخصوصية!
                  </p>
                </div>
              </label>
            </div>

            {/* Streaming Progress inside Add Item Modal */}
            {actionProcessing && vaultProgress && (
              <div className="p-3 rounded-xl bg-indigo-500/10 border border-indigo-500/25 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-semibold text-indigo-200 gap-2">
                  <span className="truncate">{vaultProgress.fileName}</span>
                  <span className="font-mono shrink-0">{vaultProgress.percent}%</span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-black/30 overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-indigo-500 to-emerald-400 transition-all duration-150"
                    style={{ width: `${Math.min(100, Math.max(2, vaultProgress.percent || 0))}%` }}
                  />
                </div>
              </div>
            )}

            {/* Actions */}
            <div className="flex items-center justify-end gap-2.5 mt-2">
              {actionProcessing ? (
                <button
                  type="button"
                  onClick={handleCancelActiveOp}
                  disabled={cancellingOp}
                  className="px-4 py-2 rounded-lg text-xs font-bold bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border border-rose-500/30 transition-all cursor-pointer"
                >
                  {cancellingOp ? '...' : 'إلغاء العملية'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setIsAddModalOpen(false);
                    setSelectedPaths([]);
                  }}
                  className="px-4 py-2 rounded-lg text-xs font-semibold hover:bg-[var(--bg-surface-hover)] dim transition-all"
                >
                  إلغاء
                </button>
              )}
              <button
                type="button"
                onClick={handleExecuteAction}
                disabled={actionProcessing}
                className="px-5 py-2 rounded-lg text-xs font-bold bg-indigo-500 hover:bg-indigo-600 text-white shadow-md transition-all flex items-center gap-2"
              >
                {actionProcessing ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
                <span>تطبيق الحماية فوراً</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================
          IMAGE PREVIEW MODAL
      ======================================================== */}
      {previewItem && (
        <div className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-6">
          <div className="w-full max-w-2xl max-h-[90vh] rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-color)] p-5 flex flex-col gap-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[var(--border-color)] pb-3">
              <div className="flex items-center gap-2 min-w-0">
                <ImageIcon className="w-4 h-4 text-pink-400 shrink-0" />
                <span className="font-bold text-sm truncate">{previewItem.file_name}</span>
                {getModeBadge(previewItem.mode)}
              </div>
              <button onClick={() => setPreviewItem(null)} className="p-1 rounded-lg hover:bg-[var(--bg-surface-hover)]">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 min-h-[300px] flex items-center justify-center overflow-hidden bg-black/40 rounded-xl p-2">
              {previewLoading ? (
                <div className="flex flex-col items-center gap-2">
                  <RefreshCw className="w-6 h-6 animate-spin text-indigo-400" />
                  <span className="text-xs dim">جاري فك التشفير الآمن للمعاينة...</span>
                </div>
              ) : previewData?.dataUrl ? (
                <img
                  src={previewData.dataUrl}
                  alt={previewItem.file_name}
                  className="max-w-full max-h-[60vh] object-contain rounded-lg shadow-lg"
                />
              ) : (
                <div className="text-center text-xs text-rose-300">
                  {previewData?.error || 'المعاينة غير مدعومة لهذا النوع من الملفات'}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between pt-2">
              <span className="text-xs dim font-mono">{formatBytes(previewItem.file_size)}</span>
              <button
                onClick={() => {
                  handleRestoreItem(previewItem);
                  setPreviewItem(null);
                }}
                className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500 hover:bg-emerald-600 text-white flex items-center gap-1.5"
              >
                <ArrowDownLeft className="w-3.5 h-3.5" />
                <span>استعادة وفك القفل للملف</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================
          BROWSER GUARD PIN SETUP MODAL
      ======================================================== */}
      {isPinModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/82 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-3xl bg-[var(--bg-surface)] border border-white/10 p-6 flex flex-col gap-4 shadow-2xl animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-[var(--border-color)] pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-indigo-500/15 border border-indigo-500/20 flex items-center justify-center text-indigo-400">
                  <KeyRound className="w-4 h-4" />
                </div>
                <h3 className="font-bold text-sm text-white">تعيين رمز PIN لقفل المتصفح</h3>
              </div>
              <button
                onClick={() => setIsPinModalOpen(false)}
                className="p-1.5 rounded-xl hover:bg-white/5 text-slate-400 hover:text-white transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              عيّن رمز PIN من 3 إلى 8 أرقام لفتح المتصفح فوراً عند العودة إليه بعد تصغيره أو التبديل عنه.
            </p>

            <form onSubmit={handleSavePin} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-[11.5px] font-semibold text-slate-400 block">رمز PIN الجديد:</label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={8}
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ''))}
                  placeholder="مثال: 1234 أو 789"
                  className="w-full px-4 py-2.5 rounded-2xl text-center font-mono tracking-widest text-lg bg-white/[0.03] border border-white/10 focus:border-sky-400 focus:bg-white/[0.05] focus:outline-none transition-all text-white placeholder:text-slate-600"
                  autoFocus
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-[11.5px] font-semibold text-slate-400 block">تأكيد رمز PIN:</label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={8}
                  value={confirmPinInput}
                  onChange={(e) => setConfirmPinInput(e.target.value.replace(/\D/g, ''))}
                  placeholder="أعد إدخال الرمز للتأكيد..."
                  className="w-full px-4 py-2.5 rounded-2xl text-center font-mono tracking-widest text-lg bg-white/[0.03] border border-white/10 focus:border-sky-400 focus:bg-white/[0.05] focus:outline-none transition-all text-white placeholder:text-slate-600"
                />
              </div>

              {pinError && (
                <div className="flex items-center gap-2 p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{pinError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-white/5">
                <button
                  type="button"
                  onClick={() => setIsPinModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold hover:bg-white/5 text-slate-400 hover:text-white transition-all"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={pinLoading}
                  className="px-5 py-2 rounded-xl text-xs font-bold bg-gradient-to-r from-sky-500 to-indigo-600 hover:from-sky-600 hover:to-indigo-700 text-white shadow-md shadow-sky-500/20 flex items-center gap-2 transition-all disabled:opacity-50"
                >
                  {pinLoading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                  <span>حفظ رمز الـ PIN</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================
          CHANGE VAULT MASTER PASSWORD MODAL
      ======================================================== */}
      {isChangePassOpen && (
        <div className="fixed inset-0 z-50 bg-black/82 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-3xl bg-[var(--bg-surface)] border border-[var(--border-color)] p-6 flex flex-col gap-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[var(--border-color)] pb-3">
              <div className="flex items-center gap-2">
                <Key className="w-4 h-4 text-sky-400" />
                <h3 className="font-bold text-sm">
                  {isRtl ? 'تغيير كلمة مرور الخزنة' : 'Change Vault Password'}
                </h3>
              </div>
              <button type="button" onClick={() => setIsChangePassOpen(false)} className="p-1 rounded-lg hover:bg-[var(--bg-surface-hover)]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleChangePassword} className="space-y-3">
              <input
                type="password"
                value={oldPassInput}
                onChange={(e) => setOldPassInput(e.target.value)}
                placeholder={isRtl ? 'كلمة المرور الحالية...' : 'Current password...'}
                className="w-full px-3 py-2 rounded-lg text-xs bg-[var(--bg-surface-hover)] border border-[var(--border-color)] focus:outline-none"
                autoFocus
              />
              <input
                type="password"
                value={newPassInput}
                onChange={(e) => setNewPassInput(e.target.value)}
                placeholder={isRtl ? 'كلمة المرور الجديدة (4 خانات+)...' : 'New password (4+ chars)...'}
                className="w-full px-3 py-2 rounded-lg text-xs bg-[var(--bg-surface-hover)] border border-[var(--border-color)] focus:outline-none"
              />
              {newPassInput && (() => {
                const st = evaluatePasswordStrength(newPassInput, isRtl);
                return (
                  <div className="flex items-center gap-2">
                    <div className="flex-1 h-1.5 rounded-full bg-white/10 overflow-hidden">
                      <div className={`h-full transition-all duration-300 ${st.barClass}`} style={{ width: st.width }} />
                    </div>
                    <span className={`text-[10.5px] font-semibold shrink-0 ${st.textClass}`}>{st.label}</span>
                  </div>
                );
              })()}
              <input
                type="password"
                value={confirmNewPassInput}
                onChange={(e) => setConfirmNewPassInput(e.target.value)}
                placeholder={isRtl ? 'تأكيد كلمة المرور الجديدة...' : 'Confirm new password...'}
                className="w-full px-3 py-2 rounded-lg text-xs bg-[var(--bg-surface-hover)] border border-[var(--border-color)] focus:outline-none"
              />
              <input
                type="text"
                value={newHintInput}
                onChange={(e) => setNewHintInput(e.target.value)}
                placeholder={isRtl ? 'تلميح اختياري لكلمة المرور...' : 'Optional hint...'}
                className="w-full px-3 py-2 rounded-lg text-xs bg-[var(--bg-surface-hover)] border border-[var(--border-color)] focus:outline-none"
              />
              {changePassError && (
                <div className="p-2 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-400 text-xs">
                  {changePassError}
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setIsChangePassOpen(false)} className="px-3 py-1.5 rounded-lg text-xs border border-[var(--border-color)]">
                  {isRtl ? 'إلغاء' : 'Cancel'}
                </button>
                <button type="submit" disabled={changePassLoading} className="px-4 py-1.5 rounded-lg text-xs font-bold bg-indigo-500 hover:bg-indigo-600 text-white">
                  {changePassLoading ? '...' : (isRtl ? 'حفظ التغيير' : 'Save Password')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
