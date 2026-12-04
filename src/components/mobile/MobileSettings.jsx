import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useTranslation } from '../../i18n';
import { mobileEngine, AURASYNC_MOBILE_FOLDER } from '../../mobile/mobileEngine';
import {
  MobileBottomSheet,
  MobileButton,
  MobileCard,
  MobileCloudIcon,
  MobileProgressBar,
  MobileSectionLabel,
  MobileSettingRow,
  MobileStatusPill,
  MobileToggle,
  mt,
  triggerHaptic,
} from './mobileUi';

const SYNC_MODES = [
  {
    id: 'zero_delete',
    arTitle: 'حماية كاملة (بلا حذف)',
    enTitle: 'Zero-Delete Vault',
    arDesc: 'يحفظ النسخ السحابية ويمنع حذفها عند تنظيف الهاتف أو الفهرس المحلي.',
    enDesc: 'Protects cloud backups even when clearing phone cache or local index.',
    tone: 'success',
  },
  {
    id: 'mirror',
    arTitle: 'مزامنة متطابقة (ثنائية)',
    enTitle: '2-Way Mirror',
    arDesc: 'يبقي ملفات الهاتف ومجلد aurasync-mobile في السحابة متطابقين.',
    enDesc: 'Keeps phone backups and your aurasync-mobile cloud folder mirrored.',
    tone: 'accent',
  },
  {
    id: 'cloud_only',
    arTitle: 'السحابة فقط (توفير المساحة)',
    enTitle: 'Cloud-Only Space Saver',
    arDesc: 'يركّز على الحفظ السحابي لتتمكن من إخلاء ذاكرة الهاتف المؤقتة بأمان.',
    enDesc: 'Prioritizes cloud storage so you can safely clear phone staging cache.',
    tone: 'warning',
  },
];

const PERMISSION_ITEMS = [
  { key: 'photos', ar: 'الصور', en: 'Photos' },
  { key: 'videos', ar: 'الفيديو', en: 'Videos' },
  { key: 'audio', ar: 'الصوتيات', en: 'Audio' },
  { key: 'allFiles', ar: 'كل الملفات', en: 'All Files' },
  { key: 'notifications', ar: 'الإشعارات', en: 'Notifications' },
];

function normalizeSyncMode(rawMode) {
  if (rawMode === 'safe' || rawMode === 'zero_delete') return 'zero_delete';
  if (rawMode === 'free_up_space' || rawMode === 'cloud_only') return 'cloud_only';
  return 'mirror';
}

function getBackupSummary(files) {
  const list = Array.isArray(files) ? files : [];
  const backedUp = list.filter((f) => f && (f.status === 'synced' || Boolean(f.cloudFileId)));
  const totalMB = backedUp.reduce((acc, f) => acc + (Number(f.sizeMB) || 0), 0);
  return {
    totalCount: list.length,
    backedUpCount: backedUp.length,
    backedUpMB: Number(totalMB.toFixed(1)),
  };
}

function getStagedMB(stagedFiles) {
  const list = Array.isArray(stagedFiles) ? stagedFiles : [];
  const mb = list.reduce((acc, f) => {
    const picked = mobileEngine.getPickedFile?.(f.id);
    if (picked && typeof picked.size === 'number') return acc + picked.size / 1048576;
    return acc + (Number(f.sizeMB) || 0);
  }, 0);
  return Number(mb.toFixed(1));
}

