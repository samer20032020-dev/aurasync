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
import { mobileEngine } from '../../mobile/mobileEngine';

const TARGET_CLOUDS = [
  { id: 'google', icon: 'google', label: 'Google Drive' },
  { id: 'onedrive', icon: 'onedrive', label: 'OneDrive' },
  { id: 'dropbox', icon: 'dropbox', label: 'Dropbox' },
];

function formatQueueSize(files) {
  const totalMB = (files || []).reduce((sum, f) => sum + (Number(f.sizeMB) || 0), 0);
  if (totalMB >= 1024) {
    return `${(totalMB / 1024).toFixed(2)} GB`;
  }
  return `${totalMB.toFixed(1)} MB`;
}

function formatItemSize(item) {
  if (item?.sizeBytes != null && item.sizeBytes < 102400) {
    const kb = Math.max(0.1, item.sizeBytes / 1024);
    return `${kb.toFixed(1)} KB`;
  }
  return `${Number(item?.sizeMB || 0).toFixed(1)} MB`;
}

export default function MobileShareReceiver({
  theme = 'dark',
  isDark: isDarkProp,
  liteMode: liteModeProp,
  language: langProp,
  isRtl: isRtlProp,
  isOnline: isOnlineProp,
  onShowToast,
  showToast,
  onNavigateTab,
}) {
  const { language: ctxLanguage } = useTranslation();
  const effectiveLang = langProp || ctxLanguage || mobileEngine.settings?.language || 'ar';
  const isRtl = typeof isRtlProp === 'boolean' ? isRtlProp : effectiveLang === 'ar';
  const isDark = typeof isDarkProp === 'boolean' ? isDarkProp : theme !== 'light';
  const liteMode = typeof liteModeProp === 'boolean' ? liteModeProp : Boolean(mobileEngine.settings?.liteMode);
  const notifyToast = onShowToast || showToast;

  const filePickerRef = useRef(null);

  const [stagedFiles, setStagedFiles] = useState(() => mobileEngine.receiveShareIntent());
  const [accounts, setAccounts] = useState(() => mobileEngine.accounts || []);
  const [uploadFailures, setUploadFailures] = useState(() => mobileEngine.uploadFailures || []);
  const [selectedCloud, setSelectedCloud] = useState(
    () => mobileEngine.settings?.selectedCloud || mobileEngine.accounts?.[0]?.id || 'google'
  );
  const [isOnline, setIsOnline] = useState(() => (
    typeof isOnlineProp === 'boolean' ? isOnlineProp : mobileEngine.isOnline !== false
  ));

  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadedCount, setUploadedCount] = useState(0);
  const [uploadSpeed, setUploadSpeed] = useState(0);
  const [isComplete, setIsComplete] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [isRetryingFailures, setIsRetryingFailures] = useState(false);
  const [showAllQueue, setShowAllQueue] = useState(false);

  // Quick Note / Text Share Bottom Sheet
  const [showNoteSheet, setShowNoteSheet] = useState(false);
  const [noteTitle, setNoteTitle] = useState('');
  const [noteText, setNoteText] = useState('');

  useEffect(() => {
    if (typeof isOnlineProp === 'boolean') {
      setIsOnline(isOnlineProp);
    }
  }, [isOnlineProp]);

  useEffect(() => {
    const unsub = mobileEngine.subscribe((event, data) => {
      if (event === 'share_staged') {
        setStagedFiles(Array.isArray(data) ? [...data] : []);
      } else if (event === 'settings_updated' && data?.selectedCloud) {
        setSelectedCloud(data.selectedCloud);
      } else if (event === 'accounts_updated') {
        setAccounts(Array.isArray(data) ? [...data] : []);
      } else if (event === 'files_updated') {
        setUploadFailures(Array.isArray(mobileEngine.uploadFailures) ? [...mobileEngine.uploadFailures] : []);
      } else if (event === 'network_changed' && typeof data?.isOnline === 'boolean') {
        setIsOnline(data.isOnline);
      }
    });
    return unsub;
  }, []);

  const hasUploadablePayload = useCallback((item) => {
    if (!item) return false;
    const picked = mobileEngine.getPickedFile(item.id);
    if (picked instanceof File || picked instanceof Blob) return true;
    if (item.uri) return true;
    if (typeof item.text === 'string' && item.text.length > 0) return true;
    return false;
  }, []);

  const handleSelectCloud = (cloudId) => {
    triggerHaptic(12);
    setSelectedCloud(cloudId);
    setUploadError('');
    mobileEngine.saveSettings({ selectedCloud: cloudId });
  };

  const handlePickPhoneFiles = (e) => {
    const files = e.target?.files;
    if (!files || files.length === 0) return;
    triggerHaptic(22);
    const newItems = mobileEngine.stagePickedFiles(files);
    if (e.target) e.target.value = '';
    setStagedFiles([...(mobileEngine.stagedShareFiles || [])]);
    setIsComplete(false);
    setUploadError('');
    if (notifyToast) {
      notifyToast(
        mt(
          isRtl,
          `✓ تمت إضافة ${newItems.length.toLocaleString()} ملف إلى الطابور`,
          `✓ Added ${newItems.length.toLocaleString()} file(s) to queue`
        ),
        'success'
      );
    }
  };

  const handleAddQuickNote = () => {
    const cleanText = noteText.trim();
    if (!cleanText) return;
    triggerHaptic(20);

    const rawTitle = noteTitle.trim();
    const safeBase = rawTitle
      ? rawTitle.replace(/[<>:"/\\|?*]+/g, '_')
      : `quick_note_${new Date().toISOString().slice(0, 10)}`;
    const fileName = /\.[a-z0-9]{1,6}$/i.test(safeBase) ? safeBase : `${safeBase}.txt`;
    const byteLen = typeof Blob === 'function' ? new Blob([cleanText]).size : cleanText.length;

    const noteItem = {
      id: `note_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: fileName,
      type: 'doc',
      text: cleanText,
      sizeMB: Math.max(0.1, Number((byteLen / 1048576).toFixed(2))),
      sizeBytes: byteLen,
      status: 'ready',
      hasLocalPayload: true,
    };

    const next = [noteItem, ...(mobileEngine.stagedShareFiles || [])];
    mobileEngine.saveStagedShareFiles(next);
    setStagedFiles([...next]);
    setNoteTitle('');
    setNoteText('');
    setShowNoteSheet(false);
    setIsComplete(false);
    setUploadError('');

    if (notifyToast) {
      notifyToast(mt(isRtl, `✓ تمت إضافة الملاحظة (${fileName})`, `✓ Added quick note (${fileName})`), 'success');
    }
  };

  const handleRemoveItem = (id) => {
    if (isUploading) return;
    triggerHaptic(12);
    const next = mobileEngine.removeStagedShare(id);
    setStagedFiles([...next]);
  };

  const handleClear = () => {
    if (isUploading) return;
    triggerHaptic(18);
    mobileEngine.clearStagedShare();
    setStagedFiles([]);
    setIsComplete(false);
    setUploadProgress(0);
    setUploadError('');
    setShowAllQueue(false);
    if (notifyToast) {
      notifyToast(mt(isRtl, 'تم تفريغ قائمة الرفع', 'Upload queue cleared'), 'info');
    }
  };

  const pruneSucceededFromQueue = useCallback((failedRecords) => {
    const current = mobileEngine.stagedShareFiles || [];
    if (current.length === 0) return;

    const failNameCounts = new Map();
    for (const rec of failedRecords || []) {
      if (rec?.name) {
        failNameCounts.set(rec.name, (failNameCounts.get(rec.name) || 0) + 1);
      }
    }

    const kept = [];
    for (const item of current) {
      const count = failNameCounts.get(item.name) || 0;
      if (count > 0) {
        failNameCounts.set(item.name, count - 1);
        kept.push(item);
      } else if (!hasUploadablePayload(item)) {
        kept.push(item);
      } else {
        mobileEngine.removeStagedShare(item.id);
      }
    }
    setStagedFiles([...(mobileEngine.stagedShareFiles || kept)]);
  }, [hasUploadablePayload]);

  const handleStartUpload = async () => {
    if (stagedFiles.length === 0 || isUploading) return;

    if (!accounts || accounts.length === 0) {
      const msg = mt(
        isRtl,
        '⚠️ اربط حساباً سحابياً أولاً من الرئيسية قبل الرفع',
        '⚠️ Connect a cloud account in Home first before uploading'
      );
      setUploadError(msg);
      if (notifyToast) notifyToast(msg, 'warn');
      if (onNavigateTab) onNavigateTab('home');
      return;
    }

    const targetAccount = accounts.find((a) => a.id === selectedCloud);
    if (!targetAccount) {
      const targetMeta = TARGET_CLOUDS.find((c) => c.id === selectedCloud);
      const label = targetMeta ? targetMeta.label : selectedCloud;
      const msg = mt(
        isRtl,
        `⚠️ حساب ${label} غير مربوط حالياً. اختر سحابة مربوطة أو اربط ${label} من الرئيسية.`,
        `⚠️ ${label} is not connected yet. Choose a linked cloud or connect ${label} in Home.`
      );
      setUploadError(msg);
      if (notifyToast) notifyToast(msg, 'warn');
      return;
    }

    const payload = stagedFiles
      .map((item) => mobileEngine.getPickedFile(item.id) || item)
      .filter((item) => (
        (item instanceof File) ||
        (item instanceof Blob) ||
        Boolean(item?.uri) ||
        (typeof item?.text === 'string' && item.text.length > 0)
      ));

    if (payload.length === 0) {
      const msg = mt(
        isRtl,
        'تتطلب العناصر المعلقة إعادة اختيار من الهاتف لأن الجلسة السابقة انتهت.',
        'Queued files need to be re-picked from your phone after app restart.'
      );
      setUploadError(msg);
      if (notifyToast) notifyToast(msg, 'warn');
      return;
    }

    triggerHaptic(28);
    setIsUploading(true);
    setUploadProgress(2);
    setUploadedCount(0);
    setUploadSpeed(0);
    setIsComplete(false);
    setUploadError('');

    const startedAt = Date.now();
    const prevFailureIds = new Set((mobileEngine.uploadFailures || []).map((f) => f.id));
    let lastDoneCount = 0;

    try {
      mobileEngine.saveSettings({ selectedCloud });
      await mobileEngine.uploadFilesReal(payload, (p) => {
        const done = Number(p?.done || 0);
        lastDoneCount = done;
        setUploadedCount(done);
        setUploadProgress(Math.max(2, Number(p?.percent || 0)));
        const elapsedSec = Math.max(0.5, (Date.now() - startedAt) / 1000);
        const doneMB = stagedFiles.slice(0, done).reduce((s, f) => s + (Number(f.sizeMB) || 0), 0);
        setUploadSpeed(Number((doneMB / elapsedSec).toFixed(1)));
      });

      setUploadProgress(100);
      setUploadedCount(payload.length);
      setIsComplete(true);
      setUploadError('');
      mobileEngine.clearStagedShare();
      setStagedFiles([]);
      triggerHaptic(55);
      if (notifyToast) {
        notifyToast(
          mt(
            isRtl,
            `✓ اكتمل رفع ${payload.length.toLocaleString()} عنصر بنجاح`,
            `✓ Uploaded ${payload.length.toLocaleString()} item(s) successfully`
          ),
          'success'
        );
      }
    } catch (err) {
      const failures = [...(mobileEngine.uploadFailures || [])];
      const batchFailures = failures.filter((f) => !prevFailureIds.has(f.id));
      setUploadFailures(failures);
      const errMsg = err?.message || mt(isRtl, 'تعذر إكمال الرفع', 'Upload failed');
      setUploadError(errMsg);

      // On partial failure where some files uploaded, keep only failed/un-uploaded items queued
      if (lastDoneCount > 0 && batchFailures.length > 0) {
        pruneSucceededFromQueue(batchFailures);
      }

      if (notifyToast) notifyToast(errMsg, 'warn');
    } finally {
      setIsUploading(false);
    }
  };

  const handleRetryFailed = async () => {
    if (isRetryingFailures || isUploading) return;
    if (uploadFailures.length === 0) {
      await handleStartUpload();
      return;
    }

    const retriedCounts = new Map();
    for (const rec of uploadFailures) {
      if (rec?.name) {
        retriedCounts.set(rec.name, (retriedCounts.get(rec.name) || 0) + 1);
      }
    }

    triggerHaptic(25);
    setIsRetryingFailures(true);
    setUploadError('');

    try {
      const res = await mobileEngine.retryFailedUploads((p) => {
        if (p?.percent != null) setUploadProgress(p.percent);
        if (p?.done != null) setUploadedCount(p.done);
      });
      const remaining = [...(mobileEngine.uploadFailures || [])];
      setUploadFailures(remaining);

      const stillFailedCounts = new Map();
      for (const rec of remaining) {
        if (rec?.name) {
          stillFailedCounts.set(rec.name, (stillFailedCounts.get(rec.name) || 0) + 1);
        }
      }

      // Remove only retried items that are no longer in remaining failures (preserve newly added queue items)
      const currentStaged = [...(mobileEngine.stagedShareFiles || [])];
      for (const item of currentStaged) {
        const retriedQty = retriedCounts.get(item.name) || 0;
        if (retriedQty <= 0) continue;
        retriedCounts.set(item.name, retriedQty - 1);
        const stillFailedQty = stillFailedCounts.get(item.name) || 0;
        if (stillFailedQty > 0) {
          stillFailedCounts.set(item.name, stillFailedQty - 1);
        } else {
          mobileEngine.removeStagedShare(item.id);
        }
      }

      const nextQueue = [...(mobileEngine.stagedShareFiles || [])];
      setStagedFiles(nextQueue);

      if (res.failed === 0) {
        if (nextQueue.length === 0) setIsComplete(true);
        setUploadError('');
        if (notifyToast) {
          notifyToast(
            mt(
              isRtl,
              `✓ تمت إعادة رفع ${res.succeeded.toLocaleString()} عنصر بنجاح`,
              `✓ Retried ${res.succeeded.toLocaleString()} item(s) successfully`
            ),
            'success'
          );
        }
      } else {
        const msg = res.error || mt(isRtl, `لا يزال ${res.failed} عنصر بحاجة للمحاولة`, `${res.failed} item(s) still failed`);
        setUploadError(msg);
        if (notifyToast) notifyToast(msg, 'warn');
      }
    } catch (err) {
      const msg = err?.message || mt(isRtl, 'تعذرت إعادة الرفع — أعد اختيار الملفات', 'Retry failed — please re-pick files');
      setUploadError(msg);
      if (notifyToast) notifyToast(msg, 'warn');
    } finally {
      setIsRetryingFailures(false);
    }
  };

  const connectedIds = useMemo(() => new Set((accounts || []).map((a) => a.id)), [accounts]);
  const totalSizeLabel = useMemo(() => formatQueueSize(stagedFiles), [stagedFiles]);
  const typeStats = useMemo(() => {
    return stagedFiles.reduce((acc, f) => {
      acc[f.type] = (acc[f.type] || 0) + 1;
      return acc;
    }, {});
  }, [stagedFiles]);

  const visibleQueue = showAllQueue ? stagedFiles : stagedFiles.slice(0, 12);

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      className={isDark ? 'mobile-theme-dark' : 'mobile-theme-light'}
      data-perf-lite={liteMode ? 'true' : 'false'}
      style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
    >
      {/* Hidden File Picker */}
      <input
        ref={filePickerRef}
        type="file"
        multiple
        style={{ display: 'none' }}
        onChange={handlePickPhoneFiles}
      />

      {/* ─── HEADER & STATS HERO CARD ─── */}
      <MobileCard hero padding="18px">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, flex: 1 }}>
            <div
              style={{
                width: 44,
                height: 44,
                borderRadius: 14,
                background: 'var(--m-accent-soft)',
                border: '1px solid var(--m-accent-border)',
                color: 'var(--m-accent)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="18" cy="5" r="3" />
                <circle cx="6" cy="12" r="3" />
                <circle cx="18" cy="19" r="3" />
                <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
                <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
              </svg>
            </div>
            <div style={{ minWidth: 0, flex: 1, textAlign: 'start' }}>
              <div style={{ fontSize: 16, fontWeight: 800, color: 'var(--m-text-primary)', lineHeight: 1.3 }}>
                {mt(isRtl, 'مشاركة ورفع الملفات', 'Share & Queue Upload')}
              </div>
              <div style={{ fontSize: 12, color: 'var(--m-text-secondary)', marginTop: 2, lineHeight: 1.45 }}>
                {mt(isRtl, 'اختر ملفات من الهاتف أو أضف ملاحظة سريعة للرفع', 'Pick device files or stage a quick note to upload')}
              </div>
            </div>
          </div>

          <div style={{ flexShrink: 0 }}>
            <MobileStatusPill tone={stagedFiles.length > 0 ? 'accent' : 'neutral'}>
              <span className="m-tabular">{stagedFiles.length.toLocaleString()}</span>
              <span>{mt(isRtl, 'عنصر', 'queued')}</span>
            </MobileStatusPill>
          </div>
        </div>

        {/* Queue Telemetry Strip */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 6, marginBottom: 14 }}>
          {[
            { val: stagedFiles.length.toLocaleString(), sub: mt(isRtl, 'الطابور', 'Ready'), tone: 'var(--m-accent)', ltr: true },
            { val: totalSizeLabel, sub: mt(isRtl, 'الحجم', 'Size'), tone: 'var(--m-text-primary)', ltr: true },
            { val: (typeStats.image || 0).toLocaleString(), sub: mt(isRtl, 'صور', 'Photos'), tone: 'var(--m-success)', ltr: true },
            { val: ((typeStats.video || 0) + (typeStats.doc || 0)).toLocaleString(), sub: mt(isRtl, 'أخرى', 'Other'), tone: 'var(--m-warning)', ltr: true },
          ].map((stat, idx) => (
            <div
              key={idx}
              style={{
                padding: '8px 6px',
                borderRadius: 12,
                background: 'var(--m-bg-surface-2)',
                border: '1px solid var(--m-border-subtle)',
                textAlign: 'center',
                minWidth: 0,
              }}
            >
              <div
                dir={stat.ltr ? 'ltr' : undefined}
                className="m-tabular"
                style={{
                  fontSize: 13.5,
                  fontWeight: 800,
                  color: stat.tone,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {stat.val}
              </div>
              <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--m-text-muted)', marginTop: 2 }}>
                {stat.sub}
              </div>
            </div>
          ))}
        </div>

        {/* Quick Actions: Pick Files + Quick Note */}
        <div style={{ display: 'grid', gridTemplateColumns: '1.25fr 1fr', gap: 10 }}>
          <MobileButton
            variant="primary"
            disabled={isUploading}
            onClick={() => {
              triggerHaptic(18);
              filePickerRef.current?.click();
            }}
          >
            <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2.1" aria-hidden="true">
              <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
            </svg>
            <span>{mt(isRtl, 'اختيار ملفات', 'Pick Files')}</span>
          </MobileButton>

          <MobileButton
            variant="secondary"
            disabled={isUploading}
            onClick={() => {
              triggerHaptic(15);
              setShowNoteSheet(true);
            }}
          >
            <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2.1" aria-hidden="true">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
              <polyline points="14 2 14 8 20 8" />
              <line x1="16" y1="13" x2="8" y2="13" />
              <line x1="16" y1="17" x2="8" y2="17" />
            </svg>
            <span>{mt(isRtl, 'ملاحظة سريعة', 'Quick Note')}</span>
          </MobileButton>
        </div>
      </MobileCard>

      {/* ─── UPLOAD TARGET SELECTOR (Google Drive, OneDrive, Dropbox) ─── */}
      <div>
        <MobileSectionLabel
          isRtl={isRtl}
          label={mt(isRtl, 'وجهة الرفع السحابية', 'Upload Destination')}
        />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {TARGET_CLOUDS.map(({ id, icon, label }) => {
            const isSelected = selectedCloud === id;
            const isConnected = connectedIds.has(id);
            return (
              <button
                key={id}
                type="button"
                disabled={isUploading}
                onClick={() => handleSelectCloud(id)}
                className="m-press m-touch-target"
                style={{
                  width: '100%',
                  minHeight: 52,
                  padding: '10px 14px',
                  borderRadius: 'var(--m-r-control)',
                  background: isSelected ? 'var(--m-accent-soft)' : 'var(--m-bg-surface)',
                  border: isSelected
                    ? '1.5px solid var(--m-accent)'
                    : '1px solid var(--m-border-subtle)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  cursor: isUploading ? 'not-allowed' : 'pointer',
                  textAlign: 'start',
                  boxSizing: 'border-box',
                }}
              >
                <div
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: 10,
                    background: 'var(--m-bg-surface-2)',
                    border: '1px solid var(--m-border-subtle)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  <MobileCloudIcon provider={icon} size={20} />
                </div>

                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--m-text-primary)' }}>
                    {label}
                  </div>
                </div>

                <MobileStatusPill tone={isConnected ? 'success' : 'neutral'}>
                  {isConnected ? mt(isRtl, 'متصل', 'Linked') : mt(isRtl, 'غير مربوط', 'Unlinked')}
                </MobileStatusPill>

                {isSelected && (
                  <span
                    aria-hidden="true"
                    style={{
                      marginInlineStart: 'auto',
                      width: 22,
                      height: 22,
                      borderRadius: '50%',
                      background: 'var(--m-accent)',
                      color: '#ffffff',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="3">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* ─── PRIMARY UPLOAD BUTTON ─── */}
      {stagedFiles.length > 0 && (
        <MobileButton
          variant="primary"
          fullWidth
          loading={isUploading}
          disabled={!isOnline && !isUploading}
          onClick={handleStartUpload}
          style={{
            minHeight: 50,
            background: isComplete ? 'var(--m-success)' : undefined,
          }}
        >
          {isUploading ? (
            <span className="m-tabular">
              {mt(
                isRtl,
                `جاري الرفع... ${uploadedCount.toLocaleString()} / ${stagedFiles.length.toLocaleString()}`,
                `Uploading ${uploadedCount.toLocaleString()} / ${stagedFiles.length.toLocaleString()}`
              )}
            </span>
          ) : !isOnline ? (
            <span>{mt(isRtl, 'بانتظار الاتصال بالإنترنت للرفع', 'Offline — Waiting for Network')}</span>
          ) : (
            <span className="m-tabular">
              {mt(
                isRtl,
                `رفع ${stagedFiles.length.toLocaleString()} عنصر إلى السحابة`,
                `Upload ${stagedFiles.length.toLocaleString()} Item(s) to Cloud`
              )}
            </span>
          )}
        </MobileButton>
      )}

      {/* ─── ACTIVE UPLOAD PROGRESS CARD ─── */}
      {isUploading && (
        <MobileCard padding="14px 16px">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 10 }}>
            <div style={{ textAlign: 'start' }}>
              <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--m-text-primary)' }}>
                {mt(isRtl, 'جاري الرفع إلى السحابة...', 'Streaming to cloud…')}
              </div>
              <div dir="ltr" className="m-tabular" style={{ fontSize: 11.5, color: 'var(--m-text-muted)', marginTop: 2 }}>
                {mt(isRtl, `السرعة: ${uploadSpeed} MB/s`, `Speed: ${uploadSpeed} MB/s`)}
              </div>
            </div>
            <div dir="ltr" className="m-tabular" style={{ fontSize: 22, fontWeight: 800, color: 'var(--m-accent)' }}>
              {uploadProgress}%
            </div>
          </div>

          <MobileProgressBar value={uploadProgress} tone="accent" height={7} />

          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 8 }}>
            <span className="m-tabular" style={{ fontSize: 11.5, color: 'var(--m-text-muted)' }}>
              {mt(isRtl, `${uploadedCount.toLocaleString()} تم رفعه`, `${uploadedCount.toLocaleString()} uploaded`)}
            </span>
            <span className="m-tabular" style={{ fontSize: 11.5, color: 'var(--m-text-muted)' }}>
              {mt(
                isRtl,
                `${Math.max(0, stagedFiles.length - uploadedCount).toLocaleString()} متبقي`,
                `${Math.max(0, stagedFiles.length - uploadedCount).toLocaleString()} remaining`
              )}
            </span>
          </div>
        </MobileCard>
      )}

      {/* ─── COMPLETION BANNER WITH VIEW IN FILES ─── */}
      {isComplete && !isUploading && (
        <MobileCard
          padding="14px 16px"
          style={{
            background: 'var(--m-success-soft)',
            borderColor: 'var(--m-success-border)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--m-success)', textAlign: 'start' }}>
              {mt(isRtl, '✓ اكتمل رفع العناصر إلى السحابة بنجاح', '✓ All items uploaded to cloud')}
            </span>
            {onNavigateTab && (
              <MobileButton variant="secondary" onClick={() => onNavigateTab('files')}>
                {mt(isRtl, 'عرض في الملفات', 'View in Files')}
              </MobileButton>
            )}
          </div>
        </MobileCard>
      )}

      {/* ─── INLINE RETRY CARD (Partial or Total Upload Failures) ─── */}
      {(uploadError || uploadFailures.length > 0) && !isUploading && (
        <MobileCard
          padding="14px 16px"
          style={{
            background: 'var(--m-danger-soft)',
            borderColor: 'var(--m-danger-border)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10, marginBottom: 10 }}>
            <div style={{ minWidth: 0, flex: 1, textAlign: 'start' }}>
              <div style={{ fontSize: 13.5, fontWeight: 800, color: 'var(--m-danger)' }}>
                {uploadFailures.length > 0
                  ? mt(
                      isRtl,
                      `فشل رفع ${uploadFailures.length.toLocaleString()} عنصر`,
                      `${uploadFailures.length.toLocaleString()} item(s) failed to upload`
                    )
                  : mt(isRtl, 'تعذر إكمال الرفع', 'Upload Error')}
              </div>
              <div style={{ fontSize: 12, color: 'var(--m-text-secondary)', marginTop: 3, lineHeight: 1.5 }}>
                {uploadError || uploadFailures[0]?.error}
              </div>
            </div>
            {uploadFailures.length > 0 && (
              <MobileStatusPill tone="danger">
                <span className="m-tabular">{uploadFailures.length}</span>
              </MobileStatusPill>
            )}
          </div>

          <div style={{ display: 'flex', gap: 8 }}>
            <MobileButton
              variant="primary"
              loading={isRetryingFailures}
              onClick={handleRetryFailed}
              style={{ flex: 1 }}
            >
              {uploadFailures.length > 0
                ? mt(isRtl, `إعادة محاولة (${uploadFailures.length})`, `Retry Failed (${uploadFailures.length})`)
                : mt(isRtl, 'إعادة المحاولة', 'Retry Upload')}
            </MobileButton>
            <MobileButton
              variant="secondary"
              disabled={isRetryingFailures}
              onClick={() => {
                triggerHaptic(12);
                setUploadError('');
                mobileEngine.clearUploadFailures();
                setUploadFailures([]);
              }}
            >
              {mt(isRtl, 'تجاهل', 'Dismiss')}
            </MobileButton>
          </div>
        </MobileCard>
      )}

      {/* ─── QUEUE LIST OR EMPTY STATE ─── */}
      {stagedFiles.length === 0 ? (
        <MobileEmptyState
          icon={
            <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="17 8 12 3 7 8" />
              <line x1="12" y1="3" x2="12" y2="15" />
            </svg>
          }
          title={mt(isRtl, 'لا توجد ملفات في طابور المشاركة', 'Share Queue is Empty')}
          description={mt(
            isRtl,
            'اختر صوراً أو مستندات من هاتفك أو أضف ملاحظة نصية لرفعها فوراً إلى سحابتك.',
            'Select files from your phone or stage a quick text note to upload straight to your cloud.'
          )}
          actionLabel={mt(isRtl, 'اختيار ملفات من الهاتف', 'Pick Phone Files')}
          onAction={() => {
            triggerHaptic(18);
            filePickerRef.current?.click();
          }}
          secondaryLabel={mt(isRtl, 'إضافة ملاحظة سريعة', 'Quick Note')}
          onSecondaryAction={() => {
            triggerHaptic(15);
            setShowNoteSheet(true);
          }}
        />
      ) : (
        <div>
          <MobileSectionLabel
            isRtl={isRtl}
            label={mt(
              isRtl,
              `الملفات في الطابور (${stagedFiles.length.toLocaleString()})`,
              `Upload Queue (${stagedFiles.length.toLocaleString()})`
            )}
            action={
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                {stagedFiles.length > 12 && (
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic(10);
                      setShowAllQueue((prev) => !prev);
                    }}
                    className="m-press m-touch-target"
                    style={{
                      minHeight: 44,
                      padding: '0 10px',
                      borderRadius: 12,
                      background: 'var(--m-bg-surface)',
                      border: '1px solid var(--m-border-subtle)',
                      color: 'var(--m-accent)',
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    {showAllQueue
                      ? mt(isRtl, 'طي القائمة', 'Collapse')
                      : mt(isRtl, `عرض الكل (${stagedFiles.length})`, `Show All (${stagedFiles.length})`)}
                  </button>
                )}

                <button
                  type="button"
                  disabled={isUploading}
                  onClick={handleClear}
                  className="m-press m-touch-target"
                  style={{
                    minHeight: 44,
                    padding: '0 12px',
                    borderRadius: 12,
                    background: 'var(--m-danger-soft)',
                    border: '1px solid var(--m-danger-border)',
                    color: 'var(--m-danger)',
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: isUploading ? 'not-allowed' : 'pointer',
                    opacity: isUploading ? 0.5 : 1,
                  }}
                >
                  {mt(isRtl, 'مسح الكل', 'Clear All')}
                </button>
              </div>
            }
          />

          <div
            className="no-scrollbar"
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              maxHeight: showAllQueue ? 440 : 320,
              overflowY: 'auto',
              overscrollBehavior: 'contain',
            }}
          >
            {visibleQueue.map((f) => {
              const isNote = typeof f.text === 'string' && f.text.length > 0;
              const isReady = hasUploadablePayload(f);
              const iconTone = f.type === 'video'
                ? 'var(--m-accent)'
                : f.type === 'audio'
                ? 'var(--m-success)'
                : isNote
                ? 'var(--m-warning)'
                : 'var(--m-accent)';
              const iconBg = f.type === 'audio'
                ? 'var(--m-success-soft)'
                : isNote
                ? 'var(--m-warning-soft)'
                : 'var(--m-accent-soft)';

              return (
                <MobileCard key={f.id} padding="10px 12px">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <div
                      style={{
                        width: 38,
                        height: 38,
                        borderRadius: 11,
                        background: iconBg,
                        border: '1px solid var(--m-border-subtle)',
                        color: iconTone,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      {f.type === 'video' ? (
                        <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                          <polygon points="23 7 16 12 23 17 23 7" />
                          <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
                        </svg>
                      ) : f.type === 'audio' ? (
                        <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                          <path d="M9 18V5l12-2v13" />
                          <circle cx="6" cy="18" r="3" />
                          <circle cx="18" cy="16" r="3" />
                        </svg>
                      ) : isNote ? (
                        <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                          <polyline points="14 2 14 8 20 8" />
                          <line x1="16" y1="13" x2="8" y2="13" />
                          <line x1="16" y1="17" x2="8" y2="17" />
                        </svg>
                      ) : (
                        <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                          <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
                          <circle cx="8.5" cy="8.5" r="1.5" />
                          <polyline points="21 15 16 10 5 21" />
                        </svg>
                      )}
                    </div>

                    <div style={{ flex: 1, minWidth: 0, textAlign: 'start' }}>
                      <div
                        dir="ltr"
                        style={{
                          fontSize: 12.5,
                          fontWeight: 700,
                          color: 'var(--m-text-primary)',
                          fontFamily: "'JetBrains Mono', ui-monospace, monospace",
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                          textAlign: 'start',
                        }}
                      >
                        {f.name}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginTop: 2 }}>
                        <span dir="ltr" className="m-tabular" style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--m-text-muted)' }}>
                          {formatItemSize(f)}
                        </span>
                        {isNote && (
                          <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--m-warning)' }}>
                            {mt(isRtl, 'ملاحظة نصية', 'Text Note')}
                          </span>
                        )}
                        {!isReady && (
                          <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--m-danger)' }}>
                            {mt(isRtl, 'يلزم إعادة الاختيار', 'Re-pick needed')}
                          </span>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={isUploading}
                      onClick={() => handleRemoveItem(f.id)}
                      aria-label={mt(isRtl, `إزالة ${f.name}`, `Remove ${f.name}`)}
                      title={mt(isRtl, 'إزالة من الطابور', 'Remove')}
                      className="m-press m-touch-target"
                      style={{
                        width: 44,
                        height: 44,
                        borderRadius: 12,
                        background: 'var(--m-bg-surface-2)',
                        border: '1px solid var(--m-border-subtle)',
                        color: 'var(--m-text-secondary)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: isUploading ? 'not-allowed' : 'pointer',
                        opacity: isUploading ? 0.45 : 1,
                        flexShrink: 0,
                      }}
                    >
                      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" aria-hidden="true">
                        <line x1="18" y1="6" x2="6" y2="18" />
                        <line x1="6" y1="6" x2="18" y2="18" />
                      </svg>
                    </button>
                  </div>
                </MobileCard>
              );
            })}
          </div>
        </div>
      )}

      {/* ─── QUICK NOTE / TEXT SHARE BOTTOM SHEET ─── */}
      <MobileBottomSheet
        open={showNoteSheet}
        onClose={() => setShowNoteSheet(false)}
        title={mt(isRtl, 'مشاركة ملاحظة أو نص سحابي', 'Quick Text / Note Share')}
        subtitle={mt(isRtl, 'يُحفظ كملف نصي داخل مجلد السحابة عند الرفع', 'Uploads as a UTF-8 .txt note in your cloud folder')}
        closeLabel={mt(isRtl, 'إغلاق', 'Close')}
        footer={
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.5fr', gap: 10 }}>
            <MobileButton variant="secondary" onClick={() => setShowNoteSheet(false)}>
              {mt(isRtl, 'إلغاء', 'Cancel')}
            </MobileButton>
            <MobileButton
              variant="primary"
              disabled={!noteText.trim()}
              onClick={handleAddQuickNote}
            >
              {mt(isRtl, 'إضافة للطابور', 'Add to Queue')}
            </MobileButton>
          </div>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, textAlign: 'start' }}>
          <div>
            <label
              htmlFor="m-share-note-title"
              style={{ display: 'block', fontSize: 12, fontWeight: 700, color: 'var(--m-text-secondary)', marginBottom: 6 }}
            >
              {mt(isRtl, 'اسم الملف (اختياري)', 'Filename (Optional)')}
            </label>
            <input
              id="m-share-note-title"
              type="text"
              dir="ltr"
              className="m-input"
              placeholder="quick_note.txt"
              value={noteTitle}
              onChange={(e) => setNoteTitle(e.target.value)}
            />
          </div>

          <div>
            <label
              htmlFor="m-share-note-body"
              style={{ display: 'block', fontSize: 12, fontWeight: 700, color: 'var(--m-text-secondary)', marginBottom: 6 }}
            >
              {mt(isRtl, 'محتوى الملاحظة أو الرابط', 'Note or Link Content')}
            </label>
            <textarea
              id="m-share-note-body"
              rows={5}
              dir="auto"
              className="m-input"
              placeholder={mt(isRtl, 'اكتب أو الصق النص هنا...', 'Type or paste text to back up…')}
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              style={{ minHeight: 112, resize: 'vertical' }}
            />
          </div>
        </div>
      </MobileBottomSheet>
    </div>
  );
}
