import React, { useState, useEffect, useCallback } from 'react';
import { useTranslation } from '../../i18n';
import MobileCloudBackdrop from './MobileCloudBackdrop';
import { mobileEngine, AURASYNC_MOBILE_FOLDER } from '../../mobile/mobileEngine';

// ─── 3 Official Cloud Icons Matching User's Screenshot ──────────────────────
const DropboxIcon = ({ size = 32 }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="#0061ff">
    <path d="M6 2L0 6l6 4 6-4-6-4zm12 0l-6 4 6 4 6-4-6-4zM0 14l6 4 6-4-6-4-6 4zm18-4l-6 4 6 4 6-4-6-4zM6 19l6 4 6-4-6-4-6 4z" />
  </svg>
);

const MicrosoftIcon = ({ size = 30 }) => (
  <svg viewBox="0 0 24 24" width={size} height={size}>
    <path fill="#F25022" d="M1 1h10v10H1z" />
    <path fill="#7FBA00" d="M13 1h10v10H13z" />
    <path fill="#00A4EF" d="M1 13h10v10H1z" />
    <path fill="#FFB900" d="M13 13h10v10H1z" />
  </svg>
);

const GoogleIcon = ({ size = 32 }) => (
  <svg viewBox="0 0 24 24" width={size} height={size}>
    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
    <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
    <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
  </svg>
);