function SegmentedChoice({ options, value, onSelect, ariaLabel }) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      style={{
        display: 'grid',
        gridTemplateColumns: `repeat(${options.length}, 1fr)`,
        gap: 6,
        padding: 4,
        borderRadius: 'var(--m-r-control)',
        background: 'var(--m-bg-surface-2)',
        border: '1px solid var(--m-border-subtle)',
      }}
    >
      {options.map((opt) => {
        const selected = opt.id === value;
        return (
          <button
            key={opt.id}
            type="button"
            aria-pressed={selected}
            onClick={() => {
              if (!selected) onSelect(opt.id);
            }}
            className="m-press m-touch-target"
            style={{
              minWidth: 0,
              minHeight: 44,
              padding: '8px 10px',
              borderRadius: 11,
              border: selected ? '1px solid var(--m-accent-border)' : '1px solid transparent',
              background: selected ? 'var(--m-bg-surface)' : 'transparent',
              color: selected ? 'var(--m-accent)' : 'var(--m-text-secondary)',
              boxShadow: selected ? 'var(--m-shadow-card)' : 'none',
              fontSize: 13,
              fontWeight: selected ? 700 : 600,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              cursor: selected ? 'default' : 'pointer',
            }}
          >
            {opt.icon}
            <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {opt.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * Mobile Settings & Vault Control Screen.
 * Built with Soft-Luxury Dark/Light tokens, GPU-safe interactions, and honest engine wiring.
 */
export default function MobileSettings({
  version = '1.0.74',
  theme = 'dark',
  isDark: isDarkProp,
  language: languageProp,
  isRtl: isRtlProp,
  isOnline: isOnlineProp,
  onToggleTheme,
  onToggleLanguage,
  onSwitchToDesktop,
  onLockNow,
  onShowToast,
  showToast,
}) {
  const { language: ctxLanguage, setLanguage } = useTranslation();
  const [settings, setSettings] = useState(() => mobileEngine.settings || {});
  const [accounts, setAccounts] = useState(() => mobileEngine.accounts || []);
  const [uploadedFiles, setUploadedFiles] = useState(() => mobileEngine.uploadedFiles || []);
  const [stagedFiles, setStagedFiles] = useState(() => mobileEngine.stagedShareFiles || []);
  const [uploadFailures, setUploadFailures] = useState(() => mobileEngine.uploadFailures || []);
  const [engineOnline, setEngineOnline] = useState(() => mobileEngine.isOnline !== false);

  const language = languageProp || ctxLanguage || settings.language || 'ar';
  const isRtl = typeof isRtlProp === 'boolean' ? isRtlProp : language === 'ar';
  const isDark = typeof isDarkProp === 'boolean' ? isDarkProp : theme !== 'light';
  const isOnline = typeof isOnlineProp === 'boolean' ? isOnlineProp : engineOnline;

  const notify = useCallback(
    (msg, type = 'info') => {
      const handler = onShowToast || showToast;
      if (typeof handler === 'function') handler(msg, type);
    },
    [onShowToast, showToast]
  );

  // Security & Permissions state
  const [isDefaultPin, setIsDefaultPin] = useState(() =>
    typeof mobileEngine.isDefaultPin === 'function' ? mobileEngine.isDefaultPin() : !mobileEngine.hasPin?.()
  );
  const [pinLength, setPinLength] = useState(() =>
    typeof mobileEngine.getPinLength === 'function' ? mobileEngine.getPinLength() : 4
  );
  const [webAuthnEnrolled, setWebAuthnEnrolled] = useState(() => Boolean(mobileEngine.hasRegisteredWebAuthn?.()));
  const [isEnrollingBio, setIsEnrollingBio] = useState(false);
  const [isTestingBio, setIsTestingBio] = useState(false);
  const [permStatus, setPermStatus] = useState(() =>
    mobileEngine.settings?.permissions || {
      photos: false,
      videos: false,
      audio: false,
      allFiles: false,
      notifications: false,
    }
  );
  const [isRequestingPerms, setIsRequestingPerms] = useState(false);

  // PIN bottom sheet state
  const [showPinSheet, setShowPinSheet] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinConfirmInput, setPinConfirmInput] = useState('');
  const [pinError, setPinError] = useState('');

  // Storage & Cleanup state
  const [isFreeingSpace, setIsFreeingSpace] = useState(false);
  const [lastCleanupResult, setLastCleanupResult] = useState(null);
  const [isDownloadingAll, setIsDownloadingAll] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [downloadSummary, setDownloadSummary] = useState(null);

  // OAuth Keys & Session Import sheets state
  const [showOAuthSheet, setShowOAuthSheet] = useState(false);
  const [customGoogleId, setCustomGoogleId] = useState(() => mobileEngine.getCustomOAuthConfig('google').clientId || '');
  const [customGoogleSecret, setCustomGoogleSecret] = useState(() => mobileEngine.getCustomOAuthConfig('google').clientSecret || '');
  const [customOneDriveId, setCustomOneDriveId] = useState(() => mobileEngine.getCustomOAuthConfig('onedrive').clientId || '');
  const [customDropboxKey, setCustomDropboxKey] = useState(() => mobileEngine.getCustomOAuthConfig('dropbox').clientId || '');
  const [customDropboxSecret, setCustomDropboxSecret] = useState(() => {
    const cfg = mobileEngine.getCustomOAuthConfig('dropbox');
    return cfg.dropboxSecret || cfg.clientSecret || '';
  });
  const [showGoogleSecretText, setShowGoogleSecretText] = useState(false);
  const [showDropboxSecretText, setShowDropboxSecretText] = useState(false);
  const [oauthError, setOauthError] = useState('');
  const [oauthSavedMsg, setOauthSavedMsg] = useState('');
  const [isSavingOAuth, setIsSavingOAuth] = useState(false);
  const [customKeyCount, setCustomKeyCount] = useState(() => {
    let count = 0;
    if (mobileEngine.getCustomOAuthConfig('google').clientId) count += 1;
    if (mobileEngine.getCustomOAuthConfig('onedrive').clientId) count += 1;
    if (mobileEngine.getCustomOAuthConfig('dropbox').clientId) count += 1;
    return count;
  });

  const [showSessionSheet, setShowSessionSheet] = useState(false);
  const [sessionTokenInput, setSessionTokenInput] = useState('');
  const [sessionError, setSessionError] = useState('');
  const [isImportingSession, setIsImportingSession] = useState(false);

  // iOS Guide sheet
  const [showIosGuideSheet, setShowIosGuideSheet] = useState(false);

  // Updater & Diagnostics state
  const [updateInfo, setUpdateInfo] = useState(() => mobileEngine.cachedUpdate || null);
  const [updateCheckState, setUpdateCheckState] = useState(() =>
    mobileEngine.cachedUpdate?.hasUpdate ? 'available' : 'idle'
  );
  const [isCheckingUpdates, setIsCheckingUpdates] = useState(false);
  const [showUpdateSheet, setShowUpdateSheet] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [updateProgress, setUpdateProgress] = useState(0);
  const [updateStatus, setUpdateStatus] = useState('');
  const [updateError, setUpdateError] = useState('');
  const updateCancelledRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Danger Zone 2-step Wipe / Disconnect sheet
  const [showWipeSheet, setShowWipeSheet] = useState(false);
  const [wipeStep, setWipeStep] = useState(1);
  const [wipeScope, setWipeScope] = useState('local_cache');
  const [wipeAck, setWipeAck] = useState(false);
  const [wipeError, setWipeError] = useState('');
  const [isWiping, setIsWiping] = useState(false);

  const runtimeInfo = useMemo(() => mobileEngine.getPlatformRuntime(), []);

  useEffect(() => {
    let active = true;
    const refreshPermissions = () => {
      if (typeof mobileEngine.getPermissionsStatus !== 'function') return;
      mobileEngine
        .getPermissionsStatus()
        .then((status) => {
          if (active && status) setPermStatus(status);
        })
        .catch(() => {});
    };

    refreshPermissions();

    const unsub = mobileEngine.subscribe((event, data) => {
      if (!active) return;
      if (event === 'accounts_updated') {
        setAccounts(Array.isArray(data) ? data : []);
      } else if (event === 'files_updated') {
        setUploadedFiles(Array.isArray(data) ? data : []);
        setUploadFailures([...(mobileEngine.uploadFailures || [])]);
      } else if (event === 'share_staged') {
        setStagedFiles(Array.isArray(data) ? data : []);
      } else if (event === 'settings_updated' && data) {
        setSettings(data);
        if (typeof mobileEngine.isDefaultPin === 'function') setIsDefaultPin(mobileEngine.isDefaultPin());
        if (typeof mobileEngine.getPinLength === 'function') setPinLength(mobileEngine.getPinLength());
        if (data.permissions) setPermStatus(data.permissions);
        if (typeof document !== 'undefined') {
          document.documentElement.classList.toggle('perf-lite', Boolean(data.liteMode));
        }
      } else if (event === 'update_available' && data?.hasUpdate) {
        setUpdateInfo(data);
        setUpdateCheckState('available');
      } else if (event === 'network_changed' && typeof data?.isOnline === 'boolean') {
        setEngineOnline(data.isOnline);
      }
    });

    const handleResume = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        refreshPermissions();
      }
    };
    document.addEventListener('visibilitychange', handleResume);
    window.addEventListener('focus', refreshPermissions);

    return () => {
      active = false;
      unsub();
      document.removeEventListener('visibilitychange', handleResume);
      window.removeEventListener('focus', refreshPermissions);
    };
  }, []);

  // ─── Appearance & Performance Handlers ──────────────────────────────────────

  const handleThemeSelect = () => {
    triggerHaptic(15);
    if (typeof onToggleTheme === 'function') {
      onToggleTheme();
      return;
    }
    const next = isDark ? 'light' : 'dark';
    setSettings((prev) => ({ ...prev, theme: next }));
    mobileEngine.saveSettings({ theme: next });
    notify(
      next === 'dark'
        ? mt(isRtl, 'تم تفعيل المظهر الداكن', 'Dark theme activated')
        : mt(isRtl, 'تم تفعيل المظهر الفاتح', 'Light theme activated'),
      'info'
    );
  };

  const handleLanguageSelect = () => {
    triggerHaptic(15);
    if (typeof onToggleLanguage === 'function') {
      onToggleLanguage();
      return;
    }
    const next = isRtl ? 'en' : 'ar';
    if (setLanguage) setLanguage(next);
    mobileEngine.saveSettings({ language: next });
    notify(next === 'ar' ? 'تم تحويل الواجهة إلى العربية' : 'Language switched to English', 'success');
  };

  const handleToggleLiteMode = () => {
    triggerHaptic(15);
    const nextLite = !Boolean(settings.liteMode);
    setSettings((prev) => ({ ...prev, liteMode: nextLite }));
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('perf-lite', nextLite);
    }
    mobileEngine.saveSettings({ liteMode: nextLite });
    notify(
      nextLite
        ? mt(isRtl, '✓ تم تفعيل الوضع الخفيف الفائق للأداء السريع', '✓ Fast Lite Mode enabled for smooth 60fps')
        : mt(isRtl, 'تم إيقاف الوضع الخفيف وإعادة التأثيرات القياسية', 'Standard visual transitions restored'),
      'info'
    );
  };

  // ─── Security, PIN, Biometrics & Permissions Handlers ───────────────────────

  const handleToggleBiometricLock = () => {
    triggerHaptic(15);
    const next = !Boolean(settings.biometricLock);
    setSettings((prev) => ({ ...prev, biometricLock: next }));
    mobileEngine.saveSettings({ biometricLock: next });
    if (next) {
      notify(
        isDefaultPin
          ? mt(
              isRtl,
              'تم تفعيل القفل (الرمز الافتراضي 1234 — يُنصح بتغييره الآن)',
              'App lock enabled (Default PIN is 1234 — recommend changing it)'
            )
          : mt(
              isRtl,
              `تم تفعيل قفل البصمة ورمز PIN المخصّص (${pinLength} أرقام)`,
              `Biometric & custom ${pinLength}-digit PIN lock enabled`
            ),
        'success'
      );
    } else {
      notify(mt(isRtl, 'تم تعطيل قفل التطبيق عند الفتح', 'App lock disabled'), 'warn');
    }
  };

  const handleOpenPinSheet = () => {
    triggerHaptic(15);
    setPinInput('');
    setPinConfirmInput('');
    setPinError('');
    setShowPinSheet(true);
  };

  const handleSaveNewPin = () => {
    triggerHaptic(20);
    const clean = pinInput.trim();
    const confirm = pinConfirmInput.trim();

    if (!/^\d{4,6}$/.test(clean)) {
      setPinError(mt(isRtl, 'يجب أن يتكون رمز PIN من 4 إلى 6 أرقام فقط', 'PIN must be between 4 and 6 digits'));
      return;
    }
    if (clean !== confirm) {
      setPinError(mt(isRtl, 'رمزا PIN غير متطابقين — أعد التحقق', 'PIN confirmation does not match'));
      return;
    }

    try {
      mobileEngine.setSecurityPin(clean);
      setIsDefaultPin(mobileEngine.isDefaultPin ? mobileEngine.isDefaultPin() : false);
      setPinLength(clean.length);
      setShowPinSheet(false);
      setPinInput('');
      setPinConfirmInput('');
      setPinError('');
      notify(
        mt(
          isRtl,
          `✓ تم حفظ وتشفير رمز PIN المخصّص (${clean.length} أرقام)`,
          `✓ Custom ${clean.length}-digit PIN hashed & saved`
        ),
        'success'
      );
    } catch (err) {
      setPinError(err?.message || mt(isRtl, 'تعذر حفظ الرمز', 'Could not save PIN'));
    }
  };

  const handleEnrollBiometric = async () => {
    if (isEnrollingBio) return;
    triggerHaptic(20);
    setIsEnrollingBio(true);
    try {
      const enrolled = await mobileEngine.registerBiometric();
      if (enrolled) {
        setWebAuthnEnrolled(true);
        notify(
          mt(isRtl, '✓ تم تسجيل مفتاح البصمة / Face ID بنجاح', '✓ Biometric passkey enrolled successfully'),
          'success'
        );
      } else if (runtimeInfo.isAndroidNative) {
        notify(
          mt(
            isRtl,
            'أندرويد يستخدم بصمة النظام مباشرة — اضغط "اختبار البصمة" للتحقق',
            'Android uses OS-enrolled biometrics directly — tap Test Biometric'
          ),
          'info'
        );
      } else {
        notify(
          mt(
            isRtl,
            'تعذر التسجيل: تأكد من فتح HTTPS وتفعيل قفل الشاشة / البصمة على الجهاز',
            'Biometric enrollment unavailable — verify HTTPS and device screen lock / Face ID'
          ),
          'warn'
        );
      }
    } catch (err) {
      notify(err?.message || mt(isRtl, 'فشل تسجيل البصمة', 'Biometric registration failed'), 'warn');
    } finally {
      setIsEnrollingBio(false);
    }
  };

  const handleTestBiometric = async () => {
    if (isTestingBio) return;
    triggerHaptic(25);
    if (!settings.biometricLock) {
      notify(
        mt(
          isRtl,
          'فعّل "قفل البصمة والوجه" أعلاه أولاً لاختبار المستشعر الحقيقي',
          'Enable Biometric Lock above first to run a live sensor check'
        ),
        'warn'
      );
      return;
    }

    setIsTestingBio(true);
    try {
      const ok = await mobileEngine.authenticateBiometric();
      if (ok === true) {
        notify(mt(isRtl, '✓ نجح التحقق من البصمة / Face ID ويعمل 100%!', '✓ Biometric verification passed!'), 'success');
      } else if (ok === false) {
        notify(mt(isRtl, '⚠️ لم يتم التعرف على البصمة أو تم الإلغاء', '⚠️ Biometric not recognized or cancelled'), 'warn');
      } else {
        notify(
          mt(
            isRtl,
            isDefaultPin
              ? 'ℹ️ المستشعر غير متاح أو اخترت PIN (الافتراضي: 1234)'
              : 'ℹ️ المستشعر غير متاح أو اخترت رمز PIN المخصّص',
            isDefaultPin
              ? 'ℹ️ Biometric hardware unavailable or PIN chosen (Default: 1234)'
              : 'ℹ️ Biometric hardware unavailable or custom PIN selected'
          ),
          'info'
        );
      }
    } catch (err) {
      notify(err?.message || mt(isRtl, 'خطأ في فحص البصمة', 'Biometric test error'), 'warn');
    } finally {
      setIsTestingBio(false);
    }
  };

  const handleRequestAllPermissions = async () => {
    if (isRequestingPerms) return;
    triggerHaptic(20);
    setIsRequestingPerms(true);
    try {
      const updated = await mobileEngine.requestAllPermissions();
      if (updated) {
        setPermStatus(updated);
        const grantedCount = PERMISSION_ITEMS.filter((p) => Boolean(updated[p.key])).length;
        notify(
          grantedCount > 0
            ? mt(
                isRtl,
                `✓ تم تحديث الأذونات (${grantedCount} من ${PERMISSION_ITEMS.length} مفعّلة)`,
                `✓ Permissions updated (${grantedCount}/${PERMISSION_ITEMS.length} granted)`
              )
            : mt(
                isRtl,
                '⚠️ لم يتم منح أذونات — راجع إعدادات المتصفح أو التطبيق',
                '⚠️ Permissions not granted — check browser or app settings'
              ),
          grantedCount > 0 ? 'success' : 'warn'
        );
      }
    } catch (err) {
      notify(err?.message || mt(isRtl, 'تعذر طلب الأذونات', 'Permission request failed'), 'warn');
    } finally {
      setIsRequestingPerms(false);
    }
  };

  const handleRequestAllFiles = () => {
    triggerHaptic(15);
    if (!runtimeInfo.isAndroidNative) {
      notify(
        mt(
          isRtl,
          'إذن الوصول الكامل للملفات خاص بنسخة Android APK؛ المتصفح يطلب الإذن عند اختيار الملفات',
          'All-Files OS permission applies to Android APK; web browsers prompt safely per pick'
        ),
        'info'
      );
      return;
    }
    mobileEngine.requestAllFilesPermission?.();
    notify(
      mt(isRtl, 'جاري فتح شاشة إذن الوصول لجميع الملفات...', 'Opening Android All-Files Access settings…'),
      'info'
    );
  };

  // ─── Sync Policy, Cache & Cloud Backup Handlers ─────────────────────────────

  const activeSyncMode = normalizeSyncMode(settings.syncMode);

  const handleSelectSyncMode = (modeId) => {
    if (modeId === activeSyncMode) return;
    triggerHaptic(15);
    const patch =
      modeId === 'zero_delete'
        ? { syncMode: 'zero_delete', deleteFromPhoneKeepsCloud: true, deleteFromCloudKeepsPhone: true }
        : { syncMode: modeId };
    setSettings((prev) => ({ ...prev, ...patch }));
    mobileEngine.saveSettings(patch);
    const chosen = SYNC_MODES.find((m) => m.id === modeId);
    notify(
      mt(isRtl, `✓ تم تطبيق سياسة: ${chosen?.arTitle}`, `✓ Sync policy set: ${chosen?.enTitle}`),
      'success'
    );
  };

  const handleToggleSafeguard = (key) => {
    triggerHaptic(15);
    const nextVal = !Boolean(settings[key]);
    const patch = { [key]: nextVal };
    if (key === 'deleteFromPhoneKeepsCloud' && !nextVal && activeSyncMode === 'zero_delete') {
      patch.syncMode = 'mirror';
    }
    setSettings((prev) => ({ ...prev, ...patch }));
    mobileEngine.saveSettings(patch);
    if (patch.syncMode === 'mirror') {
      notify(
        mt(
          isRtl,
          'تم تحويل وضع المزامنة إلى "متطابقة" بعد إيقاف حماية عدم الحذف',
          'Switched sync policy to 2-Way Mirror after disabling Zero-Delete guard'
        ),
        'info'
      );
    }
  };

  const handleFreeUpSpace = async () => {
    if (isFreeingSpace) return;
    triggerHaptic(25);
    setIsFreeingSpace(true);
    const failedBefore = uploadFailures.length;
    try {
      const res = await mobileEngine.freeSpaceCleanup();
      setStagedFiles([]);
      setUploadFailures([]);
      setLastCleanupResult({ ...res, failedCleared: failedBefore });

      if (res.freedCount > 0 || failedBefore > 0) {
        notify(
          mt(
            isRtl,
            `✓ تم تفريغ ${res.freedCount} عنصر مؤقت (${res.freedMB} MB) و${failedBefore} طابور فاشل. محفوظ بالسحابة: ${res.backedUpCount} ملف (${res.backedUpMB} MB).`,
            `✓ Freed ${res.freedCount} staged item(s) (${res.freedMB} MB) & ${failedBefore} failed queue item(s). Cloud backup: ${res.backedUpCount} file(s) (${res.backedUpMB} MB).`
          ),
          'success'
        );
      } else {
        notify(
          mt(
            isRtl,
            `✓ ذاكرة التطبيق المؤقتة نظيفة بالفعل (${res.backedUpCount} ملف محفوظ في ${AURASYNC_MOBILE_FOLDER})؛ يمكنك حذف صورك الأصلية من المعرض يدوياً.`,
            `✓ App cache is already clean (${res.backedUpCount} file(s) safely in ${AURASYNC_MOBILE_FOLDER}); original Photos can be removed manually.`
          ),
          'info'
        );
      }
    } catch (err) {
      notify(err?.message || mt(isRtl, 'تعذر تنظيف الذاكرة المؤقتة', 'Cache cleanup failed'), 'warn');
    } finally {
      setIsFreeingSpace(false);
    }
  };

  const handleDownloadAllFromCloud = async () => {
    if (isDownloadingAll) return;
    triggerHaptic(25);

    if (!isOnline) {
      notify(mt(isRtl, '⚠️ أنت غير متصل بالإنترنت — اتصل أولاً لتنزيل الملفات', '⚠️ Offline — connect to the internet first'), 'warn');
      return;
    }
    if (!accounts || accounts.length === 0) {
      notify(
        mt(isRtl, '⚠️ اربط حساباً سحابياً أولاً من الرئيسية قبل تنزيل النسخة الاحتياطية', '⚠️ Connect a cloud account on Home first'),
        'warn'
      );
      return;
    }
    const cloudFiles = uploadedFiles || [];
    if (cloudFiles.length === 0) {
      notify(
        mt(isRtl, `ℹ️ مجلد ${AURASYNC_MOBILE_FOLDER} فارغ حالياً — لا توجد ملفات للتنزيل`, `ℹ️ ${AURASYNC_MOBILE_FOLDER} is empty — nothing to download`),
        'info'
      );
      return;
    }

    const totalCount = cloudFiles.length;
    const totalMB = Number(cloudFiles.reduce((acc, f) => acc + (Number(f.sizeMB) || 0), 0).toFixed(1));
    setIsDownloadingAll(true);
    setDownloadProgress(5);
    setDownloadSummary(null);

    try {
      const downloadedCount = await mobileEngine.downloadAllCloudFiles((pct) => {
        setDownloadProgress(Math.max(5, Math.min(100, Math.round(pct))));
      });
      const failedCount = Math.max(0, totalCount - downloadedCount);

      if (downloadedCount >= totalCount) {
        const msg = mt(
          isRtl,
          `✓ تم تنزيل جميع الملفات (${downloadedCount}/${totalCount} • ${totalMB} MB) من ${AURASYNC_MOBILE_FOLDER}`,
          `✓ Downloaded all ${downloadedCount}/${totalCount} cloud file(s) (${totalMB} MB) from ${AURASYNC_MOBILE_FOLDER}`
        );
        setDownloadSummary({ tone: 'success', text: msg });
        notify(msg, 'success');
      } else if (downloadedCount > 0) {
        const msg = mt(
          isRtl,
          `⚠️ اكتمل جزئياً: نُزّل ${downloadedCount} من ${totalCount} ملف، وفشل ${failedCount} ملف (تأكد من الاتصال أو صلاحية الجلسة)`,
          `⚠️ Partial download: ${downloadedCount}/${totalCount} succeeded, ${failedCount} failed`
        );
        setDownloadSummary({ tone: 'warning', text: msg });
        notify(msg, 'warn');
      } else {
        const msg = mt(isRtl, '⚠️ لم يتم تنزيل أي ملف بنجاح', '⚠️ No files could be downloaded');
        setDownloadSummary({ tone: 'danger', text: msg });
        notify(msg, 'warn');
      }
    } catch (err) {
      const msg = err?.message || mt(isRtl, 'تعذر تنزيل الملفات من السحابة', 'Cloud download failed');
      setDownloadSummary({ tone: 'danger', text: msg });
      notify(msg, 'warn');
    } finally {
      setIsDownloadingAll(false);
    }
  };

  // ─── OAuth Keys & Session Import Handlers ───────────────────────────────────

  const handleOpenOAuthSheet = () => {
    triggerHaptic(15);
    const g = mobileEngine.getCustomOAuthConfig('google');
    const o = mobileEngine.getCustomOAuthConfig('onedrive');
    const d = mobileEngine.getCustomOAuthConfig('dropbox');
    setCustomGoogleId(g.clientId || '');
    setCustomGoogleSecret(g.clientSecret || '');
    setCustomOneDriveId(o.clientId || '');
    setCustomDropboxKey(d.clientId || '');
    setCustomDropboxSecret(d.dropboxSecret || d.clientSecret || '');
    setOauthError('');
    setOauthSavedMsg('');
    setShowOAuthSheet(true);
  };

  const handleSaveOAuthKeys = () => {
    if (isSavingOAuth) return;
    triggerHaptic(20);
    setOauthError('');
    setOauthSavedMsg('');

    const gId = customGoogleId.trim();
    const gSecret = customGoogleSecret.trim();
    const odId = customOneDriveId.trim();
    const dbxKey = customDropboxKey.trim();
    const dbxSecret = customDropboxSecret.trim();

    if ([gId, gSecret, odId, dbxKey, dbxSecret].some((v) => /\s/.test(v))) {
      setOauthError(mt(isRtl, 'المفاتيح يجب ألا تحتوي على مسافات فارغة', 'Keys and secrets must not contain spaces'));
      return;
    }
    if (gSecret && !gId) {
      setOauthError(mt(isRtl, 'أدخل Google Client ID عند إدخال Google Client Secret', 'Enter Google Client ID when setting a Client Secret'));
      return;
    }
    if (gId && !gId.includes('.apps.googleusercontent.com') && gId.length < 12) {
      setOauthError(mt(isRtl, 'صيغة Google Client ID تبدو غير مكتملة', 'Google Client ID format looks incomplete'));
      return;
    }
    if (odId && odId.length < 8) {
      setOauthError(mt(isRtl, 'معرف OneDrive Client ID قصير جداً', 'OneDrive Client ID looks too short'));
      return;
    }
    if (dbxSecret && !dbxKey) {
      setOauthError(mt(isRtl, 'أدخل Dropbox App Key عند إضافة Dropbox App Secret', 'Enter Dropbox App Key when providing an App Secret'));
      return;
    }
    if (dbxKey && dbxKey.length < 6) {
      setOauthError(mt(isRtl, 'مفتاح Dropbox App Key غير صالح', 'Dropbox App Key looks too short'));
      return;
    }

    setIsSavingOAuth(true);
    try {
      mobileEngine.saveCustomOAuthConfig('google', { clientId: gId, clientSecret: gSecret });
      mobileEngine.saveCustomOAuthConfig('onedrive', { clientId: odId });
      mobileEngine.saveCustomOAuthConfig('dropbox', {
        clientId: dbxKey,
        dropboxSecret: dbxSecret,
        clientSecret: dbxSecret,
      });
      setCustomKeyCount([gId, odId, dbxKey].filter(Boolean).length);

      const savedMsg = mt(isRtl, '✓ تم حفظ مفاتيح OAuth المخصصة بأمان على الجهاز', '✓ Custom OAuth keys validated and saved locally');
      setOauthSavedMsg(savedMsg);
      notify(savedMsg, 'success');
    } catch (err) {
      setOauthError(err?.message || mt(isRtl, 'تعذر حفظ المفاتيح', 'Failed to save OAuth keys'));
    } finally {
      setIsSavingOAuth(false);
    }
  };

  const handleImportSession = async () => {
    if (isImportingSession) return;
    triggerHaptic(20);
    const trimmed = sessionTokenInput.trim();
    if (!trimmed) {
      setSessionError(mt(isRtl, 'أدخل JSON الجلسة أو Access Token أولاً', 'Paste session JSON or an Access Token first'));
      return;
    }
    if (trimmed.startsWith('{')) {
      try {
        JSON.parse(trimmed);
      } catch (_) {
        setSessionError(mt(isRtl, 'صيغة JSON غير صالحة — تحقق من الأقواس وعلامات التنصيص', 'Invalid JSON format — check quotes and braces'));
        return;
      }
    }

    setSessionError('');
    setIsImportingSession(true);
    try {
      const acc = await mobileEngine.importSessionToken(trimmed);
      setSessionTokenInput('');
      setShowSessionSheet(false);
      notify(mt(isRtl, `✓ تم استيراد الجلسة وربط ${acc.email}`, `✓ Connected ${acc.email}`), 'success');
    } catch (err) {
      const msg = err?.message || mt(isRtl, 'فشل استيراد الجلسة', 'Session import failed');
      setSessionError(msg);
      notify(msg, 'warn');
    } finally {
      setIsImportingSession(false);
    }
  };

  // ─── In-App Updater Handlers ────────────────────────────────────────────────

  const handleCheckForUpdates = async () => {
    if (isCheckingUpdates) return;
    triggerHaptic(15);

    if (!isOnline) {
      setUpdateCheckState('error');
      notify(mt(isRtl, '⚠️ لا يوجد اتصال بالإنترنت للتحقق من التحديثات', '⚠️ Offline — connect to check for updates'), 'warn');
      return;
    }

    setIsCheckingUpdates(true);
    try {
      const res = await mobileEngine.checkForMobileUpdates(version);
      if (res && res.hasUpdate) {
        setUpdateInfo(res);
        setUpdateCheckState('available');
        setUpdateProgress(0);
        setUpdateStatus('');
        setUpdateError('');
        setShowUpdateSheet(true);
        notify(mt(isRtl, `✨ تحديث جديد متاح v${res.latestVersion}`, `✨ Update v${res.latestVersion} available`), 'success');
      } else if (res && !res.hasUpdate) {
        setUpdateCheckState('up_to_date');
        notify(mt(isRtl, `✓ التطبيق محدّث على آخر إصدار (v${version})`, `✓ You are on the latest version (v${version})`), 'success');
      } else {
        setUpdateCheckState('error');
        notify(mt(isRtl, 'تعذر الوصول إلى خادم التحديثات حالياً', 'Could not reach release server right now'), 'warn');
      }
    } catch (err) {
      setUpdateCheckState('error');
      notify(err?.message || mt(isRtl, 'فشل التحقق من التحديثات', 'Update check failed'), 'warn');
    } finally {
      setIsCheckingUpdates(false);
    }
  };

  const handleStartUpdateInstall = () => {
    if (isUpdating || !updateInfo?.apkUrl) return;
    triggerHaptic(25);
    updateCancelledRef.current = false;
    setIsUpdating(true);
    setUpdateError('');
    setUpdateProgress(8);
    setUpdateStatus(mt(isRtl, 'بدء تنزيل حزمة التحديث...', 'Starting APK download…'));

    mobileEngine.triggerUpdateInstallation(
      updateInfo,
      (prog) => {
        if (!mountedRef.current || updateCancelledRef.current) return;
        const pct = typeof prog === 'number' ? Math.round(prog) : Math.round(prog?.percent ?? 15);
        setUpdateProgress(Math.max(0, Math.min(100, pct)));
        setUpdateStatus(mt(isRtl, `جاري تنزيل التحديث: ${pct}%`, `Downloading update: ${pct}%`));
      },
      () => {
        if (!mountedRef.current || updateCancelledRef.current) return;
        setUpdateProgress(100);
        setIsUpdating(false);
        const doneMsg = mt(isRtl, '✓ اكتمل التنزيل! جاري فتح مثبّت أندرويد…', '✓ Download complete! Opening installer…');
        setUpdateStatus(doneMsg);
        notify(doneMsg, 'success');
      },
      (err) => {
        if (!mountedRef.current || updateCancelledRef.current) return;
        setIsUpdating(false);
        const errMsg = err?.message || mt(isRtl, 'تعذر إكمال تنزيل التحديث', 'Update download failed');
        setUpdateError(errMsg);
        setUpdateStatus('');
        notify(errMsg, 'warn');
      }
    );
  };

  const handleCancelUpdateInstall = () => {
    triggerHaptic(15);
    updateCancelledRef.current = true;
    mobileEngine.cancelUpdateInstallation?.();
    setIsUpdating(false);
    setUpdateProgress(0);
    setUpdateError('');
    setUpdateStatus(mt(isRtl, 'تم إلغاء تثبيت التحديث', 'Update installation cancelled'));
  };

  // ─── Danger Zone 2-Step Wipe / Disconnect Handlers ──────────────────────────

  const openWipeFlow = (initialScope = 'local_cache') => {
    triggerHaptic(20);
    setWipeScope(initialScope);
    setWipeStep(1);
    setWipeAck(false);
    setWipeError('');
    setShowWipeSheet(true);
  };

  const wipeScopeDisabledReason = (() => {
    if (wipeScope === 'cloud_files') {
      if (!accounts || accounts.length === 0) {
        return mt(isRtl, 'لا يوجد حساب سحابي مرتبط لمسح مجلده السحابي.', 'No connected cloud account to wipe remotely.');
      }
      if (!isOnline) {
        return mt(isRtl, 'لا يمكن مسح ملفات السحابة بدون اتصال بالإنترنت.', 'Internet connection required to wipe cloud files.');
      }
      if (!uploadedFiles || uploadedFiles.length === 0) {
        return mt(isRtl, `مجلد ${AURASYNC_MOBILE_FOLDER} فارغ بالفعل.`, `${AURASYNC_MOBILE_FOLDER} is already empty.`);
      }
    }
    if (wipeScope === 'disconnect_all' && (!accounts || accounts.length === 0)) {
      return mt(isRtl, 'لا توجد حسابات سحابية مرتبطة حالياً.', 'No cloud accounts are currently connected.');
    }
    return '';
  })();

  const handleExecuteWipe = async () => {
    if (isWiping) return;
    if (wipeScope === 'cloud_files' && !wipeAck) {
      setWipeError(mt(isRtl, 'يرجى تأكيد فهمك لحذف ملفات السحابة نهائياً', 'Please confirm permanent cloud deletion'));
      return;
    }

    triggerHaptic(35);
    setIsWiping(true);
    setWipeError('');

    try {
      if (wipeScope === 'local_cache') {
        await mobileEngine.clearMobileCloudFiles({ localOnly: true });
        mobileEngine.clearStagedShare?.();
        mobileEngine.clearUploadFailures?.();
        setShowWipeSheet(false);
        notify(
          mt(
            isRtl,
            '✓ تم مسح الفهرس المحلي وذاكرة المشاركة المؤقتة مع بقاء ملفاتك في السحابة',
            '✓ Local index & staging cache cleared — cloud backups remain untouched'
          ),
          'success'
        );
      } else if (wipeScope === 'cloud_files') {
        const count = uploadedFiles.length;
        await mobileEngine.clearMobileCloudFiles({ localOnly: false });
        setShowWipeSheet(false);
        notify(
          mt(
            isRtl,
            `تم مسح ${count} ملف من مجلد ${AURASYNC_MOBILE_FOLDER} في السحابة مع بقاء ملفات الهاتف المحلية`,
            `Wiped ${count} file(s) from ${AURASYNC_MOBILE_FOLDER} cloud folder (device files untouched)`
          ),
          'warn'
        );
      } else if (wipeScope === 'disconnect_all') {
        const connected = [...accounts];
        for (const acc of connected) {
          mobileEngine.removeAccount(acc.id);
        }
        await mobileEngine.clearMobileCloudFiles({ localOnly: true });
        mobileEngine.clearStagedShare?.();
        setShowWipeSheet(false);
        notify(
          mt(
            isRtl,
            `تم فصل ${connected.length} حساب سحابي ومسح الفهرس المحلي مع حفظ ملفات السحابة`,
            `Disconnected ${connected.length} account(s) & cleared local cache (cloud files preserved)`
          ),
          'info'
        );
      }
    } catch (err) {
      const msg = err?.message || mt(isRtl, 'تعذر إتمام عملية المسح — حاول مجدداً', 'Wipe operation failed');
      setWipeError(msg);
      notify(msg, 'warn');
    } finally {
      setIsWiping(false);
    }
  };

  // ─── Computed Telemetry ─────────────────────────────────────────────────────

  const backupSummary = useMemo(() => getBackupSummary(uploadedFiles), [uploadedFiles]);
  const stagedMB = useMemo(() => getStagedMB(stagedFiles), [stagedFiles]);
  const grantedPermsCount = useMemo(
    () => PERMISSION_ITEMS.filter((item) => Boolean(permStatus[item.key])).length,
    [permStatus]
  );

  const runtimeLabel = runtimeInfo.isAndroidNative
    ? mt(isRtl, 'تطبيق أندرويد أصلي (APK)', 'Android Native APK')
    : runtimeInfo.isIOS && runtimeInfo.isStandalonePWA
    ? mt(isRtl, 'تطبيق آيفون (iOS PWA)', 'iPhone Standalone PWA')
    : runtimeInfo.isElectron
    ? mt(isRtl, 'معاينة سطح المكتب', 'Desktop Mobile Preview')
    : mt(isRtl, 'متصفح الويب / PWA', 'Mobile Web / PWA');

  const copyText = async (text, arSuccess, enSuccess) => {
    triggerHaptic(12);
    try {
      await navigator.clipboard?.writeText(text);
      notify(mt(isRtl, arSuccess, enSuccess), 'success');
    } catch (_) {
      notify(mt(isRtl, 'تعذر النسخ التلقائي — حدد النص يدوياً', 'Copy unavailable — select text manually'), 'warn');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18, paddingBottom: 12 }}>
      {/* ── 1. APPEARANCE & PERFORMANCE ───────────────────────────────────── */}
      <section aria-label={mt(isRtl, 'المظهر والأداء', 'Appearance & Performance')}>
        <MobileSectionLabel
          isRtl={isRtl}
          label={mt(isRtl, 'المظهر والأداء', 'Appearance & Performance')}
          action={
            <MobileStatusPill tone={settings.liteMode ? 'success' : 'neutral'}>
              {settings.liteMode ? mt(isRtl, 'الوضع الخفيف نشط', 'Lite Active') : `v${version}`}
            </MobileStatusPill>
          }
        />
        <MobileCard padding="14px 16px" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {/* Theme Switcher */}
          <div>
            <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--m-text-secondary)', marginBottom: 8, textAlign: 'start' }}>
              {mt(isRtl, 'مظهر الواجهة', 'Color Theme')}
            </div>
            <SegmentedChoice
              ariaLabel={mt(isRtl, 'اختيار المظهر', 'Select Color Theme')}
              value={isDark ? 'dark' : 'light'}
              onSelect={handleThemeSelect}
              options={[
                {
                  id: 'dark',
                  label: mt(isRtl, 'داكن فاخر', 'Dark'),
                  icon: (
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                    </svg>
                  ),
                },
                {
                  id: 'light',
                  label: mt(isRtl, 'فاتح نقي', 'Light'),
                  icon: (
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                      <circle cx="12" cy="12" r="5" />
                      <line x1="12" y1="1" x2="12" y2="3" />
                      <line x1="12" y1="21" x2="12" y2="23" />
                      <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
                      <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
                    </svg>
                  ),
                },
              ]}
            />
          </div>

          {/* Language Switcher */}
          <div>
            <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--m-text-secondary)', marginBottom: 8, textAlign: 'start' }}>
              {mt(isRtl, 'لغة التطبيق والاتجاه', 'App Language & Direction')}
            </div>
            <SegmentedChoice
              ariaLabel={mt(isRtl, 'اختيار اللغة', 'Select Language')}
              value={isRtl ? 'ar' : 'en'}
              onSelect={handleLanguageSelect}
              options={[
                { id: 'ar', label: 'العربية (RTL)' },
                { id: 'en', label: 'English (LTR)' },
              ]}
            />
          </div>

          {/* Fast Lite Mode Toggle */}
          <MobileSettingRow
            icon={
              <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
              </svg>
            }
            iconBg="var(--m-success-soft)"
            iconColor="var(--m-success)"
            title={mt(isRtl, 'الوضع الخفيف السريع (Lite Mode)', 'Fast Lite Mode')}
            subtitle={mt(
              isRtl,
              'يعطّل الحركات والظلال على مستوى التطبيق بالكامل لسرعة 60fps وتوفير البطارية',
              'Disables animations & shadows globally for crisp 60fps on low-RAM phones'
            )}
            last={!onSwitchToDesktop}
          >
            <MobileToggle
              value={Boolean(settings.liteMode)}
              onChange={handleToggleLiteMode}
              label={mt(isRtl, 'تبديل الوضع الخفيف السريع', 'Toggle Fast Lite Mode')}
              color="var(--m-success)"
            />
          </MobileSettingRow>

          {typeof onSwitchToDesktop === 'function' && (
            <MobileSettingRow
              icon={
                <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <rect x="2" y="3" width="20" height="14" rx="2" ry="2" />
                  <line x1="8" y1="21" x2="16" y2="21" />
                  <line x1="12" y1="17" x2="12" y2="21" />
                </svg>
              }
              iconBg="var(--m-accent-soft)"
              iconColor="var(--m-accent)"
              title={mt(isRtl, 'وضع سطح المكتب', 'Desktop Interface')}
              subtitle={mt(isRtl, 'العودة إلى لوحة التحكم الكاملة', 'Return to full desktop workspace')}
              last
            >
              <MobileButton
                variant="secondary"
                onClick={() => {
                  triggerHaptic(15);
                  onSwitchToDesktop();
                }}
                style={{ padding: '8px 12px', fontSize: 12.5 }}
              >
                {mt(isRtl, 'العودة', 'Switch')}
              </MobileButton>
            </MobileSettingRow>
          )}
        </MobileCard>
      </section>

      {/* ── 2. SECURITY, APP LOCK & PERMISSIONS ───────────────────────────── */}
      <section aria-label={mt(isRtl, 'الأمان وقفل التطبيق', 'Security & App Lock')}>
        <MobileSectionLabel
          isRtl={isRtl}
          label={mt(isRtl, 'الأمان وقفل الخزنة والأذونات', 'Security, App Lock & Permissions')}
          action={
            <MobileStatusPill tone={isDefaultPin ? 'warning' : 'success'} dot>
              {isDefaultPin
                ? mt(isRtl, 'PIN الافتراضي: 1234', 'Default: 1234')
                : mt(isRtl, `PIN مخصّص (${pinLength} أرقام)`, `Custom PIN Active`)}
            </MobileStatusPill>
          }
        />

        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <MobileCard padding="14px 16px">
            {/* Biometric Lock Toggle */}
            <MobileSettingRow
              icon={
                <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 10a2 2 0 0 0-2 2c0 1.02-.1 2.51-.26 4" />
                  <path d="M14 13.12c0 2.38 0 6.38-1 8.88" />
                  <path d="M2 12a10 10 0 0 1 18-6" />
                  <path d="M5 19.5C5.5 18 6 15 6 12a6 6 0 0 1 .34-2" />
                  <path d="M9 6.8a6 6 0 0 1 9 5.2v2" />
                </svg>
              }
              iconBg="var(--m-accent-soft)"
              iconColor="var(--m-accent)"
              title={mt(isRtl, 'قفل البصمة والوجه والـ PIN', 'Biometric & PIN App Lock')}
              subtitle={mt(
                isRtl,
                'يقفل التطبيق تلقائياً عند الخروج ويطلب البصمة أو رمز PIN',
                'Automatically locks vault in background and requires biometrics or PIN'
              )}
            >
              <MobileToggle
                value={Boolean(settings.biometricLock)}
                onChange={handleToggleBiometricLock}
                label={mt(isRtl, 'تفعيل قفل البصمة', 'Toggle Biometric Lock')}
              />
            </MobileSettingRow>

            {/* Backup Security PIN Row */}
            <MobileSettingRow
              icon={
                <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                  <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                </svg>
              }
              iconBg={isDefaultPin ? 'var(--m-warning-soft)' : 'var(--m-success-soft)'}
              iconColor={isDefaultPin ? 'var(--m-warning)' : 'var(--m-success)'}
              title={mt(isRtl, 'رمز PIN الاحتياطي (4–6 أرقام)', 'Vault Security PIN (4–6 digits)')}
              subtitle={
                isDefaultPin
                  ? mt(isRtl, 'الوضع الافتراضي: 1234 — غيّره برمز مشفر خاص بك', 'Default: 1234 — change to a hashed custom PIN')
                  : mt(isRtl, `رمز مخصّص نشط ومشفّر (${pinLength} أرقام)`, `Custom PIN Active (${pinLength} digits, salted SHA-256)`)
              }
              last
            >
              <MobileButton
                variant="secondary"
                onClick={handleOpenPinSheet}
                style={{ padding: '8px 12px', fontSize: 12.5 }}
              >
                {mt(isRtl, 'تغيير PIN', 'Change PIN')}
              </MobileButton>
            </MobileSettingRow>

            {/* Biometric Enroll & Live Test Controls */}
            <div
              style={{
                borderTop: '1px solid var(--m-border-subtle)',
                paddingTop: 12,
                marginTop: 4,
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--m-text-secondary)' }}>
                  {runtimeInfo.isAndroidNative
                    ? mt(isRtl, 'مستشعر البصمة الأصلي في أندرويد', 'Android BiometricPrompt Hardware')
                    : mt(isRtl, 'مفتاح البصمة للمتصفح (WebAuthn)', 'Browser / Passkey Biometrics')}
                </span>
                <MobileStatusPill
                  tone={runtimeInfo.isAndroidNative || webAuthnEnrolled ? 'success' : 'neutral'}
                  dot
                >
                  {runtimeInfo.isAndroidNative
                    ? mt(isRtl, 'مرتبط بالنظام', 'OS Managed')
                    : webAuthnEnrolled
                    ? mt(isRtl, 'مفتاح مسجّل', 'Biometric Enrolled')
                    : mt(isRtl, 'غير مسجّل بعد', 'Not Enrolled')}
                </MobileStatusPill>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(135px, 1fr))', gap: 8 }}>
                <MobileButton
                  variant="secondary"
                  loading={isEnrollingBio}
                  onClick={handleEnrollBiometric}
                  style={{ fontSize: 12.5 }}
                >
                  {mt(isRtl, 'تسجيل بصمة / Passkey', 'Enroll Biometric')}
                </MobileButton>
                <MobileButton
                  variant="secondary"
                  loading={isTestingBio}
                  onClick={handleTestBiometric}
                  style={{ fontSize: 12.5 }}
                >
                  {mt(isRtl, 'اختبار البصمة الآن', 'Test Biometric')}
                </MobileButton>
              </div>

              {settings.biometricLock && typeof onLockNow === 'function' && (
                <MobileButton
                  variant="ghost"
                  fullWidth
                  onClick={() => {
                    triggerHaptic(20);
                    onLockNow();
                  }}
                  style={{
                    border: '1px solid var(--m-border-subtle)',
                    color: 'var(--m-text-primary)',
                    fontSize: 12.5,
                  }}
                >
                  {mt(isRtl, 'قفل الخزنة الآن للاختبار', 'Lock Vault Now')}
                </MobileButton>
              )}
            </div>
          </MobileCard>

          {/* Native & Web Permissions Summary Card */}
          <MobileCard padding="14px 16px" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <div style={{ minWidth: 0, textAlign: 'start' }}>
                <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--m-text-primary)' }}>
                  {mt(isRtl, 'أذونات الجهاز والوسائط', 'Device & Media Permissions')}
                </div>
                <div style={{ fontSize: 12, color: 'var(--m-text-secondary)', marginTop: 2 }}>
                  {mt(isRtl, 'الحالة الفعلية من نظام التشغيل والمتصفح', 'Live permission status from OS & browser')}
                </div>
              </div>
              <MobileStatusPill tone={grantedPermsCount >= 3 ? 'success' : 'warning'} dot>
                <span className="m-tabular" dir="ltr">
                  {grantedPermsCount}/{PERMISSION_ITEMS.length}
                </span>
              </MobileStatusPill>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(128px, 1fr))', gap: 8 }}>
              {PERMISSION_ITEMS.map((item) => {
                const granted = Boolean(permStatus[item.key]);
                return (
                  <div
                    key={item.key}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      padding: '10px 12px',
                      borderRadius: 'var(--m-r-chip)',
                      background: 'var(--m-bg-surface-2)',
                      border: `1px solid ${granted ? 'var(--m-success-border)' : 'var(--m-border-subtle)'}`,
                    }}
                  >
                    <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--m-text-primary)' }}>
                      {mt(isRtl, item.ar, item.en)}
                    </span>
                    <MobileStatusPill tone={granted ? 'success' : 'neutral'} dot>
                      {granted ? mt(isRtl, 'مفعّل', 'On') : mt(isRtl, 'مطلوب', 'Off')}
                    </MobileStatusPill>
                  </div>
                );
              })}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))', gap: 8 }}>
              <MobileButton
                variant="primary"
                loading={isRequestingPerms}
                onClick={handleRequestAllPermissions}
                style={{ fontSize: 12.5 }}
              >
                {mt(isRtl, 'منح / تحديث الأذونات', 'Grant Permissions')}
              </MobileButton>
              <MobileButton
                variant="secondary"
                onClick={handleRequestAllFiles}
                style={{ fontSize: 12.5 }}
              >
                {mt(isRtl, 'إذن كل الملفات (APK)', 'All Files Access')}
              </MobileButton>
            </div>
          </MobileCard>
        </div>
      </section>

      {/* ── 3. SYNC POLICY, STORAGE & CLOUD KEYS ──────────────────────────── */}
      <section aria-label={mt(isRtl, 'المزامنة والتخزين والمفاتيح', 'Sync Policy, Storage & Cloud Keys')}>
        <MobileSectionLabel
          isRtl={isRtl}
          label={mt(isRtl, 'سياسة المزامنة والتخزين ومفاتيح السحابة', 'Sync Policy, Storage & Cloud Keys')}
        />

        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {/* Sync Mode & Deletion Safeguards */}
          <MobileCard padding="14px 16px" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--m-text-primary)', textAlign: 'start' }}>
              {mt(isRtl, 'سياسة المزامنة والحماية من الحذف', 'Sync Policy & Zero-Delete Rules')}
            </div>

            <div role="radiogroup" aria-label={mt(isRtl, 'سياسة المزامنة', 'Sync Policy')} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {SYNC_MODES.map((mode) => {
                const selected = activeSyncMode === mode.id;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => handleSelectSyncMode(mode.id)}
                    className="m-press m-touch-target"
                    style={{
                      width: '100%',
                      padding: '12px 14px',
                      borderRadius: 'var(--m-r-control)',
                      background: selected ? 'var(--m-accent-soft)' : 'var(--m-bg-surface-2)',
                      border: `1px solid ${selected ? 'var(--m-accent-border)' : 'var(--m-border-subtle)'}`,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 12,
                      textAlign: 'start',
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <span style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--m-text-primary)' }}>
                          {mt(isRtl, mode.arTitle, mode.enTitle)}
                        </span>
                        {selected && (
                          <MobileStatusPill tone={mode.tone}>
                            {mt(isRtl, 'نشط', 'Active')}
                          </MobileStatusPill>
                        )}
                      </div>
                      <div style={{ fontSize: 12, lineHeight: 1.5, color: 'var(--m-text-secondary)', marginTop: 3 }}>
                        {mt(isRtl, mode.arDesc, mode.enDesc)}
                      </div>
                    </div>
                    <span
                      aria-hidden="true"
                      style={{
                        width: 20,
                        height: 20,
                        borderRadius: '50%',
                        flexShrink: 0,
                        border: `2px solid ${selected ? 'var(--m-accent)' : 'var(--m-border-strong)'}`,
                        background: selected ? 'var(--m-accent)' : 'transparent',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      {selected && (
                        <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#ffffff' }} />
                      )}
                    </span>
                  </button>
                );
              })}
            </div>

            <MobileSettingRow
              icon={
                <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                </svg>
              }
              iconBg="var(--m-success-soft)"
              iconColor="var(--m-success)"
              title={mt(isRtl, 'حذف الهاتف يُبقي النسخة في السحابة', 'Phone removal keeps cloud copy')}
              subtitle={mt(
                isRtl,
                'يمنع عمليات الحذف المحلية المحترمة لسياسة عدم الحذف من إزالة ملفات aurasync-mobile السحابية',
                'Respects Zero-Delete so local cleanup never deletes files from aurasync-mobile'
              )}
            >
              <MobileToggle
                value={Boolean(settings.deleteFromPhoneKeepsCloud)}
                onChange={() => handleToggleSafeguard('deleteFromPhoneKeepsCloud')}
                label={mt(isRtl, 'حفظ السحابة عند مسح الهاتف', 'Keep cloud files when deleting from phone')}
                color="var(--m-success)"
              />
            </MobileSettingRow>

            <MobileSettingRow
              icon={
                <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <rect x="5" y="2" width="14" height="20" rx="2" ry="2" />
                  <line x1="12" y1="18" x2="12.01" y2="18" />
                </svg>
              }
              iconBg="var(--m-accent-soft)"
              iconColor="var(--m-accent)"
              title={mt(isRtl, 'حذف السحابة لا يمس ملفات الهاتف الأصلية', 'Cloud deletion keeps phone originals')}
              subtitle={mt(
                isRtl,
                'حذف ملف من السحابة يزيل النسخة السحابية فقط ولا يحذف صورك الأصلية من المعرض',
                'Deleting a cloud item only affects the cloud folder; device Gallery photos stay intact'
              )}
              last
            >
              <MobileToggle
                value={Boolean(settings.deleteFromCloudKeepsPhone)}
                onChange={() => handleToggleSafeguard('deleteFromCloudKeepsPhone')}
                label={mt(isRtl, 'حفظ ملفات الهاتف عند مسح السحابة', 'Keep phone originals when deleting from cloud')}
              />
            </MobileSettingRow>
          </MobileCard>

          {/* Storage Telemetry, Cache Cleanup & Full Backup Download */}
          <MobileCard padding="14px 16px" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--m-text-primary)', textAlign: 'start' }}>
                {mt(isRtl, 'تخزين الهاتف والنسخة الاحتياطية', 'Cache Cleanup & Cloud Backup')}
              </div>
              <MobileStatusPill tone="accent">
                <span dir="ltr" className="m-tabular">
                  {backupSummary.backedUpCount} • {backupSummary.backedUpMB} MB
                </span>
              </MobileStatusPill>
            </div>

            {/* Live Telemetry Strip */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
              <div
                style={{
                  minWidth: 0,
                  padding: '10px 10px',
                  borderRadius: 'var(--m-r-chip)',
                  background: 'var(--m-bg-surface-2)',
                  border: '1px solid var(--m-border-subtle)',
                  textAlign: 'start',
                }}
              >
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--m-text-muted)' }}>
                  {mt(isRtl, 'بالسحابة', 'Backed Up')}
                </div>
                <div className="m-tabular" style={{ fontSize: 14, fontWeight: 800, color: 'var(--m-text-primary)', marginTop: 2 }}>
                  {backupSummary.backedUpCount}
                </div>
                <div className="m-tabular" dir="ltr" style={{ fontSize: 11, color: 'var(--m-text-secondary)', textAlign: isRtl ? 'right' : 'left' }}>
                  {backupSummary.backedUpMB} MB
                </div>
              </div>

              <div
                style={{
                  minWidth: 0,
                  padding: '10px 10px',
                  borderRadius: 'var(--m-r-chip)',
                  background: 'var(--m-bg-surface-2)',
                  border: '1px solid var(--m-border-subtle)',
                  textAlign: 'start',
                }}
              >
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--m-text-muted)' }}>
                  {mt(isRtl, 'الذاكرة المؤقتة', 'Staged Cache')}
                </div>
                <div className="m-tabular" style={{ fontSize: 14, fontWeight: 800, color: 'var(--m-text-primary)', marginTop: 2 }}>
                  {stagedFiles.length}
                </div>
                <div className="m-tabular" dir="ltr" style={{ fontSize: 11, color: 'var(--m-text-secondary)', textAlign: isRtl ? 'right' : 'left' }}>
                  {stagedMB} MB
                </div>
              </div>

              <div
                style={{
                  minWidth: 0,
                  padding: '10px 10px',
                  borderRadius: 'var(--m-r-chip)',
                  background: 'var(--m-bg-surface-2)',
                  border: `1px solid ${uploadFailures.length > 0 ? 'var(--m-warning-border)' : 'var(--m-border-subtle)'}`,
                  textAlign: 'start',
                }}
              >
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--m-text-muted)' }}>
                  {mt(isRtl, 'طابور فاشل', 'Retry Queue')}
                </div>
                <div
                  className="m-tabular"
                  style={{
                    fontSize: 14,
                    fontWeight: 800,
                    color: uploadFailures.length > 0 ? 'var(--m-warning)' : 'var(--m-text-primary)',
                    marginTop: 2,
                  }}
                >
                  {uploadFailures.length}
                </div>
                <div style={{ fontSize: 11, color: 'var(--m-text-secondary)' }}>
                  {mt(isRtl, 'عنصر', 'items')}
                </div>
              </div>
            </div>

            <p style={{ margin: 0, fontSize: 12, lineHeight: 1.55, color: 'var(--m-text-secondary)', textAlign: 'start' }}>
              {mt(
                isRtl,
                'ينظف ذاكرة المشاركة المؤقتة وطابور الرفع الفاشل ويعرض حجم ملفاتك المؤمّنة في السحابة (حذف الصور الأصلية يتم يدوياً من المعرض لقيود أمان النظام).',
                'Clears app staging cache & failed retry items while verifying your backed-up cloud totals (OS sandboxing requires removing original Gallery photos manually).'
              )}
            </p>

            <MobileButton variant="primary" fullWidth loading={isFreeingSpace} onClick={handleFreeUpSpace}>
              {isFreeingSpace
                ? mt(isRtl, 'جاري تنظيف الذاكرة المؤقتة...', 'Clearing app cache…')
                : mt(isRtl, 'تنظيف الذاكرة المؤقتة الآن', 'Free Up Phone Cache')}
            </MobileButton>

            {lastCleanupResult && (
              <div
                role="status"
                style={{
                  padding: '10px 12px',
                  borderRadius: 'var(--m-r-chip)',
                  background: 'var(--m-success-soft)',
                  border: '1px solid var(--m-success-border)',
                  fontSize: 12,
                  fontWeight: 600,
                  lineHeight: 1.5,
                  color: 'var(--m-success)',
                  textAlign: 'start',
                }}
              >
                {mt(
                  isRtl,
                  `تم تفريغ ${lastCleanupResult.freedCount} عنصر (${lastCleanupResult.freedMB} MB) و${lastCleanupResult.failedCleared || 0} فاشل • مؤمّن بالسحابة: ${lastCleanupResult.backedUpCount} ملف (${lastCleanupResult.backedUpMB} MB).`,
                  `Cleared ${lastCleanupResult.freedCount} staged (${lastCleanupResult.freedMB} MB) & ${lastCleanupResult.failedCleared || 0} retry items • Safely backed up: ${lastCleanupResult.backedUpCount} file(s) (${lastCleanupResult.backedUpMB} MB).`
                )}
              </div>
            )}

            <div style={{ borderTop: '1px solid var(--m-border-subtle)', paddingTop: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <MobileButton
                variant="secondary"
                fullWidth
                loading={isDownloadingAll}
                disabled={isDownloadingAll}
                onClick={handleDownloadAllFromCloud}
              >
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="7 10 12 15 17 10" />
                  <line x1="12" y1="15" x2="12" y2="3" />
                </svg>
                <span className="m-tabular">
                  {isDownloadingAll
                    ? mt(isRtl, `جاري تنزيل النسخة الاحتياطية (${downloadProgress}%)…`, `Downloading Backup (${downloadProgress}%)…`)
                    : mt(isRtl, `تنزيل كل ملفات ${AURASYNC_MOBILE_FOLDER} إلى الهاتف`, `Download All Cloud Backup (${uploadedFiles.length})`)}
                </span>
              </MobileButton>

              {isDownloadingAll && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <MobileProgressBar value={downloadProgress} />
                  <div className="m-tabular" style={{ fontSize: 12, fontWeight: 700, color: 'var(--m-accent)', textAlign: 'center' }}>
                    {downloadProgress}%
                  </div>
                </div>
              )}

              {downloadSummary && (
                <div
                  role="status"
                  style={{
                    padding: '10px 12px',
                    borderRadius: 'var(--m-r-chip)',
                    background:
                      downloadSummary.tone === 'success'
                        ? 'var(--m-success-soft)'
                        : downloadSummary.tone === 'warning'
                        ? 'var(--m-warning-soft)'
                        : 'var(--m-danger-soft)',
                    border: `1px solid ${
                      downloadSummary.tone === 'success'
                        ? 'var(--m-success-border)'
                        : downloadSummary.tone === 'warning'
                        ? 'var(--m-warning-border)'
                        : 'var(--m-danger-border)'
                    }`,
                    color:
                      downloadSummary.tone === 'success'
                        ? 'var(--m-success)'
                        : downloadSummary.tone === 'warning'
                        ? 'var(--m-warning)'
                        : 'var(--m-danger)',
                    fontSize: 12,
                    fontWeight: 600,
                    lineHeight: 1.5,
                    textAlign: 'start',
                  }}
                >
                  {downloadSummary.text}
                </div>
              )}
            </div>
          </MobileCard>

          {/* Cloud OAuth Keys, Session Import & iPhone PWA Guide */}
          <MobileCard padding="14px 16px">
            <MobileSettingRow
              icon={
                <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4" />
                </svg>
              }
              iconBg="var(--m-accent-soft)"
              iconColor="var(--m-accent)"
              title={mt(isRtl, 'مفاتيح OAuth المخصّصة', 'Custom OAuth Cloud Keys')}
              subtitle={mt(
                isRtl,
                customKeyCount > 0
                  ? `${customKeyCount} مزوّد مخصّص محفوظ (Google / OneDrive / Dropbox)`
                  : 'Google Web ID & Secret + OneDrive ID + Dropbox App Key & Secret',
                customKeyCount > 0
                  ? `${customKeyCount} custom provider key(s) saved locally`
                  : 'Google Web ID & Secret + OneDrive ID + Dropbox Key & Secret'
              )}
            >
              <MobileButton variant="secondary" onClick={handleOpenOAuthSheet} style={{ padding: '8px 12px', fontSize: 12.5 }}>
                {mt(isRtl, 'تعديل', 'Configure')}
              </MobileButton>
            </MobileSettingRow>

            <MobileSettingRow
              icon={
                <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
                  <polyline points="10 17 15 12 10 7" />
                  <line x1="15" y1="12" x2="3" y2="12" />
                </svg>
              }
              iconBg="var(--m-success-soft)"
              iconColor="var(--m-success)"
              title={mt(isRtl, 'استيراد جلسة ربط سريعة', 'Import Session Token')}
              subtitle={mt(isRtl, 'ربط فوري عبر JSON الجلسة أو Access Token', 'Connect instantly with session JSON or Access Token')}
            >
              <MobileButton
                variant="secondary"
                onClick={() => {
                  triggerHaptic(15);
                  setSessionError('');
                  setShowSessionSheet(true);
                }}
                style={{ padding: '8px 12px', fontSize: 12.5 }}
              >
                {mt(isRtl, 'استيراد', 'Import')}
              </MobileButton>
            </MobileSettingRow>

            <MobileSettingRow
              icon={
                <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <rect x="6" y="2" width="12" height="20" rx="2.5" />
                  <line x1="10" y1="18" x2="14" y2="18" />
                </svg>
              }
              iconBg="var(--m-bg-surface-2)"
              iconColor="var(--m-text-primary)"
              title={mt(isRtl, 'دليل الآيفون (iOS PWA) وإعداد OAuth', 'iPhone Free PWA & OAuth Guide')}
              subtitle={mt(isRtl, 'التثبيت المجاني عبر Safari مع روابط إعادة التوجيه', 'Free Safari Home Screen setup & Redirect URIs')}
              last
            >
              <MobileButton
                variant="secondary"
                onClick={() => {
                  triggerHaptic(15);
                  setShowIosGuideSheet(true);
                }}
                style={{ padding: '8px 12px', fontSize: 12.5 }}
              >
                {mt(isRtl, 'الدليل', 'Open Guide')}
              </MobileButton>
            </MobileSettingRow>
          </MobileCard>
        </div>
      </section>

      {/* ── 4. IN-APP UPDATER & SUPPORT DIAGNOSTICS ───────────────────────── */}
      <section aria-label={mt(isRtl, 'التحديثات والتشخيص', 'In-App Updater & Diagnostics')}>
        <MobileSectionLabel
          isRtl={isRtl}
          label={mt(isRtl, 'التحديثات وتشخيص النظام', 'In-App Updater & Support Diagnostics')}
          action={
            <MobileStatusPill tone={isOnline ? 'success' : 'warning'} dot>
              {isOnline ? mt(isRtl, 'متصل', 'Online') : mt(isRtl, 'أوفلاين', 'Offline')}
            </MobileStatusPill>
          }
        />

        <MobileCard padding="14px 16px" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <div style={{ minWidth: 0, textAlign: 'start' }}>
              <div style={{ fontSize: 14.5, fontWeight: 800, color: 'var(--m-text-primary)' }}>
                {mt(isRtl, 'تحديثات AuraSync والتشخيص', 'AuraSync Updates & Diagnostics')}
              </div>
              <div style={{ fontSize: 12, color: 'var(--m-text-secondary)', marginTop: 2 }}>
                {runtimeLabel}
              </div>
            </div>
            <MobileStatusPill tone={updateInfo?.hasUpdate ? 'success' : 'accent'}>
              <span dir="ltr" className="m-tabular">
                v{version}
              </span>
            </MobileStatusPill>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8 }}>
            <div
              style={{
                minWidth: 0,
                padding: '10px 12px',
                borderRadius: 'var(--m-r-chip)',
                background: 'var(--m-bg-surface-2)',
                border: '1px solid var(--m-border-subtle)',
                textAlign: 'start',
              }}
            >
              <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--m-text-muted)' }}>
                {mt(isRtl, 'الحسابات المتصلة', 'Connected Clouds')}
              </div>
              <div className="m-tabular" style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--m-text-primary)', marginTop: 2 }}>
                {accounts.length} • {uploadedFiles.length} {mt(isRtl, 'ملف', 'files')}
              </div>
            </div>

            <div
              style={{
                minWidth: 0,
                padding: '10px 12px',
                borderRadius: 'var(--m-r-chip)',
                background: 'var(--m-bg-surface-2)',
                border: '1px solid var(--m-border-subtle)',
                textAlign: 'start',
              }}
            >
              <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--m-text-muted)' }}>
                {mt(isRtl, 'المجلد المستهدف', 'Cloud Target Folder')}
              </div>
              <div
                dir="ltr"
                style={{
                  fontSize: 12.5,
                  fontWeight: 700,
                  color: 'var(--m-accent)',
                  fontFamily: "'JetBrains Mono', ui-monospace, monospace",
                  marginTop: 3,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  textAlign: isRtl ? 'right' : 'left',
                }}
              >
                {AURASYNC_MOBILE_FOLDER}
              </div>
            </div>
          </div>

          {updateInfo?.hasUpdate && (
            <div
              style={{
                padding: '10px 12px',
                borderRadius: 'var(--m-r-chip)',
                background: 'var(--m-success-soft)',
                border: '1px solid var(--m-success-border)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <div style={{ minWidth: 0, textAlign: 'start' }}>
                <div style={{ fontSize: 12.5, fontWeight: 800, color: 'var(--m-success)' }}>
                  {mt(isRtl, `يتوفر إصدار أحدث v${updateInfo.latestVersion}`, `New release v${updateInfo.latestVersion} available`)}
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--m-text-secondary)', marginTop: 1 }}>
                  {mt(isRtl, 'اضغط لعرض سجل التغييرات والتثبيت', 'View release notes and install update')}
                </div>
              </div>
              <MobileStatusPill tone="success">
                {mt(isRtl, 'جاهز', 'Ready')}
              </MobileStatusPill>
            </div>
          )}

          {!updateInfo?.hasUpdate && updateCheckState === 'up_to_date' && (
            <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--m-success)', textAlign: 'start' }}>
              {mt(isRtl, `✓ أنت على أحدث إصدار رسمي (v${version})`, `✓ Running the latest official build (v${version})`)}
            </div>
          )}

          {updateCheckState === 'error' && (
            <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--m-warning)', textAlign: 'start' }}>
              {mt(isRtl, '⚠️ تعذر التحقق من GitHub Releases — تأكد من الاتصال بالإنترنت', '⚠️ Could not reach GitHub Releases — verify network connection')}
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: updateInfo?.hasUpdate ? '1fr 1fr' : '1fr', gap: 8 }}>
            <MobileButton variant="secondary" loading={isCheckingUpdates} onClick={handleCheckForUpdates}>
              {isCheckingUpdates
                ? mt(isRtl, 'جاري الفحص...', 'Checking…')
                : mt(isRtl, 'التحقق من التحديثات', 'Check for Updates')}
            </MobileButton>

            {updateInfo?.hasUpdate && (
              <MobileButton
                variant="primary"
                onClick={() => {
                  triggerHaptic(15);
                  setUpdateError('');
                  setShowUpdateSheet(true);
                }}
              >
                {mt(isRtl, `تثبيت v${updateInfo.latestVersion}`, `Install v${updateInfo.latestVersion}`)}
              </MobileButton>
            )}
          </div>
        </MobileCard>
      </section>

      {/* ── 5. DANGER ZONE (WIPE CACHE / CLOUD / DISCONNECT) ──────────────── */}
      <section aria-label={mt(isRtl, 'منطقة الخطر', 'Danger Zone')}>
        <MobileSectionLabel isRtl={isRtl} label={mt(isRtl, 'منطقة الخطر وإعادة الضبط', 'Danger Zone')} />

        <MobileCard
          padding="16px"
          style={{
            borderColor: 'var(--m-danger-border)',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
            <div
              style={{
                width: 40,
                height: 40,
                borderRadius: 'var(--m-r-chip)',
                background: 'var(--m-danger-soft)',
                border: '1px solid var(--m-danger-border)',
                color: 'var(--m-danger)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <polyline points="3 6 5 6 21 6" />
                <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
              </svg>
            </div>
            <div style={{ minWidth: 0, flex: 1, textAlign: 'start' }}>
              <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--m-danger)' }}>
                {mt(isRtl, 'مسح الذاكرة أو بيانات السحابة وفصل الحسابات', 'Wipe Cache, Cloud Folder or Disconnect')}
              </div>
              <p style={{ margin: '4px 0 0', fontSize: 12, lineHeight: 1.55, color: 'var(--m-text-secondary)' }}>
                {mt(
                  isRtl,
                  `اختر بين مسح الفهرس المحلي فقط، أو مسح مجلد ${AURASYNC_MOBILE_FOLDER} من السحابة، أو فصل الحسابات بتأكيد من خطوتين.`,
                  `Choose between clearing local index only, wiping ${AURASYNC_MOBILE_FOLDER} on cloud, or disconnecting accounts with 2-step confirmation.`
                )}
              </p>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))', gap: 8 }}>
            <MobileButton variant="secondary" onClick={() => openWipeFlow('local_cache')} style={{ fontSize: 12.5 }}>
              {mt(isRtl, 'مسح الفهرس المحلي فقط', 'Clear Local Cache')}
            </MobileButton>
            <MobileButton variant="danger" onClick={() => openWipeFlow('cloud_files')} style={{ fontSize: 12.5 }}>
              {mt(isRtl, 'مسح السحابة / فصل الحساب', 'Wipe Cloud / Disconnect')}
            </MobileButton>
          </div>
        </MobileCard>
      </section>

      {/* ── BOTTOM SHEET 1: UNIFIED 4–6 DIGIT SECURITY PIN ────────────────── */}
      <MobileBottomSheet
        open={showPinSheet}
        onClose={() => setShowPinSheet(false)}
        title={mt(isRtl, 'تعيين رمز PIN جديد (4–6 أرقام)', 'Set Vault PIN (4–6 Digits)')}
        subtitle={mt(
          isRtl,
          'يُحفظ مشفراً عبر SHA-256 بالملح ولا يُخزّن كنص عادي إطلاقاً',
          'Stored as salted SHA-256 hash — never persisted in plaintext'
        )}
        closeLabel={mt(isRtl, 'إغلاق', 'Close')}
        footer={
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.4fr', gap: 10 }}>
            <MobileButton variant="secondary" onClick={() => setShowPinSheet(false)}>
              {mt(isRtl, 'إلغاء', 'Cancel')}
            </MobileButton>
            <MobileButton variant="primary" onClick={handleSaveNewPin}>
              {mt(isRtl, 'حفظ الرمز المشفّر', 'Save Encrypted PIN')}
            </MobileButton>
          </div>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div>
            <label
              htmlFor="aurasync-new-pin"
              style={{ display: 'block', fontSize: 12, fontWeight: 700, color: 'var(--m-text-secondary)', marginBottom: 6, textAlign: 'start' }}
            >
              {mt(isRtl, 'الرمز الجديد (4 إلى 6 أرقام)', 'New PIN (4 to 6 digits)')}
            </label>
            <input
              id="aurasync-new-pin"
              type="password"
              inputMode="numeric"
              pattern="[0-9]*"
              autoComplete="new-password"
              maxLength={6}
              dir="ltr"
              className="m-input m-tabular"
              value={pinInput}
              onChange={(e) => {
                setPinInput(e.target.value.replace(/\D/g, '').slice(0, 6));
                if (pinError) setPinError('');
              }}
              placeholder="••••"
              style={{ fontSize: 22, fontWeight: 800, letterSpacing: 8, textAlign: 'center' }}
            />
          </div>

          <div>
            <label
              htmlFor="aurasync-confirm-pin"
              style={{ display: 'block', fontSize: 12, fontWeight: 700, color: 'var(--m-text-secondary)', marginBottom: 6, textAlign: 'start' }}
            >
              {mt(isRtl, 'تأكيد الرمز الجديد', 'Confirm New PIN')}
            </label>
            <input
              id="aurasync-confirm-pin"
              type="password"
              inputMode="numeric"
              pattern="[0-9]*"
              autoComplete="new-password"
              maxLength={6}
              dir="ltr"
              className="m-input m-tabular"
              value={pinConfirmInput}
              onChange={(e) => {
                setPinConfirmInput(e.target.value.replace(/\D/g, '').slice(0, 6));
                if (pinError) setPinError('');
              }}
              placeholder="••••"
              style={{ fontSize: 22, fontWeight: 800, letterSpacing: 8, textAlign: 'center' }}
            />
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <span style={{ fontSize: 12, color: 'var(--m-text-muted)' }}>
              {mt(isRtl, 'متوافق تلقائياً مع شاشة القفل (4–6 أرقام)', 'Lock screen adapts automatically to 4–6 digits')}
            </span>
            <MobileStatusPill tone={pinInput.length >= 4 ? 'success' : 'neutral'}>
              <span dir="ltr" className="m-tabular">
                {pinInput.length}/6
              </span>
            </MobileStatusPill>
          </div>

          {pinError && (
            <div
              role="alert"
              style={{
                padding: '10px 12px',
                borderRadius: 'var(--m-r-chip)',
                background: 'var(--m-danger-soft)',
                border: '1px solid var(--m-danger-border)',
                color: 'var(--m-danger)',
                fontSize: 12,
                fontWeight: 700,
                textAlign: 'start',
              }}
            >
              {pinError}
            </div>
          )}
        </div>
      </MobileBottomSheet>

      {/* ── BOTTOM SHEET 2: CUSTOM OAUTH CLOUD KEYS ───────────────────────── */}
      <MobileBottomSheet
        open={showOAuthSheet}
        onClose={() => setShowOAuthSheet(false)}
        title={mt(isRtl, 'مفاتيح OAuth المخصّصة للسحابة', 'Custom Cloud OAuth Keys')}
        subtitle={mt(
          isRtl,
          'لتشغيل الربط المباشر على iPhone PWA والويب أو تطبيقك الخاص',
          'Configure your own client IDs for iPhone PWA, Web & custom builds'
        )}
        closeLabel={mt(isRtl, 'إغلاق', 'Close')}
        footer={
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.5fr', gap: 10 }}>
            <MobileButton variant="secondary" onClick={() => setShowOAuthSheet(false)}>
              {mt(isRtl, 'إغلاق', 'Close')}
            </MobileButton>
            <MobileButton variant="primary" loading={isSavingOAuth} onClick={handleSaveOAuthKeys}>
              {mt(isRtl, 'حفظ مفاتيح OAuth', 'Save OAuth Keys')}
            </MobileButton>
          </div>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {/* Redirect URI Helper */}
          <div
            style={{
              padding: '10px 12px',
              borderRadius: 'var(--m-r-chip)',
              background: 'var(--m-bg-surface-2)',
              border: '1px solid var(--m-border-subtle)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
            }}
          >
            <div style={{ minWidth: 0, flex: 1, textAlign: 'start' }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--m-text-muted)' }}>
                {mt(isRtl, 'رابط إعادة التوجيه للويب / iOS (Redirect URI)', 'Web / iOS Redirect URI')}
              </div>
              <div
                dir="ltr"
                style={{
                  fontSize: 11.5,
                  fontFamily: "'JetBrains Mono', ui-monospace, monospace",
                  color: 'var(--m-accent)',
                  wordBreak: 'break-all',
                  marginTop: 2,
                  textAlign: isRtl ? 'right' : 'left',
                }}
              >
                {runtimeInfo.redirectOriginUrl}
              </div>
            </div>
            <MobileButton
              variant="secondary"
              onClick={() =>
                copyText(
                  runtimeInfo.redirectOriginUrl,
                  '✓ تم نسخ Redirect URI',
                  '✓ Redirect URI copied'
                )
              }
              style={{ padding: '8px 12px', fontSize: 12, flexShrink: 0 }}
            >
              {mt(isRtl, 'نسخ', 'Copy')}
            </MobileButton>
          </div>

          {/* Google Drive OAuth */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <MobileCloudIcon provider="google" size={18} />
              <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--m-text-primary)' }}>
                Google Drive (Web Client)
              </span>
            </div>
            <input
              type="text"
              dir="ltr"
              className="m-input"
              aria-label="Google Web Client ID"
              value={customGoogleId}
              onChange={(e) => {
                setCustomGoogleId(e.target.value);
                setOauthError('');
                setOauthSavedMsg('');
              }}
              placeholder="123456-abc.apps.googleusercontent.com"
            />
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input
                type={showGoogleSecretText ? 'text' : 'password'}
                dir="ltr"
                className="m-input"
                aria-label="Google Client Secret"
                value={customGoogleSecret}
                onChange={(e) => {
                  setCustomGoogleSecret(e.target.value);
                  setOauthError('');
                  setOauthSavedMsg('');
                }}
                placeholder={mt(isRtl, 'Google Client Secret (اختياري)', 'Google Client Secret (optional)')}
                style={{ flex: 1, minWidth: 0 }}
              />
              <MobileButton
                variant="secondary"
                onClick={() => setShowGoogleSecretText((v) => !v)}
                style={{ padding: '8px 12px', fontSize: 12, flexShrink: 0 }}
              >
                {showGoogleSecretText ? mt(isRtl, 'إخفاء', 'Hide') : mt(isRtl, 'إظهار', 'Show')}
              </MobileButton>
            </div>
          </div>

          {/* OneDrive OAuth */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <MobileCloudIcon provider="onedrive" size={18} />
              <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--m-text-primary)' }}>
                Microsoft OneDrive (Client ID)
              </span>
            </div>
            <input
              type="text"
              dir="ltr"
              className="m-input"
              aria-label="OneDrive Client ID"
              value={customOneDriveId}
              onChange={(e) => {
                setCustomOneDriveId(e.target.value);
                setOauthError('');
                setOauthSavedMsg('');
              }}
              placeholder={mt(isRtl, 'Application (client) ID من Azure (اختياري)', 'Azure Application (client) ID (optional)')}
            />
          </div>

          {/* Dropbox OAuth */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <MobileCloudIcon provider="dropbox" size={18} />
              <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--m-text-primary)' }}>
                Dropbox (App Key & Secret)
              </span>
            </div>
            <input
              type="text"
              dir="ltr"
              className="m-input"
              aria-label="Dropbox App Key"
              value={customDropboxKey}
              onChange={(e) => {
                setCustomDropboxKey(e.target.value);
                setOauthError('');
                setOauthSavedMsg('');
              }}
              placeholder="Dropbox App Key"
            />
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input
                type={showDropboxSecretText ? 'text' : 'password'}
                dir="ltr"
                className="m-input"
                aria-label="Dropbox App Secret"
                value={customDropboxSecret}
                onChange={(e) => {
                  setCustomDropboxSecret(e.target.value);
                  setOauthError('');
                  setOauthSavedMsg('');
                }}
                placeholder={mt(isRtl, 'Dropbox App Secret (اختياري)', 'Dropbox App Secret (optional)')}
                style={{ flex: 1, minWidth: 0 }}
              />
              <MobileButton
                variant="secondary"
                onClick={() => setShowDropboxSecretText((v) => !v)}
                style={{ padding: '8px 12px', fontSize: 12, flexShrink: 0 }}
              >
                {showDropboxSecretText ? mt(isRtl, 'إخفاء', 'Hide') : mt(isRtl, 'إظهار', 'Show')}
              </MobileButton>
            </div>
          </div>

          {oauthError && (
            <div
              role="alert"
              style={{
                padding: '10px 12px',
                borderRadius: 'var(--m-r-chip)',
                background: 'var(--m-danger-soft)',
                border: '1px solid var(--m-danger-border)',
                color: 'var(--m-danger)',
                fontSize: 12,
                fontWeight: 700,
                textAlign: 'start',
              }}
            >
              {oauthError}
            </div>
          )}

          {oauthSavedMsg && (
            <div
              role="status"
              style={{
                padding: '10px 12px',
                borderRadius: 'var(--m-r-chip)',
                background: 'var(--m-success-soft)',
                border: '1px solid var(--m-success-border)',
                color: 'var(--m-success)',
                fontSize: 12,
                fontWeight: 700,
                textAlign: 'start',
              }}
            >
              {oauthSavedMsg}
            </div>
          )}
        </div>
      </MobileBottomSheet>

      {/* ── BOTTOM SHEET 3: SESSION TOKEN IMPORT ──────────────────────────── */}
      <MobileBottomSheet
        open={showSessionSheet}
        onClose={() => {
          if (!isImportingSession) setShowSessionSheet(false);
        }}
        title={mt(isRtl, 'استيراد جلسة ربط جاهزة', 'Import Session Token / JSON')}
        subtitle={mt(
          isRtl,
          'الصق JSON الجلسة أو Access Token لربط Google Drive أو OneDrive أو Dropbox فوراً',
          'Paste session JSON or Access Token to connect Google Drive, OneDrive, or Dropbox'
        )}
        closeLabel={mt(isRtl, 'إغلاق', 'Close')}
        footer={
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.5fr', gap: 10 }}>
            <MobileButton
              variant="secondary"
              disabled={isImportingSession}
              onClick={() => setShowSessionSheet(false)}
            >
              {mt(isRtl, 'إلغاء', 'Cancel')}
            </MobileButton>
            <MobileButton
              variant="primary"
              loading={isImportingSession}
              disabled={isImportingSession || !sessionTokenInput.trim()}
              onClick={handleImportSession}
            >
              {isImportingSession
                ? mt(isRtl, 'جاري الاستيراد والربط...', 'Connecting…')
                : mt(isRtl, 'استيراد وربط الآن', 'Import & Connect')}
            </MobileButton>
          </div>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div
            style={{
              padding: '10px 12px',
              borderRadius: 'var(--m-r-chip)',
              background: 'var(--m-bg-surface-2)',
              border: '1px solid var(--m-border-subtle)',
              fontSize: 12,
              lineHeight: 1.55,
              color: 'var(--m-text-secondary)',
              textAlign: 'start',
            }}
          >
            {mt(
              isRtl,
              'مثال JSON مدعوم (يدعم google أو onedrive أو dropbox مع refreshToken الاختياري):',
              'Supported JSON format (supports google, onedrive, or dropbox with optional refreshToken):'
            )}
            <div
              dir="ltr"
              style={{
                marginTop: 6,
                fontFamily: "'JetBrains Mono', ui-monospace, monospace",
                fontSize: 11,
                color: 'var(--m-accent)',
                wordBreak: 'break-all',
                textAlign: isRtl ? 'right' : 'left',
              }}
            >
              {`{"provider":"google","accessToken":"ya29..."}`}
            </div>
          </div>

          <textarea
            rows={4}
            dir="ltr"
            className="m-input"
            aria-label={mt(isRtl, 'بيانات الجلسة أو التوكن', 'Session JSON or Access Token')}
            disabled={isImportingSession}
            value={sessionTokenInput}
            onChange={(e) => {
              setSessionTokenInput(e.target.value);
              if (sessionError) setSessionError('');
            }}
            placeholder='{"provider":"google","accessToken":"ya29..."}'
            style={{
              minHeight: 108,
              resize: 'vertical',
              fontFamily: "'JetBrains Mono', ui-monospace, monospace",
              fontSize: 12,
            }}
          />

          {sessionError && (
            <div
              role="alert"
              style={{
                padding: '10px 12px',
                borderRadius: 'var(--m-r-chip)',
                background: 'var(--m-danger-soft)',
                border: '1px solid var(--m-danger-border)',
                color: 'var(--m-danger)',
                fontSize: 12,
                fontWeight: 700,
                textAlign: 'start',
              }}
            >
              {sessionError}
            </div>
          )}
        </div>
      </MobileBottomSheet>

      {/* ── BOTTOM SHEET 4: iPHONE iOS PWA & OAUTH SETUP GUIDE ────────────── */}
      <MobileBottomSheet
        open={showIosGuideSheet}
        onClose={() => setShowIosGuideSheet(false)}
        title={mt(isRtl, 'تشغيل AuraSync مجاناً على الآيفون (iOS)', 'Free iPhone (iOS PWA) & OAuth Guide')}
        subtitle={mt(
          isRtl,
          'يعمل عبر Safari كتطبيق مستقل بدون حساب مطوّر مدفوع وبدون Mac',
          'Runs fullscreen via Safari Add to Home Screen with zero Apple Developer fees'
        )}
        closeLabel={mt(isRtl, 'إغلاق', 'Close')}
        footer={
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.4fr', gap: 10 }}>
            <MobileButton variant="secondary" onClick={() => setShowIosGuideSheet(false)}>
              {mt(isRtl, 'إغلاق', 'Close')}
            </MobileButton>
            <MobileButton
              variant="primary"
              onClick={() =>
                copyText(runtimeInfo.pwaUrl, '✓ تم نسخ رابط الآيفون PWA', '✓ iPhone PWA URL copied')
              }
            >
              {mt(isRtl, 'نسخ رابط الآيفون', 'Copy iPhone URL')}
            </MobileButton>
          </div>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, textAlign: 'start' }}>
          <div
            style={{
              padding: '12px 14px',
              borderRadius: 'var(--m-r-control)',
              background: 'var(--m-bg-surface-2)',
              border: '1px solid var(--m-border-subtle)',
            }}
          >
            <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--m-text-primary)', marginBottom: 8 }}>
              {mt(isRtl, '1. خطوات التثبيت على iPhone / iPad', '1. Install on iPhone / iPad Safari')}
            </div>
            <ol style={{ margin: 0, paddingInlineStart: 18, fontSize: 12.5, lineHeight: 1.75, color: 'var(--m-text-secondary)' }}>
              <li>{mt(isRtl, 'افتح هذا الرابط في متصفح Safari على الآيفون:', 'Open this link in iPhone Safari:')}</li>
              <li style={{ listStyle: 'none', margin: '6px 0' }}>
                <div
                  dir="ltr"
                  style={{
                    padding: '8px 10px',
                    borderRadius: 10,
                    background: 'var(--m-accent-soft)',
                    border: '1px solid var(--m-accent-border)',
                    color: 'var(--m-accent)',
                    fontFamily: "'JetBrains Mono', ui-monospace, monospace",
                    fontSize: 11.5,
                    wordBreak: 'break-all',
                    textAlign: isRtl ? 'right' : 'left',
                  }}
                >
                  {runtimeInfo.pwaUrl}
                </div>
              </li>
              <li>{mt(isRtl, 'اضغط زر المشاركة ⬆️ في شريط Safari السفلي.', 'Tap the Share button ⬆️ in Safari.')}</li>
              <li>{mt(isRtl, 'اختر "إضافة إلى الشاشة الرئيسية" (Add to Home Screen).', 'Choose "Add to Home Screen".')}</li>
              <li>{mt(isRtl, 'افتح AuraSync من الشاشة الرئيسية بملء الشاشة مجاناً.', 'Launch AuraSync fullscreen directly from your Home Screen.')}</li>
            </ol>
          </div>

          <div
            style={{
              padding: '12px 14px',
              borderRadius: 'var(--m-r-control)',
              background: 'var(--m-bg-surface-2)',
              border: '1px solid var(--m-border-subtle)',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--m-text-primary)' }}>
              {mt(isRtl, '2. إعداد مفاتيح الربط السحابي على الويب و iOS', '2. Web & iOS OAuth Redirect Setup')}
            </div>
            <p style={{ margin: 0, fontSize: 12, lineHeight: 1.6, color: 'var(--m-text-secondary)' }}>
              {mt(
                isRtl,
                'عند إضافة عميل Web في Google Cloud أو SPA في Microsoft Azure أو Dropbox Console، أضف هذا الرابط في Authorized Redirect URIs ثم احفظ المفاتيح من "مفاتيح OAuth المخصّصة":',
                'Register this exact Redirect URI in Google Cloud (Web app), Microsoft Azure (Single-page application / SPA), or Dropbox Console, then save your keys under Custom Cloud OAuth Keys:'
              )}
            </p>
            <div
              dir="ltr"
              style={{
                padding: '8px 10px',
                borderRadius: 10,
                background: 'var(--m-bg-surface)',
                border: '1px solid var(--m-border-subtle)',
                fontFamily: "'JetBrains Mono', ui-monospace, monospace",
                fontSize: 11.5,
                color: 'var(--m-text-primary)',
                wordBreak: 'break-all',
                textAlign: isRtl ? 'right' : 'left',
              }}
            >
              {runtimeInfo.redirectOriginUrl}
            </div>
            <MobileButton
              variant="secondary"
              fullWidth
              onClick={() =>
                copyText(
                  runtimeInfo.redirectOriginUrl,
                  '✓ تم نسخ رابط Redirect URI',
                  '✓ Redirect URI copied'
                )
              }
              style={{ fontSize: 12.5 }}
            >
              {mt(isRtl, 'نسخ رابط Redirect URI', 'Copy Redirect URI')}
            </MobileButton>
          </div>
        </div>
      </MobileBottomSheet>

      {/* ── BOTTOM SHEET 5: IN-APP APK UPDATER ────────────────────────────── */}
      <MobileBottomSheet
        open={showUpdateSheet && Boolean(updateInfo?.hasUpdate)}
        onClose={() => {
          if (isUpdating) handleCancelUpdateInstall();
          setShowUpdateSheet(false);
        }}
        title={
          updateInfo?.latestVersion
            ? mt(isRtl, `تحديث متاح v${updateInfo.latestVersion}`, `Update Available v${updateInfo.latestVersion}`)
            : mt(isRtl, 'تحديث التطبيق', 'App Update')
        }
        subtitle={mt(
          isRtl,
          `الإصدار الحالي v${version} • جاهز للتنزيل والتثبيت`,
          `Current build v${version} • Ready to download & install`
        )}
        closeLabel={mt(isRtl, 'إغلاق', 'Close')}
        footer={
          isUpdating ? (
            <MobileButton variant="danger" fullWidth onClick={handleCancelUpdateInstall}>
              {mt(isRtl, 'إلغاء التنزيل', 'Cancel Update')}
            </MobileButton>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.5fr', gap: 10 }}>
              <MobileButton variant="secondary" onClick={() => setShowUpdateSheet(false)}>
                {mt(isRtl, 'لاحقاً', 'Later')}
              </MobileButton>
              <MobileButton variant="primary" onClick={handleStartUpdateInstall}>
                {runtimeInfo.isAndroidNative
                  ? mt(isRtl, 'تنزيل وتثبيت التحديث', 'Download & Install APK')
                  : mt(isRtl, 'تنزيل ملف APK', 'Download APK')}
              </MobileButton>
            </div>
          )
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
            <MobileStatusPill tone="neutral">
              <span dir="ltr" className="m-tabular">v{version} ➔ v{updateInfo?.latestVersion}</span>
            </MobileStatusPill>
            {updateInfo?.sha256 && (
              <MobileStatusPill tone="success">
                {mt(isRtl, 'تحقق SHA-256 متوفر', 'SHA-256 Verified')}
              </MobileStatusPill>
            )}
          </div>

          {updateInfo?.releaseNotes && (
            <div
              style={{
                padding: '12px 14px',
                borderRadius: 'var(--m-r-control)',
                background: 'var(--m-bg-surface-2)',
                border: '1px solid var(--m-border-subtle)',
                fontSize: 12.5,
                lineHeight: 1.65,
                color: 'var(--m-text-secondary)',
                whiteSpace: 'pre-wrap',
                textAlign: 'start',
              }}
            >
              {updateInfo.releaseNotes}
            </div>
          )}

          {(isUpdating || updateStatus) && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {isUpdating && <MobileProgressBar value={updateProgress} />}
              <div
                role="status"
                className="m-tabular"
                style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--m-accent)', textAlign: 'center' }}
              >
                {updateStatus}
              </div>
            </div>
          )}

          {updateError && (
            <div
              role="alert"
              style={{
                padding: '10px 12px',
                borderRadius: 'var(--m-r-chip)',
                background: 'var(--m-danger-soft)',
                border: '1px solid var(--m-danger-border)',
                color: 'var(--m-danger)',
                fontSize: 12,
                fontWeight: 700,
                textAlign: 'start',
              }}
            >
              {updateError}
            </div>
          )}
        </div>
      </MobileBottomSheet>

      {/* ── BOTTOM SHEET 6: 2-STEP DANGER ZONE WIPE / DISCONNECT ──────────── */}
      <MobileBottomSheet
        open={showWipeSheet}
        onClose={() => {
          if (!isWiping) setShowWipeSheet(false);
        }}
        title={
          wipeStep === 1
            ? mt(isRtl, 'الخطوة 1 من 2: اختر نطاق المسح', 'Step 1 of 2: Choose Reset Scope')
            : mt(isRtl, 'الخطوة 2 من 2: التأكيد النهائي', 'Step 2 of 2: Final Confirmation')
        }
        subtitle={
          wipeStep === 1
            ? mt(isRtl, 'حدد ما تريد تنظيفه أو فصله بدقة', 'Select exactly what should be cleared or disconnected')
            : mt(isRtl, 'راجع التأثير قبل تنفيذ العملية', 'Review the impact before proceeding')
        }
        closeLabel={mt(isRtl, 'إغلاق', 'Close')}
        footer={
          wipeStep === 1 ? (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.4fr', gap: 10 }}>
              <MobileButton variant="secondary" onClick={() => setShowWipeSheet(false)}>
                {mt(isRtl, 'إلغاء', 'Cancel')}
              </MobileButton>
              <MobileButton
                variant="primary"
                disabled={Boolean(wipeScopeDisabledReason)}
                onClick={() => {
                  triggerHaptic(15);
                  setWipeAck(false);
                  setWipeError('');
                  setWipeStep(2);
                }}
              >
                {mt(isRtl, 'متابعة للتأكيد', 'Continue')}
              </MobileButton>
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.5fr', gap: 10 }}>
              <MobileButton
                variant="secondary"
                disabled={isWiping}
                onClick={() => {
                  setWipeStep(1);
                  setWipeError('');
                }}
              >
                {mt(isRtl, 'رجوع', 'Back')}
              </MobileButton>
              <MobileButton
                variant="danger"
                loading={isWiping}
                disabled={isWiping || (wipeScope === 'cloud_files' && !wipeAck)}
                onClick={handleExecuteWipe}
                style={
                  wipeScope === 'cloud_files'
                    ? { background: '#DC2626', borderColor: '#DC2626', color: '#ffffff' }
                    : undefined
                }
              >
                {isWiping
                  ? mt(isRtl, 'جاري التنفيذ...', 'Working…')
                  : wipeScope === 'local_cache'
                  ? mt(isRtl, 'تأكيد مسح الكاش المحلي', 'Confirm Local Clear')
                  : wipeScope === 'disconnect_all'
                  ? mt(isRtl, 'تأكيد فصل الحسابات', 'Confirm Disconnect')
                  : mt(isRtl, 'تأكيد المسح النهائي من السحابة', 'Confirm Cloud Wipe')}
              </MobileButton>
            </div>
          )
        }
      >
        {wipeStep === 1 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {[
              {
                id: 'local_cache',
                arTitle: 'مسح الفهرس المحلي وذاكرة الكاش فقط',
                enTitle: 'Clear Local Index & Cache Only',
                arDesc: `يمسح القائمة المحلية (${uploadedFiles.length} عنصر) والملفات المؤقتة (${stagedFiles.length}) دون المساس بالسحابة.`,
                enDesc: `Clears local index (${uploadedFiles.length}) & staged queue (${stagedFiles.length}) without touching cloud files.`,
                tone: 'accent',
              },
              {
                id: 'disconnect_all',
                arTitle: 'فصل جميع الحسابات السحابية',
                enTitle: 'Disconnect All Cloud Accounts',
                arDesc: `يفصل ${accounts.length} حساب مرتبط ويمسح الفهرس المحلي مع بقاء ملفاتك في السحابة.`,
                enDesc: `Unlinks ${accounts.length} account(s) and clears local index while preserving cloud backups.`,
                tone: 'warning',
              },
              {
                id: 'cloud_files',
                arTitle: `مسح كل الملفات من مجلد ${AURASYNC_MOBILE_FOLDER} بالسحابة`,
                enTitle: `Wipe All Files in ${AURASYNC_MOBILE_FOLDER} Cloud Folder`,
                arDesc: `يحذف ${uploadedFiles.length} ملف (${backupSummary.backedUpMB} MB) من السحابة مع بقاء صور الهاتف المحلية.`,
                enDesc: `Deletes ${uploadedFiles.length} file(s) (${backupSummary.backedUpMB} MB) from cloud while keeping device photos intact.`,
                tone: 'danger',
              },
            ].map((opt) => {
              const selected = wipeScope === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    triggerHaptic(10);
                    setWipeScope(opt.id);
                    setWipeError('');
                  }}
                  className="m-press m-touch-target"
                  style={{
                    width: '100%',
                    padding: '12px 14px',
                    borderRadius: 'var(--m-r-control)',
                    background: selected
                      ? opt.tone === 'danger'
                        ? 'var(--m-danger-soft)'
                        : 'var(--m-accent-soft)'
                      : 'var(--m-bg-surface-2)',
                    border: `1px solid ${
                      selected
                        ? opt.tone === 'danger'
                          ? 'var(--m-danger-border)'
                          : 'var(--m-accent-border)'
                        : 'var(--m-border-subtle)'
                    }`,
                    textAlign: 'start',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ fontSize: 13.5, fontWeight: 700, color: opt.tone === 'danger' && selected ? 'var(--m-danger)' : 'var(--m-text-primary)' }}>
                    {mt(isRtl, opt.arTitle, opt.enTitle)}
                  </div>
                  <div style={{ fontSize: 12, lineHeight: 1.5, color: 'var(--m-text-secondary)', marginTop: 3 }}>
                    {mt(isRtl, opt.arDesc, opt.enDesc)}
                  </div>
                </button>
              );
            })}

            {wipeScopeDisabledReason && (
              <div
                role="status"
                style={{
                  padding: '10px 12px',
                  borderRadius: 'var(--m-r-chip)',
                  background: 'var(--m-warning-soft)',
                  border: '1px solid var(--m-warning-border)',
                  color: 'var(--m-warning)',
                  fontSize: 12,
                  fontWeight: 700,
                  textAlign: 'start',
                }}
              >
                {wipeScopeDisabledReason}
              </div>
            )}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, textAlign: 'start' }}>
            <div
              style={{
                padding: '12px 14px',
                borderRadius: 'var(--m-r-control)',
                background: wipeScope === 'cloud_files' ? 'var(--m-danger-soft)' : 'var(--m-bg-surface-2)',
                border: `1px solid ${wipeScope === 'cloud_files' ? 'var(--m-danger-border)' : 'var(--m-border-subtle)'}`,
              }}
            >
              <div
                style={{
                  fontSize: 13.5,
                  fontWeight: 800,
                  color: wipeScope === 'cloud_files' ? 'var(--m-danger)' : 'var(--m-text-primary)',
                }}
              >
                {wipeScope === 'local_cache'
                  ? mt(isRtl, 'تنظيف محلي آمن (السحابة محمية)', 'Safe Local Cleanup (Cloud Preserved)')
                  : wipeScope === 'disconnect_all'
                  ? mt(isRtl, `فصل ${accounts.length} حساب سحابي`, `Disconnect ${accounts.length} Cloud Account(s)`)
                  : mt(isRtl, `حذف ${uploadedFiles.length} ملف من السحابة نهائياً`, `Permanently Wipe ${uploadedFiles.length} Cloud File(s)`)}
              </div>
              <p style={{ margin: '6px 0 0', fontSize: 12, lineHeight: 1.6, color: 'var(--m-text-secondary)' }}>
                {wipeScope === 'local_cache'
                  ? mt(
                      isRtl,
                      'سيتم استدعاء clearMobileCloudFiles({ localOnly: true }) وتصفير قائمة المشاركة والطابور الفاشل فقط.',
                      'Runs clearMobileCloudFiles({ localOnly: true }) and clears local staged/failed queues only.'
                    )
                  : wipeScope === 'disconnect_all'
                  ? mt(
                      isRtl,
                      'سيتم إزالة التوكنات المحلية وفصل الحسابات دون حذف الملفات الموجودة في سحابتك.',
                      'Removes local tokens and linked accounts without deleting files stored on your cloud drives.'
                    )
                  : mt(
                      isRtl,
                      `تحذير: هذا الإجراء يحذف ملفات ${AURASYNC_MOBILE_FOLDER} من حساباتك السحابية المتصلة حتى مع تفعيل سياسة عدم الحذف.`,
                      `Warning: This permanently deletes ${AURASYNC_MOBILE_FOLDER} files from connected cloud drives (device storage remains untouched).`
                    )}
              </p>
            </div>

            {wipeScope === 'cloud_files' && (
              <button
                type="button"
                role="checkbox"
                aria-checked={wipeAck}
                onClick={() => {
                  triggerHaptic(12);
                  setWipeAck((v) => !v);
                  if (wipeError) setWipeError('');
                }}
                className="m-press m-touch-target"
                style={{
                  width: '100%',
                  padding: '12px 14px',
                  borderRadius: 'var(--m-r-control)',
                  background: 'var(--m-bg-surface-2)',
                  border: `1px solid ${wipeAck ? 'var(--m-danger-border)' : 'var(--m-border-strong)'}`,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 12,
                  textAlign: 'start',
                  cursor: 'pointer',
                }}
              >
                <span
                  aria-hidden="true"
                  style={{
                    width: 22,
                    height: 22,
                    borderRadius: 7,
                    flexShrink: 0,
                    background: wipeAck ? '#DC2626' : 'var(--m-bg-surface)',
                    border: `2px solid ${wipeAck ? '#DC2626' : 'var(--m-border-strong)'}`,
                    color: '#ffffff',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {wipeAck && (
                    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden="true">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                  )}
                </span>
                <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--m-text-primary)', lineHeight: 1.45 }}>
                  {mt(
                    isRtl,
                    `نعم، أدرك أن ملفات مجلد ${AURASYNC_MOBILE_FOLDER} ستُحذف من السحابة`,
                    `Yes, I understand all files in ${AURASYNC_MOBILE_FOLDER} on cloud will be deleted`
                  )}
                </span>
              </button>
            )}

            {wipeError && (
              <div
                role="alert"
                style={{
                  padding: '10px 12px',
                  borderRadius: 'var(--m-r-chip)',
                  background: 'var(--m-danger-soft)',
                  border: '1px solid var(--m-danger-border)',
                  color: 'var(--m-danger)',
                  fontSize: 12,
                  fontWeight: 700,
                  textAlign: 'start',
                }}
              >
                {wipeError}
              </div>
            )}
          </div>
        )}
      </MobileBottomSheet>
    </div>
  );
}
