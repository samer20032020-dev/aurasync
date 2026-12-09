import React, { useState, useEffect, useRef, useCallback, lazy, Suspense } from 'react';
import { useTranslation } from '../../i18n';
import BrandLogo from '../BrandLogo';
import MobileHome from './MobileHome';
import MobileCloudExplorer from './MobileCloudExplorer';
import MobileSettings from './MobileSettings';
import MobileAutoBackup from './MobileAutoBackup';
import MobileShareReceiver from './MobileShareReceiver';
import {
  MobileBottomSheet,
  MobileButton,
  MobileProgressBar,
  MobileStatusPill,
  mt,
  triggerHaptic,
} from './mobileUi';
import { mobileEngine, AURASYNC_MOBILE_FOLDER } from '../../mobile/mobileEngine';

const MobileCloudLogin = lazy(() => import('./MobileCloudLogin'));

// ─── Navigation & Security Icons ──────────────────────────────────────────────
const HomeIcon = ({ active }) => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill={active ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
    <polyline points="9 22 9 12 15 12 15 22" />
  </svg>
);

const FilesIcon = ({ active }) => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill={active ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
  </svg>
);

const SettingsIcon = ({ active }) => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill={active ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="3" fill={active ? 'var(--m-bg-surface)' : 'none'} />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
  </svg>
);

const FingerprintIcon = ({ size = 24 }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 10a2 2 0 0 0-2 2c0 1.02-.1 2.51-.26 4" />
    <path d="M14 13.12c0 2.38 0 6.38-1 8.88" />
    <path d="M17.29 21.02c.12-.6.43-2.3.5-3.02" />
    <path d="M2 12a10 10 0 0 1 18-6" />
    <path d="M2 16h.01" />
    <path d="M21.8 16c.2-2 .131-5.354 0-6" />
    <path d="M5 19.5C5.5 18 6 15 6 12a6 6 0 0 1 .34-2" />
    <path d="M8.65 22c.21-.66.45-1.32.57-2" />
    <path d="M9 6.8a6 6 0 0 1 9 5.2v2" />
  </svg>
);

function getExpectedPinLength() {
  try {
    if (typeof mobileEngine.getPinLength === 'function') {
      const len = Number(mobileEngine.getPinLength());
      if (len >= 4 && len <= 8) return len;
    }
    const raw = localStorage.getItem('aurasync_mobile_pin_record');
    if (raw) {
      const parsed = JSON.parse(raw);
      const len = Number(parsed?.length);
      if (len >= 4 && len <= 8) return len;
    }
  } catch (_) {}
  return 4;
}