export default function MobileCloudLogin({
  theme = 'dark',
  version = '1.0.66',
  onLoginSuccess,
  onShowToast,
}) {
  const { language } = useTranslation();
  const isRtl = language === 'ar';
  const isDark = theme === 'dark';

  // Active logging in provider: null | 'google' | 'onedrive' | 'mega'
  const [activeLoggingProvider, setActiveLoggingProvider] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [failedProvider, setFailedProvider] = useState(null);

  // In-App Auto Updates State
  const [availableUpdate, setAvailableUpdate] = useState(() => mobileEngine.cachedUpdate || null);
  const [showUpdateModal, setShowUpdateModal] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [updateProgress, setUpdateProgress] = useState(null);
  const [updateStatus, setUpdateStatus] = useState('');

  const triggerHaptic = useCallback((ms = 18) => {
    try {
      if (window.AuraSyncAndroid?.vibrate) window.AuraSyncAndroid.vibrate(ms);
      else if (navigator.vibrate) navigator.vibrate(ms);
    } catch (_) {}
  }, []);

  // Check for updates on mount
  useEffect(() => {
    mobileEngine.checkForMobileUpdates(version).then(info => {
      if (info && info.hasUpdate) {
        setAvailableUpdate(info);
      }
    });

    const unsub = mobileEngine.subscribe((event, data) => {
      if (event === 'update_available') {
        setAvailableUpdate(data);
      }
    });

    return unsub;
  }, [version]);

  // Listen for native loopback OAuth callbacks
  useEffect(() => {
    const unsub = mobileEngine.subscribe((event, data) => {
      if (event === 'auth_success' && data) {
        setActiveLoggingProvider(null);
        setErrorMsg('');
        setFailedProvider(null);
        triggerHaptic(50);
        if (onShowToast) {
          onShowToast(
            isRtl
              ? `✓ تم تسجيل الدخول بنجاح: ${data.email}`
              : `✓ Signed in successfully: ${data.email}`,
            'success'
          );
        }
        if (onLoginSuccess) {
          onLoginSuccess(data);
        }
      } else if (event === 'auth_error') {
        const prov = activeLoggingProvider;
        setActiveLoggingProvider(null);
        setFailedProvider(prov || 'google');
        triggerHaptic(120);
        setErrorMsg(
          typeof data === 'string' && data.length < 60
            ? data
            : (isRtl ? 'لم تكتمل المصادقة عبر المتصفح' : 'Browser sign-in did not complete')
        );
      }
    });

    return unsub;
  }, [activeLoggingProvider, isRtl, onLoginSuccess, onShowToast, triggerHaptic]);

  // Fast-track return: When user returns from Chrome / browser, immediately check and transition
  useEffect(() => {
    const checkCompletedLogin = () => {
      if (mobileEngine.accounts && mobileEngine.accounts.length > 0) {
        setActiveLoggingProvider(null);
        setErrorMsg('');
        setFailedProvider(null);
        triggerHaptic(40);
        if (onLoginSuccess) {
          onLoginSuccess(mobileEngine.accounts[0]);
        }
      }
    };

    // If native deep link returns to app via aurasync://
    window.onAuraSyncBrowserReturned = () => {
      checkCompletedLogin();
      setTimeout(checkCompletedLogin, 150);
      setTimeout(checkCompletedLogin, 400);
    };

    window.onAuraSyncAppResumed = () => {
      checkCompletedLogin();
      setTimeout(checkCompletedLogin, 200);
    };

    const handleFocus = () => {
      checkCompletedLogin();
      setTimeout(checkCompletedLogin, 300);
    };

    window.addEventListener('focus', handleFocus);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        checkCompletedLogin();
        setTimeout(checkCompletedLogin, 300);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      delete window.onAuraSyncBrowserReturned;
      delete window.onAuraSyncAppResumed;
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [onLoginSuccess, triggerHaptic]);

  // ─── DIRECT REAL OAUTH LOGIN FOR PROVIDERS ─────────────────────────────────
  const handleDirectLogin = async (provId) => {
    triggerHaptic(30);
    setErrorMsg('');
    setFailedProvider(null);
    setActiveLoggingProvider(provId);

    // Electron Desktop preview: authenticate via desktop IPC directly
    if (typeof window !== 'undefined' && window.electronAPI?.connectProvider) {
      try {
        const res = await window.electronAPI.connectProvider(provId);
        if (res && res.success) {
          const email = res.user?.email || res.user?.name || `${provId} account`;
          const acc = mobileEngine.addAccount(provId, email);
          setActiveLoggingProvider(null);
          if (onShowToast) {
            onShowToast(isRtl ? `✓ تم الربط بنجاح: ${email}` : `✓ Connected: ${email}`, 'success');
          }
          if (onLoginSuccess) onLoginSuccess(acc);
          return;
        }
        setActiveLoggingProvider(null);
        setFailedProvider(provId);
        setErrorMsg((res && res.error) || (isRtl ? 'لم تكتمل المصادقة' : 'Sign-in cancelled'));
        return;
      } catch (err) {
        setActiveLoggingProvider(null);
        setFailedProvider(provId);
        setErrorMsg(err.message || 'Sign-in error');
        return;
      }
    }

    if (provId === 'google') {
      if (typeof window !== 'undefined' && window.AuraSyncAndroid?.startRealOAuth) {
        window.AuraSyncAndroid.startRealOAuth('google');
      } else {
        setActiveLoggingProvider(null);
        setFailedProvider('google');
        setErrorMsg(
          isRtl
            ? 'تسجيل دخول Google Drive يتطلب تطبيق Android الرسمي أو نسخة الكمبيوتر'
            : 'Google Drive OAuth loopback requires the Android app or Desktop client'
        );
      }
    } else if (provId === 'onedrive') {
      if (typeof window !== 'undefined' && window.AuraSyncAndroid?.startRealOAuth) {
        window.AuraSyncAndroid.startRealOAuth('onedrive');
      } else {
        setActiveLoggingProvider(null);
        setFailedProvider('onedrive');
        setErrorMsg(
          isRtl
            ? 'تسجيل دخول OneDrive يتطلب تطبيق Android الرسمي أو نسخة الكمبيوتر'
            : 'OneDrive OAuth loopback requires the Android app or Desktop client'
        );
      }
    } else if (provId === 'dropbox') {
      setActiveLoggingProvider(null);
      setFailedProvider('dropbox');
      setErrorMsg(
        isRtl
          ? 'يرجى ربط Dropbox من صفحة الحسابات في الكمبيوتر أو تزويد App Key في الإعدادات'
          : 'Connect Dropbox via Desktop Accounts or configure an App Key'
      );
    }
  };

  // Subtitle text depending on current state
  const getSubtitle = () => {
    if (activeLoggingProvider === 'google') {
      return isRtl ? 'جاري فتح تسجيل الدخول بحساب Google...' : 'Opening Google Sign-In…';
    }
    if (activeLoggingProvider === 'onedrive') {
      return isRtl ? 'جاري فتح تسجيل الدخول بحساب Microsoft...' : 'Opening Microsoft Sign-In…';
    }
    if (activeLoggingProvider === 'dropbox') {
      return isRtl ? 'جاري فتح تسجيل الدخول بحساب Dropbox...' : 'Opening Dropbox Sign-In…';
    }
    return isRtl ? 'سجّل الدخول إلى حسابك السحابي' : 'Sign in to your cloud account';
  };

  return (
    <MobileCloudBackdrop isDark={isDark}>
      <div
        style={{
          width: '100%',
          minHeight: '100vh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '20px 16px',
          boxSizing: 'border-box',
          position: 'relative',
        }}
      >
        {/* Subtle Top Update Badge if update available */}
        {availableUpdate?.hasUpdate && (
          <div style={{ position: 'absolute', top: 18, zIndex: 10 }}>
            <button
              type="button"
              onClick={() => {
                triggerHaptic(25);
                setShowUpdateModal(true);
              }}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                padding: '6px 16px',
                borderRadius: 999,
                background: 'linear-gradient(135deg, #10b981 0%, #059669 100%)',
                border: '1.5px solid rgba(255,255,255,0.4)',
                color: '#ffffff',
                fontSize: 11,
                fontWeight: 900,
                cursor: 'pointer',
                boxShadow: '0 0 16px rgba(16, 185, 129, 0.7)',
              }}
            >
              <span>✨</span>
              <span>{isRtl ? `تحديث متوفر v${availableUpdate.latestVersion}` : `Update Available v${availableUpdate.latestVersion}`}</span>
            </button>
          </div>
        )}

        {/* ─── The Exact Center Glassmorphism Card (مطابق تماماً للصورة) ─── */}
        <div
          style={{
            width: '100%',
            maxWidth: 360,
            borderRadius: 36,
            background: 'linear-gradient(140deg, rgba(74, 178, 255, 0.38) 0%, rgba(37, 130, 255, 0.22) 45%, rgba(20, 80, 200, 0.32) 100%)',
            border: '1.5px solid rgba(255, 255, 255, 0.45)',
            boxShadow: '0 30px 65px rgba(0, 0, 0, 0.52), inset 0 1.5px 2px rgba(255, 255, 255, 0.65), inset 0 -1px 2px rgba(255, 255, 255, 0.15)',
            backdropFilter: 'blur(26px)',
            WebkitBackdropFilter: 'blur(26px)',
            padding: '36px 26px 28px',
            boxSizing: 'border-box',
            textAlign: 'center',
            position: 'relative',
          }}
        >
          {/* Title */}
          <h1
            style={{
              fontSize: 27,
              fontWeight: 800,
              color: '#ffffff',
              margin: '0 0 8px 0',
              letterSpacing: '-0.3px',
              textShadow: '0 2px 12px rgba(0, 0, 0, 0.35)',
              fontFamily: 'system-ui, -apple-system, sans-serif',
            }}
          >
            AuraSync Mobile
          </h1>

          {/* Subtitle */}
          <p
            style={{
              fontSize: 14.5,
              fontWeight: 500,
              color: activeLoggingProvider ? '#67e8f9' : 'rgba(219, 239, 255, 0.9)',
              margin: '0 0 34px 0',
              textShadow: '0 1px 6px rgba(0, 0, 0, 0.25)',
              transition: 'color 0.2s ease',
              minHeight: 22,
            }}
          >
            {getSubtitle()}
          </p>

          {/* ─── 3 Provider Squircle Tiles in Exact Order (MEGA | Microsoft | Google) ─── */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'row',
              justifyContent: 'center',
              alignItems: 'center',
              gap: 15,
              marginBottom: 34,
              direction: 'ltr', // Ensures Left: MEGA, Center: Microsoft, Right: Google
            }}
          >
            {/* Tile 1: Dropbox (Left) */}
            <button
              type="button"
              disabled={Boolean(activeLoggingProvider)}
              onClick={() => handleDirectLogin('dropbox')}
              title="Dropbox"
              style={{
                width: 78,
                height: 78,
                borderRadius: 22,
                background: activeLoggingProvider === 'dropbox'
                  ? 'linear-gradient(135deg, rgba(0, 97, 255, 0.45) 0%, rgba(255, 255, 255, 0.3) 100%)'
                  : 'linear-gradient(135deg, rgba(255, 255, 255, 0.28) 0%, rgba(186, 230, 253, 0.16) 100%)',
                border: activeLoggingProvider === 'dropbox'
                  ? '2px solid #0061ff'
                  : '1.5px solid rgba(255, 255, 255, 0.55)',
                boxShadow: activeLoggingProvider === 'dropbox'
                  ? '0 0 20px rgba(0, 97, 255, 0.6), inset 0 1.5px 2px rgba(255, 255, 255, 0.65)'
                  : '0 8px 20px rgba(0, 0, 0, 0.18), inset 0 1.5px 2px rgba(255, 255, 255, 0.65)',
                backdropFilter: 'blur(14px)',
                WebkitBackdropFilter: 'blur(14px)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: activeLoggingProvider ? 'wait' : 'pointer',
                outline: 'none',
                transition: 'all 0.2s ease',
                position: 'relative',
              }}
              onMouseEnter={(e) => (e.currentTarget.style.transform = 'scale(1.05)')}
              onMouseLeave={(e) => (e.currentTarget.style.transform = 'scale(1)')}
            >
              <DropboxIcon size={32} />
            </button>

            {/* Tile 2: Microsoft (Center) */}
            <button
              type="button"
              disabled={Boolean(activeLoggingProvider)}
              onClick={() => handleDirectLogin('onedrive')}
              title="Microsoft OneDrive"
              style={{
                width: 78,
                height: 78,
                borderRadius: 22,
                background: activeLoggingProvider === 'onedrive'
                  ? 'linear-gradient(135deg, rgba(0, 164, 239, 0.45) 0%, rgba(255, 255, 255, 0.3) 100%)'
                  : 'linear-gradient(135deg, rgba(255, 255, 255, 0.28) 0%, rgba(186, 230, 253, 0.16) 100%)',
                border: activeLoggingProvider === 'onedrive'
                  ? '2px solid #00a4ef'
                  : '1.5px solid rgba(255, 255, 255, 0.55)',
                boxShadow: activeLoggingProvider === 'onedrive'
                  ? '0 0 20px rgba(0, 164, 239, 0.6), inset 0 1.5px 2px rgba(255, 255, 255, 0.65)'
                  : '0 8px 20px rgba(0, 0, 0, 0.18), inset 0 1.5px 2px rgba(255, 255, 255, 0.65)',
                backdropFilter: 'blur(14px)',
                WebkitBackdropFilter: 'blur(14px)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: activeLoggingProvider ? 'wait' : 'pointer',
                outline: 'none',
                transition: 'all 0.2s ease',
                position: 'relative',
              }}
              onMouseEnter={(e) => (e.currentTarget.style.transform = 'scale(1.05)')}
              onMouseLeave={(e) => (e.currentTarget.style.transform = 'scale(1)')}
            >
              <MicrosoftIcon size={30} />
            </button>

            {/* Tile 3: Google (Right) */}
            <button
              type="button"
              disabled={Boolean(activeLoggingProvider)}
              onClick={() => handleDirectLogin('google')}
              title="Google Drive"
              style={{
                width: 78,
                height: 78,
                borderRadius: 22,
                background: activeLoggingProvider === 'google'
                  ? 'linear-gradient(135deg, rgba(66, 133, 244, 0.45) 0%, rgba(255, 255, 255, 0.3) 100%)'
                  : 'linear-gradient(135deg, rgba(255, 255, 255, 0.28) 0%, rgba(186, 230, 253, 0.16) 100%)',
                border: activeLoggingProvider === 'google'
                  ? '2px solid #4285f4'
                  : '1.5px solid rgba(255, 255, 255, 0.55)',
                boxShadow: activeLoggingProvider === 'google'
                  ? '0 0 20px rgba(66, 133, 244, 0.6), inset 0 1.5px 2px rgba(255, 255, 255, 0.65)'
                  : '0 8px 20px rgba(0, 0, 0, 0.18), inset 0 1.5px 2px rgba(255, 255, 255, 0.65)',
                backdropFilter: 'blur(14px)',
                WebkitBackdropFilter: 'blur(14px)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: activeLoggingProvider ? 'wait' : 'pointer',
                outline: 'none',
                transition: 'all 0.2s ease',
                position: 'relative',
              }}
              onMouseEnter={(e) => (e.currentTarget.style.transform = 'scale(1.05)')}
              onMouseLeave={(e) => (e.currentTarget.style.transform = 'scale(1)')}
            >
              <GoogleIcon size={33} />
            </button>
          </div>

          {/* ─── Honest OAuth Error & Retry Notice ─── */}
          {failedProvider && (
            <div
              style={{
                marginBottom: 16,
                padding: '10px 14px',
                borderRadius: 16,
                background: 'rgba(239, 68, 68, 0.15)',
                border: '1px solid rgba(239, 68, 68, 0.35)',
                textAlign: 'center',
              }}
            >
              <div style={{ fontSize: 12, color: '#fca5a5', marginBottom: 8 }}>
                {errorMsg || (isRtl ? 'لم تكتمل المصادقة عبر المتصفح' : 'Browser sign-in did not complete')}
              </div>
              <button
                type="button"
                onClick={() => handleDirectLogin(failedProvider)}
                style={{
                  padding: '6px 14px',
                  borderRadius: 999,
                  background: 'linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%)',
                  border: '1px solid rgba(255, 255, 255, 0.3)',
                  color: '#ffffff',
                  fontSize: 12,
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                {isRtl ? 'إعادة المحاولة' : 'Try Again'}
              </button>
            </div>
          )}

          {/* ─── Dashed Rounded Pill: استخدام محلي 🔒 ─── */}
          <button
            type="button"
            onClick={() => {
              triggerHaptic(20);
              if (onShowToast) {
                onShowToast(
                  isRtl ? '🔒 الاستخدام المحلي مقفل حالياً وسيتم دراسة تفعيله قريباً' : '🔒 Local storage is currently locked and coming soon',
                  'info'
                );
              }
            }}
            style={{
              width: '100%',
              padding: '13px 16px',
              borderRadius: 20,
              border: '1.5px dashed rgba(255, 255, 255, 0.35)',
              background: 'rgba(255, 255, 255, 0.05)',
              color: 'rgba(224, 242, 254, 0.88)',
              fontSize: 14.5,
              fontWeight: 600,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              outline: 'none',
              transition: 'background 0.2s',
            }}
          >
            <span>{isRtl ? 'استخدام محلي' : 'Local Storage'}</span>
            <span style={{ fontSize: 16 }}>🔒</span>
          </button>

          {/* Word: قريباً (Coming soon) underneath */}
          <div
            style={{
              textAlign: 'center',
              marginTop: 10,
              fontSize: 13,
              fontWeight: 600,
              color: 'rgba(186, 230, 253, 0.7)',
            }}
          >
            {isRtl ? 'قريباً' : 'Coming Soon'}
          </div>
        </div>
      </div>

      {/* ─── In-App Auto-Update Modal with Live Progress Bar ─── */}
      {showUpdateModal && availableUpdate && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 120,
            background: 'rgba(2, 6, 23, 0.85)',
            backdropFilter: 'blur(16px)',
            WebkitBackdropFilter: 'blur(16px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 20,
            boxSizing: 'border-box',
          }}
        >
          <div
            style={{
              width: '100%',
              maxWidth: 360,
              borderRadius: 28,
              background: 'linear-gradient(145deg, rgba(15, 23, 42, 0.95) 0%, rgba(30, 58, 138, 0.4) 100%)',
              border: '1.5px solid rgba(59, 130, 246, 0.4)',
              boxShadow: '0 25px 60px rgba(0, 0, 0, 0.65)',
              padding: '28px 24px',
              textAlign: 'center',
            }}
          >
            <div style={{ fontSize: 36, marginBottom: 10 }}>✨</div>
            <h3 style={{ fontSize: 19, fontWeight: 900, color: '#ffffff', margin: '0 0 6px 0' }}>
              {isRtl ? `تحديث جديد متوفر: v${availableUpdate.latestVersion}` : `New Update: v${availableUpdate.latestVersion}`}
            </h3>
            <p style={{ fontSize: 13, color: '#94a3b8', margin: '0 0 20px 0', lineHeight: 1.5 }}>
              {isRtl
                ? 'يتضمن التحديث تحسينات في سرعة النقل المشفر وتحديثات أمنية جديدة.'
                : 'Includes encrypted transfer enhancements and security upgrades.'}
            </p>

            {/* Live Progress Bar when downloading */}
            {isUpdating ? (
              <div style={{ marginBottom: 20 }}>
                <div
                  style={{
                    width: '100%',
                    height: 8,
                    borderRadius: 999,
                    background: 'rgba(255, 255, 255, 0.1)',
                    overflow: 'hidden',
                    marginBottom: 8,
                  }}
                >
                  <div
                    style={{
                      height: '100%',
                      width: `${updateProgress != null ? updateProgress : 15}%`,
                      background: 'linear-gradient(90deg, #10b981 0%, #3b82f6 100%)',
                      borderRadius: 999,
                      transition: 'width 0.25s ease',
                    }}
                  />
                </div>
                <div style={{ fontSize: 12, fontWeight: 700, color: '#38bdf8' }}>
                  {updateStatus || (updateProgress != null ? `${updateProgress}%` : (isRtl ? 'جاري الاتصال...' : 'Connecting…'))}
                </div>
              </div>
            ) : (
              <div style={{ display: 'flex', gap: 10 }}>
                <button
                  type="button"
                  onClick={() => setShowUpdateModal(false)}
                  style={{
                    flex: 1,
                    padding: '12px 14px',
                    borderRadius: 14,
                    background: 'rgba(255, 255, 255, 0.08)',
                    border: '1px solid rgba(255, 255, 255, 0.15)',
                    color: '#94a3b8',
                    fontSize: 13,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  {isRtl ? 'لاحقاً' : 'Later'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(30);
                    setIsUpdating(true);
                    setUpdateProgress(10);
                    setUpdateStatus(isRtl ? 'بدء التنزيل المباشر...' : 'Starting download…');

                    mobileEngine.triggerUpdateInstallation(
                      availableUpdate,
                      (prog) => {
                        const pct = typeof prog === 'number' ? Math.round(prog) : (prog?.percent != null ? Math.round(prog.percent) : 15);
                        setUpdateProgress(pct);
                        const mbText = (prog?.mbRead != null && prog?.mbTotal != null && prog.mbTotal > 0)
                          ? ` (${prog.mbRead} / ${prog.mbTotal} MB)`
                          : '';
                        setUpdateStatus(isRtl ? `جاري التنزيل: ${pct}%${mbText}` : `Downloading: ${pct}%${mbText}`);
                      },
                      () => {
                        setUpdateProgress(100);
                        setUpdateStatus(isRtl ? '✓ اكتمل التنزيل! جاري فتح التثبيت...' : '✓ Downloaded! Opening installer…');
                      },
                      () => {
                        setUpdateStatus(isRtl ? 'فشل التنزيل، جاري التحويل للمتصفح...' : 'Opening browser download…');
                      }
                    );
                  }}
                  style={{
                    flex: 1.6,
                    padding: '12px 14px',
                    borderRadius: 14,
                    background: 'linear-gradient(135deg, #10b981 0%, #059669 100%)',
                    border: 'none',
                    color: '#ffffff',
                    fontSize: 13,
                    fontWeight: 800,
                    cursor: 'pointer',
                    boxShadow: '0 4px 16px rgba(16, 185, 129, 0.4)',
                  }}
                >
                  {isRtl ? 'تحديث الآن ⚡' : 'Update Now ⚡'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </MobileCloudBackdrop>
  );
}
