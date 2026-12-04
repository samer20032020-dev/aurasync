import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useTranslation } from '../../i18n';
import { mobileEngine, AURASYNC_MOBILE_FOLDER } from '../../mobile/mobileEngine';
import {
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

const PROVIDERS = [
  { id: 'google', label: 'Google Drive', iconProvider: 'google-drive' },
  { id: 'onedrive', label: 'Microsoft OneDrive', iconProvider: 'onedrive' },
  { id: 'dropbox', label: 'Dropbox', iconProvider: 'dropbox' },
];

function getProviderLabel(id) {
  return PROVIDERS.find((p) => p.id === id)?.label || 'Google Drive';
}

function describePreconditionReason(reason, check, isRtl) {
  if (reason === 'offline') {
    return mt(isRtl, 'الجهاز غير متصل بالإنترنت حالياً.', 'Device is currently offline.');
  }
  if (reason === 'wifi_required') {
    return mt(
      isRtl,
      'خيار Wi-Fi فقط مفعّل وأنت متصل ببيانات الجوال.',
      'Wi-Fi Only is active while connected via cellular data.'
    );
  }
  if (reason === 'charging_required') {
    const pct = check?.batteryLevel != null ? ` (${check.batteryLevel}%)` : '';
    return mt(
      isRtl,
      `خيار أثناء الشحن فقط مفعّل والجهاز لا يُشحن حالياً${pct}.`,
      `While Charging Only is active and the device is not charging${pct}.`
    );
  }
  return mt(isRtl, 'شروط النسخ الاحتياطي غير مستوفاة.', 'Backup preconditions are not met.');
}

function describePreconditionWarning(warning, isRtl) {
  if (warning === 'network_type_unavailable') {
    return mt(
      isRtl,
      'لا يكشف المتصفح نوع الشبكة تلقائياً — تأكد من اتصالك بشبكة Wi-Fi قبل المتابعة.',
      'This browser cannot read network type automatically — confirm you are on Wi-Fi before continuing.'
    );
  }
  if (warning === 'battery_api_unavailable' || warning === 'battery_api_blocked') {
    return mt(
      isRtl,
      'لا يكشف المتصفح حالة الشحن تلقائياً — تأكد من توصيل الشاحن إذا رغبت.',
      'This browser does not expose battery charging status — confirm charger connection if desired.'
    );
  }
  return '';
}

export default function MobileAutoBackup({
  theme = 'dark',
  isDark: isDarkProp,
  liteMode = false,
  language: languageProp,
  isRtl: isRtlProp,
  isOnline: isOnlineProp,
  onNavigateTab,
  onShowToast,
  showToast,
  onOpenLogin,
}) {
  const { language: ctxLanguage } = useTranslation();
  const lang = languageProp || ctxLanguage || mobileEngine.settings?.language || 'ar';
  const isRtl = typeof isRtlProp === 'boolean' ? isRtlProp : lang === 'ar';
  const isDark = typeof isDarkProp === 'boolean' ? isDarkProp : theme !== 'light';
  const notify = onShowToast || showToast;

  const mediaPickerRef = useRef(null);

  const [settings, setSettings] = useState(() => mobileEngine.settings || {});
  const [accounts, setAccounts] = useState(() => mobileEngine.accounts || []);
  const [uploadFailures, setUploadFailures] = useState(() => mobileEngine.uploadFailures || []);
  const [online, setOnline] = useState(() => (
    typeof isOnlineProp === 'boolean' ? isOnlineProp : mobileEngine.isOnline !== false
  ));

  const [precheck, setPrecheck] = useState(null);
  const [pendingGuardConfirm, setPendingGuardConfirm] = useState(null);

  const [isBackingUp, setIsBackingUp] = useState(false);
  const [backupProgress, setBackupProgress] = useState(0);
  const [backupCounts, setBackupCounts] = useState({ done: 0, total: 0 });
  const [currentFile, setCurrentFile] = useState('');
  const [isComplete, setIsComplete] = useState(false);
  const [lastRunSummary, setLastRunSummary] = useState(null);

  useEffect(() => {
    if (typeof isOnlineProp === 'boolean') {
      setOnline(isOnlineProp);
    }
  }, [isOnlineProp]);

  const refreshPreconditions = useCallback(async () => {
    try {
      const result = await mobileEngine.checkBackupPreconditions();
      setPrecheck(result);
      return result;
    } catch (_) {
      return null;
    }
  }, []);

  // Subscribe to engine settings, accounts, network, and failure updates
  useEffect(() => {
    const unsub = mobileEngine.subscribe((event, data) => {
      if (event === 'settings_updated' && data) {
        setSettings(data);
        setPendingGuardConfirm(null);
      } else if (event === 'accounts_updated') {
        setAccounts(Array.isArray(data) ? data : (mobileEngine.accounts || []));
      } else if (event === 'network_changed' && typeof data?.isOnline === 'boolean') {
        setOnline(data.isOnline);
        setPendingGuardConfirm(null);
      } else if (event === 'files_updated') {
        setUploadFailures(mobileEngine.uploadFailures || []);
      }
    });
    return unsub;
  }, []);

  // Refresh Wi-Fi & real Battery/Charging preconditions whenever guards or network change
  useEffect(() => {
    let cancelled = false;
    let batteryRef = null;

    const runCheck = async () => {
      const res = await mobileEngine.checkBackupPreconditions().catch(() => null);
      if (!cancelled && res) setPrecheck(res);
    };

    runCheck();

    const conn =
      typeof navigator !== 'undefined'
        ? navigator.connection || navigator.mozConnection || navigator.webkitConnection
        : null;
    if (conn?.addEventListener) {
      conn.addEventListener('change', runCheck);
    }
    if (typeof navigator !== 'undefined' && typeof navigator.getBattery === 'function') {
      navigator.getBattery().then((bat) => {
        if (cancelled || !bat) return;
        batteryRef = bat;
        bat.addEventListener('chargingchange', runCheck);
        bat.addEventListener('levelchange', runCheck);
      }).catch(() => {});
    }

    return () => {
      cancelled = true;
      if (conn?.removeEventListener) {
        conn.removeEventListener('change', runCheck);
      }
      if (batteryRef) {
        batteryRef.removeEventListener('chargingchange', runCheck);
        batteryRef.removeEventListener('levelchange', runCheck);
      }
    };
  }, [settings.wifiOnly, settings.chargingOnly, online]);

  const photosOn = settings.backupPhotos !== false;
  const videosOn = settings.backupVideos !== false;
  const audioOn = settings.backupAudio !== false;
  const hasEnabledMedia = photosOn || videosOn || audioOn;

  const acceptAttr = [
    photosOn ? 'image/*' : null,
    videosOn ? 'video/*' : null,
    audioOn ? 'audio/*' : null,
  ]
    .filter(Boolean)
    .join(',');

  const selectedCloud = settings.selectedCloud || 'google';
  const selectedAccount = accounts.find((a) => a.id === selectedCloud) || null;
  const effectiveUploadAccount = selectedAccount || accounts[0] || null;

  const handleToggle = (key) => {
    triggerHaptic(15);
    const currentVal =
      key === 'backupPhotos'
        ? photosOn
        : key === 'backupVideos'
        ? videosOn
        : key === 'backupAudio'
        ? audioOn
        : Boolean(settings[key]);
    const nextVal = !currentVal;
    const updated = { ...settings, [key]: nextVal };
    setSettings(updated);
    mobileEngine.saveSettings({ [key]: nextVal });

    if (notify) {
      const labels = {
        backupPhotos: {
          ar: ['تم تعطيل نسخ الصور', 'تم تفعيل نسخ الصور'],
          en: ['Photos backup disabled', 'Photos backup enabled'],
        },
        backupVideos: {
          ar: ['تم تعطيل نسخ الفيديو', 'تم تفعيل نسخ الفيديو'],
          en: ['Videos backup disabled', 'Videos backup enabled'],
        },
        backupAudio: {
          ar: ['تم تعطيل نسخ الصوتيات', 'تم تفعيل نسخ الصوتيات'],
          en: ['Audio backup disabled', 'Audio backup enabled'],
        },
        wifiOnly: {
          ar: ['إلغاء قيد Wi-Fi', 'تم تفعيل قيد Wi-Fi فقط'],
          en: ['Wi-Fi restriction removed', 'Wi-Fi only enabled'],
        },
        chargingOnly: {
          ar: ['إلغاء قيد الشحن', 'تم تفعيل قيد الشحن فقط'],
          en: ['Charging restriction removed', 'Charging only enabled'],
        },
      };
      const entry = labels[key];
      if (entry) {
        notify(mt(isRtl, entry.ar[nextVal ? 1 : 0], entry.en[nextVal ? 1 : 0]), nextVal ? 'success' : 'info');
      }
    }
  };

  const handleSelectCloud = (cloudId) => {
    triggerHaptic(18);
    const updated = { ...settings, selectedCloud: cloudId };
    setSettings(updated);
    mobileEngine.saveSettings({ selectedCloud: cloudId });
    const name = getProviderLabel(cloudId);
    if (notify) {
      notify(
        mt(isRtl, `تم اختيار ${name} وجهةً للنسخ الاحتياطي`, `${name} selected as backup target`),
        'success'
      );
    }
  };

  const isChosenMediaAllowed = useCallback(
    (file) => {
      if (!file) return false;
      const mime = String(file.type || '').toLowerCase();
      const kind = mobileEngine.classifyFileType(file.name, mime);

      // Strictly reject non-media MIME types (e.g., application/pdf, text/plain)
      if (mime && !mime.startsWith('image/') && !mime.startsWith('video/') && !mime.startsWith('audio/')) {
        return false;
      }

      if (kind === 'image') {
        return photosOn && (!mime || mime.startsWith('image/'));
      }
      if (kind === 'video') {
        return videosOn && (!mime || mime.startsWith('video/'));
      }
      if (kind === 'audio') {
        return audioOn && (!mime || mime.startsWith('audio/'));
      }
      return false;
    },
    [audioOn, photosOn, videosOn]
  );

  const handleMediaFilesChosen = async (e) => {
    const selected = e.target.files;
    if (!selected || selected.length === 0) return;

    const rawList = Array.from(selected);
    if (e.target) e.target.value = '';

    const validFiles = rawList.filter(isChosenMediaAllowed);
    const skippedCount = rawList.length - validFiles.length;

    if (validFiles.length === 0) {
      if (notify) {
        notify(
          mt(
            isRtl,
            'الملفات المختارة لا تطابق أنواع الوسائط المفعّلة (صور / فيديو / صوتيات)',
            'Chosen files do not match your enabled media types (Photos / Videos / Audio)'
          ),
          'warn'
        );
      }
      return;
    }

    if (skippedCount > 0 && notify) {
      notify(
        mt(
          isRtl,
          `تم استبعاد ${skippedCount} ملف غير مطابق لإعدادات الوسائط`,
          `Skipped ${skippedCount} file(s) outside active media filters`
        ),
        'info'
      );
    }

    setPendingGuardConfirm(null);
    setIsBackingUp(true);
    setIsComplete(false);
    setLastRunSummary(null);
    setBackupProgress(2);
    setBackupCounts({ done: 0, total: validFiles.length });
    setCurrentFile(validFiles[0]?.name || '');

    let finalUploadedCount = 0;

    try {
      const uploaded = await mobileEngine.uploadFilesReal(
        validFiles,
        (p) => {
          if (p?.percent === 100 && typeof p?.done === 'number') {
            finalUploadedCount = p.done;
          }
          setBackupProgress(Math.max(2, Math.min(100, p?.percent ?? 0)));
          setBackupCounts({
            done: p?.done ?? 0,
            total: p?.total ?? validFiles.length,
          });
          if (p?.currentName) setCurrentFile(p.currentName);
        },
        { enforcePreconditions: Boolean(settings.wifiOnly || settings.chargingOnly) }
      );

      setBackupProgress(100);
      setBackupCounts({ done: uploaded.length, total: validFiles.length });
      setCurrentFile('');
      setIsComplete(true);
      setLastRunSummary({
        status: 'success',
        uploadedCount: uploaded.length,
        failedCount: 0,
        message: mt(
          isRtl,
          `تم نسخ ${uploaded.length} ملف بنجاح إلى ${AURASYNC_MOBILE_FOLDER}`,
          `Backed up ${uploaded.length} file(s) to ${AURASYNC_MOBILE_FOLDER}`
        ),
      });
      triggerHaptic(50);
      if (notify) {
        notify(
          mt(
            isRtl,
            `✓ تم رفع ${uploaded.length} ملف إلى مجلد ${AURASYNC_MOBILE_FOLDER}`,
            `✓ Backed up ${uploaded.length} media file(s) to ${AURASYNC_MOBILE_FOLDER}`
          ),
          'success'
        );
      }
    } catch (err) {
      const currentFailures = mobileEngine.uploadFailures || [];
      setUploadFailures(currentFailures);
      const batchFailed = Math.max(0, validFiles.length - finalUploadedCount);
      const isPartial = finalUploadedCount > 0 && batchFailed > 0;
      const rawErrMsg = String(err?.message || '').trim();
      let displayErr = rawErrMsg || mt(isRtl, 'تعذّر إكمال النسخ الاحتياطي', 'Backup upload failed');
      if (/^(offline|wifi_required|charging_required)(\s*,\s*(offline|wifi_required|charging_required))*$/.test(rawErrMsg)) {
        const codes = rawErrMsg.split(',').map((s) => s.trim()).filter(Boolean);
        const latestCheck = await refreshPreconditions();
        displayErr = codes.map((c) => describePreconditionReason(c, latestCheck || precheck, isRtl)).join(' ');
      }

      setLastRunSummary({
        status: isPartial ? 'partial' : 'error',
        uploadedCount: finalUploadedCount,
        failedCount: Math.max(batchFailed, currentFailures.length),
        message: displayErr,
      });
      if (notify) {
        notify(displayErr, 'warn');
      }
    } finally {
      setIsBackingUp(false);
    }
  };

  const handleStartBackup = async () => {
    if (isBackingUp) return;

    if (!hasEnabledMedia) {
      triggerHaptic(25);
      if (notify) {
        notify(
          mt(
            isRtl,
            'فعّل نوعاً واحداً على الأقل من الوسائط للمتابعة',
            'Enable at least one media type first'
          ),
          'warn'
        );
      }
      return;
    }

    const activeAccounts = mobileEngine.accounts || [];
    if (activeAccounts.length === 0) {
      triggerHaptic(25);
      if (notify) {
        notify(
          mt(
            isRtl,
            '⚠️ يرجى ربط حساب سحابي أولاً قبل بدء النسخ الاحتياطي!',
            '⚠️ Please connect a cloud account first before backing up!'
          ),
          'warn'
        );
      }
      return;
    }

    const hasGuards = Boolean(settings.wifiOnly || settings.chargingOnly);

    // If no network/battery guards are active and device is online, open picker synchronously
    // to preserve user activation across mobile Safari and Android WebView.
    if (!hasGuards && online) {
      triggerHaptic(25);
      mediaPickerRef.current?.click();
      refreshPreconditions();
      return;
    }

    const check = await refreshPreconditions();
    if (check && !check.allowed) {
      triggerHaptic(30);
      const firstReason = describePreconditionReason(check.reasons[0], check, isRtl);
      if (notify) notify(firstReason, 'warn');
      return;
    }

    if (check && check.warnings && check.warnings.length > 0) {
      triggerHaptic(18);
      setPendingGuardConfirm(check);
      return;
    }

    triggerHaptic(25);
    mediaPickerRef.current?.click();
  };

  const handleRetryFailed = async () => {
    if (isBackingUp) return;
    if (!online) {
      if (notify) notify(mt(isRtl, 'لا يوجد اتصال بالإنترنت حالياً', 'Offline — reconnect before retrying'), 'warn');
      return;
    }
    triggerHaptic(20);
    setIsBackingUp(true);
    setIsComplete(false);
    setBackupProgress(5);
    setBackupCounts({ done: 0, total: uploadFailures.length });
    setCurrentFile(uploadFailures[0]?.name || '');

    try {
      const res = await mobileEngine.retryFailedUploads((p) => {
        setBackupProgress(Math.max(5, Math.min(100, p?.percent ?? 0)));
        setBackupCounts({
          done: p?.done ?? 0,
          total: p?.total ?? uploadFailures.length,
        });
        if (p?.currentName) setCurrentFile(p.currentName);
      });
      setUploadFailures(mobileEngine.uploadFailures || []);
      if (res.failed === 0 && res.succeeded > 0) {
        setIsComplete(true);
        setBackupProgress(100);
        setLastRunSummary({
          status: 'success',
          uploadedCount: res.succeeded,
          failedCount: 0,
          message: mt(
            isRtl,
            `✓ تم إعادة رفع ${res.succeeded} ملف بنجاح`,
            `✓ Retried and uploaded ${res.succeeded} file(s)`
          ),
        });
        if (notify) {
          notify(mt(isRtl, `✓ تم رفع ${res.succeeded} ملف بنجاح`, `✓ Uploaded ${res.succeeded} file(s)`), 'success');
        }
      } else {
        setLastRunSummary({
          status: res.succeeded > 0 ? 'partial' : 'error',
          uploadedCount: res.succeeded,
          failedCount: res.failed,
          message:
            res.error ||
            mt(
              isRtl,
              `نجح ${res.succeeded} وبقي ${res.failed} ملف متعذّر`,
              `${res.succeeded} uploaded, ${res.failed} still failed`
            ),
        });
        if (notify) {
          notify(
            res.error ||
              mt(
                isRtl,
                `بقي ${res.failed} ملف لم يُرفع`,
                `${res.failed} file(s) failed again`
              ),
            'warn'
          );
        }
      }
    } catch (err) {
      if (notify) {
        notify(
          err?.message ||
            mt(isRtl, 'تتطلب الملفات الفاشلة إعادة اختيارها من الجهاز', 'Failed files require re-selection from device'),
          'warn'
        );
      }
    } finally {
      setIsBackingUp(false);
      setCurrentFile('');
    }
  };

  const retryableCount = uploadFailures.filter(
    (f) => f && (mobileEngine.getPickedFile?.(f.id) || f.uri || f.text)
  ).length;

  const isPrecheckBlocked = Boolean(precheck && !precheck.allowed);

  return (
    <div
      className={isDark ? 'mobile-theme-dark' : 'mobile-theme-light'}
      style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
    >
      {/* Media File Input (never falls back to wildcard) */}
      <input
        ref={mediaPickerRef}
        type="file"
        multiple
        accept={acceptAttr || undefined}
        style={{ display: 'none' }}
        onChange={handleMediaFilesChosen}
      />

      {/* ── Hero Backup Card ───────────────────────────────────────────── */}
      <MobileCard hero padding="18px 16px">
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, marginBottom: 14 }}>
          <div
            style={{
              width: 46,
              height: 46,
              borderRadius: 15,
              background: 'var(--m-accent-soft)',
              border: '1px solid var(--m-accent-border)',
              color: 'var(--m-accent)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
              <circle cx="12" cy="13" r="4" />
            </svg>
          </div>

          <div style={{ minWidth: 0, flex: 1, textAlign: 'start' }}>
            <div style={{ fontSize: 16, fontWeight: 800, color: 'var(--m-text-primary)', lineHeight: 1.3 }}>
              {mt(isRtl, 'النسخ الاحتياطي للوسائط', 'Media Picker Backup')}
            </div>
            <div
              dir={isBackingUp ? 'ltr' : undefined}
              style={{
                fontSize: 12,
                fontWeight: 500,
                color: 'var(--m-text-secondary)',
                marginTop: 4,
                lineHeight: 1.5,
                overflow: isBackingUp ? 'hidden' : undefined,
                textOverflow: isBackingUp ? 'ellipsis' : undefined,
                whiteSpace: isBackingUp ? 'nowrap' : undefined,
                textAlign: isBackingUp ? (isRtl ? 'right' : 'left') : 'start',
              }}
            >
              {isBackingUp
                ? currentFile || mt(isRtl, 'جاري الرفع...', 'Uploading...')
                : mt(
                    isRtl,
                    `اختر الصور والفيديوهات والصوتيات من جهازك لرفعها فوراً إلى مجلد ${AURASYNC_MOBILE_FOLDER}.`,
                    `Select photos, videos & voice memos to back up directly to ${AURASYNC_MOBILE_FOLDER}.`
                  )}
            </div>
          </div>
        </div>

        {/* Honest Foreground & Live Precondition Telemetry Pills */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 14 }}>
          <MobileStatusPill tone="accent">
            {mt(isRtl, 'تشغيل مباشر (Foreground)', 'Foreground Picker')}
          </MobileStatusPill>

          <MobileStatusPill tone={online ? 'success' : 'warning'} dot>
            {!online
              ? mt(isRtl, 'أوفلاين', 'Offline')
              : precheck?.wifiStatus === 'wifi'
              ? 'Wi-Fi'
              : precheck?.wifiStatus === 'cellular'
              ? mt(isRtl, 'بيانات الجوال', 'Cellular')
              : mt(isRtl, 'متصل', 'Online')}
          </MobileStatusPill>

          {precheck?.batteryChecked && precheck.batteryLevel != null && (
            <MobileStatusPill tone={precheck.charging ? 'success' : 'neutral'}>
              <span dir="ltr" className="m-tabular">
                {precheck.batteryLevel}%
              </span>
              <span>•</span>
              <span>
                {precheck.charging
                  ? mt(isRtl, 'يشحن', 'Charging')
                  : mt(isRtl, 'بطارية', 'Battery')}
              </span>
            </MobileStatusPill>
          )}
        </div>

        {/* Warning if all 3 media toggles are OFF */}
        {!hasEnabledMedia && (
          <div
            role="alert"
            style={{
              padding: '10px 12px',
              borderRadius: 'var(--m-r-control)',
              background: 'var(--m-warning-soft)',
              border: '1px solid var(--m-warning-border)',
              color: 'var(--m-warning)',
              fontSize: 12,
              fontWeight: 600,
              lineHeight: 1.5,
              marginBottom: 12,
            }}
          >
            {mt(
              isRtl,
              'جميع أنواع الوسائط معطّلة حالياً. فعّل الصور أو الفيديو أو الصوتيات أدناه لبدء النسخ.',
              'All media types are turned off. Enable Photos, Videos, or Audio below to select files.'
            )}
          </div>
        )}

        {/* Blocked Preconditions Alert */}
        {isPrecheckBlocked && (
          <div
            role="alert"
            style={{
              padding: '12px',
              borderRadius: 'var(--m-r-control)',
              background: 'var(--m-warning-soft)',
              border: '1px solid var(--m-warning-border)',
              marginBottom: 12,
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--m-warning)' }}>
              {mt(isRtl, 'توقّف النسخ حسب شروط الشبكة والطاقة', 'Paused by Network / Power Guard')}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {precheck.reasons.map((r) => (
                <div key={r} style={{ fontSize: 12, color: 'var(--m-text-secondary)', lineHeight: 1.45 }}>
                  • {describePreconditionReason(r, precheck, isRtl)}
                </div>
              ))}
            </div>
            <div>
              <MobileButton
                variant="secondary"
                onClick={refreshPreconditions}
                style={{ minHeight: 44, paddingInline: 14, fontSize: 12 }}
              >
                {mt(isRtl, 'إعادة فحص الشروط', 'Re-check Conditions')}
              </MobileButton>
            </div>
          </div>
        )}

        {/* Unverified Browser Sensor Confirmation Banner (synchronous user click opens picker safely) */}
        {pendingGuardConfirm && (
          <div
            role="status"
            style={{
              padding: '12px',
              borderRadius: 'var(--m-r-control)',
              background: 'var(--m-warning-soft)',
              border: '1px solid var(--m-warning-border)',
              marginBottom: 12,
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--m-warning)' }}>
              {mt(isRtl, 'تأكيد شروط النسخ الاحتياطي', 'Confirm Guard Conditions')}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {pendingGuardConfirm.warnings.map((w) => {
                const msg = describePreconditionWarning(w, isRtl);
                if (!msg) return null;
                return (
                  <div key={w} style={{ fontSize: 12, color: 'var(--m-text-secondary)', lineHeight: 1.45 }}>
                    • {msg}
                  </div>
                );
              })}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <MobileButton
                variant="primary"
                onClick={() => {
                  triggerHaptic(20);
                  setPendingGuardConfirm(null);
                  mediaPickerRef.current?.click();
                }}
                style={{ minHeight: 44, fontSize: 12.5 }}
              >
                {mt(isRtl, 'تأكيد واختيار الوسائط', 'Confirm & Choose Media')}
              </MobileButton>
              <MobileButton
                variant="secondary"
                onClick={() => setPendingGuardConfirm(null)}
                style={{ minHeight: 44, fontSize: 12.5 }}
              >
                {mt(isRtl, 'إلغاء', 'Cancel')}
              </MobileButton>
            </div>
          </div>
        )}

        {/* Primary Backup CTA */}
        <MobileButton
          variant="primary"
          fullWidth
          disabled={isBackingUp || !hasEnabledMedia}
          loading={isBackingUp}
          onClick={handleStartBackup}
          style={
            isComplete && !isBackingUp
              ? { background: 'var(--m-success)', boxShadow: 'none' }
              : undefined
          }
        >
          {isBackingUp ? (
            <span className="m-tabular">
              {mt(isRtl, `جاري النسخ — ${backupProgress}%`, `Backing up — ${backupProgress}%`)}
            </span>
          ) : isComplete ? (
            <>
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <polyline points="20 6 9 17 4 12" />
              </svg>
              <span>{mt(isRtl, 'اكتمل النسخ — اختيار المزيد', 'Backup Complete — Pick More')}</span>
            </>
          ) : (
            <>
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="17 8 12 3 7 8" />
                <line x1="12" y1="3" x2="12" y2="15" />
              </svg>
              <span>{mt(isRtl, 'اختيار الوسائط وبدء النسخ', 'Choose Media & Back Up Now')}</span>
            </>
          )}
        </MobileButton>

        {/* Streaming Progress */}
        {isBackingUp && (
          <div style={{ marginTop: 12 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                marginBottom: 6,
              }}
            >
              <span
                dir="ltr"
                style={{
                  fontSize: 11.5,
                  fontWeight: 600,
                  color: 'var(--m-text-secondary)',
                  fontFamily: "'JetBrains Mono', ui-monospace, monospace",
                  minWidth: 0,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {currentFile}
              </span>
              <span
                dir="ltr"
                className="m-tabular"
                style={{
                  fontSize: 11.5,
                  fontWeight: 700,
                  color: 'var(--m-accent)',
                  flexShrink: 0,
                }}
              >
                {backupCounts.done}/{backupCounts.total} • {backupProgress}%
              </span>
            </div>
            <MobileProgressBar value={backupProgress} tone="accent" height={7} />
          </div>
        )}

        {/* Completion / Run Summary */}
        {!isBackingUp && lastRunSummary && (
          <div
            style={{
              marginTop: 12,
              padding: '10px 12px',
              borderRadius: 'var(--m-r-control)',
              background:
                lastRunSummary.status === 'success'
                  ? 'var(--m-success-soft)'
                  : 'var(--m-warning-soft)',
              border: `1px solid ${
                lastRunSummary.status === 'success'
                  ? 'var(--m-success-border)'
                  : 'var(--m-warning-border)'
              }`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 10,
            }}
          >
            <div
              style={{
                fontSize: 12,
                fontWeight: 600,
                color:
                  lastRunSummary.status === 'success'
                    ? 'var(--m-success)'
                    : 'var(--m-warning)',
                minWidth: 0,
                flex: '1 1 180px',
                lineHeight: 1.45,
              }}
            >
              {lastRunSummary.message}
            </div>
            {lastRunSummary.uploadedCount > 0 && onNavigateTab && (
              <MobileButton
                variant="secondary"
                onClick={() => onNavigateTab('files')}
                style={{ minHeight: 44, paddingInline: 12, fontSize: 12 }}
              >
                {mt(isRtl, 'عرض في الملفات', 'View in Files')}
              </MobileButton>
            )}
          </div>
        )}
      </MobileCard>

      {/* ── Partial Failure Retry Banner ───────────────────────────────── */}
      {uploadFailures.length > 0 && (
        <MobileCard
          padding="14px 16px"
          style={{
            background: 'var(--m-danger-soft)',
            borderColor: 'var(--m-danger-border)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 6 }}>
            <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--m-danger)' }}>
              {mt(
                isRtl,
                `${uploadFailures.length} ملف تعذّر رفعه`,
                `${uploadFailures.length} failed upload(s)`
              )}
            </div>
            <MobileStatusPill tone="danger">
              {mt(isRtl, 'فشل جزئي', 'Needs Retry')}
            </MobileStatusPill>
          </div>

          {uploadFailures[0]?.error && (
            <div
              dir="ltr"
              style={{
                fontSize: 12,
                color: 'var(--m-text-secondary)',
                marginBottom: 8,
                lineHeight: 1.45,
                textAlign: isRtl ? 'right' : 'left',
                wordBreak: 'break-word',
              }}
            >
              {uploadFailures[0].error}
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 3, marginBottom: 12 }}>
            {uploadFailures.slice(0, 3).map((item) => (
              <div
                key={item.id}
                dir="ltr"
                style={{
                  fontSize: 11.5,
                  color: 'var(--m-text-primary)',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  textAlign: isRtl ? 'right' : 'left',
                }}
              >
                • {item.name}
              </div>
            ))}
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {retryableCount > 0 ? (
              <MobileButton
                variant="primary"
                loading={isBackingUp}
                disabled={!online}
                onClick={handleRetryFailed}
                style={{ minHeight: 44 }}
              >
                {mt(isRtl, `إعادة المحاولة (${retryableCount})`, `Retry Failed (${retryableCount})`)}
              </MobileButton>
            ) : (
              <MobileButton
                variant="primary"
                disabled={isBackingUp || !hasEnabledMedia}
                onClick={handleStartBackup}
                style={{ minHeight: 44 }}
              >
                {mt(isRtl, 'إعادة اختيار الملفات', 'Re-select Files')}
              </MobileButton>
            )}

            <MobileButton
              variant="secondary"
              disabled={isBackingUp}
              onClick={() => {
                triggerHaptic(12);
                mobileEngine.clearUploadFailures();
              }}
              style={{ minHeight: 44 }}
            >
              {mt(isRtl, 'مسح القائمة', 'Dismiss')}
            </MobileButton>
          </div>
        </MobileCard>
      )}

      {/* ── Target Cloud Picker (Google Drive, OneDrive, Dropbox) ──────── */}
      <div>
        <MobileSectionLabel
          isRtl={isRtl}
          icon={
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="var(--m-text-muted)" strokeWidth="2" aria-hidden="true">
              <path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z" />
            </svg>
          }
          label={mt(isRtl, 'السحابة المستهدفة', 'Target Cloud')}
        />

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {PROVIDERS.map((provider) => {
            const acc = accounts.find((a) => a.id === provider.id);
            const isSelected = selectedCloud === provider.id;
            const needsReauth = Boolean(acc && (acc.needsReauth || acc.status === 'needs_reauth'));
            const isConnected = Boolean(acc && !needsReauth);

            return (
              <button
                key={provider.id}
                type="button"
                onClick={() => handleSelectCloud(provider.id)}
                className="m-press m-card"
                aria-pressed={isSelected}
                style={{
                  width: '100%',
                  minHeight: 60,
                  padding: '12px 14px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  background: isSelected ? 'var(--m-accent-soft)' : 'var(--m-bg-surface)',
                  borderColor: isSelected ? 'var(--m-accent)' : 'var(--m-border-subtle)',
                  cursor: 'pointer',
                  textAlign: 'start',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, flex: 1 }}>
                  <div
                    style={{
                      width: 38,
                      height: 38,
                      borderRadius: 'var(--m-r-chip)',
                      background: 'var(--m-bg-surface-2)',
                      border: '1px solid var(--m-border-subtle)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <MobileCloudIcon provider={provider.iconProvider} size={20} />
                  </div>

                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--m-text-primary)', lineHeight: 1.35 }}>
                      {provider.label}
                    </div>
                    <div
                      dir={acc?.email ? 'ltr' : undefined}
                      style={{
                        fontSize: 11.5,
                        fontWeight: 500,
                        color: 'var(--m-text-secondary)',
                        marginTop: 2,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                        textAlign: acc?.email ? (isRtl ? 'right' : 'left') : 'start',
                      }}
                    >
                      {acc?.email
                        ? acc.email
                        : mt(isRtl, 'الحساب غير مربوط بعد', 'Account not connected yet')}
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                  <MobileStatusPill
                    tone={isConnected ? 'success' : needsReauth ? 'warning' : 'neutral'}
                    dot
                  >
                    {isConnected
                      ? mt(isRtl, 'متصل', 'Connected')
                      : needsReauth
                      ? mt(isRtl, 'تحديث الجلسة', 'Re-auth')
                      : mt(isRtl, 'غير مربوط', 'Unlinked')}
                  </MobileStatusPill>

                  {isSelected && (
                    <span
                      aria-hidden="true"
                      style={{
                        width: 22,
                        height: 22,
                        borderRadius: '50%',
                        background: 'var(--m-accent)',
                        color: '#FFFFFF',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        {/* Helpful inline warning if selected cloud is not connected */}
        {(!selectedAccount || selectedAccount.needsReauth || selectedAccount.status === 'needs_reauth') && (
          <MobileCard
            padding="12px 14px"
            style={{
              marginTop: 8,
              background: 'var(--m-warning-soft)',
              borderColor: 'var(--m-warning-border)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 10,
            }}
          >
            <div style={{ minWidth: 0, flex: '1 1 180px', fontSize: 12, fontWeight: 600, color: 'var(--m-warning)', lineHeight: 1.45 }}>
              {selectedAccount
                ? mt(
                    isRtl,
                    `انتهت صلاحية جلسة ${getProviderLabel(selectedCloud)} — أعد تسجيل الدخول للمتابعة.`,
                    `${getProviderLabel(selectedCloud)} session expired — sign in again to continue.`
                  )
                : effectiveUploadAccount
                ? mt(
                    isRtl,
                    `${getProviderLabel(selectedCloud)} غير مربوط؛ سيتم الرفع إلى ${getProviderLabel(effectiveUploadAccount.id)} أو يمكنك ربطه الآن.`,
                    `${getProviderLabel(selectedCloud)} is not linked; uploads will fall back to ${getProviderLabel(effectiveUploadAccount.id)} unless linked.`
                  )
                : mt(
                    isRtl,
                    'لم يتم ربط أي حساب سحابي بعد. اربط حساباً للبدء بالرفع.',
                    'No cloud account connected yet. Link an account to start backing up.'
                  )}
            </div>
            {(onOpenLogin || onNavigateTab) && (
              <MobileButton
                variant="secondary"
                onClick={() => (onOpenLogin ? onOpenLogin() : onNavigateTab('home'))}
                style={{ minHeight: 44, paddingInline: 12, fontSize: 12 }}
              >
                {mt(isRtl, 'ربط حساب', 'Connect Cloud')}
              </MobileButton>
            )}
          </MobileCard>
        )}
      </div>

      {/* ── Media Type Toggles ─────────────────────────────────────────── */}
      <MobileCard padding="14px 16px">
        <MobileSectionLabel
          isRtl={isRtl}
          label={mt(isRtl, 'أنواع الوسائط', 'Media Types')}
          style={{ marginBottom: 4 }}
        />

        <MobileSettingRow
          icon={
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
              <circle cx="12" cy="13" r="4" />
            </svg>
          }
          iconBg="var(--m-accent-soft)"
          iconColor="var(--m-accent)"
          title={mt(isRtl, 'الصور (DCIM)', 'Photos (DCIM)')}
          subtitle={mt(isRtl, 'جودة أصلية بدون ضغط', 'Original resolution, lossless')}
        >
          <MobileToggle
            value={photosOn}
            onChange={() => handleToggle('backupPhotos')}
            label={mt(isRtl, 'نسخ الصور', 'Backup photos')}
          />
        </MobileSettingRow>

        <MobileSettingRow
          icon={
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polygon points="23 7 16 12 23 17 23 7" />
              <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
            </svg>
          }
          iconBg="rgba(139, 92, 246, 0.13)"
          iconColor="#8B5CF6"
          title={mt(isRtl, 'مقاطع الفيديو (MP4 / MOV)', 'Videos (MP4 / MOV)')}
          subtitle={mt(isRtl, 'تسجيلات HD وفيديوهات الذكريات', 'HD clips & camera videos')}
        >
          <MobileToggle
            value={videosOn}
            onChange={() => handleToggle('backupVideos')}
            label={mt(isRtl, 'نسخ الفيديو', 'Backup videos')}
          />
        </MobileSettingRow>

        <MobileSettingRow
          icon={
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M9 18V5l12-2v13" />
              <circle cx="6" cy="18" r="3" />
              <circle cx="18" cy="16" r="3" />
            </svg>
          }
          iconBg="var(--m-success-soft)"
          iconColor="var(--m-success)"
          title={mt(isRtl, 'الصوتيات والمذكرات', 'Voice Notes & Audio')}
          subtitle={mt(isRtl, 'المقاطع الصوتية والتسجيلات', 'Recordings & voice memos')}
          last
        >
          <MobileToggle
            value={audioOn}
            onChange={() => handleToggle('backupAudio')}
            label={mt(isRtl, 'نسخ الصوتيات', 'Backup audio')}
          />
        </MobileSettingRow>
      </MobileCard>

      {/* ── Network & Battery Guard Conditions ─────────────────────────── */}
      <MobileCard padding="14px 16px">
        <MobileSectionLabel
          isRtl={isRtl}
          label={mt(isRtl, 'شروط البيانات والبطارية', 'Data & Battery Guard')}
          style={{ marginBottom: 4 }}
        />

        <MobileSettingRow
          icon={
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M5 12.55a11 11 0 0 1 14.08 0" />
              <path d="M1.42 9a16 16 0 0 1 21.16 0" />
              <path d="M8.53 16.11a6 6 0 0 1 6.95 0" />
              <line x1="12" y1="20" x2="12.01" y2="20" />
            </svg>
          }
          iconBg="var(--m-accent-soft)"
          iconColor="var(--m-accent)"
          title={mt(isRtl, 'Wi-Fi فقط (توفير الباقة)', 'Wi-Fi Only (Save Data)')}
          subtitle={mt(isRtl, 'منع الرفع عند الاتصال ببيانات الجوال', 'Blocks uploads on cellular connection')}
        >
          <MobileToggle
            value={Boolean(settings.wifiOnly)}
            onChange={() => handleToggle('wifiOnly')}
            label={mt(isRtl, 'Wi-Fi فقط', 'Wi-Fi only')}
          />
        </MobileSettingRow>

        <MobileSettingRow
          icon={
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M5 18H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h3.19" />
              <path d="M15 6h2a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-3.19" />
              <line x1="23" y1="13" x2="23" y2="11" />
              <polyline points="11 6 7 12 13 12 9 18" />
            </svg>
          }
          iconBg="var(--m-warning-soft)"
          iconColor="var(--m-warning)"
          title={mt(isRtl, 'أثناء الشحن فقط', 'While Charging Only')}
          subtitle={mt(isRtl, 'يتحقق من حالة الشحن والبطارية قبل الرفع', 'Verifies charging & battery status before upload')}
          last
        >
          <MobileToggle
            value={Boolean(settings.chargingOnly)}
            onChange={() => handleToggle('chargingOnly')}
            label={mt(isRtl, 'أثناء الشحن فقط', 'While charging only')}
          />
        </MobileSettingRow>
      </MobileCard>
    </div>
  );
}
