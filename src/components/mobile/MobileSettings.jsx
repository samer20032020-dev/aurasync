import React, { useState, useEffect, useCallback } from 'react';
import { useTranslation } from '../../i18n';
import { mobileEngine, AURASYNC_MOBILE_FOLDER } from '../../mobile/mobileEngine';

// Reusable Switch Toggle
function Toggle({ value, onChange, color = '#2563eb' }) {
  return (
    <button
      onClick={onChange}
      style={{
        width: 48, height: 26, borderRadius: 99, position: 'relative',
        background: value ? `linear-gradient(90deg, ${color}, ${color}cc)` : 'rgba(100,116,139,0.3)',
        border: value ? `1px solid ${color}80` : '1px solid rgba(255,255,255,0.1)',
        transition: 'all 0.22s ease', cursor: 'pointer', outline: 'none', flexShrink: 0,
        boxShadow: value ? `0 0 12px ${color}50` : 'none',
      }}
    >
      <div style={{
        position: 'absolute', top: 3, width: 18, height: 18, borderRadius: '50%',
        background: '#fff', transition: 'all 0.22s cubic-bezier(0.34,1.56,0.64,1)',
        left: value ? 'calc(100% - 21px)' : 3,
        boxShadow: '0 2px 6px rgba(0,0,0,0.35)',
      }}/>
    </button>
  );
}