export default function MobileApp({
  version = '1.0.88',
  onSwitchToDesktop,
}) {
  const { language, setLanguage } = useTranslation();
  const isRtl = language === 'ar';

  const initialTab = (mobileEngine.stagedShareFiles && mobileEngine.stagedShareFiles.length > 0) ? 'share' : 'home';
  const [activeTab, setActiveTab] = useState(initialTab);
  const [mountedTabs, setMountedTabs] = useState(() => ({ [initialTab]: true }));
  const [stagedCount, setStagedCount] = useState(() => (mobileEngine.stagedShareFiles || []).length);
  const [toast, setToast] = useState(null);
  const [isOnline, setIsOnline] = useState(() => (
    typeof navigator !== 'undefined' ? navigator.onLine !== false : true
  ));

  const [theme, setTheme] = useState(() => {
    try {
      const saved = mobileEngine.settings.theme || localStorage.getItem('aurasync_mobile_theme') || 'dark';
      return saved === 'light' ? 'light' : 'dark';
    } catch (_) {
      return 'dark';
    }
  });
  const [liteMode, setLiteMode] = useState(() => Boolean(mobileEngine.settings.liteMode));
  const [biometricEnabled, setBiometricEnabled] = useState(() => Boolean(mobileEngine.settings.biometricLock));

  // Optional update sheet & quick sign-in screen
  const [availableUpdate, setAvailableUpdate] = useState(() => mobileEngine.cachedUpdate || null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [showUpdateSheet, setShowUpdateSheet] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [updateProgress, setUpdateProgress] = useState(null);
  const [updateStatus, setUpdateStatus] = useState('');
  const [showLoginScreen, setShowLoginScreen] = useState(false);

  // Permission bottom sheet
  const [showPermPrompt, setShowPermPrompt] = useState(false);

  // Biometric & PIN lock state
  const [isLocked, setIsLocked] = useState(() => Boolean(mobileEngine.settings.biometricLock));
  const [pinLength, setPinLength] = useState(getExpectedPinLength);
  const [hasCustomPin, setHasCustomPin] = useState(() => Boolean(mobileEngine.hasPin?.()));
  const [bioError, setBioError] = useState(false);
  const [enteredPin, setEnteredPin] = useState('');
  const [pinError, setPinError] = useState(false);
  const [pinSuccess, setPinSuccess] = useState(false);
  const [isAuthenticating, setIsAuthenticating] = useState(false);
  const [transferState, setTransferState] = useState(() => mobileEngine.getTransferState?.() || { active: false });
  const [interruptedJob, setInterruptedJob] = useState(() => mobileEngine.getInterruptedJob?.() || null);
  const [isResumingJob, setIsResumingJob] = useState(false);
  const [resumePickRequest, setResumePickRequest] = useState(null);
  const [completedSummary, setCompletedSummary] = useState(null);

  const isDark = theme !== 'light';
  const toastTimerRef = useRef(null);
  const mainScrollRef = useRef(null);
  const isAuthenticatingRef = useRef(false);
  const lastUpdateCheckRef = useRef(0);

  useEffect(() => {
    isAuthenticatingRef.current = isAuthenticating;
  }, [isAuthenticating]);

  // Cleanup toast timer on unmount
  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const showToast = useCallback((msg, type = 'info', opts = {}) => {
    const force = Boolean(opts && opts.force);
    if (!force && type !== 'error' && mobileEngine.isNotificationsEnabled?.() === false) {
      return;
    }
    triggerHaptic(20);
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    setToast({ msg, type, id: Date.now() });
    toastTimerRef.current = setTimeout(() => {
      toastTimerRef.current = null;
      setToast(null);
    }, 3400);
  }, []);

  // Sync <html> classes, dir, lang, theme-color meta, and Android system bars
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('mobile-theme-dark', isDark);
    root.classList.toggle('mobile-theme-light', !isDark);
    root.classList.toggle('perf-lite', liteMode);
    root.setAttribute('dir', isRtl ? 'rtl' : 'ltr');
    root.setAttribute('lang', isRtl ? 'ar' : 'en');

    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', isDark ? '#080B12' : '#F4F6FA');
    }

    try {
      window.AuraSyncAndroid?.setSystemBarTheme?.(isDark);
    } catch (_) {}
  }, [isDark, liteMode, isRtl]);

  // Clean mobile theme classes if returning to desktop shell
  useEffect(() => {
    return () => {
      const root = document.documentElement;
      root.classList.remove('mobile-theme-dark', 'mobile-theme-light');
    };
  }, []);

  // Subscribe to engine events
  useEffect(() => {
    const unsub = mobileEngine.subscribe((event, data) => {
      if (event === 'settings_updated' && data) {
        if (data.theme && (data.theme === 'dark' || data.theme === 'light')) {
          setTheme(data.theme);
        }
        if (typeof data.liteMode === 'boolean') {
          setLiteMode(data.liteMode);
        }
        if (typeof data.biometricLock === 'boolean') {
          setBiometricEnabled(data.biometricLock);
        }
        setPinLength(getExpectedPinLength());
        setHasCustomPin(Boolean(mobileEngine.hasPin?.()));
      } else if (event === 'share_staged') {
        const list = Array.isArray(data) ? data : [];
        setStagedCount(list.length);
        if (list.length > 0) {
          setMountedTabs((prev) => (prev.share ? prev : { ...prev, share: true }));
          setActiveTab('share');
        }
      } else if (event === 'update_available' && data?.hasUpdate) {
        setAvailableUpdate(data);
      } else if (event === 'network_changed' && typeof data?.isOnline === 'boolean') {
        setIsOnline(data.isOnline);
      } else if (event === 'auth_success') {
        setShowLoginScreen(false);
      }
    });
    return unsub;
  }, []);

  // Network online/offline listeners
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Check for updates (auto background + manual 1-tap header button)
  const checkUpdatesNow = useCallback(async ({ manual = false, openIfAvailable = false } = {}) => {
    const now = Date.now();
    if (!manual && now - lastUpdateCheckRef.current < 5 * 60 * 1000) return null;
    lastUpdateCheckRef.current = now;

    if (manual) {
      setCheckingUpdate(true);
      if (
        !mobileEngine.isNative &&
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'default'
      ) {
        Notification.requestPermission?.().catch(() => {});
      }
    }

    try {
      const info = await mobileEngine.checkForMobileUpdates?.(version, { notify: true });
      if (info && info.hasUpdate) {
        setAvailableUpdate(info);
        if (manual || openIfAvailable) {
          setShowUpdateSheet(true);
        } else if (mobileEngine.isNotificationsEnabled?.() !== false) {
          showToast(
            mt(isRtl, `تحديث جديد متاح v${info.latestVersion}`, `Update available v${info.latestVersion}`),
            'success'
          );
        }
        return info;
      }

      if (info && info.hasUpdate === false) {
        setAvailableUpdate(null);
      }

      if (manual) {
        let hasWaitingSw = false;
        try {
          const reg = await navigator.serviceWorker?.getRegistration?.();
          hasWaitingSw = Boolean(reg?.waiting);
        } catch (_) {}

        if (hasWaitingSw && !mobileEngine.isNative) {
          showToast(mt(isRtl, 'جاري تحديث نسخة الويب فوراً...', 'Refreshing web app update…'), 'success');
          await mobileEngine.applyPwaUpdate?.();
        } else if (info === null) {
          showToast(mt(isRtl, 'تعذر التحقق من التحديثات حالياً', 'Unable to check updates right now'), 'warn');
        } else {
          showToast(mt(isRtl, `✓ أنت على أحدث إصدار v${version}`, `✓ Up to date (v${version})`), 'success');
        }
      }
      return info;
    } finally {
      if (manual) setCheckingUpdate(false);
    }
  }, [version, isRtl, showToast]);

  const handleUpdateButtonClick = useCallback(() => {
    triggerHaptic(18);
    if (checkingUpdate) return;
    if (availableUpdate?.hasUpdate) {
      setShowUpdateSheet(true);
      return;
    }
    checkUpdatesNow({ manual: true, openIfAvailable: true });
  }, [checkingUpdate, availableUpdate, checkUpdatesNow]);

  // Initial check, resume cooldown check, and notification tap deep-open triggers
  useEffect(() => {
    checkUpdatesNow({ manual: false });

    const consumeOpenFlag = () => {
      if (typeof window !== 'undefined' && window.__aurasync_open_update_sheet) {
        window.__aurasync_open_update_sheet = false;
        if (mobileEngine.cachedUpdate?.hasUpdate) {
          setAvailableUpdate(mobileEngine.cachedUpdate);
          setShowUpdateSheet(true);
        } else {
          checkUpdatesNow({ manual: true, openIfAvailable: true });
        }
      }
    };
    consumeOpenFlag();

    if (typeof window !== 'undefined' && window.location.search.includes('open_update=1')) {
      try {
        const cleanUrl = new URL(window.location.href);
        cleanUrl.searchParams.delete('open_update');
        window.history.replaceState({}, '', cleanUrl.toString());
      } catch (_) {}
      checkUpdatesNow({ manual: true, openIfAvailable: true });
    }

    const onOpenEvent = () => {
      if (mobileEngine.cachedUpdate?.hasUpdate) {
        setAvailableUpdate(mobileEngine.cachedUpdate);
        setShowUpdateSheet(true);
      } else {
        checkUpdatesNow({ manual: true, openIfAvailable: true });
      }
    };
    const onResumeCheck = () => {
      if (document.visibilityState === 'visible') {
        checkUpdatesNow({ manual: false });
      }
    };
    const unsubTransfer = mobileEngine.subscribe((event, data) => {
      if (event === 'transfer_progress' && data) {
        setTransferState(data);
      } else if (event === 'pending_job_changed') {
        setInterruptedJob(data || null);
      } else if (event === 'transfer_completed' && data) {
        setCompletedSummary(data);
      }
    });
    const onSwMessage = (event) => {
      if (event?.data?.type === 'OPEN_UPDATE_SHEET') {
        onOpenEvent();
      }
    };

    window.addEventListener('aurasync:open-update', onOpenEvent);
    document.addEventListener('visibilitychange', onResumeCheck);
    navigator.serviceWorker?.addEventListener?.('message', onSwMessage);
    return () => {
      unsubTransfer();
      window.removeEventListener('aurasync:open-update', onOpenEvent);
      document.removeEventListener('visibilitychange', onResumeCheck);
      navigator.serviceWorker?.removeEventListener?.('message', onSwMessage);
    };
  }, [checkUpdatesNow]);

  // First-launch permissions prompt
  useEffect(() => {
    try {
      const dismissed = localStorage.getItem('aurasync_mobile_perms_granted');
      if (!dismissed && !mobileEngine.settings.permsGranted) {
        setShowPermPrompt(true);
      }
    } catch (_) {}
  }, []);

  // Auto-lock on visibilitychange when biometricLock is enabled
  useEffect(() => {
    const handleVisibility = () => {
      if (
        document.visibilityState === 'hidden' &&
        mobileEngine.settings.biometricLock &&
        !isAuthenticatingRef.current
      ) {
        setEnteredPin('');
        setPinError(false);
        setBioError(false);
        setPinSuccess(false);
        setPinLength(getExpectedPinLength());
        setHasCustomPin(Boolean(mobileEngine.hasPin?.()));
        setIsLocked(true);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, []);

  const handleUnlockBiometric = useCallback(async () => {
    triggerHaptic(20);
    setIsAuthenticating(true);
    setBioError(false);
    try {
      const ok = await mobileEngine.authenticateBiometric();
      setIsAuthenticating(false);
      if (ok === true) {
        setPinSuccess(true);
        triggerHaptic(40);
        setTimeout(() => {
          setIsLocked(false);
          setPinSuccess(false);
          setEnteredPin('');
          showToast(mt(isRtl, '✓ تم التحقق من البصمة بنجاح', '✓ Unlocked with biometrics'), 'success');
        }, 240);
      } else if (ok === false) {
        setBioError(true);
        triggerHaptic(100);
        setTimeout(() => setBioError(false), 2600);
      } else {
        showToast(
          mt(
            isRtl,
            hasCustomPin ? 'أدخل رمز PIN للفتح' : 'أدخل رمز PIN للفتح (الافتراضي: 1234)',
            hasCustomPin ? 'Enter your PIN to unlock' : 'Enter PIN to unlock (default: 1234)'
          ),
          'info'
        );
      }
    } catch (_) {
      setIsAuthenticating(false);
      setBioError(true);
      setTimeout(() => setBioError(false), 2600);
    }
  }, [hasCustomPin, isRtl, showToast]);

  // Trigger native Android biometric prompt automatically when locked
  useEffect(() => {
    if (!isLocked) return undefined;
    setPinLength(getExpectedPinLength());
    setHasCustomPin(Boolean(mobileEngine.hasPin?.()));
    if (typeof window !== 'undefined' && window.AuraSyncAndroid?.requestBiometricAuth) {
      const timer = setTimeout(() => {
        handleUnlockBiometric();
      }, 320);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [isLocked, handleUnlockBiometric]);

  const handleDigitPress = useCallback((digit) => {
    if (enteredPin.length >= pinLength || pinSuccess) return;
    triggerHaptic(12);
    const nextPin = enteredPin + digit;
    setEnteredPin(nextPin);
    setBioError(false);
    setPinError(false);

    if (nextPin.length === pinLength) {
      const valid = mobileEngine.verifyPin(nextPin);
      if (valid) {
        setPinSuccess(true);
        triggerHaptic(40);
        setTimeout(() => {
          setIsLocked(false);
          setEnteredPin('');
          setPinSuccess(false);
          showToast(mt(isRtl, '✓ تم فتح القفل بنجاح', '✓ Vault unlocked'), 'success');
        }, 220);
      } else {
        setPinError(true);
        triggerHaptic(100);
        setTimeout(() => {
          setEnteredPin('');
          setPinError(false);
        }, 550);
      }
    }
  }, [enteredPin, pinLength, pinSuccess, isRtl, showToast]);

  const handleBackspace = useCallback(() => {
    if (enteredPin.length === 0 || pinSuccess) return;
    triggerHaptic(10);
    setEnteredPin((prev) => prev.slice(0, -1));
  }, [enteredPin, pinSuccess]);

  // Support hardware keyboard entry on lock screen
  useEffect(() => {
    if (!isLocked) return undefined;
    const onKeyDown = (e) => {
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        handleDigitPress(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isLocked, handleDigitPress, handleBackspace]);

  const handleToggleTheme = useCallback(() => {
    triggerHaptic(15);
    const next = isDark ? 'light' : 'dark';
    setTheme(next);
    mobileEngine.saveSettings({ theme: next });
    showToast(
      next === 'dark'
        ? mt(isRtl, 'تم تفعيل المظهر الداكن', 'Dark theme activated')
        : mt(isRtl, 'تم تفعيل المظهر الفاتح', 'Light theme activated'),
      'info'
    );
  }, [isDark, isRtl, showToast]);

  const handleToggleLanguage = useCallback(() => {
    triggerHaptic(15);
    const next = isRtl ? 'en' : 'ar';
    if (setLanguage) setLanguage(next);
    mobileEngine.saveSettings({ language: next });
    showToast(
      next === 'ar' ? 'تم التبديل إلى العربية' : 'Switched to English',
      'success'
    );
  }, [isRtl, setLanguage, showToast]);

  const handleLockNow = useCallback(() => {
    triggerHaptic(20);
    setEnteredPin('');
    setPinError(false);
    setBioError(false);
    setPinSuccess(false);
    setPinLength(getExpectedPinLength());
    setHasCustomPin(Boolean(mobileEngine.hasPin?.()));
    setIsLocked(true);
  }, []);

  const handleGrantPermissions = async () => {
    triggerHaptic(25);
    await mobileEngine.requestAllPermissions();
    try {
      localStorage.setItem('aurasync_mobile_perms_granted', 'true');
    } catch (_) {}
    setShowPermPrompt(false);
    showToast(
      mt(isRtl, '✓ تم تفعيل أذونات الوسائط والتخزين', '✓ Storage & media permissions ready'),
      'success'
    );
  };

  const handleDismissPermissions = () => {
    triggerHaptic(10);
    try {
      localStorage.setItem('aurasync_mobile_perms_granted', 'deferred');
    } catch (_) {}
    setShowPermPrompt(false);
  };

  const handleTabChange = useCallback((tabId) => {
    triggerHaptic(10);
    setMountedTabs((prev) => (prev[tabId] ? prev : { ...prev, [tabId]: true }));
    if (tabId !== activeTab) {
      setActiveTab(tabId);
      if (mainScrollRef.current) {
        mainScrollRef.current.scrollTop = 0;
      }
    }
  }, [activeTab]);

  const tabs = [
    { id: 'home',     ar: 'الرئيسية',  en: 'Home',     Icon: HomeIcon },
    { id: 'files',    ar: 'ملفاتي',    en: 'My Files', Icon: FilesIcon, badge: stagedCount },
    { id: 'settings', ar: 'الإعدادات', en: 'Settings', Icon: SettingsIcon },
  ];

  // Optional Quick Sign-In Overlay (non-blocking, triggered on demand)
  if (showLoginScreen) {
    return (
      <Suspense
        fallback={
          <div className="m-shell" style={{ height: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            AuraSync…
          </div>
        }
      >
        <MobileCloudLogin
          theme={theme}
          isDark={isDark}
          liteMode={liteMode}
          language={language}
          isRtl={isRtl}
          version={version}
          onLoginSuccess={() => setShowLoginScreen(false)}
          onContinueGuest={() => setShowLoginScreen(false)}
          onClose={() => setShowLoginScreen(false)}
          onShowToast={showToast}
          showToast={showToast}
        />
      </Suspense>
    );
  }

  const toastTone =
    toast?.type === 'success'
      ? { color: 'var(--m-success)', border: 'var(--m-success-border)', bg: 'var(--m-success-soft)' }
      : toast?.type === 'warn'
      ? { color: 'var(--m-warning)', border: 'var(--m-warning-border)', bg: 'var(--m-warning-soft)' }
      : { color: 'var(--m-accent)', border: 'var(--m-accent-border)', bg: 'var(--m-accent-soft)' };

  const handleResumeInterruptedJob = async () => {
    if (isResumingJob) return;
    triggerHaptic(22);
    setIsResumingJob(true);
    try {
      const targetMode = interruptedJob?.mode || 'copy';
      setInterruptedJob(null);
      if (targetMode === 'restore') {
        handleTabChange('files');
      } else {
        handleTabChange('home');
      }
      const res = await mobileEngine.resumeInterruptedJob();
      if (res?.requiresManualPick) {
        setResumePickRequest({ mode: res.mode, remainingCount: res.remainingCount, ts: Date.now() });
        showToast(
          mt(
            isRtl,
            `اختر الملفات لإكمال المتبقي (${res.remainingCount} ملف)`,
            `Pick files to resume remaining (${res.remainingCount})`
          ),
          'info'
        );
      } else if (res?.cancelled) {
        showToast(mt(isRtl, 'تم إلغاء العملية', 'Transfer cancelled'), 'info');
      } else if (res?.resumed) {
        showToast(mt(isRtl, '✓ تم إكمال العملية بنجاح', '✓ Transfer resumed and completed'), 'success');
      }
    } catch (err) {
      if (!err?.isCancelled) {
        showToast(err?.message || mt(isRtl, 'تعذر استكمال العملية', 'Could not resume transfer'), 'warn');
      }
    } finally {
      setIsResumingJob(false);
    }
  };

  const handleDiscardInterruptedJob = () => {
    triggerHaptic(15);
    mobileEngine.clearPendingJob?.();
    setInterruptedJob(null);
    showToast(mt(isRtl, 'تم إلغاء المهمة المعلقة', 'Pending job discarded'), 'info');
  };

  const childProps = {
    version,
    theme,
    isDark,
    liteMode,
    language,
    isRtl,
    isOnline,
    onNavigateTab: handleTabChange,
    onShowToast: showToast,
    showToast,
    onToggleTheme: handleToggleTheme,
    onToggleLanguage: handleToggleLanguage,
    onSwitchToDesktop,
    onOpenLogin: () => setShowLoginScreen(true),
    onLockNow: handleLockNow,
    resumePickRequest,
    onClearResumePick: () => setResumePickRequest(null),
  };

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      className={`m-shell ${isDark ? 'mobile-theme-dark' : 'mobile-theme-light'}`}
      style={{
        position: 'relative',
        display: 'flex',
        flexDirection: 'column',
        width: '100%',
        height: '100%',
        minHeight: '100dvh',
        overflowX: 'hidden',
        overflowY: 'hidden',
        backgroundColor: 'var(--m-bg-canvas)',
        color: 'var(--m-text-primary)',
      }}
    >
      {/* ── Safe-Area Sticky Top Header ──────────────────────────────────── */}
      <header
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 30,
          background: 'var(--m-bg-chrome)',
          borderBottom: '1px solid var(--m-border-subtle)',
          paddingTop: 'max(10px, env(safe-area-inset-top))',
          paddingBottom: 10,
          paddingInline: 14,
          flexShrink: 0,
        }}
      >
        <div
          style={{
            maxWidth: 480,
            margin: '0 auto',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
          }}
        >
          {/* Brand & Folder Identity */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: 1 }}>
            <div style={{ position: 'relative', flexShrink: 0 }}>
              <BrandLogo size={32} />
              <span
                title={isOnline ? mt(isRtl, 'متصل بالإنترنت', 'Online') : mt(isRtl, 'غير متصل بالإنترنت', 'Offline')}
                style={{
                  position: 'absolute',
                  bottom: -1,
                  insetInlineEnd: -1,
                  width: 10,
                  height: 10,
                  borderRadius: '50%',
                  background: isOnline ? 'var(--m-success)' : 'var(--m-warning)',
                  border: '2px solid var(--m-bg-surface)',
                }}
              />
            </div>

            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'nowrap' }}>
                <span
                  style={{
                    fontSize: 16,
                    fontWeight: 800,
                    letterSpacing: '-0.02em',
                    color: 'var(--m-text-primary)',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  AuraSync
                </span>
                <span
                  className="m-tabular"
                  dir="ltr"
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    padding: '2px 7px',
                    borderRadius: 999,
                    background: 'var(--m-accent-soft)',
                    color: 'var(--m-accent)',
                    border: '1px solid var(--m-accent-border)',
                    whiteSpace: 'nowrap',
                    flexShrink: 0,
                  }}
                >
                  v{version}
                </span>
              </div>
              <div
                dir="ltr"
                style={{
                  fontSize: 11,
                  color: 'var(--m-text-muted)',
                  fontFamily: "'JetBrains Mono', ui-monospace, monospace",
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  textAlign: isRtl ? 'right' : 'left',
                  marginTop: 1,
                }}
              >
                {AURASYNC_MOBILE_FOLDER}
              </div>
            </div>
          </div>

          {/* Ergonomic 44x44px Quick Controls */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
            {!isOnline && (
              <MobileStatusPill tone="warning" dot>
                {mt(isRtl, 'أوفلاين', 'Offline')}
              </MobileStatusPill>
            )}

            <button
              type="button"
              onClick={handleUpdateButtonClick}
              disabled={checkingUpdate}
              aria-busy={checkingUpdate}
              aria-label={
                availableUpdate?.hasUpdate
                  ? mt(isRtl, `تحديث متاح v${availableUpdate.latestVersion}`, `Update available v${availableUpdate.latestVersion}`)
                  : mt(isRtl, 'التحقق من التحديثات', 'Check for updates')
              }
              title={
                availableUpdate?.hasUpdate
                  ? mt(isRtl, `تحديث متاح v${availableUpdate.latestVersion}`, `Update v${availableUpdate.latestVersion}`)
                  : mt(isRtl, 'تحديث التطبيق', 'Update App')
              }
              className="m-press m-touch-target"
              style={{
                position: 'relative',
                width: 44,
                height: 44,
                borderRadius: 13,
                background: availableUpdate?.hasUpdate ? 'var(--m-success-soft)' : 'var(--m-bg-surface-2)',
                border: `1px solid ${availableUpdate?.hasUpdate ? 'var(--m-success-border)' : 'var(--m-border-subtle)'}`,
                color: availableUpdate?.hasUpdate ? 'var(--m-success)' : 'var(--m-accent)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: checkingUpdate ? 'wait' : 'pointer',
              }}
            >
              <svg
                className={checkingUpdate && !liteMode ? 'm-spin' : undefined}
                viewBox="0 0 24 24"
                width="18"
                height="18"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.1"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                <path d="M3 3v5h5" />
                <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
                <path d="M16 16h5v5" />
              </svg>
              {availableUpdate?.hasUpdate && !checkingUpdate && (
                <span
                  aria-hidden="true"
                  style={{
                    position: 'absolute',
                    top: 6,
                    insetInlineEnd: 6,
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    background: 'var(--m-success)',
                    border: '1.5px solid var(--m-bg-surface)',
                  }}
                />
              )}
            </button>

            {biometricEnabled && (
              <button
                type="button"
                onClick={handleLockNow}
                aria-label={mt(isRtl, 'قفل التطبيق', 'Lock App')}
                title={mt(isRtl, 'قفل التطبيق', 'Lock App')}
                className="m-press m-touch-target"
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: 13,
                  background: 'var(--m-bg-surface-2)',
                  border: '1px solid var(--m-border-subtle)',
                  color: 'var(--m-text-secondary)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                }}
              >
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                  <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                </svg>
              </button>
            )}

            <button
              type="button"
              onClick={handleToggleLanguage}
              aria-label={mt(isRtl, 'تبديل اللغة إلى الإنجليزية', 'Switch language to Arabic')}
              title={mt(isRtl, 'تبديل اللغة', 'Switch Language')}
              className="m-press m-touch-target"
              style={{
                width: 44,
                height: 44,
                borderRadius: 13,
                background: 'var(--m-bg-surface-2)',
                border: '1px solid var(--m-border-subtle)',
                color: 'var(--m-text-primary)',
                fontSize: 12,
                fontWeight: 800,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              {isRtl ? 'EN' : 'ع'}
            </button>

            <button
              type="button"
              onClick={handleToggleTheme}
              aria-label={
                isDark
                  ? mt(isRtl, 'التبديل إلى المظهر الفاتح', 'Switch to light theme')
                  : mt(isRtl, 'التبديل إلى المظهر الداكن', 'Switch to dark theme')
              }
              title={
                isDark
                  ? mt(isRtl, 'المظهر الفاتح', 'Light Theme')
                  : mt(isRtl, 'المظهر الداكن', 'Dark Theme')
              }
              className="m-press m-touch-target"
              style={{
                width: 44,
                height: 44,
                borderRadius: 13,
                background: 'var(--m-bg-surface-2)',
                border: '1px solid var(--m-border-subtle)',
                color: isDark ? '#FBBF24' : '#4F46E5',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              {isDark ? (
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="12" cy="12" r="5" />
                  <line x1="12" y1="1" x2="12" y2="3" />
                  <line x1="12" y1="21" x2="12" y2="23" />
                  <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
                  <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
                  <line x1="1" y1="12" x2="3" y2="12" />
                  <line x1="21" y1="12" x2="23" y2="12" />
                  <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" />
                  <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                </svg>
              )}
            </button>

            {onSwitchToDesktop && (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(15);
                  onSwitchToDesktop();
                }}
                aria-label={mt(isRtl, 'العودة لنسخة الكمبيوتر', 'Return to Desktop')}
                title={mt(isRtl, 'العودة لنسخة الكمبيوتر', 'Return to Desktop')}
                className="m-press m-touch-target"
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: 13,
                  background: 'var(--m-bg-surface-2)',
                  border: '1px solid var(--m-border-subtle)',
                  color: 'var(--m-text-secondary)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                }}
              >
                <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" aria-hidden="true">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* ── Main Scrollable Content (Keep Visited Tabs Alive) ─────────────── */}
      <main
        ref={mainScrollRef}
        style={{
          flex: 1,
          minHeight: 0,
          overflowY: 'auto',
          overflowX: 'hidden',
          overscrollBehavior: 'contain',
          paddingBottom: 'calc(84px + env(safe-area-inset-bottom, 0px))',
          position: 'relative',
          zIndex: 10,
        }}
      >
        <div style={{ maxWidth: 480, margin: '0 auto', padding: '14px 16px 0', boxSizing: 'border-box' }}>
          {/* Non-intrusive App Update Banner */}
          {availableUpdate?.hasUpdate && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic(15);
                setShowUpdateSheet(true);
              }}
              className="m-card m-press"
              style={{
                width: '100%',
                marginBottom: 12,
                padding: '10px 14px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                background: 'var(--m-success-soft)',
                borderColor: 'var(--m-success-border)',
                cursor: 'pointer',
                textAlign: 'start',
              }}
            >
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--m-success)' }}>
                  {mt(isRtl, `تحديث جديد متوفر v${availableUpdate.latestVersion}`, `Update Available v${availableUpdate.latestVersion}`)}
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--m-text-secondary)', marginTop: 1 }}>
                  {mt(isRtl, 'اضغط لتثبيت التحسينات الأمنية والسرعة', 'Tap to install speed & security upgrades')}
                </div>
              </div>
              <MobileStatusPill tone="success">
                {mt(isRtl, 'تحديث', 'Update')}
              </MobileStatusPill>
            </button>
          )}

          {mountedTabs.home && (
            <div
              key="home"
              hidden={activeTab !== 'home'}
              className={activeTab === 'home' && !liteMode ? 'm-fade-in' : undefined}
              style={{ display: activeTab === 'home' ? 'block' : 'none', contain: 'layout style' }}
            >
              <MobileHome {...childProps} />
            </div>
          )}

          {mountedTabs.backup && (
            <div
              key="backup"
              hidden={activeTab !== 'backup'}
              className={activeTab === 'backup' && !liteMode ? 'm-fade-in' : undefined}
              style={{ display: activeTab === 'backup' ? 'block' : 'none', contain: 'layout style' }}
            >
              <MobileAutoBackup {...childProps} />
            </div>
          )}

          {mountedTabs.files && (
            <div
              key="files"
              hidden={activeTab !== 'files'}
              className={activeTab === 'files' && !liteMode ? 'm-fade-in' : undefined}
              style={{ display: activeTab === 'files' ? 'block' : 'none', contain: 'layout style' }}
            >
              <MobileCloudExplorer {...childProps} />
            </div>
          )}

          {mountedTabs.share && (
            <div
              key="share"
              hidden={activeTab !== 'share'}
              className={activeTab === 'share' && !liteMode ? 'm-fade-in' : undefined}
              style={{ display: activeTab === 'share' ? 'block' : 'none', contain: 'layout style' }}
            >
              {activeTab === 'share' && (
                <div style={{ marginBottom: 10, display: 'flex', justifyContent: 'flex-start' }}>
                  <button
                    type="button"
                    onClick={() => handleTabChange('home')}
                    className="m-press m-touch-target"
                    style={{
                      minHeight: 40,
                      padding: '6px 12px',
                      borderRadius: 12,
                      border: '1px solid var(--m-border-subtle)',
                      background: 'var(--m-bg-surface)',
                      color: 'var(--m-text-primary)',
                      fontSize: 12,
                      fontWeight: 700,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      cursor: 'pointer',
                    }}
                  >
                    <span>←</span>
                    <span>{mt(isRtl, 'العودة للرئيسية', 'Back Home')}</span>
                  </button>
                </div>
              )}
              <MobileShareReceiver {...childProps} />
            </div>
          )}

          {mountedTabs.settings && (
            <div
              key="settings"
              hidden={activeTab !== 'settings'}
              className={activeTab === 'settings' && !liteMode ? 'm-fade-in' : undefined}
              style={{ display: activeTab === 'settings' ? 'block' : 'none', contain: 'layout style' }}
            >
              <MobileSettings {...childProps} />
            </div>
          )}
        </div>
      </main>

      {/* ── Global Floating Pause / Stop Transfer Bar ───────────────────── */}
      {transferState?.active && !isLocked && (
        <div
          role="region"
          aria-label={mt(isRtl, 'التحكم في النقل النشط', 'Active Transfer Control')}
          style={{
            position: 'fixed',
            bottom: 'calc(76px + env(safe-area-inset-bottom, 0px))',
            left: 12,
            right: 12,
            maxWidth: 456,
            margin: '0 auto',
            zIndex: 45,
            padding: '10px 12px',
            borderRadius: 16,
            background: 'var(--m-bg-surface)',
            border: '1.5px solid var(--m-accent-border)',
            boxShadow: 'var(--m-shadow-sheet)',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            boxSizing: 'border-box',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <div style={{ minWidth: 0, flex: 1, textAlign: 'start' }}>
              <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6, fontSize: 12, fontWeight: 800, color: 'var(--m-text-primary)' }}>
                <span style={{ whiteSpace: 'nowrap' }}>
                  {transferState.paused
                    ? mt(isRtl, '⏸ متوقف مؤقتاً', '⏸ Paused')
                    : transferState.mode === 'move'
                    ? mt(isRtl, '🚀 نقل ومسح سريع', '🚀 Fast Move & Free')
                    : transferState.mode === 'restore'
                    ? mt(isRtl, '⬇️ استعادة للموبايل', '⬇️ Restoring to Phone')
                    : mt(isRtl, '☁️ نسخ كامل سريع', '☁️ Fast Cloud Copy')}
                </span>
                <span className="m-tabular" dir="ltr" style={{ fontSize: 11, fontWeight: 700, color: 'var(--m-accent)', whiteSpace: 'nowrap' }}>
                  ({transferState.done}/{transferState.total} • {transferState.percent}%)
                </span>
                {!transferState.paused && transferState.speedText && (
                  <span
                    className="m-tabular"
                    dir="ltr"
                    style={{
                      fontSize: 10.5,
                      fontWeight: 800,
                      padding: '2px 7px',
                      borderRadius: 999,
                      background: 'var(--m-success-soft)',
                      color: 'var(--m-success)',
                      border: '1px solid var(--m-success-border)',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    ⚡ {transferState.speedText}
                  </span>
                )}
              </div>
              {transferState.currentName && (
                <div
                  dir="ltr"
                  style={{
                    fontSize: 11,
                    color: 'var(--m-text-secondary)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    marginTop: 2,
                    textAlign: isRtl ? 'right' : 'left',
                  }}
                >
                  {transferState.currentName}
                </div>
              )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(18);
                  if (transferState.paused) mobileEngine.resumeActiveTransfer();
                  else mobileEngine.pauseActiveTransfer();
                }}
                style={{
                  minHeight: 38,
                  padding: '6px 11px',
                  borderRadius: 11,
                  border: '1px solid var(--m-accent-border)',
                  background: 'var(--m-accent-soft)',
                  color: 'var(--m-accent)',
                  fontSize: 11.5,
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                {transferState.paused ? mt(isRtl, '▶ متابعة', '▶ Resume') : mt(isRtl, '⏸ إيقاف', '⏸ Pause')}
              </button>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(25);
                  mobileEngine.cancelActiveTransfer();
                  showToast(mt(isRtl, 'تم إيقاف وإلغاء العملية', 'Transfer stopped & cancelled'), 'info');
                }}
                style={{
                  minHeight: 38,
                  padding: '6px 11px',
                  borderRadius: 11,
                  border: '1px solid var(--m-danger-border)',
                  background: 'var(--m-danger-soft)',
                  color: 'var(--m-danger)',
                  fontSize: 11.5,
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                {mt(isRtl, 'إلغاء', 'Stop')}
              </button>
            </div>
          </div>

          <MobileProgressBar value={transferState.percent} tone={transferState.paused ? 'warning' : 'accent'} height={5} />
        </div>
      )}

      {/* ── Interrupted Transfer Recovery Small Window ─────────────────── */}
      <MobileBottomSheet
        open={Boolean(interruptedJob) && !isLocked && !transferState?.active}
        onClose={handleDiscardInterruptedJob}
        title={mt(isRtl, 'عملية نقل أو نسخ غير مكتملة', 'Incomplete Transfer Detected')}
        subtitle={
          interruptedJob
            ? mt(
                isRtl,
                interruptedJob.mode === 'move'
                  ? 'توقف نقل المعرض والملفات قبل إغلاق التطبيق'
                  : interruptedJob.mode === 'restore'
                  ? 'توقفت استعادة الملفات قبل إغلاق التطبيق'
                  : 'توقف النسخ الاحتياطي قبل إغلاق التطبيق',
                'A transfer was interrupted when the app closed'
              )
            : ''
        }
        closeLabel={mt(isRtl, 'إغلاق', 'Close')}
        footer={
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <MobileButton variant="danger" onClick={handleDiscardInterruptedJob}>
              {mt(isRtl, 'إلغاء', 'Cancel')}
            </MobileButton>
            <MobileButton variant="primary" loading={isResumingJob} onClick={handleResumeInterruptedJob}>
              {mt(isRtl, 'متابعة الإكمال', 'Resume Now')}
            </MobileButton>
          </div>
        }
      >
        {interruptedJob && (
          <div
            className="m-card"
            style={{
              padding: '12px 14px',
              background: 'var(--m-bg-surface-2)',
              fontSize: 12.5,
              lineHeight: 1.6,
              color: 'var(--m-text-secondary)',
              textAlign: 'start',
            }}
          >
            {mt(
              isRtl,
              `كان هناك عملية قيد التنفيذ لـ ${interruptedJob.totalCount || interruptedJob.remainingItems.length} ملف، وتبقّى ${interruptedJob.remainingItems.length} ملف لم يكتمل. هل تريد إكمال المتبقي الآن بأقصى سرعة أم الإلغاء؟`,
              `${interruptedJob.remainingItems.length} of ${interruptedJob.totalCount || interruptedJob.remainingItems.length} file(s) are still pending. Resume at full speed or cancel?`
            )}
          </div>
        )}
      </MobileBottomSheet>

      {/* Persistent Completion Confirmation Sheet (remains until user taps OK) */}
      <MobileBottomSheet
        open={Boolean(completedSummary) && !isLocked}
        onClose={() => setCompletedSummary(null)}
        title={
          completedSummary
            ? (completedSummary.mode === 'move'
                ? mt(isRtl, '✅ اكتمل النقل والمسح 100%', '✅ Full Move Complete (100%)')
                : completedSummary.mode === 'restore'
                ? mt(isRtl, '✅ اكتملت الاستعادة الكاملة 100%', '✅ Full Restore Complete (100%)')
                : mt(isRtl, '✅ اكتمل النسخ السحابي 100%', '✅ Full Cloud Backup Complete (100%)'))
            : ''
        }
        subtitle={
          completedSummary
            ? mt(
                isRtl,
                'انتهت العملية بالكامل بنجاح — لا حاجة لإعادة تشغيلها.',
                'All items finished cleanly — no need to run it again.'
              )
            : ''
        }
        closeLabel={mt(isRtl, 'إغلاق', 'Close')}
        footer={
          <MobileButton
            variant="primary"
            style={{ width: '100%' }}
            onClick={() => {
              triggerHaptic(20);
              setCompletedSummary(null);
            }}
          >
            {mt(isRtl, '✓ تمام، فهمت', '✓ Got It')}
          </MobileButton>
        }
      >
        {completedSummary && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div
              className="m-card"
              style={{
                padding: '14px',
                background: 'var(--m-success-soft)',
                borderColor: 'var(--m-success-border)',
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                textAlign: 'start',
              }}
            >
              <div
                style={{
                  width: 42,
                  height: 42,
                  borderRadius: 12,
                  background: 'var(--m-success)',
                  color: '#fff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 20,
                  fontWeight: 900,
                  flexShrink: 0,
                }}
              >
                ✓
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13.5, fontWeight: 900, color: 'var(--m-success)' }}>
                  {completedSummary.mode === 'move'
                    ? mt(isRtl, 'تم نقل جميع الملفات إلى السحابة ومسحها من الهاتف', 'All files moved to cloud and freed locally')
                    : completedSummary.mode === 'restore'
                    ? mt(isRtl, 'تمت استعادة جميع الملفات إلى مساراتها الأصلية بالضبط', 'All files restored to their exact original folders')
                    : mt(isRtl, 'تم حفظ نسخة سحابية كاملة مع بقاء ملفاتك على الهاتف', 'All files safely backed up while kept on device')}
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--m-text-secondary)', marginTop: 4 }} dir="ltr">
                  {new Date(completedSummary.completedAt || Date.now()).toLocaleString(isRtl ? 'ar' : 'en')}
                </div>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
              <div className="m-card" style={{ padding: '10px 8px', textAlign: 'center', background: 'var(--m-bg-surface-2)' }}>
                <div className="m-tabular" dir="ltr" style={{ fontSize: 15, fontWeight: 900, color: 'var(--m-text-primary)' }}>
                  {completedSummary.succeeded}/{completedSummary.total}
                </div>
                <div style={{ fontSize: 10.5, color: 'var(--m-text-secondary)', marginTop: 2 }}>
                  {mt(isRtl, 'ملف منجز', 'Files Done')}
                </div>
              </div>
              <div className="m-card" style={{ padding: '10px 8px', textAlign: 'center', background: 'var(--m-bg-surface-2)' }}>
                <div className="m-tabular" dir="ltr" style={{ fontSize: 15, fontWeight: 900, color: 'var(--m-accent)' }}>
                  {completedSummary.mode === 'move' && completedSummary.freedMB > 0
                    ? `${completedSummary.freedMB} MB`
                    : `${completedSummary.uploadedMB || 0} MB`}
                </div>
                <div style={{ fontSize: 10.5, color: 'var(--m-text-secondary)', marginTop: 2 }}>
                  {completedSummary.mode === 'move' && completedSummary.freedMB > 0
                    ? mt(isRtl, 'مساحة محررة', 'Space Freed')
                    : mt(isRtl, 'إجمالي الحجم', 'Total Size')}
                </div>
              </div>
              <div className="m-card" style={{ padding: '10px 8px', textAlign: 'center', background: 'var(--m-bg-surface-2)' }}>
                <div className="m-tabular" dir="ltr" style={{ fontSize: 15, fontWeight: 900, color: 'var(--m-success)' }}>
                  {completedSummary.durationSec >= 60
                    ? `${Math.floor(completedSummary.durationSec / 60)}m ${completedSummary.durationSec % 60}s`
                    : `${completedSummary.durationSec || 1}s`}
                </div>
                <div style={{ fontSize: 10.5, color: 'var(--m-text-secondary)', marginTop: 2 }}>
                  {mt(isRtl, 'المدة', 'Duration')}
                </div>
              </div>
            </div>

            {completedSummary.failed > 0 && (
              <div style={{ fontSize: 11.5, color: 'var(--m-warn)', fontWeight: 700, textAlign: 'start' }}>
                {mt(
                  isRtl,
                  `ملاحظة: تعذر إكمال ${completedSummary.failed} ملف — يمكنك فحصهم من قسم الملفات.`,
                  `Note: ${completedSummary.failed} item(s) could not complete.`
                )}
              </div>
            )}
          </div>
        )}
      </MobileBottomSheet>

      {/* ── Thumb-Ergonomic Bottom Navigation Bar ────────────────────────── */}
      <nav
        aria-label={mt(isRtl, 'التنقل الرئيسي', 'Primary Navigation')}
        style={{
          position: 'fixed',
          bottom: 0,
          left: 0,
          right: 0,
          zIndex: 40,
          background: 'var(--m-bg-chrome)',
          borderTop: '1px solid var(--m-border-subtle)',
          paddingBottom: 'max(8px, env(safe-area-inset-bottom))',
        }}
      >
        <div
          style={{
            maxWidth: 480,
            margin: '0 auto',
            display: 'flex',
            alignItems: 'stretch',
            justifyContent: 'space-around',
            gap: 4,
            padding: '6px 10px 0',
            boxSizing: 'border-box',
          }}
        >
          {tabs.map(({ id, ar, en, Icon, badge }) => {
            const isActive = activeTab === id;
            const badgeText = badge > 99 ? '99+' : badge;
            return (
              <button
                key={id}
                type="button"
                onClick={() => handleTabChange(id)}
                aria-current={isActive ? 'page' : undefined}
                className="m-press"
                style={{
                  position: 'relative',
                  flex: 1,
                  minWidth: 0,
                  minHeight: 56,
                  padding: '6px 4px',
                  borderRadius: 14,
                  background: isActive ? 'var(--m-accent-soft)' : 'transparent',
                  border: 'none',
                  color: isActive ? 'var(--m-accent)' : 'var(--m-text-muted)',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 4,
                  cursor: 'pointer',
                }}
              >
                <div style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <Icon active={isActive} />
                  {badge > 0 && (
                    <span
                      className="m-tabular"
                      dir="ltr"
                      style={{
                        position: 'absolute',
                        top: -5,
                        insetInlineEnd: -12,
                        minWidth: 18,
                        height: 16,
                        padding: '0 4px',
                        borderRadius: 999,
                        background: 'var(--m-accent)',
                        color: '#ffffff',
                        fontSize: 10,
                        fontWeight: 800,
                        lineHeight: '16px',
                        textAlign: 'center',
                        boxSizing: 'border-box',
                        border: '1.5px solid var(--m-bg-surface)',
                      }}
                    >
                      {badgeText}
                    </span>
                  )}
                </div>

                <span
                  style={{
                    fontSize: 11,
                    fontWeight: isActive ? 700 : 600,
                    lineHeight: 1.15,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    maxWidth: '100%',
                    color: isActive ? 'var(--m-accent)' : 'var(--m-text-secondary)',
                  }}
                >
                  {mt(isRtl, ar, en)}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* ── Timer-Safe Toast Stack ───────────────────────────────────────── */}
      {toast && (
        <div
          key={toast.id}
          role="status"
          aria-live="polite"
          onClick={() => setToast(null)}
          className={!liteMode ? 'm-fade-in' : undefined}
          style={{
            position: 'fixed',
            bottom: transferState?.active
              ? 'calc(168px + env(safe-area-inset-bottom, 0px))'
              : 'calc(82px + env(safe-area-inset-bottom, 0px))',
            left: 16,
            right: 16,
            maxWidth: 448,
            margin: '0 auto',
            zIndex: 75,
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '12px 14px',
            borderRadius: 16,
            background: 'var(--m-bg-surface)',
            border: `1px solid ${toastTone.border}`,
            boxShadow: 'var(--m-shadow-sheet)',
            cursor: 'pointer',
            boxSizing: 'border-box',
          }}
        >
          <span
            aria-hidden="true"
            style={{
              width: 9,
              height: 9,
              borderRadius: '50%',
              background: toastTone.color,
              flexShrink: 0,
            }}
          />
          <span
            style={{
              flex: 1,
              minWidth: 0,
              fontSize: 13,
              fontWeight: 600,
              lineHeight: 1.45,
              color: 'var(--m-text-primary)',
              textAlign: 'start',
            }}
          >
            {toast.msg}
          </span>
        </div>
      )}

      {/* ── First-Launch Permissions Bottom Sheet ────────────────────────── */}
      <MobileBottomSheet
        open={showPermPrompt && !isLocked}
        onClose={handleDismissPermissions}
        title={mt(isRtl, 'أذونات التخزين والوسائط', 'Storage & Media Permissions')}
        subtitle={mt(isRtl, 'مطلوبة للنسخ الاحتياطي وإدارة مجلد aurasync-mobile', 'Required to back up photos and manage aurasync-mobile')}
        closeLabel={mt(isRtl, 'إغلاق', 'Close')}
        footer={
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <MobileButton variant="primary" fullWidth onClick={handleGrantPermissions}>
              {mt(isRtl, 'منح الأذونات والمتابعة', 'Grant Permissions & Continue')}
            </MobileButton>
            <MobileButton variant="ghost" fullWidth onClick={handleDismissPermissions}>
              {mt(isRtl, 'لاحقاً', 'Later')}
            </MobileButton>
          </div>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div
            className="m-card"
            style={{
              padding: '12px 14px',
              background: 'var(--m-bg-surface-2)',
              fontSize: 12.5,
              lineHeight: 1.6,
              color: 'var(--m-text-secondary)',
              textAlign: 'start',
            }}
          >
            {mt(
              isRtl,
              'يحتاج AuraSync إذن الوصول إلى الصور والفيديوهات والملفات لرفعها إلى سحابتك مع تطبيق سياسة عدم الحذف.',
              'AuraSync needs access to photos, videos, and files to upload them safely to your cloud with zero-delete protection.'
            )}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            {[
              { ar: 'الصور والفيديو', en: 'Photos & Video' },
              { ar: 'الصوتيات', en: 'Voice & Audio' },
              { ar: 'تخزين الجهاز', en: 'Device Storage' },
              { ar: 'الإشعارات', en: 'Notifications' },
            ].map((item, idx) => (
              <div
                key={idx}
                style={{
                  padding: '9px 12px',
                  borderRadius: 12,
                  background: 'var(--m-bg-surface-2)',
                  border: '1px solid var(--m-border-subtle)',
                  fontSize: 12,
                  fontWeight: 600,
                  color: 'var(--m-text-primary)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                }}
              >
                <span style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--m-accent)', flexShrink: 0 }} />
                <span>{mt(isRtl, item.ar, item.en)}</span>
              </div>
            ))}
          </div>
        </div>
      </MobileBottomSheet>

      {/* ── In-App APK Update Bottom Sheet ───────────────────────────────── */}
      <MobileBottomSheet
        open={showUpdateSheet && Boolean(availableUpdate) && !isLocked}
        onClose={() => {
          setShowUpdateSheet(false);
          setIsUpdating(false);
        }}
        title={
          availableUpdate
            ? mt(isRtl, `تحديث متوفر v${availableUpdate.latestVersion}`, `Update v${availableUpdate.latestVersion}`)
            : ''
        }
        subtitle={mt(isRtl, 'تحسينات الأداء والأمان والرفع المشفّر', 'Performance, security, and transfer upgrades')}
        closeLabel={mt(isRtl, 'إغلاق', 'Close')}
        footer={
          isUpdating ? (
            <MobileButton
              variant="secondary"
              fullWidth
              onClick={() => {
                setShowUpdateSheet(false);
                setIsUpdating(false);
              }}
            >
              {mt(isRtl, 'إخفاء في الخلفية', 'Hide')}
            </MobileButton>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.6fr', gap: 10 }}>
              <MobileButton variant="secondary" onClick={() => setShowUpdateSheet(false)}>
                {mt(isRtl, 'لاحقاً', 'Later')}
              </MobileButton>
              <MobileButton
                variant="primary"
                onClick={() => {
                  triggerHaptic(25);
                  if (!mobileEngine.isNative && typeof navigator !== 'undefined' && /iPhone|iPad|iPod/i.test(navigator.userAgent || '')) {
                    setIsUpdating(true);
                    setUpdateProgress(65);
                    setUpdateStatus(mt(isRtl, 'جاري تحديث نسخة الآيفون والويب...', 'Refreshing iPhone / Web app…'));
                    mobileEngine.applyPwaUpdate?.();
                    return;
                  }
                  setIsUpdating(true);
                  setUpdateProgress(10);
                  setUpdateStatus(mt(isRtl, 'بدء التنزيل...', 'Starting download…'));
                  mobileEngine.triggerUpdateInstallation?.(
                    availableUpdate,
                    (prog) => {
                      const pct = typeof prog === 'number' ? Math.round(prog) : Math.round(prog?.percent ?? 15);
                      setUpdateProgress(pct);
                      setUpdateStatus(mt(isRtl, `جاري التنزيل: ${pct}%`, `Downloading: ${pct}%`));
                    },
                    () => {
                      setUpdateProgress(100);
                      setIsUpdating(false);
                      setUpdateStatus(mt(isRtl, '✓ اكتمل التنزيل! جاري فتح التثبيت...', '✓ Downloaded! Opening installer…'));
                    },
                    (err) => {
                      setIsUpdating(false);
                      setUpdateStatus(err?.message || mt(isRtl, 'تعذر التنزيل التلقائي', 'Download error'));
                    }
                  );
                }}
              >
                {mt(isRtl, 'تحديث وتثبيت الآن', 'Update Now')}
              </MobileButton>
            </div>
          )
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {availableUpdate?.releaseNotes && (
            <div
              className="m-card"
              style={{
                padding: '12px 14px',
                background: 'var(--m-bg-surface-2)',
                fontSize: 12.5,
                lineHeight: 1.6,
                color: 'var(--m-text-secondary)',
                whiteSpace: 'pre-wrap',
                textAlign: 'start',
              }}
            >
              {availableUpdate.releaseNotes}
            </div>
          )}
          {(isUpdating || updateStatus) && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {updateProgress != null && <MobileProgressBar value={updateProgress} />}
              <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--m-accent)', textAlign: 'center' }}>
                {updateStatus}
              </div>
            </div>
          )}
        </div>
      </MobileBottomSheet>

      {/* ── Biometric & PIN Lock Overlay ─────────────────────────────────── */}
      {isLocked && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={mt(isRtl, 'قفل الحماية', 'Security Lock')}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 100,
            background: 'var(--m-bg-canvas)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            overflowY: 'auto',
            paddingTop: 'max(24px, env(safe-area-inset-top))',
            paddingBottom: 'max(24px, env(safe-area-inset-bottom))',
            paddingInline: 20,
            boxSizing: 'border-box',
          }}
        >
          <div
            style={{
              width: '100%',
              maxWidth: 340,
              margin: 'auto 0',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              textAlign: 'center',
            }}
          >
            {/* Status Emblem */}
            <div
              className={pinError ? 'm-pin-shake' : undefined}
              style={{
                width: 68,
                height: 68,
                borderRadius: 22,
                background: pinSuccess
                  ? 'var(--m-success)'
                  : pinError
                  ? 'var(--m-danger)'
                  : 'var(--m-accent-grad)',
                color: '#ffffff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                marginBottom: 16,
                boxShadow: 'var(--m-shadow-cta)',
                transition: 'background-color 180ms ease',
              }}
            >
              {pinSuccess ? (
                <svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              ) : (
                <FingerprintIcon size={32} />
              )}
            </div>

            <h2 style={{ margin: '0 0 6px', fontSize: 19, fontWeight: 800, color: 'var(--m-text-primary)', lineHeight: 1.3 }}>
              {mt(isRtl, 'AuraSync محمي بالقفل', 'AuraSync Locked')}
            </h2>
            <p style={{ margin: '0 0 18px', fontSize: 12.5, lineHeight: 1.55, color: 'var(--m-text-secondary)', maxWidth: 280 }}>
              {mt(
                isRtl,
                `المس مستشعر البصمة أو أدخل رمز PIN (${pinLength} أرقام)`,
                `Use fingerprint unlock or enter your ${pinLength}-digit PIN`
              )}
            </p>

            {/* Biometric Trigger Button */}
            <MobileButton
              variant="secondary"
              loading={isAuthenticating}
              onClick={handleUnlockBiometric}
              style={{
                marginBottom: 18,
                borderColor: 'var(--m-accent-border)',
                background: 'var(--m-accent-soft)',
                color: 'var(--m-accent)',
              }}
            >
              {!isAuthenticating && <FingerprintIcon size={18} />}
              <span>
                {isAuthenticating
                  ? mt(isRtl, 'جاري التحقق...', 'Scanning biometrics…')
                  : mt(isRtl, 'المس البصمة / Face ID', 'Unlock with Biometrics')}
              </span>
            </MobileButton>

            {/* Error Banner */}
            {(bioError || pinError) && (
              <div
                role="alert"
                className="m-pin-shake"
                style={{
                  marginBottom: 14,
                  padding: '8px 14px',
                  borderRadius: 12,
                  background: 'var(--m-danger-soft)',
                  border: '1px solid var(--m-danger-border)',
                  color: 'var(--m-danger)',
                  fontSize: 12.5,
                  fontWeight: 700,
                }}
              >
                {pinError
                  ? mt(isRtl, 'رمز PIN غير صحيح، حاول مجدداً', 'Incorrect PIN. Please try again.')
                  : mt(isRtl, 'لم يتم التحقق من البصمة، استخدم رمز PIN', 'Biometric not recognized. Use PIN.')}
              </div>
            )}

            {/* Dynamic PIN Dots (4–6+ digits) */}
            <div
              dir="ltr"
              className={pinError ? 'm-pin-shake' : undefined}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: pinLength > 5 ? 12 : 16,
                marginBottom: 22,
              }}
            >
              {Array.from({ length: pinLength }).map((_, idx) => {
                const isFilled = enteredPin.length > idx;
                const dotColor = pinSuccess
                  ? 'var(--m-success)'
                  : pinError
                  ? 'var(--m-danger)'
                  : isFilled
                  ? 'var(--m-accent)'
                  : 'transparent';
                const borderColor = pinSuccess
                  ? 'var(--m-success)'
                  : pinError
                  ? 'var(--m-danger)'
                  : isFilled
                  ? 'var(--m-accent)'
                  : 'var(--m-border-strong)';
                return (
                  <div
                    key={idx}
                    style={{
                      width: 14,
                      height: 14,
                      borderRadius: '50%',
                      border: `2px solid ${borderColor}`,
                      background: dotColor,
                      transform: isFilled ? 'scale(1.16)' : 'scale(1)',
                      transition: 'transform 130ms var(--m-ease), background-color 130ms ease, border-color 130ms ease',
                    }}
                  />
                );
              })}
            </div>

            {/* 12-Key Numeric Keypad */}
            <div
              dir="ltr"
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(3, 66px)',
                gap: 12,
                justifyContent: 'center',
                marginBottom: 16,
              }}
            >
              {[
                { val: '1', sub: '' },
                { val: '2', sub: 'ABC' },
                { val: '3', sub: 'DEF' },
                { val: '4', sub: 'GHI' },
                { val: '5', sub: 'JKL' },
                { val: '6', sub: 'MNO' },
                { val: '7', sub: 'PQRS' },
                { val: '8', sub: 'TUV' },
                { val: '9', sub: 'WXYZ' },
                { val: 'bio', isBio: true },
                { val: '0', sub: '+' },
                { val: 'back', isBack: true },
              ].map(({ val, sub, isBio, isBack }) => {
                if (isBio) {
                  return (
                    <button
                      key="bio"
                      type="button"
                      onClick={handleUnlockBiometric}
                      aria-label={mt(isRtl, 'مسح البصمة', 'Scan biometrics')}
                      className="m-press"
                      style={{
                        width: 66,
                        height: 66,
                        borderRadius: '50%',
                        background: 'var(--m-accent-soft)',
                        border: '1px solid var(--m-accent-border)',
                        color: 'var(--m-accent)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'pointer',
                      }}
                    >
                      <FingerprintIcon size={24} />
                    </button>
                  );
                }

                if (isBack) {
                  return (
                    <button
                      key="back"
                      type="button"
                      onClick={handleBackspace}
                      aria-label={mt(isRtl, 'مسح رقم', 'Backspace')}
                      className="m-press"
                      style={{
                        width: 66,
                        height: 66,
                        borderRadius: '50%',
                        background: 'transparent',
                        border: '1px solid var(--m-border-subtle)',
                        color: 'var(--m-text-secondary)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'pointer',
                      }}
                    >
                      <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M21 4H8l-7 8 7 8h13a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2z" />
                        <line x1="18" y1="9" x2="12" y2="15" />
                        <line x1="12" y1="9" x2="18" y2="15" />
                      </svg>
                    </button>
                  );
                }

                return (
                  <button
                    key={val}
                    type="button"
                    onClick={() => handleDigitPress(val)}
                    className="m-press m-tabular"
                    style={{
                      width: 66,
                      height: 66,
                      borderRadius: '50%',
                      background: 'var(--m-bg-surface)',
                      border: '1px solid var(--m-border-subtle)',
                      color: 'var(--m-text-primary)',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                    }}
                  >
                    <span style={{ fontSize: 21, fontWeight: 700, lineHeight: 1 }}>{val}</span>
                    {sub && (
                      <span style={{ fontSize: 9, fontWeight: 600, color: 'var(--m-text-muted)', letterSpacing: 1, marginTop: 2 }}>
                        {sub}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {!hasCustomPin && (
              <div style={{ fontSize: 12, color: 'var(--m-text-muted)', fontWeight: 500 }}>
                {mt(isRtl, 'الرمز الافتراضي: 1234 (غيّره من الإعدادات)', 'Default PIN: 1234 (Changeable in Settings)')}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
