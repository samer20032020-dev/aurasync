import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useTranslation } from '../../i18n';
import MobileCloudBackdrop from './MobileCloudBackdrop';
import {
  MobileBottomSheet,
  MobileButton,
  MobileCard,
  MobileCloudIcon,
  MobileProgressBar,
  MobileStatusPill,
  mt,
  triggerHaptic,
} from './mobileUi';
import { mobileEngine, AURASYNC_MOBILE_FOLDER } from '../../mobile/mobileEngine';

const PROVIDERS = [
  { id: 'dropbox', icon: 'dropbox', shortLabel: 'Dropbox', fullLabel: 'Dropbox', accent: '#0061FF' },
  { id: 'onedrive', icon: 'onedrive', shortLabel: 'OneDrive', fullLabel: 'Microsoft OneDrive', accent: '#0284C7' },
  { id: 'google', icon: 'google', shortLabel: 'Google', fullLabel: 'Google Drive', accent: '#4285F4' },
];

export default function MobileCloudLogin({
  theme = 'dark',
  isDark: isDarkProp,
  liteMode: liteModeProp,
  language: langProp,
  isRtl: isRtlProp,
  version = '1.0.76',
  onLoginSuccess,
  onContinueGuest,
  onClose,
  onShowToast,
  showToast,
}) {
  const { language: ctxLanguage } = useTranslation();
  const effectiveLang = langProp || ctxLanguage || mobileEngine.settings?.language || 'ar';
  const isRtl = typeof isRtlProp === 'boolean' ? isRtlProp : effectiveLang === 'ar';
  const isDark = typeof isDarkProp === 'boolean' ? isDarkProp : theme !== 'light';
  const liteMode = typeof liteModeProp === 'boolean' ? liteModeProp : Boolean(mobileEngine.settings?.liteMode);
  const notifyToast = onShowToast || showToast;

  const [activeLoggingProvider, setActiveLoggingProvider] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [failedProvider, setFailedProvider] = useState(null);
  const [needsWebSetupHelp, setNeedsWebSetupHelp] = useState(false);

  // In-App Auto Updates State
  const [availableUpdate, setAvailableUpdate] = useState(() => mobileEngine.cachedUpdate || null);
  const [showUpdateModal, setShowUpdateModal] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [updateProgress, setUpdateProgress] = useState(null);
  const [updateStatus, setUpdateStatus] = useState('');
  const [updateError, setUpdateError] = useState('');

  // In-screen Web / iPhone Setup & Session Import Sheet
  const [showSetupSheet, setShowSetupSheet] = useState(false);
  const [customGoogleId, setCustomGoogleId] = useState(() => mobileEngine.getCustomOAuthConfig('google').clientId || '');
  const [customGoogleSecret, setCustomGoogleSecret] = useState(() => mobileEngine.getCustomOAuthConfig('google').clientSecret || '');
  const [customDropboxKey, setCustomDropboxKey] = useState(() => mobileEngine.getCustomOAuthConfig('dropbox').clientId || '');
  const [sessionTokenInput, setSessionTokenInput] = useState('');
  const [isImportingSession, setIsImportingSession] = useState(false);
  const [setupError, setSetupError] = useState('');

  const runtimeInfo = useMemo(() => mobileEngine.getPlatformRuntime(), []);
  const activeProviderRef = useRef(null);
  const knownAccountIdsRef = useRef(new Set((mobileEngine.accounts || []).map((a) => a.id)));
  const returnResetTimerRef = useRef(null);

  useEffect(() => {
    activeProviderRef.current = activeLoggingProvider;
  }, [activeLoggingProvider]);

  useEffect(() => {
    return () => {
      if (returnResetTimerRef.current) clearTimeout(returnResetTimerRef.current);
    };
  }, []);

  // Check for updates on mount & subscribe to update events
  useEffect(() => {
    let cancelled = false;
    mobileEngine.checkForMobileUpdates(version).then((info) => {
      if (!cancelled && info && info.hasUpdate) {
        setAvailableUpdate(info);
      }
    }).catch(() => {});

    const unsub = mobileEngine.subscribe((event, data) => {
      if (event === 'update_available' && data?.hasUpdate) {
        setAvailableUpdate(data);
      }
    });

    return () => {
      cancelled = true;
      unsub();
    };
  }, [version]);

  // Listen for OAuth completion & error events
  useEffect(() => {
    const unsub = mobileEngine.subscribe((event, data) => {
      if (event === 'auth_success' && data) {
        if (returnResetTimerRef.current) {
          clearTimeout(returnResetTimerRef.current);
          returnResetTimerRef.current = null;
        }
        knownAccountIdsRef.current = new Set((mobileEngine.accounts || []).map((a) => a.id));
        setActiveLoggingProvider(null);
        setErrorMsg('');
        setFailedProvider(null);
        setNeedsWebSetupHelp(false);
        triggerHaptic(45);
        if (notifyToast) {
          notifyToast(
            mt(isRtl, `✓ تم تسجيل الدخول بنجاح: ${data.email}`, `✓ Signed in successfully: ${data.email}`),
            'success'
          );
        }
        if (onLoginSuccess) {
          onLoginSuccess(data);
        }
      } else if (event === 'auth_error') {
        if (returnResetTimerRef.current) {
          clearTimeout(returnResetTimerRef.current);
          returnResetTimerRef.current = null;
        }
        const prov = activeProviderRef.current;
        setActiveLoggingProvider(null);
        setFailedProvider(prov || 'google');
        setNeedsWebSetupHelp(true);
        triggerHaptic(80);
        setErrorMsg(
          typeof data === 'string' && data.trim()
            ? data.slice(0, 140)
            : mt(isRtl, 'لم تكتمل المصادقة عبر المتصفح', 'Browser sign-in did not complete')
        );
      }
    });

    return unsub;
  }, [isRtl, notifyToast, onLoginSuccess]);

  // Recover cleanly when user returns from external browser / Chrome Custom Tab
  useEffect(() => {
    const inspectBrowserReturn = () => {
      const pendingProv = activeProviderRef.current;
      if (!pendingProv) return;

      const list = mobileEngine.accounts || [];
      const newlyConnected = list.find(
        (acc) =>
          (acc.id === pendingProv || !knownAccountIdsRef.current.has(acc.id)) &&
          !acc.needsReauth &&
          acc.status !== 'needs_reauth'
      );

      if (newlyConnected) {
        if (returnResetTimerRef.current) {
          clearTimeout(returnResetTimerRef.current);
          returnResetTimerRef.current = null;
        }
        knownAccountIdsRef.current = new Set(list.map((a) => a.id));
        setActiveLoggingProvider(null);
        setErrorMsg('');
        setFailedProvider(null);
        triggerHaptic(40);
        if (onLoginSuccess) {
          onLoginSuccess(newlyConnected);
        }
        return;
      }

      // If user closed Chrome Custom Tab without completing OAuth, allow callback grace then unlock UI
      if (returnResetTimerRef.current) clearTimeout(returnResetTimerRef.current);
      returnResetTimerRef.current = setTimeout(() => {
        if (!activeProviderRef.current) return;
        const freshList = mobileEngine.accounts || [];
        const matched = freshList.find(
          (acc) => acc.id === activeProviderRef.current && !acc.needsReauth && acc.status !== 'needs_reauth'
        );
        if (matched) {
          setActiveLoggingProvider(null);
          if (onLoginSuccess) onLoginSuccess(matched);
          return;
        }
        const cancelledProv = activeProviderRef.current;
        setActiveLoggingProvider(null);
        setFailedProvider(cancelledProv);
        setErrorMsg(
          mt(
            isRtl,
            'تم الرجوع قبل إكمال تسجيل الدخول. يمكنك المحاولة مجدداً أو استيراد جلسة.',
            'Returned before sign-in finished. You can try again or import a session.'
          )
        );
      }, 2200);
    };

    window.onAuraSyncBrowserReturned = inspectBrowserReturn;
    window.onAuraSyncAppResumed = inspectBrowserReturn;

    const handleFocus = () => inspectBrowserReturn();
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        inspectBrowserReturn();
      }
    };

    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      if (returnResetTimerRef.current) clearTimeout(returnResetTimerRef.current);
      delete window.onAuraSyncBrowserReturned;
      delete window.onAuraSyncAppResumed;
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [isRtl, onLoginSuccess]);

  const handleCancelLogin = useCallback(() => {
    triggerHaptic(15);
    if (returnResetTimerRef.current) {
      clearTimeout(returnResetTimerRef.current);
      returnResetTimerRef.current = null;
    }
    setActiveLoggingProvider(null);
    setFailedProvider(null);
    setErrorMsg('');
  }, []);

  const handleDirectLogin = async (provId) => {
    triggerHaptic(25);
    setErrorMsg('');
    setFailedProvider(null);
    setNeedsWebSetupHelp(false);
    setActiveLoggingProvider(provId);

    // Electron Desktop preview: authenticate via desktop IPC directly
    if (typeof window !== 'undefined' && window.electronAPI?.connectProvider) {
      try {
        const res = await window.electronAPI.connectProvider(provId);
        if (res && res.success) {
          const email = res.user?.email || res.user?.name || `${provId} account`;
          const acc = mobileEngine.addAccount(provId, email);
          await mobileEngine.ensureCloudFolder(provId).catch(() => {});
          const hasMobileToken = Boolean(mobileEngine.tokens?.[provId]?.accessToken);
          setActiveLoggingProvider(null);
          if (notifyToast) {
            notifyToast(
              hasMobileToken
                ? mt(isRtl, `✓ تم الربط بنجاح: ${email}`, `✓ Connected: ${email}`)
                : mt(
                    isRtl,
                    `✓ تم الربط في معاينة الكمبيوتر (${email}) — لرفع المتصفح المباشر أضف جلسة من الإعدادات`,
                    `✓ Connected in Desktop Preview (${email}) — import a session in Settings for browser uploads`
                  ),
              hasMobileToken ? 'success' : 'info'
            );
          }
          if (onLoginSuccess) onLoginSuccess(acc);
          return;
        }
        setActiveLoggingProvider(null);
        setFailedProvider(provId);
        setErrorMsg((res && res.error) || mt(isRtl, 'تم إلغاء المصادقة', 'Sign-in cancelled'));
        return;
      } catch (err) {
        setActiveLoggingProvider(null);
        setFailedProvider(provId);
        setErrorMsg(err?.message || mt(isRtl, 'خطأ في تسجيل الدخول', 'Sign-in error'));
        return;
      }
    }

    // Native Android APK loopback PKCE OAuth
    if (typeof window !== 'undefined' && window.AuraSyncAndroid?.startRealOAuth) {
      try {
        const custom = mobileEngine.getCustomOAuthConfig(provId);
        if (custom.clientId && window.AuraSyncAndroid.startRealOAuthWithClient) {
          window.AuraSyncAndroid.startRealOAuthWithClient(provId, custom.clientId);
        } else {
          window.AuraSyncAndroid.startRealOAuth(provId);
        }
      } catch (nativeErr) {
        setActiveLoggingProvider(null);
        setFailedProvider(provId);
        setErrorMsg(nativeErr?.message || mt(isRtl, 'تعذر فتح متصفح المصادقة', 'Could not open sign-in browser'));
      }
      return;
    }

    // iPhone Safari PWA & Web Browser PKCE OAuth
    try {
      await mobileEngine.startWebOAuth(provId);
    } catch (webErr) {
      setActiveLoggingProvider(null);
      setFailedProvider(provId);
      setNeedsWebSetupHelp(true);
      const isGoogleWebReq = webErr?.message === 'Google_WEB_CLIENT_REQUIRED';
      setErrorMsg(
        isGoogleWebReq
          ? mt(
              isRtl,
              'لتسجيل دخول Google على الآيفون والويب: أضف Google Web Client ID أو استورد جلسة من إعدادات الربط أدناه.',
              'Google Sign-In on iPhone Safari/Web needs a Web Client ID or Session Import below.'
            )
          : (webErr?.message || mt(isRtl, 'لم تكتمل المصادقة عبر المتصفح', 'Web sign-in did not complete'))
      );
    }
  };

  const handleGuestOrLocal = () => {
    triggerHaptic(18);
    if (typeof onContinueGuest === 'function') {
      onContinueGuest();
      return;
    }
    if (typeof onClose === 'function') {
      onClose();
      return;
    }
    setShowSetupSheet(true);
  };

  const handleSaveCustomOAuth = () => {
    triggerHaptic(20);
    setSetupError('');
    mobileEngine.saveCustomOAuthConfig('google', {
      clientId: customGoogleId,
      clientSecret: customGoogleSecret,
    });
    mobileEngine.saveCustomOAuthConfig('dropbox', {
      clientId: customDropboxKey,
    });
    if (notifyToast) {
      notifyToast(mt(isRtl, '✓ تم حفظ مفاتيح OAuth على هذا الجهاز', '✓ OAuth keys saved locally'), 'success');
    }
  };

  const handleImportSession = async () => {
    if (isImportingSession) return;
    triggerHaptic(22);
    setSetupError('');
    setIsImportingSession(true);
    try {
      const acc = await mobileEngine.importSessionToken(sessionTokenInput);
      setSessionTokenInput('');
      setShowSetupSheet(false);
      if (notifyToast) {
        notifyToast(mt(isRtl, `✓ تم استيراد وربط ${acc.email}`, `✓ Imported & connected ${acc.email}`), 'success');
      }
      if (onLoginSuccess) onLoginSuccess(acc);
    } catch (err) {
      setSetupError(err?.message || mt(isRtl, 'تعذر استيراد رمز الجلسة', 'Failed to import session token'));
    } finally {
      setIsImportingSession(false);
    }
  };

  const handleCloseUpdateSheet = useCallback(() => {
    if (isUpdating) {
      mobileEngine.cancelUpdateInstallation?.();
    }
    setShowUpdateModal(false);
    setIsUpdating(false);
    setUpdateError('');
  }, [isUpdating]);

  const handleStartUpdate = () => {
    if (!availableUpdate || isUpdating) return;
    triggerHaptic(25);
    setIsUpdating(true);
    setUpdateError('');
    setUpdateProgress(10);
    setUpdateStatus(mt(isRtl, 'بدء التنزيل المباشر...', 'Starting download…'));

    mobileEngine.triggerUpdateInstallation(
      availableUpdate,
      (prog) => {
        const pct = typeof prog === 'number'
          ? Math.round(prog)
          : (prog?.percent != null ? Math.round(prog.percent) : 15);
        setUpdateProgress(pct);
        const mbText = prog?.mbRead != null && prog?.mbTotal != null && prog.mbTotal > 0
          ? ` (${prog.mbRead} / ${prog.mbTotal} MB)`
          : '';
        setUpdateStatus(mt(isRtl, `جاري التنزيل: ${pct}%${mbText}`, `Downloading: ${pct}%${mbText}`));
      },
      () => {
        setIsUpdating(false);
        setUpdateProgress(100);
        setUpdateStatus(mt(isRtl, '✓ اكتمل التنزيل! جاري فتح المثبّت...', '✓ Downloaded! Opening installer…'));
      },
      (err) => {
        setIsUpdating(false);
        setUpdateProgress(null);
        setUpdateError(
          err?.message || mt(isRtl, 'تعذر التنزيل التلقائي. يمكنك الفتح عبر المتصفح.', 'Automatic download failed. You can open it in your browser.')
        );
      }
    );
  };

  const activeProviderMeta = PROVIDERS.find((p) => p.id === activeLoggingProvider);
  const subtitle = activeProviderMeta
    ? mt(isRtl, `جاري المصادقة مع ${activeProviderMeta.fullLabel}...`, `Signing in with ${activeProviderMeta.fullLabel}…`)
    : mt(
        isRtl,
        `اربط سحابتك للنسخ الاحتياطي داخل مجلد ${AURASYNC_MOBILE_FOLDER}`,
        `Connect your cloud to back up media into ${AURASYNC_MOBILE_FOLDER}`
      );

  return (
    <MobileCloudBackdrop isDark={isDark} theme={theme} liteMode={liteMode}>
      <div
        dir={isRtl ? 'rtl' : 'ltr'}
        style={{
          width: '100%',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'stretch',
          gap: 12,
        }}
      >
        {/* Top Flow Bar: Update Badge + Optional Close Button (never overlaps notch) */}
        {(availableUpdate?.hasUpdate || onClose) && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              minHeight: 44,
            }}
          >
            <div style={{ minWidth: 0 }}>
              {availableUpdate?.hasUpdate && (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(20);
                    setUpdateError('');
                    setShowUpdateModal(true);
                  }}
                  className="m-press m-touch-target"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 8,
                    minHeight: 44,
                    padding: '6px 14px',
                    borderRadius: 999,
                    background: 'var(--m-success-soft)',
                    border: '1px solid var(--m-success-border)',
                    color: 'var(--m-success)',
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  <span
                    aria-hidden="true"
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: '50%',
                      background: 'var(--m-success)',
                      flexShrink: 0,
                    }}
                  />
                  <span className="m-tabular">
                    {mt(isRtl, `تحديث متوفر v${availableUpdate.latestVersion}`, `Update v${availableUpdate.latestVersion}`)}
                  </span>
                </button>
              )}
            </div>

            {onClose && (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(12);
                  onClose();
                }}
                aria-label={mt(isRtl, 'إغلاق تسجيل الدخول', 'Close sign-in')}
                className="m-press m-touch-target"
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: 14,
                  background: 'var(--m-bg-surface)',
                  border: '1px solid var(--m-border-subtle)',
                  color: 'var(--m-text-secondary)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  marginInlineStart: 'auto',
                  flexShrink: 0,
                }}
              >
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" aria-hidden="true">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            )}
          </div>
        )}

        {/* Main Soft-Luxury Auth Card */}
        <MobileCard hero padding="26px 18px 22px">
          <div style={{ textAlign: 'center', marginBottom: 22 }}>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginBottom: 10 }}>
              <MobileStatusPill tone="accent">
                <span className="m-tabular" dir="ltr">v{version}</span>
              </MobileStatusPill>
            </div>

            <h1
              style={{
                margin: '0 0 6px',
                fontSize: 24,
                fontWeight: 800,
                lineHeight: 1.2,
                letterSpacing: '-0.02em',
                color: 'var(--m-text-primary)',
              }}
            >
              AuraSync Mobile
            </h1>

            <p
              style={{
                margin: 0,
                fontSize: 13,
                fontWeight: 500,
                lineHeight: 1.55,
                color: activeLoggingProvider ? 'var(--m-accent)' : 'var(--m-text-secondary)',
              }}
            >
              {subtitle}
            </p>
          </div>

          {/* 3-Provider Responsive Grid (Safe down to 320px width) */}
          <div
            dir="ltr"
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
              gap: 10,
              marginBottom: 18,
            }}
          >
            {PROVIDERS.map((prov) => {
              const isBusyThis = activeLoggingProvider === prov.id;
              const isDisabled = Boolean(activeLoggingProvider);
              return (
                <button
                  key={prov.id}
                  type="button"
                  disabled={isDisabled}
                  onClick={() => handleDirectLogin(prov.id)}
                  aria-label={prov.fullLabel}
                  className="m-press m-touch-target"
                  style={{
                    minHeight: 80,
                    padding: '12px 6px',
                    borderRadius: 'var(--m-r-card)',
                    background: isBusyThis ? 'var(--m-accent-soft)' : 'var(--m-bg-surface-2)',
                    border: isBusyThis
                      ? '1.5px solid var(--m-accent)'
                      : '1px solid var(--m-border-subtle)',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 8,
                    cursor: isDisabled ? (isBusyThis ? 'wait' : 'not-allowed') : 'pointer',
                    opacity: isDisabled && !isBusyThis ? 0.52 : 1,
                    boxSizing: 'border-box',
                    minWidth: 0,
                  }}
                >
                  {isBusyThis ? (
                    <svg
                      viewBox="0 0 24 24"
                      width="26"
                      height="26"
                      fill="none"
                      stroke="var(--m-accent)"
                      strokeWidth="2.4"
                      className="m-spin"
                      aria-hidden="true"
                    >
                      <path d="M21 12a9 9 0 1 1-6.219-8.56" />
                    </svg>
                  ) : (
                    <MobileCloudIcon provider={prov.icon} size={28} />
                  )}
                  <span
                    style={{
                      fontSize: 11.5,
                      fontWeight: 700,
                      color: isBusyThis ? 'var(--m-accent)' : 'var(--m-text-primary)',
                      lineHeight: 1.2,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      maxWidth: '100%',
                    }}
                  >
                    {prov.shortLabel}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Active OAuth Waiting & Cancel Strip (prevents stuck disabled state) */}
          {activeLoggingProvider && (
            <div
              role="status"
              style={{
                marginBottom: 16,
                padding: '12px 14px',
                borderRadius: 'var(--m-r-control)',
                background: 'var(--m-accent-soft)',
                border: '1px solid var(--m-accent-border)',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
                textAlign: 'start',
              }}
            >
              <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--m-text-primary)', lineHeight: 1.5 }}>
                {mt(
                  isRtl,
                  'أكمل تسجيل الدخول في نافذة المتصفح ثم عد إلى التطبيق.',
                  'Finish signing in within the browser, then return to AuraSync.'
                )}
              </div>
              <MobileButton variant="secondary" fullWidth onClick={handleCancelLogin}>
                {mt(isRtl, 'إلغاء وتسجيل الدخول لاحقاً', 'Cancel Sign-In')}
              </MobileButton>
            </div>
          )}

          {/* Honest OAuth Error & Retry Notice */}
          {failedProvider && !activeLoggingProvider && (
            <div
              role="alert"
              style={{
                marginBottom: 16,
                padding: '12px 14px',
                borderRadius: 'var(--m-r-control)',
                background: 'var(--m-danger-soft)',
                border: '1px solid var(--m-danger-border)',
                textAlign: 'start',
              }}
            >
              <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--m-danger)', lineHeight: 1.5, marginBottom: 10 }}>
                {errorMsg || mt(isRtl, 'لم تكتمل المصادقة عبر المتصفح', 'Browser sign-in did not complete')}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                <MobileButton
                  variant="primary"
                  onClick={() => handleDirectLogin(failedProvider)}
                  style={{ flex: '1 1 120px' }}
                >
                  {mt(isRtl, 'إعادة المحاولة', 'Try Again')}
                </MobileButton>
                {needsWebSetupHelp && (
                  <MobileButton
                    variant="secondary"
                    onClick={() => {
                      triggerHaptic(15);
                      setSetupError('');
                      setShowSetupSheet(true);
                    }}
                    style={{ flex: '1 1 140px' }}
                  >
                    {mt(isRtl, 'إعداد الويب / استيراد جلسة', 'Web Setup / Import')}
                  </MobileButton>
                )}
              </div>
            </div>
          )}

          {/* Guest / Local-Only CTA (clean & functional, no dead "coming soon" trap) */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <MobileButton
              variant="secondary"
              fullWidth
              onClick={handleGuestOrLocal}
            >
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="3" y="4" width="18" height="16" rx="3" />
                <path d="M8 12h8" />
              </svg>
              <span>
                {mt(isRtl, 'المتابعة في الوضع المحلي / كضيف', 'Continue in Local / Guest Mode')}
              </span>
            </MobileButton>

            <MobileButton
              variant="ghost"
              fullWidth
              onClick={() => {
                triggerHaptic(15);
                setSetupError('');
                setShowSetupSheet(true);
              }}
              style={{
                border: '1px solid var(--m-border-subtle)',
                color: 'var(--m-accent)',
                background: 'var(--m-accent-soft)',
              }}
            >
              <span>
                {mt(isRtl, 'إعداد الآيفون والويب أو استيراد جلسة', 'iPhone / Web Setup & Session Import')}
              </span>
            </MobileButton>
          </div>

          <p
            style={{
              margin: '12px 0 0',
              fontSize: 11.5,
              fontWeight: 500,
              lineHeight: 1.55,
              color: 'var(--m-text-muted)',
              textAlign: 'center',
            }}
          >
            {mt(
              isRtl,
              'يمكنك استعراض التطبيق وإدارة الإعدادات أو ربط سحابتك في أي وقت.',
              'Explore the app locally, configure OAuth keys, or link a cloud account anytime.'
            )}
          </p>
        </MobileCard>
      </div>

      {/* ─── Web / iPhone Safari Setup & Session Import Sheet ─── */}
      <MobileBottomSheet
        open={showSetupSheet}
        onClose={() => setShowSetupSheet(false)}
        title={mt(isRtl, 'إعداد الآيفون / الويب واستيراد الجلسة', 'iPhone / Web Setup & Session Import')}
        subtitle={mt(isRtl, 'اربط حسابك على Safari PWA أو أدخل مفاتيح OAuth مباشرة', 'Use Safari PWA on iPhone or configure custom OAuth / session tokens')}
        closeLabel={mt(isRtl, 'إغلاق', 'Close')}
        footer={
          (onContinueGuest || onClose) ? (
            <MobileButton
              variant="secondary"
              fullWidth
              onClick={() => {
                setShowSetupSheet(false);
                handleGuestOrLocal();
              }}
            >
              {mt(isRtl, 'الدخول للتطبيق وفتح الإعدادات', 'Continue to App & Settings')}
            </MobileButton>
          ) : null
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, textAlign: 'start' }}>
          {/* iPhone PWA Install Guide */}
          <div
            className="m-card"
            style={{
              padding: '12px 14px',
              background: 'var(--m-bg-surface-2)',
            }}
          >
            <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--m-text-primary)', marginBottom: 6 }}>
              {mt(isRtl, 'تشغيل التطبيق مجاناً على الآيفون (Safari PWA)', 'Free iPhone Install (Safari PWA)')}
            </div>
            <div style={{ fontSize: 12, color: 'var(--m-text-secondary)', lineHeight: 1.6, marginBottom: 8 }}>
              {mt(
                isRtl,
                'افتح الرابط أدناه في Safari ثم اضغط مشاركة ← إضافة إلى الشاشة الرئيسية.',
                'Open the URL below in iPhone Safari, then tap Share → Add to Home Screen.'
              )}
            </div>
            <div
              dir="ltr"
              style={{
                padding: '8px 10px',
                borderRadius: 10,
                background: 'var(--m-bg-surface)',
                border: '1px solid var(--m-border-subtle)',
                fontSize: 11.5,
                fontFamily: "'JetBrains Mono', ui-monospace, monospace",
                color: 'var(--m-accent)',
                wordBreak: 'break-all',
                marginBottom: 8,
              }}
            >
              {runtimeInfo.pwaUrl}
            </div>
            <MobileButton
              variant="secondary"
              fullWidth
              onClick={async () => {
                triggerHaptic(15);
                try { await navigator.clipboard?.writeText(runtimeInfo.pwaUrl); } catch (_) {}
                if (notifyToast) {
                  notifyToast(mt(isRtl, '✓ تم نسخ رابط Safari PWA', '✓ Safari PWA URL copied'), 'success');
                }
              }}
            >
              {mt(isRtl, 'نسخ رابط الآيفون / الويب', 'Copy iPhone / Web URL')}
            </MobileButton>
          </div>

          {/* Custom OAuth Keys */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--m-text-primary)' }}>
              {mt(isRtl, 'مفاتيح OAuth للويب (اختياري)', 'Custom Web OAuth Keys (Optional)')}
            </div>
            <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--m-text-muted)' }}>
              Google Web Client ID
            </label>
            <input
              type="text"
              dir="ltr"
              className="m-input"
              value={customGoogleId}
              onChange={(e) => setCustomGoogleId(e.target.value)}
              placeholder="....apps.googleusercontent.com"
            />
            <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--m-text-muted)' }}>
              {mt(isRtl, 'Google Client Secret (إن وُجد)', 'Google Client Secret (optional)')}
            </label>
            <input
              type="password"
              dir="ltr"
              className="m-input"
              value={customGoogleSecret}
              onChange={(e) => setCustomGoogleSecret(e.target.value)}
              placeholder="GOCSPX-..."
            />
            <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--m-text-muted)' }}>
              Dropbox App Key
            </label>
            <input
              type="text"
              dir="ltr"
              className="m-input"
              value={customDropboxKey}
              onChange={(e) => setCustomDropboxKey(e.target.value)}
              placeholder="App Key"
            />
            <MobileButton variant="secondary" fullWidth onClick={handleSaveCustomOAuth}>
              {mt(isRtl, 'حفظ مفاتيح OAuth', 'Save OAuth Keys')}
            </MobileButton>
          </div>

          {/* Direct Session Import */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--m-text-primary)' }}>
              {mt(isRtl, 'استيراد جلسة سحابية جاهزة', 'Import Cloud Session Token / JSON')}
            </div>
            <textarea
              rows={3}
              dir="ltr"
              className="m-input"
              value={sessionTokenInput}
              onChange={(e) => setSessionTokenInput(e.target.value)}
              placeholder='{"provider":"google","accessToken":"ya29..."}'
              style={{
                minHeight: 78,
                fontFamily: "'JetBrains Mono', ui-monospace, monospace",
                fontSize: 12,
                resize: 'vertical',
              }}
            />
            {setupError && (
              <div
                role="alert"
                style={{
                  padding: '8px 12px',
                  borderRadius: 10,
                  background: 'var(--m-danger-soft)',
                  border: '1px solid var(--m-danger-border)',
                  color: 'var(--m-danger)',
                  fontSize: 12,
                  fontWeight: 600,
                }}
              >
                {setupError}
              </div>
            )}
            <MobileButton
              variant="primary"
              fullWidth
              loading={isImportingSession}
              disabled={!sessionTokenInput.trim()}
              onClick={handleImportSession}
            >
              {mt(isRtl, 'استيراد وربط الآن', 'Import & Connect')}
            </MobileButton>
          </div>
        </div>
      </MobileBottomSheet>

      {/* ─── In-App Auto-Update Bottom Sheet ─── */}
      <MobileBottomSheet
        open={showUpdateModal && Boolean(availableUpdate)}
        onClose={handleCloseUpdateSheet}
        title={
          availableUpdate
            ? mt(isRtl, `تحديث متوفر v${availableUpdate.latestVersion}`, `Update Available v${availableUpdate.latestVersion}`)
            : ''
        }
        subtitle={mt(isRtl, 'تحسينات الأمان وسرعة النقل المشفّر', 'Security upgrades and encrypted transfer improvements')}
        closeLabel={mt(isRtl, 'إغلاق', 'Close')}
        footer={
          isUpdating ? (
            <MobileButton variant="danger" fullWidth onClick={handleCloseUpdateSheet}>
              {mt(isRtl, 'إلغاء التنزيل', 'Cancel Download')}
            </MobileButton>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.5fr', gap: 10 }}>
              <MobileButton variant="secondary" onClick={handleCloseUpdateSheet}>
                {mt(isRtl, 'لاحقاً', 'Later')}
              </MobileButton>
              <MobileButton variant="primary" onClick={handleStartUpdate}>
                {updateError
                  ? mt(isRtl, 'إعادة المحاولة', 'Try Again')
                  : mt(isRtl, 'تحديث الآن', 'Update Now')}
              </MobileButton>
            </div>
          )
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, textAlign: 'start' }}>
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
              }}
            >
              {availableUpdate.releaseNotes}
            </div>
          )}

          {(isUpdating || updateProgress != null || updateStatus) && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <MobileProgressBar
                value={updateProgress != null ? updateProgress : 15}
                tone={updateProgress === 100 ? 'success' : 'accent'}
                height={7}
              />
              {updateStatus && (
                <div
                  className="m-tabular"
                  style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--m-accent)', textAlign: 'center' }}
                >
                  {updateStatus}
                </div>
              )}
            </div>
          )}

          {updateError && (
            <div
              role="alert"
              style={{
                padding: '10px 12px',
                borderRadius: 12,
                background: 'var(--m-danger-soft)',
                border: '1px solid var(--m-danger-border)',
                color: 'var(--m-danger)',
                fontSize: 12.5,
                fontWeight: 600,
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <span>{updateError}</span>
              {availableUpdate?.apkUrl && (
                <MobileButton
                  variant="secondary"
                  fullWidth
                  onClick={() => {
                    try {
                      window.open(availableUpdate.apkUrl, '_blank', 'noopener,noreferrer');
                    } catch (_) {}
                  }}
                >
                  {mt(isRtl, 'تنزيل من المتصفح', 'Open Download in Browser')}
                </MobileButton>
              )}
            </div>
          )}
        </div>
      </MobileBottomSheet>
    </MobileCloudBackdrop>
  );
}
