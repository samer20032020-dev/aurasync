import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useTranslation } from '../../i18n';
import {
  MobileBottomSheet,
  MobileButton,
  MobileCard,
  MobileCloudIcon,
  MobileEmptyState,
  MobileProgressBar,
  MobileSectionLabel,
  MobileStatusPill,
  mt,
  triggerHaptic,
} from './mobileUi';
import { mobileEngine, AURASYNC_MOBILE_FOLDER } from '../../mobile/mobileEngine';

const CLOUD_OPTIONS = [
  { id: 'google', icon: 'google', label: 'Google Drive', shortLabel: 'Google' },
  { id: 'onedrive', icon: 'onedrive', label: 'Microsoft OneDrive', shortLabel: 'OneDrive' },
  { id: 'dropbox', icon: 'dropbox', label: 'Dropbox', shortLabel: 'Dropbox' },
];

function formatTotalSize(files) {
  const totalMB = (files || []).reduce((sum, f) => sum + (Number(f.sizeMB) || 0), 0);
  if (totalMB >= 1024) {
    return `${(totalMB / 1024).toFixed(2)} GB`;
  }
  return `${totalMB.toFixed(1)} MB`;
}

export default function MobileHome({
  version = '1.0.70',
  theme = 'dark',
  isDark: isDarkProp,
  liteMode: liteModeProp,
  language: langProp,
  isRtl: isRtlProp,
  isOnline: isOnlineProp,
  onNavigateTab,
  onShowToast,
  showToast,
}) {
  const { language: ctxLanguage } = useTranslation();
  const effectiveLang = langProp || ctxLanguage || mobileEngine.settings?.language || 'ar';
  const isRtl = typeof isRtlProp === 'boolean' ? isRtlProp : effectiveLang === 'ar';
  const isDark = typeof isDarkProp === 'boolean' ? isDarkProp : theme !== 'light';
  const liteMode = typeof liteModeProp === 'boolean' ? liteModeProp : Boolean(mobileEngine.settings?.liteMode);
  const notifyToast = onShowToast || showToast;

  const galleryInputRef = useRef(null);
  const anyFilesInputRef = useRef(null);
  const pendingConnectRef = useRef({ providerId: null, customLabel: '' });
  const returnTimerRef = useRef(null);

  const [accounts, setAccounts] = useState(() => mobileEngine.accounts || []);
  const [uploadedFiles, setUploadedFiles] = useState(() => mobileEngine.uploadedFiles || []);
  const [uploadFailures, setUploadFailures] = useState(() => mobileEngine.uploadFailures || []);
  const [settings, setSettings] = useState(() => mobileEngine.settings || {});
  const [isOnline, setIsOnline] = useState(() => (
    typeof isOnlineProp === 'boolean' ? isOnlineProp : mobileEngine.isOnline !== false
  ));

  // Add Cloud Sheet & Confirm Disconnect Sheet
  const [showAddModal, setShowAddModal] = useState(false);
  const [connectingProvider, setConnectingProvider] = useState(null);
  const [accountLabelInput, setAccountLabelInput] = useState('');
  const [addSheetError, setAddSheetError] = useState('');
  const [needsSettingsHint, setNeedsSettingsHint] = useState(false);
  const [confirmDisconnectAccount, setConfirmDisconnectAccount] = useState(null);

  // ensureCloudFolder status
  const [ensuringFolderProvider, setEnsuringFolderProvider] = useState(null);
  const [folderCheckError, setFolderCheckError] = useState('');
  const [lastCheckedProvider, setLastCheckedProvider] = useState(null);

  // Gallery / Files Backup state
  const [isBackingUpGallery, setIsBackingUpGallery] = useState(false);
  const [galleryProgress, setGalleryProgress] = useState(0);
  const [galleryCurrentFile, setGalleryCurrentFile] = useState('');
  const [galleryDone, setGalleryDone] = useState(false);
  const [galleryStats, setGalleryStats] = useState({ photos: 0, videos: 0, total: 0 });
  const [isRetryingFailures, setIsRetryingFailures] = useState(false);
  const [desktopPreviewNotice, setDesktopPreviewNotice] = useState('');

  useEffect(() => {
    if (typeof isOnlineProp === 'boolean') {
      setIsOnline(isOnlineProp);
    }
  }, [isOnlineProp]);

  const verifyCloudFolder = useCallback(async (providerId) => {
    if (!providerId) return null;
    setLastCheckedProvider(providerId);
    setEnsuringFolderProvider(providerId);
    setFolderCheckError('');
    try {
      const folderId = await mobileEngine.ensureCloudFolder(providerId);
      if (!folderId && typeof window !== 'undefined' && window.electronAPI) {
        return null;
      }
      if (!folderId) {
        setFolderCheckError(
          mt(
            isRtl,
            `تعذر التحقق من مجلد ${AURASYNC_MOBILE_FOLDER}. تحقق من الجلسة أو الاتصال.`,
            `Could not verify ${AURASYNC_MOBILE_FOLDER} folder. Check your session or connection.`
          )
        );
      }
      return folderId;
    } catch (err) {
      setFolderCheckError(
        err?.message || mt(isRtl, `فشل تجهيز مجلد ${AURASYNC_MOBILE_FOLDER}`, `Failed to prepare ${AURASYNC_MOBILE_FOLDER}`)
      );
      return null;
    } finally {
      setEnsuringFolderProvider(null);
    }
  }, [isRtl]);

  // Subscribe to mobileEngine events (accounts, files, settings, network, OAuth)
  useEffect(() => {
    const unsub = mobileEngine.subscribe((event, data) => {
      if (event === 'accounts_updated') {
        setAccounts(Array.isArray(data) ? [...data] : []);
      } else if (event === 'files_updated') {
        setUploadedFiles(Array.isArray(data) ? [...data] : []);
        setUploadFailures(Array.isArray(mobileEngine.uploadFailures) ? [...mobileEngine.uploadFailures] : []);
      } else if (event === 'settings_updated' && data) {
        setSettings({ ...data });
      } else if (event === 'network_changed' && typeof data?.isOnline === 'boolean') {
        setIsOnline(data.isOnline);
      } else if (event === 'auth_success' && data) {
        if (returnTimerRef.current) {
          clearTimeout(returnTimerRef.current);
          returnTimerRef.current = null;
        }
        const pending = pendingConnectRef.current;
        let finalAccount = data;
        if (pending.customLabel && pending.providerId === data.id) {
          finalAccount = mobileEngine.addAccount(data.id, data.email, pending.customLabel);
        }
        pendingConnectRef.current = { providerId: null, customLabel: '' };
        setConnectingProvider(null);
        setAddSheetError('');
        setNeedsSettingsHint(false);
        setAccountLabelInput('');
        setShowAddModal(false);
        setAccounts([...(mobileEngine.accounts || [])]);
        triggerHaptic(45);
        if (notifyToast) {
          notifyToast(
            mt(isRtl, `✓ تم ربط الحساب: ${finalAccount.email}`, `✓ Connected: ${finalAccount.email}`),
            'success'
          );
        }
        verifyCloudFolder(finalAccount.id);
      } else if (event === 'auth_error') {
        if (returnTimerRef.current) {
          clearTimeout(returnTimerRef.current);
          returnTimerRef.current = null;
        }
        pendingConnectRef.current = { providerId: null, customLabel: '' };
        setConnectingProvider(null);
        setAccounts([...(mobileEngine.accounts || [])]);
        const msg = typeof data === 'string' && data.trim()
          ? data.slice(0, 160)
          : mt(isRtl, 'تعذر إتمام المصادقة السحابية', 'Cloud authentication failed');
        setAddSheetError(msg);
        setNeedsSettingsHint(true);
        if (notifyToast) {
          notifyToast(msg, 'warn');
        }
      }
    });

    return () => {
      if (returnTimerRef.current) clearTimeout(returnTimerRef.current);
      unsub();
    };
  }, [isRtl, notifyToast, verifyCloudFolder]);

  // Unlock pending native Android OAuth state if user cancels Chrome Custom Tab and returns
  useEffect(() => {
    if (!connectingProvider) return undefined;
    const handleReturn = () => {
      if (!pendingConnectRef.current.providerId) return;
      if (returnTimerRef.current) clearTimeout(returnTimerRef.current);
      returnTimerRef.current = setTimeout(() => {
        if (!pendingConnectRef.current.providerId) return;
        pendingConnectRef.current = { providerId: null, customLabel: '' };
        setConnectingProvider(null);
        setAddSheetError(
          mt(
            isRtl,
            'تم الرجوع قبل إكمال تسجيل الدخول. يمكنك المحاولة مرة أخرى.',
            'Returned before sign-in completed. Please try again.'
          )
        );
      }, 2400);
    };

    const onFocus = () => handleReturn();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') handleReturn();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      if (returnTimerRef.current) clearTimeout(returnTimerRef.current);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [connectingProvider, isRtl]);

  // ── Gallery / Files Upload ───────────────────────────────────────────────────
  const handleSelectedFilesUpload = useCallback(async (e) => {
    const selected = e.target?.files;
    if (!selected || selected.length === 0) return;

    if (!accounts || accounts.length === 0) {
      triggerHaptic(25);
      if (e.target) e.target.value = '';
      if (notifyToast) {
        notifyToast(
          mt(isRtl, '⚠️ أضف حساباً سحابياً أولاً قبل الرفع', '⚠️ Connect a cloud account first before uploading'),
          'warn'
        );
      }
      setShowAddModal(true);
      return;
    }

    const fileArray = Array.from(selected);
    const photos = fileArray.filter((f) => f.type?.startsWith('image/')).length;
    const videos = fileArray.filter((f) => f.type?.startsWith('video/')).length;

    triggerHaptic(25);
    setIsBackingUpGallery(true);
    setGalleryDone(false);
    setFolderCheckError('');
    setGalleryProgress(2);
    setGalleryStats({ photos, videos, total: fileArray.length });
    setGalleryCurrentFile(fileArray[0]?.name || '');

    try {
      await mobileEngine.uploadFilesReal(fileArray, (prog) => {
        setGalleryProgress(Math.max(2, prog?.percent || 0));
        if (prog?.currentName) setGalleryCurrentFile(prog.currentName);
      });
      setGalleryProgress(100);
      setGalleryCurrentFile(mt(isRtl, '✓ اكتمل النقل بنجاح', '✓ Transfer complete'));
      triggerHaptic(50);
      setGalleryDone(true);
      if (notifyToast) {
        notifyToast(
          mt(
            isRtl,
            `✓ تم رفع ${fileArray.length.toLocaleString()} ملف إلى ${AURASYNC_MOBILE_FOLDER}`,
            `✓ Uploaded ${fileArray.length.toLocaleString()} file(s) to ${AURASYNC_MOBILE_FOLDER}`
          ),
          'success'
        );
      }
    } catch (err) {
      setGalleryDone(false);
      setUploadFailures([...(mobileEngine.uploadFailures || [])]);
      if (notifyToast) {
        notifyToast(
          err?.message || mt(isRtl, 'فشل رفع الملفات للسحابة', 'Failed to upload files'),
          'warn'
        );
      }
    } finally {
      setIsBackingUpGallery(false);
      if (e.target) e.target.value = '';
    }
  }, [accounts, isRtl, notifyToast]);

  const handleStartGalleryBackup = useCallback(() => {
    triggerHaptic(25);
    if (!accounts || accounts.length === 0) {
      if (notifyToast) {
        notifyToast(
          mt(isRtl, '⚠️ أضف حساباً سحابياً أولاً قبل نقل المعرض', '⚠️ Please connect a cloud account first'),
          'warn'
        );
      }
      setAddSheetError('');
      setShowAddModal(true);
      return;
    }
    galleryInputRef.current?.click();
  }, [accounts, isRtl, notifyToast]);

  const handleStartAnyFilesUpload = useCallback(() => {
    triggerHaptic(20);
    if (!accounts || accounts.length === 0) {
      if (notifyToast) {
        notifyToast(
          mt(isRtl, '⚠️ أضف حساباً سحابياً أولاً قبل رفع الملفات', '⚠️ Please connect a cloud account first'),
          'warn'
        );
      }
      setAddSheetError('');
      setShowAddModal(true);
      return;
    }
    anyFilesInputRef.current?.click();
  }, [accounts, isRtl, notifyToast]);

  const handleRetryFailed = async () => {
    if (isRetryingFailures) return;
    triggerHaptic(25);
    setIsRetryingFailures(true);
    try {
      const result = await mobileEngine.retryFailedUploads((prog) => {
        if (prog?.percent != null) setGalleryProgress(prog.percent);
        if (prog?.currentName) setGalleryCurrentFile(prog.currentName);
      });
      setUploadFailures([...(mobileEngine.uploadFailures || [])]);
      if (result.failed === 0 && result.succeeded > 0) {
        setGalleryDone(true);
        setGalleryStats((prev) => ({ ...prev, total: result.succeeded }));
        if (notifyToast) {
          notifyToast(
            mt(isRtl, `✓ تمت إعادة رفع ${result.succeeded} ملف بنجاح`, `✓ Retried ${result.succeeded} file(s) successfully`),
            'success'
          );
        }
      } else if (result.failed > 0 && notifyToast) {
        notifyToast(
          result.error || mt(isRtl, `لا يزال ${result.failed} ملف بحاجة لإعادة المحاولة`, `${result.failed} file(s) still failed`),
          'warn'
        );
      }
    } catch (err) {
      if (notifyToast) {
        notifyToast(
          err?.message || mt(isRtl, 'تعذرت إعادة الرفع — أعد اختيار الملفات', 'Retry failed — please re-select files'),
          'warn'
        );
      }
    } finally {
      setIsRetryingFailures(false);
    }
  };

  // ── Cloud Account Connect (Real OAuth) ───────────────────────────────────────
  const openAddCloudSheet = useCallback(() => {
    triggerHaptic(18);
    setAddSheetError('');
    setNeedsSettingsHint(false);
    setShowAddModal(true);
  }, []);

  const handleCloseAddModal = useCallback(() => {
    if (returnTimerRef.current) {
      clearTimeout(returnTimerRef.current);
      returnTimerRef.current = null;
    }
    pendingConnectRef.current = { providerId: null, customLabel: '' };
    setConnectingProvider(null);
    setAddSheetError('');
    setNeedsSettingsHint(false);
    setShowAddModal(false);
  }, []);

  const handleConnectProvider = async (providerId) => {
    triggerHaptic(25);
    setAddSheetError('');
    setNeedsSettingsHint(false);
    setConnectingProvider(providerId);
    const customLabel = accountLabelInput.trim();
    pendingConnectRef.current = { providerId, customLabel };

    try {
      // 1. Electron Desktop Preview
      if (typeof window !== 'undefined' && window.electronAPI?.connectProvider) {
        const res = await window.electronAPI.connectProvider(providerId);
        if (res && res.success) {
          const email = res.user?.email || res.user?.name || `${providerId} account`;
          mobileEngine.addAccount(providerId, email, customLabel || undefined);
          await verifyCloudFolder(providerId);
          const hasMobileToken = Boolean(mobileEngine.tokens?.[providerId]?.accessToken);
          pendingConnectRef.current = { providerId: null, customLabel: '' };
          setConnectingProvider(null);
          setAccountLabelInput('');
          setShowAddModal(false);
          setAccounts([...(mobileEngine.accounts || [])]);

          if (!hasMobileToken) {
            const notice = mt(
              isRtl,
              `تم الربط عبر جلسة الكمبيوتر (${email}). تم تجهيز ${AURASYNC_MOBILE_FOLDER} على الكمبيوتر، وللرفع المباشر من المتصفح أضف رمز جلسة من الإعدادات.`,
              `Connected via Desktop Preview (${email}). ${AURASYNC_MOBILE_FOLDER} was prepared via desktop IPC; import a mobile session token in Settings for browser uploads.`
            );
            setDesktopPreviewNotice(notice);
            if (notifyToast) notifyToast(notice, 'info');
          } else {
            setDesktopPreviewNotice('');
            if (notifyToast) {
              notifyToast(
                mt(isRtl, `✓ تم ربط ${providerId} وتجهيز ${AURASYNC_MOBILE_FOLDER}`, `✓ Connected ${providerId} & prepared ${AURASYNC_MOBILE_FOLDER}`),
                'success'
              );
            }
          }
          return;
        }
        pendingConnectRef.current = { providerId: null, customLabel: '' };
        setConnectingProvider(null);
        setAddSheetError((res && res.error) || mt(isRtl, 'فشلت المصادقة أو تم إلغاؤها', 'Sign-in failed or cancelled'));
        return;
      }

      // 2. Native Android APK loopback PKCE OAuth (keep sheet open until auth_success/auth_error/cancel)
      if (typeof window !== 'undefined' && window.AuraSyncAndroid?.startRealOAuth) {
        const custom = mobileEngine.getCustomOAuthConfig(providerId);
        if (custom.clientId && window.AuraSyncAndroid.startRealOAuthWithClient) {
          window.AuraSyncAndroid.startRealOAuthWithClient(providerId, custom.clientId);
        } else {
          window.AuraSyncAndroid.startRealOAuth(providerId);
        }
        return;
      }

      // 3. iPhone Safari PWA & Web Browser OAuth flow
      await mobileEngine.startWebOAuth(providerId);
    } catch (err) {
      pendingConnectRef.current = { providerId: null, customLabel: '' };
      setConnectingProvider(null);
      const isGoogleReq = err?.message === 'Google_WEB_CLIENT_REQUIRED';
      const isDropboxReq = String(err?.message || '').includes('Dropbox App Key');
      setNeedsSettingsHint(isGoogleReq || isDropboxReq || true);
      setAddSheetError(
        isGoogleReq
          ? mt(
              isRtl,
              'أضف Google Web Client ID أو استورد جلسة من الإعدادات للربط عبر الويب/الآيفون.',
              'Add a Google Web Client ID or import a session in Settings to sign in on Safari/Web.'
            )
          : (err?.message || mt(isRtl, 'تعذر بدء تسجيل الدخول عبر المتصفح', 'Could not start web sign-in'))
      );
    }
  };

  const handleConfirmDisconnect = () => {
    if (!confirmDisconnectAccount) return;
    triggerHaptic(20);
    mobileEngine.removeAccount(confirmDisconnectAccount.id);
    setAccounts([...(mobileEngine.accounts || [])]);
    if (notifyToast) {
      notifyToast(
        mt(isRtl, `تم فصل ${confirmDisconnectAccount.label || confirmDisconnectAccount.id}`, `Disconnected ${confirmDisconnectAccount.label || confirmDisconnectAccount.id}`),
        'info'
      );
    }
    setConfirmDisconnectAccount(null);
  };

  const hasAccounts = accounts && accounts.length > 0;
  const needsReauthAccounts = useMemo(
    () => (accounts || []).filter((a) => a.needsReauth || a.status === 'needs_reauth'),
    [accounts]
  );
  const activeAccount = useMemo(
    () => (accounts || []).find((a) => a.id === settings.selectedCloud) || accounts?.[0] || null,
    [accounts, settings.selectedCloud]
  );
  const totalSizeLabel = useMemo(() => formatTotalSize(uploadedFiles), [uploadedFiles]);

  const heroStatus = !isOnline
    ? { tone: 'warning', label: mt(isRtl, 'أوفلاين', 'Offline') }
    : needsReauthAccounts.length > 0
    ? { tone: 'warning', label: mt(isRtl, 'تحتاج إعادة ربط', 'Needs Re-auth') }
    : hasAccounts
    ? { tone: 'success', label: mt(isRtl, 'متصل', 'Connected') }
    : { tone: 'neutral', label: mt(isRtl, 'غير مربوط', 'Not Connected') };

  const activeCloudLabel = activeAccount
    ? (CLOUD_OPTIONS.find((c) => c.id === activeAccount.provider)?.shortLabel || activeAccount.label || activeAccount.provider)
    : mt(isRtl, 'لا يوجد', 'None');

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      className={isDark ? 'mobile-theme-dark' : 'mobile-theme-light'}
      data-perf-lite={liteMode ? 'true' : 'false'}
      style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
    >
      {/* Hidden File Pickers */}
      <input
        ref={galleryInputRef}
        type="file"
        multiple
        accept="image/*,video/*"
        style={{ display: 'none' }}
        onChange={handleSelectedFilesUpload}
      />
      <input
        ref={anyFilesInputRef}
        type="file"
        multiple
        style={{ display: 'none' }}
        onChange={handleSelectedFilesUpload}
      />

      {/* ─── SECTION 1: HERO CLOUD DASHBOARD CARD ─── */}
      <MobileCard hero padding="18px">
        {/* Header Row */}
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10, marginBottom: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, flex: 1 }}>
            <div
              style={{
                width: 46,
                height: 46,
                borderRadius: 14,
                background: 'var(--m-accent-grad)',
                color: '#ffffff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
                boxShadow: 'var(--m-shadow-cta)',
              }}
            >
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                <circle cx="12" cy="13" r="4" />
              </svg>
            </div>

            <div style={{ minWidth: 0, flex: 1, textAlign: 'start' }}>
              <div style={{ fontSize: 16, fontWeight: 800, color: 'var(--m-text-primary)', lineHeight: 1.3 }}>
                {mt(isRtl, 'النسخ السحابي السريع', 'Quick Cloud Backup')}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
                <span
                  dir="ltr"
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    fontFamily: "'JetBrains Mono', ui-monospace, monospace",
                    color: 'var(--m-accent)',
                    background: 'var(--m-accent-soft)',
                    border: '1px solid var(--m-accent-border)',
                    padding: '2px 8px',
                    borderRadius: 999,
                  }}
                >
                  {AURASYNC_MOBILE_FOLDER}
                </span>
                <span
                  className="m-tabular"
                  dir="ltr"
                  style={{ fontSize: 11, fontWeight: 600, color: 'var(--m-text-muted)' }}
                >
                  v{version}
                </span>
              </div>
            </div>
          </div>

          <div style={{ flexShrink: 0 }}>
            <MobileStatusPill tone={heroStatus.tone} dot>
              {heroStatus.label}
            </MobileStatusPill>
          </div>
        </div>

        {/* Telemetry Strip */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
            gap: 8,
            marginBottom: 14,
          }}
        >
          <div
            style={{
              padding: '10px 8px',
              borderRadius: 'var(--m-r-control)',
              background: 'var(--m-bg-surface-2)',
              border: '1px solid var(--m-border-subtle)',
              textAlign: 'center',
              minWidth: 0,
            }}
          >
            <div className="m-tabular" style={{ fontSize: 15, fontWeight: 800, color: 'var(--m-text-primary)', lineHeight: 1.25 }}>
              {uploadedFiles.length.toLocaleString()}
            </div>
            <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--m-text-muted)', marginTop: 3 }}>
              {mt(isRtl, 'ملف محفوظ', 'Files')}
            </div>
          </div>

          <div
            style={{
              padding: '10px 8px',
              borderRadius: 'var(--m-r-control)',
              background: 'var(--m-bg-surface-2)',
              border: '1px solid var(--m-border-subtle)',
              textAlign: 'center',
              minWidth: 0,
            }}
          >
            <div
              dir="ltr"
              className="m-tabular"
              style={{
                fontSize: 15,
                fontWeight: 800,
                color: 'var(--m-accent)',
                lineHeight: 1.25,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {totalSizeLabel}
            </div>
            <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--m-text-muted)', marginTop: 3 }}>
              {mt(isRtl, 'السعة المرفوعة', 'Uploaded')}
            </div>
          </div>

          <div
            style={{
              padding: '10px 8px',
              borderRadius: 'var(--m-r-control)',
              background: 'var(--m-bg-surface-2)',
              border: '1px solid var(--m-border-subtle)',
              textAlign: 'center',
              minWidth: 0,
            }}
          >
            <div
              style={{
                fontSize: 13.5,
                fontWeight: 800,
                color: hasAccounts ? 'var(--m-success)' : 'var(--m-text-secondary)',
                lineHeight: 1.35,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {activeCloudLabel}
            </div>
            <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--m-text-muted)', marginTop: 3 }}>
              {mt(isRtl, 'الوجهة النشطة', 'Active Cloud')}
            </div>
          </div>
        </div>

        {/* ensureCloudFolder Loading Indicator */}
        {ensuringFolderProvider && (
          <div
            role="status"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              padding: '10px 12px',
              borderRadius: 'var(--m-r-control)',
              background: 'var(--m-accent-soft)',
              border: '1px solid var(--m-accent-border)',
              marginBottom: 12,
            }}
          >
            <svg
              viewBox="0 0 24 24"
              width="16"
              height="16"
              fill="none"
              stroke="var(--m-accent)"
              strokeWidth="2.4"
              className="m-spin"
              aria-hidden="true"
            >
              <path d="M21 12a9 9 0 1 1-6.219-8.56" />
            </svg>
            <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--m-accent)' }}>
              {mt(
                isRtl,
                `جاري تجهيز مجلد ${AURASYNC_MOBILE_FOLDER}...`,
                `Preparing ${AURASYNC_MOBILE_FOLDER} folder…`
              )}
            </span>
          </div>
        )}

        {/* ensureCloudFolder Error Banner */}
        {folderCheckError && !ensuringFolderProvider && (
          <div
            role="alert"
            style={{
              padding: '10px 12px',
              borderRadius: 'var(--m-r-control)',
              background: 'var(--m-danger-soft)',
              border: '1px solid var(--m-danger-border)',
              marginBottom: 12,
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              textAlign: 'start',
            }}
          >
            <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--m-danger)', lineHeight: 1.5 }}>
              {folderCheckError}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              {lastCheckedProvider && (
                <MobileButton
                  variant="secondary"
                  onClick={() => verifyCloudFolder(lastCheckedProvider)}
                  style={{ flex: 1 }}
                >
                  {mt(isRtl, 'إعادة فحص المجلد', 'Retry Folder Check')}
                </MobileButton>
              )}
              <MobileButton
                variant="ghost"
                onClick={() => setFolderCheckError('')}
              >
                {mt(isRtl, 'إخفاء', 'Dismiss')}
              </MobileButton>
            </div>
          </div>
        )}

        {/* Active Upload Progress */}
        {isBackingUpGallery && (
          <div
            style={{
              padding: '12px',
              borderRadius: 'var(--m-r-control)',
              background: 'var(--m-bg-surface-2)',
              border: '1px solid var(--m-border-subtle)',
              marginBottom: 14,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 8 }}>
              <span
                dir="ltr"
                style={{
                  flex: 1,
                  minWidth: 0,
                  fontSize: 12,
                  fontWeight: 600,
                  fontFamily: "'JetBrains Mono', ui-monospace, monospace",
                  color: 'var(--m-text-secondary)',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  textAlign: 'start',
                }}
              >
                {galleryCurrentFile}
              </span>
              <span className="m-tabular" dir="ltr" style={{ fontSize: 12.5, fontWeight: 800, color: 'var(--m-accent)', flexShrink: 0 }}>
                {galleryProgress}%
              </span>
            </div>

            <MobileProgressBar value={galleryProgress} tone="accent" height={7} />

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginTop: 8 }}>
              <span className="m-tabular" style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--m-text-muted)' }}>
                {mt(isRtl, `${galleryStats.photos} صورة`, `${galleryStats.photos} photos`)}
              </span>
              <span className="m-tabular" style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--m-text-muted)' }}>
                {mt(isRtl, `${galleryStats.videos} فيديو`, `${galleryStats.videos} videos`)}
              </span>
            </div>
          </div>
        )}

        {/* Post-Upload Success + "View in Files" CTA */}
        {galleryDone && !isBackingUpGallery && (
          <div
            style={{
              padding: '12px',
              borderRadius: 'var(--m-r-control)',
              background: 'var(--m-success-soft)',
              border: '1px solid var(--m-success-border)',
              marginBottom: 14,
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="var(--m-success)" strokeWidth="2.5" aria-hidden="true">
                <polyline points="20 6 9 17 4 12" />
              </svg>
              <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--m-success)', textAlign: 'start' }}>
                {mt(
                  isRtl,
                  `✓ تم نقل ${galleryStats.total.toLocaleString()} ملف إلى ${AURASYNC_MOBILE_FOLDER}`,
                  `✓ ${galleryStats.total.toLocaleString()} file(s) backed up to ${AURASYNC_MOBILE_FOLDER}`
                )}
              </span>
            </div>

            {onNavigateTab && (
              <MobileButton
                variant="secondary"
                fullWidth
                onClick={() => {
                  triggerHaptic(12);
                  onNavigateTab('files');
                }}
              >
                {mt(isRtl, 'عرض في تبويب الملفات', 'View in Files')}
              </MobileButton>
            )}
          </div>
        )}

        {/* Primary & Secondary Quick CTAs */}
        <div style={{ display: 'grid', gridTemplateColumns: '1.35fr 1fr', gap: 10 }}>
          <MobileButton
            variant="primary"
            loading={isBackingUpGallery}
            onClick={handleStartGalleryBackup}
          >
            {!isBackingUpGallery && (
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
                <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                <circle cx="12" cy="13" r="4" />
              </svg>
            )}
            <span>
              {isBackingUpGallery
                ? mt(isRtl, `${galleryProgress}%`, `${galleryProgress}%`)
                : mt(isRtl, 'نسخ الصور والفيديو', 'Backup Photos')}
            </span>
          </MobileButton>

          <MobileButton
            variant="secondary"
            disabled={isBackingUpGallery}
            onClick={handleStartAnyFilesUpload}
          >
            <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="17 8 12 3 7 8" />
              <line x1="12" y1="3" x2="12" y2="15" />
            </svg>
            <span>{mt(isRtl, 'رفع ملفات', 'Upload Files')}</span>
          </MobileButton>
        </div>

        <p style={{ margin: '10px 0 0', fontSize: 11.5, color: 'var(--m-text-muted)', lineHeight: 1.55, textAlign: 'start' }}>
          {mt(
            isRtl,
            `يتم الحفظ داخل مجلد "${AURASYNC_MOBILE_FOLDER}" مع احترام سياسة عدم الحذف.`,
            `Files sync into "${AURASYNC_MOBILE_FOLDER}" with non-destructive protection.`
          )}
        </p>
      </MobileCard>

      {/* ─── FAILED UPLOADS INLINE RETRY BANNER ─── */}
      {uploadFailures.length > 0 && (
        <MobileCard
          padding="14px 16px"
          style={{
            background: 'var(--m-warning-soft)',
            borderColor: 'var(--m-warning-border)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10, marginBottom: 10 }}>
            <div style={{ minWidth: 0, flex: 1, textAlign: 'start' }}>
              <div style={{ fontSize: 13.5, fontWeight: 800, color: 'var(--m-warning)' }}>
                {mt(
                  isRtl,
                  `تعذر رفع ${uploadFailures.length.toLocaleString()} ملف`,
                  `${uploadFailures.length.toLocaleString()} upload(s) failed`
                )}
              </div>
              <div
                dir="ltr"
                style={{
                  fontSize: 12,
                  color: 'var(--m-text-secondary)',
                  marginTop: 2,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  textAlign: 'start',
                }}
              >
                {uploadFailures[0]?.name} — {uploadFailures[0]?.error}
              </div>
            </div>
            <MobileStatusPill tone="warning">
              <span className="m-tabular">{uploadFailures.length}</span>
            </MobileStatusPill>
          </div>

          <div style={{ display: 'flex', gap: 8 }}>
            <MobileButton
              variant="primary"
              loading={isRetryingFailures}
              onClick={handleRetryFailed}
              style={{ flex: 1 }}
            >
              {mt(isRtl, 'إعادة محاولة الفاشلة', 'Retry Failed')}
            </MobileButton>
            <MobileButton
              variant="secondary"
              disabled={isRetryingFailures}
              onClick={() => {
                triggerHaptic(12);
                mobileEngine.clearUploadFailures();
                setUploadFailures([]);
              }}
            >
              {mt(isRtl, 'تجاهل', 'Dismiss')}
            </MobileButton>
          </div>
        </MobileCard>
      )}

      {/* ─── DESKTOP PREVIEW TOKEN NOTICE ─── */}
      {desktopPreviewNotice && (
        <MobileCard
          padding="12px 14px"
          style={{
            background: 'var(--m-accent-soft)',
            borderColor: 'var(--m-accent-border)',
          }}
        >
          <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--m-text-primary)', lineHeight: 1.55, textAlign: 'start', marginBottom: 8 }}>
            {desktopPreviewNotice}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            {onNavigateTab && (
              <MobileButton
                variant="secondary"
                onClick={() => onNavigateTab('settings')}
                style={{ flex: 1 }}
              >
                {mt(isRtl, 'فتح الإعدادات', 'Open Settings')}
              </MobileButton>
            )}
            <MobileButton variant="ghost" onClick={() => setDesktopPreviewNotice('')}>
              {mt(isRtl, 'إغلاق', 'Close')}
            </MobileButton>
          </div>
        </MobileCard>
      )}

      {/* ─── SECTION 2: CONNECTED CLOUD ACCOUNTS ─── */}
      <div>
        <MobileSectionLabel
          isRtl={isRtl}
          label={mt(isRtl, 'الحسابات السحابية', 'Cloud Accounts')}
          action={
            needsReauthAccounts.length > 0 ? (
              <MobileStatusPill tone="warning" dot>
                {mt(isRtl, `${needsReauthAccounts.length} يحتاج إعادة ربط`, `${needsReauthAccounts.length} needs re-auth`)}
              </MobileStatusPill>
            ) : hasAccounts ? (
              <MobileStatusPill tone="success" dot>
                <span className="m-tabular">{accounts.length}</span>
                <span>{mt(isRtl, 'متصل', 'active')}</span>
              </MobileStatusPill>
            ) : null
          }
        />

        {!hasAccounts ? (
          <MobileEmptyState
            icon={
              <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z" />
              </svg>
            }
            title={mt(isRtl, 'لا توجد سحابة مربوطة بعد', 'No Cloud Account Connected')}
            description={mt(
              isRtl,
              `اربط Google Drive أو OneDrive أو Dropbox لإنشاء مجلد ${AURASYNC_MOBILE_FOLDER} تلقائياً.`,
              `Link Google Drive, OneDrive, or Dropbox to auto-create "${AURASYNC_MOBILE_FOLDER}" and sync media.`
            )}
            actionLabel={mt(isRtl, 'إضافة سحابة جديدة', 'Add Cloud Storage')}
            onAction={openAddCloudSheet}
          />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {accounts.map((acc) => {
              const needsReauth = Boolean(acc.needsReauth || acc.status === 'needs_reauth');
              const isCheckingFolder = ensuringFolderProvider === acc.id;
              return (
                <MobileCard key={acc.id} padding="14px">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <div
                      style={{
                        width: 44,
                        height: 44,
                        borderRadius: 12,
                        background: 'var(--m-bg-surface-2)',
                        border: '1px solid var(--m-border-subtle)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      <MobileCloudIcon provider={acc.provider} size={22} />
                    </div>

                    <div style={{ flex: 1, minWidth: 0, textAlign: 'start' }}>
                      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                        <span
                          style={{
                            fontSize: 14,
                            fontWeight: 700,
                            color: 'var(--m-text-primary)',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                            maxWidth: '100%',
                          }}
                        >
                          {acc.label || acc.provider}
                        </span>
                        {needsReauth ? (
                          <MobileStatusPill tone="warning" dot>
                            {mt(isRtl, 'يلزم إعادة ربط', 'Needs Re-auth')}
                          </MobileStatusPill>
                        ) : (
                          <MobileStatusPill tone="success">
                            <span dir="ltr">{isCheckingFolder ? '…' : `${AURASYNC_MOBILE_FOLDER} ✓`}</span>
                          </MobileStatusPill>
                        )}
                      </div>

                      <div
                        dir="ltr"
                        style={{
                          fontSize: 12,
                          fontWeight: 500,
                          color: 'var(--m-text-secondary)',
                          marginTop: 3,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                          textAlign: 'start',
                        }}
                      >
                        {acc.email}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic(15);
                        setConfirmDisconnectAccount(acc);
                      }}
                      aria-label={mt(isRtl, `فصل حساب ${acc.label || acc.provider}`, `Remove ${acc.label || acc.provider}`)}
                      title={mt(isRtl, 'فصل الحساب', 'Remove account')}
                      className="m-press m-touch-target"
                      style={{
                        width: 44,
                        height: 44,
                        borderRadius: 12,
                        background: 'var(--m-danger-soft)',
                        border: '1px solid var(--m-danger-border)',
                        color: 'var(--m-danger)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'pointer',
                        flexShrink: 0,
                      }}
                    >
                      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <polyline points="3 6 5 6 21 6" />
                        <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
                      </svg>
                    </button>
                  </div>

                  {needsReauth && (
                    <div
                      style={{
                        marginTop: 10,
                        paddingTop: 10,
                        borderTop: '1px solid var(--m-border-subtle)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                      }}
                    >
                      <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--m-warning)', minWidth: 0, flex: 1, textAlign: 'start' }}>
                        {acc.authError || mt(isRtl, 'انتهت صلاحية الجلسة — أعد المصادقة', 'Session expired — sign in again')}
                      </span>
                      <MobileButton
                        variant="secondary"
                        onClick={() => {
                          setShowAddModal(true);
                          handleConnectProvider(acc.provider || acc.id);
                        }}
                      >
                        {mt(isRtl, 'إعادة الربط', 'Reconnect')}
                      </MobileButton>
                    </div>
                  )}
                </MobileCard>
              );
            })}

            <MobileButton variant="secondary" fullWidth onClick={openAddCloudSheet}>
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
                <line x1="12" y1="5" x2="12" y2="19" />
                <line x1="5" y1="12" x2="19" y2="12" />
              </svg>
              <span>{mt(isRtl, 'ربط سحابة إضافية', 'Add Another Cloud')}</span>
            </MobileButton>
          </div>
        )}
      </div>

      {/* ─── ADD CLOUD BOTTOM SHEET ─── */}
      <MobileBottomSheet
        open={showAddModal}
        onClose={handleCloseAddModal}
        title={mt(isRtl, 'ربط حساب سحابي', 'Connect Cloud Account')}
        subtitle={mt(isRtl, `سيتم تجهيز مجلد ${AURASYNC_MOBILE_FOLDER} تلقائياً`, `Automatically prepares "${AURASYNC_MOBILE_FOLDER}" folder`)}
        closeLabel={mt(isRtl, 'إغلاق', 'Close')}
        footer={
          connectingProvider ? (
            <MobileButton variant="secondary" fullWidth onClick={handleCloseAddModal}>
              {mt(isRtl, 'إلغاء الربط', 'Cancel Connection')}
            </MobileButton>
          ) : null
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, textAlign: 'start' }}>
          {/* Optional Custom Account Label / Hint */}
          <div>
            <label
              htmlFor="m-home-account-label"
              style={{ display: 'block', fontSize: 12, fontWeight: 700, color: 'var(--m-text-secondary)', marginBottom: 6 }}
            >
              {mt(isRtl, 'اسم تعريفي للحساب (اختياري)', 'Account Label / Note (Optional)')}
            </label>
            <input
              id="m-home-account-label"
              type="text"
              dir="auto"
              className="m-input"
              placeholder={mt(isRtl, 'مثال: سحابتي الشخصية أو حساب العمل', 'e.g. Personal Drive or Work Cloud')}
              value={accountLabelInput}
              onChange={(e) => setAccountLabelInput(e.target.value)}
            />
          </div>

          {/* Inline Auth Error inside Sheet (never auto-closes sheet) */}
          {addSheetError && (
            <div
              role="alert"
              style={{
                padding: '10px 12px',
                borderRadius: 'var(--m-r-control)',
                background: 'var(--m-danger-soft)',
                border: '1px solid var(--m-danger-border)',
                color: 'var(--m-danger)',
                fontSize: 12,
                fontWeight: 600,
                lineHeight: 1.5,
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <span>{addSheetError}</span>
              {needsSettingsHint && onNavigateTab && (
                <MobileButton
                  variant="secondary"
                  fullWidth
                  onClick={() => {
                    handleCloseAddModal();
                    onNavigateTab('settings');
                  }}
                >
                  {mt(isRtl, 'فتح الإعدادات (مفاتيح OAuth / استيراد جلسة)', 'Open Settings (OAuth Keys / Session Import)')}
                </MobileButton>
              )}
            </div>
          )}

          {/* Active Native / Browser OAuth Waiting Indicator */}
          {connectingProvider && (
            <div
              role="status"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                padding: '10px 12px',
                borderRadius: 'var(--m-r-control)',
                background: 'var(--m-accent-soft)',
                border: '1px solid var(--m-accent-border)',
                color: 'var(--m-accent)',
                fontSize: 12.5,
                fontWeight: 700,
              }}
            >
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.4" className="m-spin" aria-hidden="true">
                <path d="M21 12a9 9 0 1 1-6.219-8.56" />
              </svg>
              <span>
                {mt(isRtl, 'بانتظار إتمام تسجيل الدخول في المتصفح...', 'Waiting for sign-in to finish…')}
              </span>
            </div>
          )}

          {/* Provider Selection List */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {CLOUD_OPTIONS.map(({ id, icon, label }) => {
              const isConnectingThis = connectingProvider === id;
              const isDisabled = Boolean(connectingProvider);
              return (
                <button
                  key={id}
                  type="button"
                  disabled={isDisabled}
                  onClick={() => handleConnectProvider(id)}
                  className="m-press m-touch-target"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    minHeight: 60,
                    padding: '12px 14px',
                    borderRadius: 'var(--m-r-card)',
                    background: isConnectingThis ? 'var(--m-accent-soft)' : 'var(--m-bg-surface-2)',
                    border: isConnectingThis
                      ? '1.5px solid var(--m-accent)'
                      : '1px solid var(--m-border-subtle)',
                    cursor: isDisabled ? (isConnectingThis ? 'wait' : 'not-allowed') : 'pointer',
                    opacity: isDisabled && !isConnectingThis ? 0.55 : 1,
                    textAlign: 'start',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, flex: 1 }}>
                    <div
                      style={{
                        width: 40,
                        height: 40,
                        borderRadius: 12,
                        background: 'var(--m-bg-surface)',
                        border: '1px solid var(--m-border-subtle)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      <MobileCloudIcon provider={icon} size={22} />
                    </div>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--m-text-primary)' }}>
                        {label}
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--m-text-secondary)', marginTop: 2 }}>
                        {mt(isRtl, `ينشئ مجلد ${AURASYNC_MOBILE_FOLDER}`, `Creates ${AURASYNC_MOBILE_FOLDER} folder`)}
                      </div>
                    </div>
                  </div>

                  <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--m-accent)', flexShrink: 0 }}>
                    {isConnectingThis
                      ? mt(isRtl, 'جاري الربط…', 'Connecting…')
                      : mt(isRtl, 'ربط', 'Connect')}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </MobileBottomSheet>

      {/* ─── CONFIRM DISCONNECT BOTTOM SHEET ─── */}
      <MobileBottomSheet
        open={Boolean(confirmDisconnectAccount)}
        onClose={() => setConfirmDisconnectAccount(null)}
        title={mt(isRtl, 'فصل الحساب السحابي؟', 'Disconnect Cloud Account?')}
        subtitle={confirmDisconnectAccount?.email || ''}
        closeLabel={mt(isRtl, 'إغلاق', 'Close')}
        footer={
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <MobileButton variant="secondary" onClick={() => setConfirmDisconnectAccount(null)}>
              {mt(isRtl, 'إلغاء', 'Cancel')}
            </MobileButton>
            <MobileButton variant="danger" onClick={handleConfirmDisconnect}>
              {mt(isRtl, 'تأكيد الفصل', 'Remove')}
            </MobileButton>
          </div>
        }
      >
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
            'سيتم إزالة الحساب ورمز الجلسة من هذا الجهاز فقط. ستبقى ملفاتك محفوظة في السحابة ولن يتم حذف أي ملف.',
            'This removes the account and token from this device only. Your files stay intact in the cloud.'
          )}
        </div>
      </MobileBottomSheet>
    </div>
  );
}