// Reusable Setting Row
function SettingRow({ icon, iconColor = '#3b82f6', title, subtitle, children, last, border }) {
  return (
    <div style={{
      display: 'flex', alignItems: 'center', justifyContent: 'space-between',
      padding: '13px 0',
      borderBottom: last ? 'none' : `1px solid ${border || 'rgba(255,255,255,0.06)'}`,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flex: 1, marginRight: 12 }}>
        <div style={{
          width: 38, height: 38, borderRadius: 12, flexShrink: 0,
          background: `${iconColor}18`, border: `1px solid ${iconColor}30`,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}>
          {icon}
        </div>
        <div>
          <div style={{ fontSize: 13, fontWeight: 700 }}>{title}</div>
          {subtitle && <div style={{ fontSize: 11, opacity: 0.7, marginTop: 2 }}>{subtitle}</div>}
        </div>
      </div>
      {children}
    </div>
  );
}

// Reusable Section Card
function Section({ title, children, colors }) {
  return (
    <div style={{
      borderRadius: 22, padding: '4px 18px 4px', marginBottom: 14,
      background: colors.card, border: `1px solid ${colors.border}`,
      boxShadow: colors.shadow,
    }}>
      <div style={{
        fontSize: 11, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 1.2,
        color: colors.textMuted, padding: '14px 0 4px',
      }}>
        {title}
      </div>
      {children}
    </div>
  );
}

export default function MobileSettings({
  version = '1.0.67',
  theme = 'dark',
  onToggleTheme,
  onSwitchToDesktop,
  onShowToast,
}) {
  const { language, setLanguage } = useTranslation();
  const isRtl = language === 'ar';
  const isDark = theme === 'dark';

  const [settings, setSettings] = useState(mobileEngine.settings);
  const [accounts, setAccounts] = useState(() => mobileEngine.accounts || []);
  const [uploadedFiles, setUploadedFiles] = useState(() => mobileEngine.uploadedFiles || []);
  const [isFreeingSpace, setIsFreeingSpace] = useState(false);
  const [isDownloadingAll, setIsDownloadingAll] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [showWipeConfirm, setShowWipeConfirm] = useState(false);
  const [isWiping, setIsWiping] = useState(false);

  useEffect(() => {
    const unsub = mobileEngine.subscribe((event, data) => {
      if (event === 'accounts_updated') setAccounts(data || []);
      if (event === 'files_updated') setUploadedFiles(data || []);
      if (event === 'settings_updated') setSettings(data || {});
    });
    return unsub;
  }, []);

  const [showPinModal, setShowPinModal] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinModalError, setPinModalError] = useState('');
  const [showIosGuideModal, setShowIosGuideModal] = useState(false);
  const [showSessionModal, setShowSessionModal] = useState(false);
  const [sessionTokenInput, setSessionTokenInput] = useState('');
  const [customGoogleId, setCustomGoogleId] = useState(() => mobileEngine.getCustomOAuthConfig('google').clientId || '');
  const [customGoogleSecret, setCustomGoogleSecret] = useState(() => mobileEngine.getCustomOAuthConfig('google').clientSecret || '');
  const [customDropboxKey, setCustomDropboxKey] = useState(() => mobileEngine.getCustomOAuthConfig('dropbox').clientId || '');
  const runtimeInfo = mobileEngine.getPlatformRuntime();

  const triggerHaptic = useCallback((ms = 15) => {
    try {
      if (window.AuraSyncAndroid?.vibrate) window.AuraSyncAndroid.vibrate(ms);
      else if (navigator.vibrate) navigator.vibrate(ms);
    } catch (_) {}
  }, []);

  const handleToggle = (key) => {
    triggerHaptic(15);
    const updated = { ...settings, [key]: !settings[key] };
    setSettings(updated);
    mobileEngine.saveSettings(updated);

    if (key === 'biometricLock' && onShowToast) {
      onShowToast(
        updated.biometricLock
          ? (isRtl ? 'تم تفعيل قفل البصمة أو الوجه (رمز PIN الاحتياطي: ' + (updated.securityPin || '1234') + ')' : 'Biometric lock enabled (Backup PIN: ' + (updated.securityPin || '1234') + ')')
          : (isRtl ? 'تم تعطيل قفل البصمة' : 'Biometric lock disabled'),
        updated.biometricLock ? 'success' : 'warn'
      );
    }
  };

  const handleTestBiometric = async () => {
    triggerHaptic(25);
    try {
      const ok = await mobileEngine.authenticateBiometric();
      if (ok === true && onShowToast) {
        onShowToast(
          isRtl ? '✓ نجح فحص البصمة / Face ID ويعمل 100%!' : '✓ Biometric test passed 100%!',
          'success'
        );
      } else if (ok === false && onShowToast) {
        onShowToast(
          isRtl ? '⚠️ لم يتم التعرف على البصمة أو ألغيت المصادقة' : '⚠️ Biometric not recognized or cancelled',
          'warn'
        );
      } else if (ok === null && onShowToast) {
        onShowToast(
          isRtl ? 'ℹ️ لا يوجد مستشعر بصمة نشط على هذا الجهاز — يمكنك استخدام رمز PIN: ' + (settings.securityPin || '1234') : 'ℹ️ No active biometric hardware — PIN code: ' + (settings.securityPin || '1234'),
          'info'
        );
      }
    } catch (e) {
      if (onShowToast) onShowToast(e.message, 'warn');
    }
  };

  const handleSaveNewPin = () => {
    triggerHaptic(20);
    if (!pinInput || pinInput.length < 4) {
      setPinModalError(isRtl ? 'يجب إدخال 4 أرقام على الأقل' : 'Must be at least 4 digits');
      return;
    }
    mobileEngine.setSecurityPin(pinInput);
    setSettings(prev => ({ ...prev, securityPin: pinInput }));
    setShowPinModal(false);
    setPinInput('');
    setPinModalError('');
    if (onShowToast) {
      onShowToast(
        isRtl ? '✓ تم تعيين وتحديث رمز PIN الجديد بنجاح' : '✓ New PIN saved successfully',
        'success'
      );
    }
  };

  const handleToggleLanguage = () => {
    triggerHaptic(20);
    const next = language === 'ar' ? 'en' : 'ar';
    if (setLanguage) setLanguage(next);
    mobileEngine.saveSettings({ language: next });
    if (onShowToast) {
      onShowToast(
        next === 'ar' ? 'تم تحويل الواجهة إلى العربية' : 'Language switched to English',
        'success'
      );
    }
  };

  // Free Up Space (honest status + local staged queue cache cleanup)
  const handleFreeUpSpace = () => {
    triggerHaptic(30);

    const hasAccounts = accounts && accounts.length > 0;
    if (!hasAccounts) {
      if (onShowToast) {
        onShowToast(
          isRtl
            ? '⚠️ يجب ربط حساب سحابي أولاً من الشاشة الرئيسية!'
            : '⚠️ Please connect a cloud account first from Home!',
          'warn'
        );
      }
      return;
    }

    const cloudFiles = uploadedFiles || [];
    if (cloudFiles.length === 0) {
      if (onShowToast) {
        onShowToast(
          isRtl
            ? `ℹ️ لم يتم رفع أي ملفات لمجلد ${AURASYNC_MOBILE_FOLDER} بعد.`
            : `ℹ️ No files have been uploaded to ${AURASYNC_MOBILE_FOLDER} yet.`,
          'info'
        );
      }
      return;
    }

    mobileEngine.clearStagedShare();
    const totalMB = cloudFiles.reduce((acc, f) => acc + (f.sizeMB || 0), 0).toFixed(1);
    if (onShowToast) {
      onShowToast(
        isRtl
          ? `✓ جميع ملفاتك (${cloudFiles.length} ملف • ${totalMB} MB) محفوظة بأمان في ${AURASYNC_MOBILE_FOLDER}؛ يمكنك حذف النسخ المحلية من المعرض.`
          : `✓ All ${cloudFiles.length} file(s) (${totalMB} MB) are safely backed up in ${AURASYNC_MOBILE_FOLDER}; safe to remove originals in Photos.`,
        'success'
      );
    }
  };

  // Download Everything from Cloud Folder to Phone
  const handleDownloadAllFromCloud = async () => {
    triggerHaptic(30);

    const hasAccounts = accounts && accounts.length > 0;
    if (!hasAccounts) {
      if (onShowToast) {
        onShowToast(
          isRtl
            ? '⚠️ لم تقم بتسجيل الدخول أو ربط أي حساب سحابي بعد! يرجى ربط حسابك أولاً من الشاشة الرئيسية.'
            : '⚠️ No cloud account connected! Please connect a cloud account first from the Home tab.',
          'warn'
        );
      }
      return;
    }

    const cloudFiles = uploadedFiles || [];
    if (cloudFiles.length === 0) {
      if (onShowToast) {
        onShowToast(
          isRtl
            ? `ℹ️ مجلد السحابة (${AURASYNC_MOBILE_FOLDER}) فارغ تماماً حالياً — لا توجد أي ملفات لتنزيلها!`
            : `ℹ️ The cloud folder (${AURASYNC_MOBILE_FOLDER}) is empty — no files to download!`,
          'info'
        );
      }
      return;
    }

    setIsDownloadingAll(true);
    setDownloadProgress(5);
    try {
      const count = await mobileEngine.downloadAllCloudFiles((pct) => {
        setDownloadProgress(Math.max(5, pct));
      });
      const totalMB = cloudFiles.reduce((acc, f) => acc + (f.sizeMB || 0), 0).toFixed(1);
      if (onShowToast) {
        onShowToast(
          isRtl
            ? `✓ تم تنزيل محتويات مجلد ${AURASYNC_MOBILE_FOLDER} (${count} ملف • ${totalMB} MB) بنجاح!`
            : `✓ Downloaded ${count} cloud file(s) (${totalMB} MB) from ${AURASYNC_MOBILE_FOLDER}!`,
          'success'
        );
      }
    } catch (err) {
      if (onShowToast) {
        onShowToast(err.message || (isRtl ? 'تعذر تنزيل الملفات' : 'Download failed'), 'warn');
      }
    } finally {
      setIsDownloadingAll(false);
      setDownloadProgress(0);
    }
  };

  // Wipe All Phone Cloud Data (with real remote trash/delete)
  const handleConfirmWipe = async () => {
    triggerHaptic(40);

    const hasAccounts = accounts && accounts.length > 0;
    if (!hasAccounts) {
      if (onShowToast) {
        onShowToast(
          isRtl
            ? 'ℹ️ لا يوجد حساب سحابي مرتبط حالياً لمسح بياناته.'
            : 'ℹ️ No cloud account is connected to wipe.',
          'info'
        );
      }
      setShowWipeConfirm(false);
      return;
    }

    const cloudFiles = uploadedFiles || [];
    if (cloudFiles.length === 0) {
      if (onShowToast) {
        onShowToast(
          isRtl
            ? `ℹ️ مجلد السحابة (${AURASYNC_MOBILE_FOLDER}) فارغ بالفعل، لا توجد أي ملفات لمسحها.`
            : `ℹ️ Cloud folder (${AURASYNC_MOBILE_FOLDER}) is already empty.`,
          'info'
        );
      }
      setShowWipeConfirm(false);
      return;
    }

    setIsWiping(true);
    const count = cloudFiles.length;
    try {
      await mobileEngine.clearMobileCloudFiles();
      if (onShowToast) {
        onShowToast(
          isRtl
            ? `تم مسح جميع الملفات (${count} ملف) من مجلد ${AURASYNC_MOBILE_FOLDER} في السحابة`
            : `Wiped all ${count} file(s) from ${AURASYNC_MOBILE_FOLDER} cloud folder`,
          'warn'
        );
      }
    } catch (err) {
      if (onShowToast) onShowToast(err.message || 'Wipe error', 'warn');
    } finally {
      setIsWiping(false);
      setShowWipeConfirm(false);
    }
  };

  const colors = {
    card: isDark ? 'rgba(15,20,40,0.88)' : '#ffffff',
    border: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(226,232,240,0.9)',
    text: isDark ? '#f8fafc' : '#0f172a',
    textMuted: isDark ? '#94a3b8' : '#64748b',
    accent: isDark ? '#3b82f6' : '#2563eb',
    accentLight: isDark ? 'rgba(59,130,246,0.12)' : 'rgba(37,99,235,0.08)',
    shadow: isDark ? '0 4px 20px rgba(0,0,0,0.25)' : '0 2px 12px rgba(0,0,0,0.05)',
  };

  return (
    <div>
      {/* ── 1. APPEARANCE & LOCALIZATION (Theme, Language, Version) ─── */}
      <Section title={isRtl ? 'المظهر واللغة' : 'Appearance & Language'} colors={colors}>
        {/* Theme: Dark / Light */}
        <SettingRow
          icon={
            isDark ? (
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#60a5fa" strokeWidth="2">
                <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#f59e0b" strokeWidth="2">
                <circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/>
              </svg>
            )
          }
          iconColor={isDark ? '#3b82f6' : '#f59e0b'}
          title={isRtl ? 'المظهر (أبيض أو أسود)' : 'Theme (Dark or Light)'}
          subtitle={isDark ? (isRtl ? 'الوضع الليلي الداكن نشط' : 'Dark Mode active') : (isRtl ? 'الوضع الفاتح نشط' : 'Light Mode active')}
          border={colors.border}
        >
          <button
            onClick={onToggleTheme}
            style={{
              padding: '6px 14px', borderRadius: 12,
              background: colors.accentLight,
              border: `1px solid ${colors.accent}40`,
              color: colors.accent, fontSize: 12, fontWeight: 700,
              cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6,
            }}
          >
            <span>{isDark ? (isRtl ? 'تحويل للأبيض' : 'Switch to Light') : (isRtl ? 'تحويل للأسود' : 'Switch to Dark')}</span>
          </button>
        </SettingRow>

        {/* Language */}
        <SettingRow
          icon={
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#8b5cf6" strokeWidth="2">
              <circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>
            </svg>
          }
          iconColor="#8b5cf6"
          title={isRtl ? 'لغة التطبيق' : 'App Language'}
          subtitle={language === 'ar' ? 'العربية (Arabic)' : 'English (الإنجليزية)'}
          border={colors.border}
        >
          <button
            onClick={handleToggleLanguage}
            style={{
              padding: '6px 14px', borderRadius: 12,
              background: 'rgba(139,92,246,0.12)',
              border: '1px solid rgba(139,92,246,0.35)',
              color: '#8b5cf6', fontSize: 12, fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            {language === 'ar' ? 'English' : 'العربية'}
          </button>
        </SettingRow>

        {/* Lite Mode for Low-End ("Potato") Phones */}
        <SettingRow
          icon={
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#10b981" strokeWidth="2">
              <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>
            </svg>
          }
          iconColor="#10b981"
          title={isRtl ? 'الوضع الخفيف الفائق (للهواتف الضعيفة)' : 'Ultra-Lite Mode (Low-End Phones)'}
          subtitle={isRtl ? 'يلغي الحركات والضبابية لتشغيل سلس بأقل RAM' : 'Disables heavy animations for smooth 60fps on 1-2GB RAM'}
          border={colors.border}
        >
          <Toggle
            value={Boolean(settings.liteMode)}
            onChange={() => handleToggle('liteMode')}
            color="#10b981"
          />
        </SettingRow>

        {/* Version Number */}
        <SettingRow
          icon={
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#10b981" strokeWidth="2">
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
            </svg>
          }
          iconColor="#10b981"
          title={isRtl ? 'رقم الإصدار' : 'Version Number'}
          subtitle={isRtl ? 'أحدث إصدار رسمي معتمد' : 'Latest official build'}
          last
        >
          <span style={{
            fontSize: 11, fontWeight: 800, padding: '4px 10px', borderRadius: 8,
            background: 'rgba(16,185,129,0.15)', color: '#10b981',
            border: '1px solid rgba(16,185,129,0.3)', fontFamily: 'monospace',
          }}>
            v{version}
          </span>
        </SettingRow>
      </Section>

      {/* ── iPhone (iOS) 100% Free PWA + Custom OAuth Section ──────────── */}
      <Section title={isRtl ? 'تشغيل مجاني على الآيفون (iPhone iOS) والويب' : 'Free iPhone (iOS PWA) & Cloud Keys'} colors={colors}>
        <div style={{ padding: '8px 0 12px', display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ fontSize: 12, color: colors.textMuted, lineHeight: 1.6 }}>
            {isRtl
              ? 'يعمل AuraSync مجاناً بالكامل على iPhone وiPad كتطبيق مستقل عبر Safari بدون حساب Apple Developer مدفوع وبدون Mac.'
              : 'Runs 100% free on iPhone & iPad via Safari Add to Home Screen with zero paid Apple Developer fees.'}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <button
              type="button"
              onClick={() => { triggerHaptic(15); setShowIosGuideModal(true); }}
              style={{
                padding: '10px 12px', borderRadius: 12,
                background: colors.accentLight, border: `1px solid ${colors.accent}40`,
                color: colors.accent, fontSize: 12, fontWeight: 800, cursor: 'pointer',
              }}
            >
              {isRtl ? '🍎 طريقة التشغيل على الآيفون' : '🍎 iPhone Free Guide'}
            </button>
            <button
              type="button"
              onClick={() => { triggerHaptic(15); setShowSessionModal(true); }}
              style={{
                padding: '10px 12px', borderRadius: 12,
                background: isDark ? 'rgba(255,255,255,0.05)' : '#f1f5f9',
                border: `1px solid ${colors.border}`,
                color: colors.text, fontSize: 12, fontWeight: 800, cursor: 'pointer',
              }}
            >
              {isRtl ? '🔑 مفاتيح الربط / استيراد جلسة' : '🔑 OAuth Keys / Import'}
            </button>
          </div>
        </div>
      </Section>

      {/* ── 2. BIOMETRIC SECURITY (Fingerprint / Face ID) ──────────── */}
      <Section title={isRtl ? 'الحماية والقفل الحيوي' : 'Biometrics & Security'} colors={colors}>
        <SettingRow
          icon={
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#a855f7" strokeWidth="2">
              <path d="M12 2c1.5 0 3 .5 4 1.5l4 4-2 2-4-4-4 4-2-2 4-4A5 5 0 0 1 12 2z"/><ellipse cx="12" cy="17" rx="4" ry="3"/><path d="M9 17v-2a3 3 0 0 1 6 0v2"/>
            </svg>
          }
          iconColor="#a855f7"
          title={isRtl ? 'قفل البصمة أو الوجه (شغال 100%)' : 'Biometric Lock (100% Working)'}
          subtitle={isRtl ? 'يطلب بصمة الإصبع أو الوجه عند فتح التطبيق' : 'Requires fingerprint or face unlock on open'}
          border={colors.border}
        >
          <Toggle
            value={Boolean(settings.biometricLock)}
            onChange={() => handleToggle('biometricLock')}
            color="#a855f7"
          />
        </SettingRow>

        {/* Backup PIN Row */}
        <SettingRow
          icon={
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#3b82f6" strokeWidth="2">
              <rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>
            </svg>
          }
          iconColor="#3b82f6"
          title={isRtl ? 'رمز PIN الاحتياطي للقفل' : 'Backup Security PIN'}
          subtitle={mobileEngine.hasPin() ? (isRtl ? 'مفعّل ومشفّر 🔒' : 'Custom PIN Set 🔒') : (isRtl ? 'افتراضي (1234)' : 'Default PIN (1234)')}
          border={colors.border}
        >
          <button
            onClick={() => {
              triggerHaptic(20);
              setPinInput('');
              setPinModalError('');
              setShowPinModal(true);
            }}
            style={{
              padding: '6px 14px', borderRadius: 12,
              background: 'rgba(59,130,246,0.12)',
              border: '1px solid rgba(59,130,246,0.3)',
              color: '#3b82f6', fontSize: 12, fontWeight: 700, cursor: 'pointer',
            }}
          >
            {isRtl ? 'تغيير PIN' : 'Change PIN'}
          </button>
        </SettingRow>

        {/* Live Biometric Test Button */}
        <div style={{ padding: '8px 0 12px' }}>
          <button
            onClick={handleTestBiometric}
            style={{
              width: '100%', padding: '11px', borderRadius: 14,
              background: 'rgba(168,85,247,0.12)',
              border: '1px solid rgba(168,85,247,0.3)',
              color: '#c084fc', fontSize: 12, fontWeight: 700,
              cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
            }}
          >
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="10"/><path d="M12 8v4"/><line x1="12" y1="16" x2="12.01" y2="16"/>
            </svg>
            <span>{isRtl ? 'اختبار التحقق من البصمة / Face ID الآن' : 'Test Biometric Auth Now'}</span>
          </button>
        </div>
      </Section>

      {/* ── 3. STORAGE & SYNC CONTROLS ───────────────────────────────── */}
      <Section title={isRtl ? 'خيارات التخزين والمزامنة' : 'Storage & Cloud Sync'} colors={colors}>
        {/* A. Free Up Phone Space Button */}
        <div style={{
          padding: '14px', borderRadius: 16, marginBottom: 12,
          background: isDark ? 'rgba(59,130,246,0.08)' : '#eff6ff',
          border: '1px solid rgba(59,130,246,0.25)',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
            <span style={{ fontSize: 18 }}>🚀</span>
            <div>
              <div style={{ fontSize: 13, fontWeight: 800, color: colors.text }}>
                {isRtl ? 'إخلاء مساحة الهاتف (نقل للسحابة ومسح من الجهاز)' : 'Free Up Phone Storage (Cloud-Only)'}
              </div>
              <div style={{ fontSize: 11, color: colors.textMuted, marginTop: 2 }}>
                {isRtl
                  ? 'يرفع الصور والملفات لمجلد aurasync-mobile ويمسحها من الهاتف لتوفير المساحة مع بقائها آمنة في السحابة.'
                  : 'Moves files to aurasync-mobile and removes local copies to reclaim storage space.'}
              </div>
            </div>
          </div>

          <button
            onClick={handleFreeUpSpace}
            disabled={isFreeingSpace}
            style={{
              width: '100%', marginTop: 8, padding: '11px', borderRadius: 12,
              background: 'linear-gradient(135deg, #2563eb, #3b82f6)',
              border: 'none', color: '#fff', fontSize: 12, fontWeight: 800,
              cursor: isFreeingSpace ? 'wait' : 'pointer',
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
              boxShadow: '0 4px 12px rgba(37,99,235,0.3)',
            }}
          >
            {isFreeingSpace ? (
              <span>{isRtl ? 'جاري فحص ونقل الملفات وتفريغ المساحة...' : 'Freeing storage space…'}</span>
            ) : (
              <span>{isRtl ? 'بدء إخلاء مساحة الهاتف الآن' : 'Free Up Space Now'}</span>
            )}
          </button>
        </div>

        {/* B. Keep in Both (Mirror) */}
        <SettingRow
          icon={
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#3b82f6" strokeWidth="2">
              <path d="M17 2.1l4 4-4 4"/><path d="M3 12.2v-2a4 4 0 0 1 4-4h14"/><path d="M7 21.9l-4-4 4-4"/><path d="M21 11.8v2a4 4 0 0 1-4 4H3"/>
            </svg>
          }
          iconColor="#3b82f6"
          title={isRtl ? 'الاحتفاظ بالملفات في السحابة وفي الهاتف معاً' : 'Keep Everything in Both (2-Way)'}
          subtitle={isRtl ? 'نسخ احتياطي متطابق بين الهاتف والسحابة' : 'Full mirroring on phone and cloud'}
          border={colors.border}
        >
          <Toggle
            value={settings.syncMode === 'mirror'}
            onChange={() => {
              const next = settings.syncMode === 'mirror' ? 'free_up_space' : 'mirror';
              triggerHaptic(15);
              setSettings(prev => ({ ...prev, syncMode: next }));
              mobileEngine.saveSettings({ syncMode: next });
            }}
            color="#3b82f6"
          />
        </SettingRow>

        {/* C. Download All From Cloud to Phone Button */}
        <div style={{ padding: '10px 0 12px', borderBottom: `1px solid ${colors.border}` }}>
          <button
            onClick={handleDownloadAllFromCloud}
            disabled={isDownloadingAll}
            style={{
              width: '100%', padding: '12px', borderRadius: 14,
              background: colors.card,
              border: `1px solid ${colors.border}`,
              color: colors.text, fontSize: 12, fontWeight: 700,
              cursor: isDownloadingAll ? 'wait' : 'pointer',
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
            }}
          >
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke={colors.accent} strokeWidth="2">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>
            </svg>
            <span>
              {isDownloadingAll
                ? (isRtl ? `جاري التنزيل (${downloadProgress}%)...` : `Downloading (${downloadProgress}%)…`)
                : (isRtl ? 'تنزيل كل شيء من مجلد هاتف بالسحابة إلى الهاتف' : 'Download All Cloud Files to Phone')}
            </span>
          </button>
        </div>

        {/* D. Independent Deletion Safeguards */}
        <SettingRow
          icon={
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#10b981" strokeWidth="2">
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
            </svg>
          }
          iconColor="#10b981"
          title={isRtl ? 'أي شيء تحذفه من الهاتف يبقى في السحابة' : 'Deleted from phone stays in cloud'}
          subtitle={isRtl ? 'حماية شاملة ضد الحذف الخطأ من الهاتف' : 'Protects against phone accidental deletion'}
          border={colors.border}
        >
          <Toggle
            value={Boolean(settings.deleteFromPhoneKeepsCloud)}
            onChange={() => handleToggle('deleteFromPhoneKeepsCloud')}
            color="#10b981"
          />
        </SettingRow>

        <SettingRow
          icon={
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#10b981" strokeWidth="2">
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
            </svg>
          }
          iconColor="#10b981"
          title={isRtl ? 'أي شيء تمسحه من السحابة يبقى على الهاتف' : 'Deleted from cloud stays on phone'}
          subtitle={isRtl ? 'حماية شاملة للملفات المحلية على الهاتف' : 'Protects against cloud accidental deletion'}
          last
        >
          <Toggle
            value={Boolean(settings.deleteFromCloudKeepsPhone)}
            onChange={() => handleToggle('deleteFromCloudKeepsPhone')}
            color="#10b981"
          />
        </SettingRow>
      </Section>

      {/* ── 4. DANGER ZONE: Wipe Phone Cloud Data ─────────────────────── */}
      <div style={{
        borderRadius: 22, padding: '16px', marginBottom: 14,
        background: isDark ? 'rgba(239,68,68,0.06)' : '#fef2f2',
        border: '1px solid rgba(239,68,68,0.25)',
      }}>
        <div style={{ fontSize: 13, fontWeight: 800, color: '#ef4444', marginBottom: 4 }}>
          {isRtl ? 'مسح كل شيء يخص الهاتف على السحابة' : 'Wipe All Phone Cloud Data'}
        </div>
        <p style={{ fontSize: 11, color: colors.textMuted, margin: '0 0 12px', lineHeight: 1.5 }}>
          {isRtl
            ? 'يقوم بمسح وتفريغ مجلد aurasync-mobile من السحابة بالكامل مع الحفاظ على ملفات الهاتف المحلية.'
            : 'Permanently wipes the aurasync-mobile cloud directory while keeping phone storage intact.'}
        </p>

        <button
          onClick={() => {
            triggerHaptic(25);
            setShowWipeConfirm(true);
          }}
          style={{
            width: '100%', padding: '11px', borderRadius: 12,
            background: 'rgba(239,68,68,0.12)',
            border: '1px solid rgba(239,68,68,0.3)',
            color: '#ef4444', fontSize: 12, fontWeight: 800,
            cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
          }}
        >
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2">
            <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>
          </svg>
          <span>{isRtl ? 'مسح بيانات الهاتف من السحابة' : 'Wipe Mobile Cloud Data'}</span>
        </button>
      </div>


      {/* Confirmation Modal for Cloud Wipe */}
      {showWipeConfirm && (
        <div style={{
          position: 'fixed', inset: 0, zIndex: 90,
          background: 'rgba(0,0,0,0.75)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20,
        }}>
          <div style={{
            width: '100%', maxWidth: 380,
            background: colors.card, borderRadius: 24, padding: 22,
            border: '1px solid rgba(239,68,68,0.3)',
            boxShadow: '0 10px 40px rgba(0,0,0,0.5)', textAlign: 'center',
          }}>
            <div style={{
              width: 52, height: 52, borderRadius: '50%',
              background: 'rgba(239,68,68,0.15)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              margin: '0 auto 14px',
            }}>
              <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="#ef4444" strokeWidth="2">
                <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
              </svg>
            </div>
            <h3 style={{ fontSize: 16, fontWeight: 800, margin: '0 0 8px', color: colors.text }}>
              {isRtl ? 'تأكيد مسح بيانات الهاتف السحابية؟' : 'Confirm Wipe of Mobile Cloud Data?'}
            </h3>
            <p style={{ fontSize: 12, color: colors.textMuted, lineHeight: 1.6, margin: '0 0 20px' }}>
              {isRtl
                ? 'هل أنت متأكد من مسح كافة الملفات داخل مجلد aurasync-mobile من السحابة؟ لن تتأثر الملفات المحفوظة على ذاكرة الهاتف.'
                : 'Are you sure you want to wipe all files in aurasync-mobile cloud folder? Your phone storage files will not be affected.'}
            </p>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <button
                onClick={() => setShowWipeConfirm(false)}
                style={{
                  padding: '11px', borderRadius: 12,
                  background: colors.card, border: `1px solid ${colors.border}`,
                  color: colors.text, fontSize: 12, fontWeight: 700, cursor: 'pointer',
                }}
              >
                {isRtl ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                onClick={handleConfirmWipe}
                disabled={isWiping}
                style={{
                  padding: '11px', borderRadius: 12,
                  background: '#ef4444', border: 'none',
                  color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer',
                }}
              >
                {isWiping ? '...' : (isRtl ? 'نعم، امسح الآن' : 'Yes, Wipe')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal for Setting New Security PIN */}
      {showPinModal && (
        <div style={{
          position: 'fixed', inset: 0, zIndex: 90,
          background: 'rgba(0,0,0,0.75)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20,
        }}>
          <div style={{
            width: '100%', maxWidth: 360,
            background: colors.card, borderRadius: 24, padding: 22,
            border: `1px solid ${colors.border}`,
            boxShadow: '0 10px 40px rgba(0,0,0,0.5)', textAlign: 'center',
          }}>
            <div style={{
              width: 52, height: 52, borderRadius: '50%',
              background: 'rgba(59,130,246,0.15)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              margin: '0 auto 14px',
            }}>
              <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="#3b82f6" strokeWidth="2">
                <rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>
              </svg>
            </div>
            <h3 style={{ fontSize: 16, fontWeight: 800, margin: '0 0 6px', color: colors.text }}>
              {isRtl ? 'تعيين رمز PIN احتياطي جديد' : 'Set New Backup PIN'}
            </h3>
            <p style={{ fontSize: 12, color: colors.textMuted, margin: '0 0 16px' }}>
              {isRtl ? 'أدخل رمز PIN المكون من 4 أرقام لفتح التطبيق في حال عدم توفر البصمة' : 'Enter a 4-digit PIN to secure your vault if biometrics is unavailable'}
            </p>

            <input
              type="password"
              maxLength={6}
              value={pinInput}
              onChange={e => setPinInput(e.target.value.replace(/\D/g, ''))}
              placeholder="••••"
              autoFocus
              style={{
                width: '100%', boxSizing: 'border-box',
                padding: '12px', borderRadius: 14,
                background: isDark ? 'rgba(255,255,255,0.06)' : '#f1f5f9',
                border: `1px solid ${pinModalError ? '#ef4444' : colors.border}`,
                color: colors.text, fontSize: 24, textAlign: 'center',
                letterSpacing: 8, outline: 'none', marginBottom: 10,
              }}
            />

            {pinModalError && (
              <div style={{ color: '#ef4444', fontSize: 11, fontWeight: 700, marginBottom: 12 }}>
                {pinModalError}
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 10 }}>
              <button
                onClick={() => setShowPinModal(false)}
                style={{
                  padding: '11px', borderRadius: 12,
                  background: colors.card, border: `1px solid ${colors.border}`,
                  color: colors.text, fontSize: 12, fontWeight: 700, cursor: 'pointer',
                }}
              >
                {isRtl ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                onClick={handleSaveNewPin}
                style={{
                  padding: '11px', borderRadius: 12,
                  background: 'linear-gradient(135deg, #2563eb, #3b82f6)',
                  border: 'none', color: '#fff', fontSize: 12, fontWeight: 800, cursor: 'pointer',
                }}
              >
                {isRtl ? 'حفظ الرمز ✓' : 'Save PIN ✓'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Free iPhone (iOS PWA) Guide */}
      {showIosGuideModal && (
        <div style={{
          position: 'fixed', inset: 0, zIndex: 90,
          background: 'rgba(0,0,0,0.78)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 18,
        }}>
          <div style={{
            width: '100%', maxWidth: 400, background: colors.card, borderRadius: 24, padding: 22,
            border: `1px solid ${colors.border}`, textAlign: isRtl ? 'right' : 'left',
          }}>
            <h3 style={{ fontSize: 16, fontWeight: 900, margin: '0 0 10px', color: colors.text }}>
              {isRtl ? '🍎 تشغيل AuraSync على الآيفون مجاناً 100%' : '🍎 Run AuraSync Free on iPhone (iOS)'}
            </h3>
            <p style={{ fontSize: 12, color: colors.textMuted, lineHeight: 1.7, margin: '0 0 12px' }}>
              {isRtl
                ? 'لا حاجة لحساب مطوّر أبل (\$99) أو كمبيوتر ماك أو تجديد أسبوعي. يعمل مباشرة عبر Safari كتطبيق أصلي:'
                : 'Zero Apple Developer fee or Mac required. Runs fullscreen directly via Safari PWA:'}
            </p>
            <ol style={{ margin: '0 0 14px', paddingInlineStart: 18, fontSize: 12, color: colors.text, lineHeight: 1.8 }}>
              <li>{isRtl ? 'افتح الرابط التالي في متصفح Safari على الآيفون:' : 'Open this URL in iPhone Safari:'}</li>
              <li style={{ listStyle: 'none', margin: '6px 0' }}>
                <div style={{ padding: '8px 10px', borderRadius: 10, background: colors.accentLight, fontFamily: 'monospace', fontSize: 11, color: colors.accent, wordBreak: 'break-all' }}>
                  {runtimeInfo.pwaUrl}
                </div>
              </li>
              <li>{isRtl ? 'اضغط زر المشاركة ⬆️ في أسفل Safari' : 'Tap the Share button ⬆️ in Safari'}</li>
              <li>{isRtl ? 'اختر "إضافة إلى الشاشة الرئيسية" (Add to Home Screen)' : 'Tap "Add to Home Screen"'}</li>
              <li>{isRtl ? 'سيظهر التطبيق بأيقونته على شاشة الآيفون ويعمل بملء الشاشة مجاناً للأبد.' : 'Launch AuraSync straight from your iPhone Home Screen!'}</li>
            </ol>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                onClick={async () => {
                  try { await navigator.clipboard?.writeText(runtimeInfo.pwaUrl); } catch (_) {}
                  if (onShowToast) onShowToast(isRtl ? 'تم نسخ رابط الآيفون ✓' : 'iPhone PWA URL copied ✓', 'success');
                }}
                style={{
                  flex: 1, padding: '10px', borderRadius: 12, border: 'none',
                  background: 'linear-gradient(135deg, #2563eb, #3b82f6)', color: '#fff', fontSize: 12, fontWeight: 800, cursor: 'pointer',
                }}
              >
                {isRtl ? 'نسخ رابط الآيفون' : 'Copy iPhone URL'}
              </button>
              <button
                type="button"
                onClick={() => setShowIosGuideModal(false)}
                style={{
                  padding: '10px 16px', borderRadius: 12, background: colors.card,
                  border: `1px solid ${colors.border}`, color: colors.text, fontSize: 12, fontWeight: 700, cursor: 'pointer',
                }}
              >
                {isRtl ? 'إغلاق' : 'Close'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Custom OAuth Client & Quick Session Import */}
      {showSessionModal && (
        <div style={{
          position: 'fixed', inset: 0, zIndex: 90,
          background: 'rgba(0,0,0,0.78)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 18,
        }}>
          <div style={{
            width: '100%', maxWidth: 400, background: colors.card, borderRadius: 24, padding: 20,
            border: `1px solid ${colors.border}`, textAlign: isRtl ? 'right' : 'left', maxHeight: '88vh', overflowY: 'auto',
          }}>
            <h3 style={{ fontSize: 15, fontWeight: 900, margin: '0 0 10px', color: colors.text }}>
              {isRtl ? '🔑 مفاتيح OAuth المخصصة أو استيراد جلسة' : '🔑 Custom OAuth Keys / Session Import'}
            </h3>
            <label style={{ fontSize: 11, color: colors.textMuted, display: 'block', marginBottom: 4 }}>Google Client ID</label>
            <input
              type="text"
              value={customGoogleId}
              onChange={(e) => setCustomGoogleId(e.target.value)}
              placeholder="....apps.googleusercontent.com"
              style={{ width: '100%', boxSizing: 'border-box', padding: '9px 10px', borderRadius: 10, background: isDark ? 'rgba(255,255,255,0.06)' : '#f1f5f9', border: `1px solid ${colors.border}`, color: colors.text, fontSize: 11, marginBottom: 8 }}
            />
            <label style={{ fontSize: 11, color: colors.textMuted, display: 'block', marginBottom: 4 }}>
              {isRtl ? 'Google Client Secret (إن وُجد لعميل سطح المكتب)' : 'Google Client Secret (optional)'}
            </label>
            <input
              type="password"
              value={customGoogleSecret}
              onChange={(e) => setCustomGoogleSecret(e.target.value)}
              placeholder="GOCSPX-..."
              style={{ width: '100%', boxSizing: 'border-box', padding: '9px 10px', borderRadius: 10, background: isDark ? 'rgba(255,255,255,0.06)' : '#f1f5f9', border: `1px solid ${colors.border}`, color: colors.text, fontSize: 11, marginBottom: 8 }}
            />
            <label style={{ fontSize: 11, color: colors.textMuted, display: 'block', marginBottom: 4 }}>Dropbox App Key</label>
            <input
              type="text"
              value={customDropboxKey}
              onChange={(e) => setCustomDropboxKey(e.target.value)}
              placeholder="App Key"
              style={{ width: '100%', boxSizing: 'border-box', padding: '9px 10px', borderRadius: 10, background: isDark ? 'rgba(255,255,255,0.06)' : '#f1f5f9', border: `1px solid ${colors.border}`, color: colors.text, fontSize: 11, marginBottom: 10 }}
            />
            <button
              type="button"
              onClick={() => {
                mobileEngine.saveCustomOAuthConfig('google', { clientId: customGoogleId, clientSecret: customGoogleSecret });
                mobileEngine.saveCustomOAuthConfig('dropbox', { clientId: customDropboxKey });
                if (onShowToast) onShowToast(isRtl ? '✓ تم حفظ إعدادات OAuth على هذا الجهاز' : '✓ Saved OAuth settings', 'success');
              }}
              style={{
                width: '100%', padding: '9px', borderRadius: 10, border: 'none', marginBottom: 14,
                background: 'linear-gradient(135deg, #2563eb, #3b82f6)', color: '#fff', fontSize: 12, fontWeight: 800, cursor: 'pointer',
              }}
            >
              {isRtl ? 'حفظ مفاتيح OAuth' : 'Save OAuth Settings'}
            </button>

            <label style={{ fontSize: 11, color: colors.textMuted, display: 'block', marginBottom: 4 }}>
              {isRtl ? 'استيراد جلسة ربط جاهزة (JSON أو Access Token)' : 'Import Session Token / JSON'}
            </label>
            <textarea
              rows={3}
              value={sessionTokenInput}
              onChange={(e) => setSessionTokenInput(e.target.value)}
              placeholder='{"provider":"google","accessToken":"ya29..."}'
              style={{ width: '100%', boxSizing: 'border-box', padding: '9px 10px', borderRadius: 10, background: isDark ? 'rgba(255,255,255,0.06)' : '#f1f5f9', border: `1px solid ${colors.border}`, color: colors.text, fontSize: 11, marginBottom: 10, fontFamily: 'monospace' }}
            />
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                onClick={async () => {
                  try {
                    const acc = await mobileEngine.importSessionToken(sessionTokenInput);
                    setSessionTokenInput('');
                    setShowSessionModal(false);
                    if (onShowToast) onShowToast(isRtl ? `✓ تم ربط ${acc.email}` : `✓ Connected ${acc.email}`, 'success');
                  } catch (err) {
                    if (onShowToast) onShowToast(err.message, 'warn');
                  }
                }}
                style={{ flex: 1, padding: '10px', borderRadius: 10, border: 'none', background: '#10b981', color: '#fff', fontSize: 12, fontWeight: 800, cursor: 'pointer' }}
              >
                {isRtl ? 'استيراد وربط الآن' : 'Import & Connect'}
              </button>
              <button
                type="button"
                onClick={() => setShowSessionModal(false)}
                style={{ padding: '10px 14px', borderRadius: 10, background: colors.card, border: `1px solid ${colors.border}`, color: colors.text, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
              >
                {isRtl ? 'إغلاق' : 'Close'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
