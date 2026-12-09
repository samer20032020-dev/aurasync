import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useTranslation } from '../../i18n';
import { mobileEngine, AURASYNC_MOBILE_FOLDER } from '../../mobile/mobileEngine';
import {
  MobileBottomSheet,
  MobileButton,
  MobileCard,
  MobileCloudIcon,
  MobileEmptyState,
  MobileProgressBar,
  MobileSkeleton,
  MobileStatusPill,
  mt,
  triggerHaptic,
} from './mobileUi';

const PROVIDER_LABELS = {
  google: 'Google Drive',
  onedrive: 'Microsoft OneDrive',
  dropbox: 'Dropbox',
};

function getProviderName(providerId, isRtl) {
  const key = String(providerId || '').toLowerCase();
  if (PROVIDER_LABELS[key]) return PROVIDER_LABELS[key];
  return mt(isRtl, 'الذاكرة المحلية', 'Local Cache');
}

function getFileTypeMeta(type, isRtl) {
  switch (type) {
    case 'image':
      return {
        label: mt(isRtl, 'صورة', 'Image'),
        badge: 'IMG',
        color: 'var(--m-accent)',
        bg: 'var(--m-accent-soft)',
        border: 'var(--m-accent-border)',
      };
    case 'video':
      return {
        label: mt(isRtl, 'فيديو', 'Video'),
        badge: 'VID',
        color: '#8B5CF6',
        bg: 'rgba(139, 92, 246, 0.13)',
        border: 'rgba(139, 92, 246, 0.30)',
      };
    case 'audio':
      return {
        label: mt(isRtl, 'ملف صوتي', 'Audio'),
        badge: 'AUD',
        color: 'var(--m-success)',
        bg: 'var(--m-success-soft)',
        border: 'var(--m-success-border)',
      };
    default:
      return {
        label: mt(isRtl, 'مستند', 'Document'),
        badge: 'DOC',
        color: 'var(--m-warning)',
        bg: 'var(--m-warning-soft)',
        border: 'var(--m-warning-border)',
      };
  }
}

function FileTypeGlyph({ type, size = 24, color = 'currentColor' }) {
  if (type === 'image') {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
        <circle cx="8.5" cy="8.5" r="1.5" />
        <polyline points="21 15 16 10 5 21" />
      </svg>
    );
  }
  if (type === 'video') {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <polygon points="23 7 16 12 23 17 23 7" />
        <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
      </svg>
    );
  }
  if (type === 'audio') {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M9 18V5l12-2v13" />
        <circle cx="6" cy="18" r="3" />
        <circle cx="18" cy="16" r="3" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
    </svg>
  );
}

function getFileExtension(name) {
  const parts = String(name || '').split('.');
  if (parts.length < 2) return '';
  return parts.pop().slice(0, 5).toUpperCase();
}

export default function MobileCloudExplorer({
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

  const fileInputRef = useRef(null);
  const autoSyncedRef = useRef(false);

  const [files, setFiles] = useState(() => mobileEngine.uploadedFiles || []);
  const [accounts, setAccounts] = useState(() => mobileEngine.accounts || []);
  const [settings, setSettings] = useState(() => mobileEngine.settings || {});
  const [online, setOnline] = useState(() => (
    typeof isOnlineProp === 'boolean' ? isOnlineProp : mobileEngine.isOnline !== false
  ));
  const [syncError, setSyncError] = useState(() => mobileEngine.lastSyncError || null);

  const [activeFilter, setActiveFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedFile, setSelectedFile] = useState(null);
  const [brokenThumbs, setBrokenThumbs] = useState(() => ({}));

  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [isSyncing, setIsSyncing] = useState(false);
  const [visibleCount, setVisibleCount] = useState(45);

  const [isDownloading, setIsDownloading] = useState(false);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [isBatchDownloading, setIsBatchDownloading] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteTargetMode, setDeleteTargetMode] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [sheetFeedback, setSheetFeedback] = useState(null);

  useEffect(() => {
    if (typeof isOnlineProp === 'boolean') {
      setOnline(isOnlineProp);
    }
  }, [isOnlineProp]);

  const markThumbBroken = useCallback((fileId) => {
    if (!fileId) return;
    setBrokenThumbs((prev) => (prev[fileId] ? prev : { ...prev, [fileId]: true }));
  }, []);

  const resolveSyncProvider = useCallback(() => {
    const list = mobileEngine.accounts || [];
    if (list.length === 0) return null;
    const preferred = mobileEngine.settings?.selectedCloud;
    const match = list.find((a) => a.id === preferred) || list[0];
    return match?.id || null;
  }, []);

  const performSync = useCallback(async ({ silent = false } = {}) => {
    const providerId = resolveSyncProvider();
    if (!providerId) {
      if (!silent && notify) {
        notify(mt(isRtl, 'يرجى ربط حساب سحابي أولاً', 'Please connect a cloud account first'), 'warn');
      }
      return;
    }
    if (!mobileEngine.isOnline) {
      const msg = mt(isRtl, 'أنت غير متصل بالإنترنت حالياً', 'Device is currently offline');
      setSyncError(msg);
      if (!silent && notify) notify(msg, 'warn');
      return;
    }

    if (!silent) triggerHaptic(15);
    setIsSyncing(true);
    setSyncError(null);
    try {
      const list = await mobileEngine.syncRemoteCloudFiles(providerId);
      setBrokenThumbs({});
      setSyncError(null);
      if (!silent && notify) {
        notify(
          mt(isRtl, `✓ تم تحديث ${list.length} ملف من السحابة`, `✓ Synced ${list.length} cloud file(s)`),
          'success'
        );
      }
    } catch (err) {
      const errMsg = err?.message || mt(isRtl, 'فشل جلب ملفات السحابة', 'Cloud sync failed');
      setSyncError(errMsg);
      if (!silent && notify) {
        notify(errMsg, 'warn');
      }
    } finally {
      setIsSyncing(false);
    }
  }, [isRtl, notify, resolveSyncProvider]);

  // Subscribe to engine file, account, settings, sync_error & network updates
  useEffect(() => {
    const unsub = mobileEngine.subscribe((event, data) => {
      if (event === 'files_updated') {
        const nextFiles = Array.isArray(data) ? data : (mobileEngine.uploadedFiles || []);
        setFiles(nextFiles);
        setSelectedFile((prev) => (prev ? nextFiles.find((f) => f.id === prev.id) || null : null));
      } else if (event === 'accounts_updated') {
        setAccounts(Array.isArray(data) ? data : (mobileEngine.accounts || []));
      } else if (event === 'settings_updated' && data) {
        setSettings(data);
      } else if (event === 'sync_error') {
        setSyncError(typeof data === 'string' && data ? data : (mobileEngine.lastSyncError || 'Sync failed'));
      } else if (event === 'network_changed' && typeof data?.isOnline === 'boolean') {
        setOnline(data.isOnline);
        if (data.isOnline) {
          setSyncError(null);
        }
      } else if (event === 'auth_success') {
        setAccounts(mobileEngine.accounts || []);
        setSyncError(null);
      }
    });
    return unsub;
  }, []);

  // Auto-sync once on initial mount when a connected account is online
  useEffect(() => {
    if (autoSyncedRef.current) return;
    autoSyncedRef.current = true;
    if ((mobileEngine.accounts || []).length > 0 && mobileEngine.isOnline !== false) {
      performSync({ silent: true });
    }
  }, [performSync]);

  // Reset modal transient states when opening/closing a file
  useEffect(() => {
    setConfirmDelete(false);
    setIsDownloading(false);
    setIsDeleting(false);
    setDeleteTargetMode(null);
    setSheetFeedback(null);
  }, [selectedFile?.id]);

  // Handle direct file selection from phone & upload to active cloud provider
  const handleSelectFiles = async (e) => {
    const selected = e.target.files;
    if (!selected || selected.length === 0) return;

    const fileArray = Array.from(selected);
    if (fileInputRef.current) fileInputRef.current.value = '';

    const activeAccounts = mobileEngine.accounts || [];
    if (activeAccounts.length === 0) {
      triggerHaptic(25);
      if (notify) {
        notify(
          mt(
            isRtl,
            '⚠️ يرجى ربط حساب سحابي أولاً قبل رفع الملفات للسحابة!',
            '⚠️ Please connect a cloud account first before uploading files!'
          ),
          'warn'
        );
      }
      return;
    }

    if (!online) {
      triggerHaptic(25);
      if (notify) {
        notify(mt(isRtl, 'لا يوجد اتصال بالإنترنت حالياً', 'Offline — connect to internet to upload'), 'warn');
      }
      return;
    }

    triggerHaptic(25);
    setIsUploading(true);
    setUploadProgress(5);

    try {
      const uploaded = await mobileEngine.uploadFilesReal(fileArray, (p) => {
        setUploadProgress(Math.max(5, Math.min(99, p?.percent ?? 10)));
      });
      setUploadProgress(100);
      if (notify) {
        notify(
          mt(
            isRtl,
            `✓ تم رفع ${uploaded.length} ملف بنجاح إلى مجلد ${AURASYNC_MOBILE_FOLDER}`,
            `✓ Uploaded ${uploaded.length} file(s) to ${AURASYNC_MOBILE_FOLDER}`
          ),
          'success'
        );
      }
    } catch (err) {
      if (notify) {
        notify(err?.message || mt(isRtl, 'تعذّر رفع الملفات للسحابة', 'Cloud upload failed'), 'warn');
      }
    } finally {
      setTimeout(() => {
        setIsUploading(false);
        setUploadProgress(0);
      }, 280);
    }
  };

  const handleDownloadFile = async (file) => {
    if (!file || isDownloading || isDeleting) return;
    triggerHaptic(20);
    setIsDownloading(true);
    setSheetFeedback(null);
    try {
      await mobileEngine.downloadCloudFile(file);
      const okMsg = mt(
        isRtl,
        `✓ تم تنزيل "${file.name}" إلى جهازك بنجاح`,
        `✓ Saved "${file.name}" to your device`
      );
      setSheetFeedback({ type: 'success', text: okMsg });
      if (notify) notify(okMsg, 'success');
    } catch (err) {
      const errMsg = err?.message || mt(isRtl, `فشل تنزيل "${file.name}"`, `Failed to download "${file.name}"`);
      setSheetFeedback({ type: 'error', text: errMsg });
      if (notify) notify(errMsg, 'warn');
    } finally {
      setIsDownloading(false);
    }
  };

  const handleShareFile = async (file) => {
    if (!file || isDownloading || isDeleting) return;
    triggerHaptic(20);
    const shareUrl =
      file.provider === 'google' && file.cloudFileId
        ? `https://drive.google.com/file/d/${encodeURIComponent(file.cloudFileId)}/view`
        : (file.downloadUrl || '');
    try {
      if (window.AuraSyncAndroid?.triggerNativeShare) {
        window.AuraSyncAndroid.triggerNativeShare(file.name, shareUrl || file.name);
        if (notify) notify(mt(isRtl, 'تم فتح خيارات المشاركة', 'Share sheet opened'), 'info');
        return;
      }
      if (navigator.share) {
        await navigator.share({
          title: file.name,
          url: shareUrl || undefined,
          text: shareUrl ? file.name : `${file.name} (${file.sizeMB} MB)`,
        });
        return;
      }
      if (shareUrl && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        if (notify) notify(mt(isRtl, '✓ تم نسخ رابط الملف', '✓ File link copied'), 'success');
        return;
      }
    } catch (err) {
      if (err?.name === 'AbortError') return;
    }
    const fallbackMsg = mt(
      isRtl,
      'رابط المشاركة المباشر غير متوفر لهذا المزود — قم بتنزيل الملف للمشاركة',
      'Direct share link unavailable for this provider — download the file to share'
    );
    setSheetFeedback({ type: 'warn', text: fallbackMsg });
    if (notify) notify(fallbackMsg, 'warn');
  };

  const handleDeleteFile = async (file, { localOnly = false } = {}) => {
    if (!file || isDeleting || isDownloading) return;
    triggerHaptic(30);
    const policyBlocksCloudDelete =
      settings.syncMode === 'zero_delete' || settings.syncMode === 'safe';
    const effectiveLocalOnly = Boolean(localOnly || policyBlocksCloudDelete);
    setIsDeleting(true);
    setDeleteTargetMode(effectiveLocalOnly ? 'local' : 'cloud');
    setSheetFeedback(null);
    try {
      await mobileEngine.deleteUploadedFile(file.id, {
        localOnly: effectiveLocalOnly,
        respectZeroDelete: false,
      });
      setSelectedFile(null);
      setConfirmDelete(false);
      if (notify) {
        notify(
          effectiveLocalOnly
            ? mt(isRtl, 'تمت إزالة الملف من قائمة التطبيق (بقي في السحابة)', 'Removed from app list (kept in cloud)')
            : mt(isRtl, 'تم حذف الملف من السحابة', 'File deleted from cloud'),
          'info'
        );
      }
    } catch (err) {
      const errMsg = err?.message || mt(isRtl, 'تعذّر حذف الملف', 'Delete failed');
      setSheetFeedback({ type: 'error', text: errMsg });
      if (notify) notify(errMsg, 'warn');
    } finally {
      setIsDeleting(false);
      setDeleteTargetMode(null);
    }
  };

  // Memoized filtering & counts separating real Music vs Voice Recordings
  const { filteredFiles, counts } = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let photos = 0;
    let videos = 0;
    let audio = 0;
    let voice = 0;
    let docs = 0;
    const matched = [];

    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      if (!f) continue;
      const fType = f.type || mobileEngine.classifyFileType(f.name);
      const isVoice = fType === 'audio' && Boolean(mobileEngine.isVoiceRecording?.(f));
      if (fType === 'image') photos++;
      else if (fType === 'video') videos++;
      else if (fType === 'audio') {
        if (isVoice) voice++;
        else audio++;
      } else docs++;

      if (q && !(f.name || '').toLowerCase().includes(q) && !(f.relativeDir || '').toLowerCase().includes(q)) continue;
      if (activeFilter === 'photos' && fType !== 'image') continue;
      if (activeFilter === 'videos' && fType !== 'video') continue;
      if (activeFilter === 'audio' && (fType !== 'audio' || isVoice)) continue;
      if (activeFilter === 'voice' && (fType !== 'audio' || !isVoice)) continue;
      if (activeFilter === 'docs' && fType !== 'doc') continue;
      matched.push({ ...f, type: fType });
    }

    return {
      filteredFiles: matched,
      counts: { all: files.length, photos, videos, audio, voice, docs },
    };
  }, [files, searchQuery, activeFilter]);

  useEffect(() => {
    setVisibleCount(45);
  }, [activeFilter, searchQuery]);

  const handleToggleSelectAllFiltered = useCallback(() => {
    triggerHaptic(14);
    const selectable = filteredFiles.filter((f) => f && f.cloudFileId && f.status !== 'local_only');
    if (selectable.length === 0) return;
    const allSelected = selectable.every((f) => selectedIds.has(f.id));
    if (allSelected) {
      setSelectedIds(new Set());
      setSelectionMode(false);
    } else {
      setSelectionMode(true);
      setSelectedIds(new Set(selectable.map((f) => f.id)));
    }
  }, [filteredFiles, selectedIds]);

  const handleBatchRestoreSelected = useCallback(async () => {
    if (isBatchDownloading) return;
    const chosen = files.filter((f) => selectedIds.has(f.id) && f.cloudFileId && f.status !== 'local_only');
    if (chosen.length === 0) return;
    triggerHaptic(24);
    setIsBatchDownloading(true);
    try {
      const done = await mobileEngine.downloadAllCloudFiles(null, chosen);
      if (notify) {
        notify(mt(isRtl, `✓ تمت استعادة ${done.toLocaleString()} ملف بنجاح`, `✓ Restored ${done.toLocaleString()} file(s)`), 'success');
      }
      setSelectedIds(new Set());
      setSelectionMode(false);
    } catch (err) {
      if (!err?.isCancelled && notify) {
        notify(err?.message || mt(isRtl, 'فشلت استعادة الملفات المحددة', 'Batch restore failed'), 'warn');
      }
    } finally {
      setIsBatchDownloading(false);
    }
  }, [files, selectedIds, isBatchDownloading, isRtl, notify]);

  const filterChips = [
    { id: 'all',    ar: 'الكل',       en: 'All',        count: counts.all },
    { id: 'photos', ar: 'الصور',      en: 'Images',     count: counts.photos },
    { id: 'videos', ar: 'الفيديوهات', en: 'Videos',     count: counts.videos },
    { id: 'audio',  ar: 'الموسيقى',   en: 'Music',      count: counts.audio },
    { id: 'voice',  ar: 'التسجيلات',  en: 'Voice Notes', count: counts.voice },
    { id: 'docs',   ar: 'المستندات',  en: 'Docs',       count: counts.docs },
  ];

  const hasActiveFilter = Boolean(searchQuery.trim()) || activeFilter !== 'all';
  const zeroDeleteProtected =
    settings.syncMode === 'zero_delete' ||
    settings.syncMode === 'safe' ||
    Boolean(settings.deleteFromPhoneKeepsCloud);
  const strictZeroDelete =
    settings.syncMode === 'zero_delete' || settings.syncMode === 'safe';

  const selectedFileIsLocalOnly = Boolean(
    selectedFile && (selectedFile.status === 'local_only' || !selectedFile.cloudFileId)
  );
  const selectedFileHasImagePreview = Boolean(
    selectedFile &&
      selectedFile.type === 'image' &&
      selectedFile.preview &&
      !brokenThumbs[selectedFile.id]
  );

  return (
    <div
      className={isDark ? 'mobile-theme-dark' : 'mobile-theme-light'}
      style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
    >
      {/* Hidden Native File Input */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/*,video/*,audio/*,.pdf,.doc,.docx,.txt,.zip"
        style={{ display: 'none' }}
        onChange={handleSelectFiles}
      />

      {/* ── Soft Header (320-390px overflow-safe) ───────────────────────── */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 10,
        }}
      >
        <div style={{ minWidth: 0, flex: '1 1 160px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <h2
              style={{
                fontSize: 18,
                fontWeight: 800,
                lineHeight: 1.3,
                margin: 0,
                color: 'var(--m-text-primary)',
              }}
            >
              {mt(isRtl, 'ملفات السحابة', 'Cloud Files')}
            </h2>
            <span
              dir="ltr"
              style={{
                fontSize: 11,
                fontWeight: 700,
                padding: '2px 8px',
                borderRadius: 999,
                background: 'var(--m-bg-surface-2)',
                border: '1px solid var(--m-border-subtle)',
                color: 'var(--m-text-secondary)',
                fontFamily: "'JetBrains Mono', ui-monospace, monospace",
              }}
            >
              {AURASYNC_MOBILE_FOLDER}
            </span>
          </div>
          <div
            className="m-tabular"
            style={{
              fontSize: 12,
              fontWeight: 500,
              color: 'var(--m-text-secondary)',
              marginTop: 3,
            }}
          >
            {mt(
              isRtl,
              `${files.length} ملف محفوظ في السحابة`,
              `${files.length} file(s) in cloud library`
            )}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
          <MobileButton
            variant="secondary"
            disabled={isSyncing}
            onClick={() => performSync({ silent: false })}
            aria-label={mt(isRtl, 'مزامنة الآن', 'Sync Now')}
            style={{ paddingInline: 12, minHeight: 44 }}
          >
            <svg
              viewBox="0 0 24 24"
              width="16"
              height="16"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className={isSyncing && !liteMode ? 'm-spin' : undefined}
              aria-hidden="true"
            >
              <polyline points="23 4 23 10 17 10" />
              <polyline points="1 20 1 14 7 14" />
              <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
            </svg>
            <span>{isSyncing ? mt(isRtl, 'جاري...', 'Syncing') : mt(isRtl, 'مزامنة', 'Sync')}</span>
          </MobileButton>

          <MobileButton
            variant="primary"
            disabled={isUploading}
            onClick={() => {
              triggerHaptic(20);
              if (accounts.length === 0 && onNavigateTab) {
                if (notify) {
                  notify(
                    mt(
                      isRtl,
                      'اربط حساباً سحابياً أولاً أو جهّز ملفاتك في تبويب المشاركة',
                      'Connect a cloud account first or stage files in Share'
                    ),
                    'info'
                  );
                }
                onNavigateTab('share');
                return;
              }
              fileInputRef.current?.click();
            }}
            style={{ paddingInline: 14, minHeight: 44 }}
          >
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
              <line x1="12" y1="5" x2="12" y2="19" />
              <line x1="5" y1="12" x2="19" y2="12" />
            </svg>
            <span>{mt(isRtl, 'رفع', 'Upload')}</span>
          </MobileButton>
        </div>
      </div>

      {/* ── Offline Banner ──────────────────────────────────────────────── */}
      {!online && (
        <MobileCard
          padding="12px 14px"
          style={{
            background: 'var(--m-warning-soft)',
            borderColor: 'var(--m-warning-border)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
          }}
        >
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--m-warning)' }}>
              {mt(isRtl, 'وضع عدم الاتصال', 'Offline Mode')}
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--m-text-secondary)', marginTop: 2 }}>
              {mt(
                isRtl,
                'يتم عرض الملفات المحفوظة مؤقتاً. اتصل بالإنترنت للمزامنة أو التنزيل.',
                'Showing cached library. Reconnect to sync or download remote files.'
              )}
            </div>
          </div>
          <MobileStatusPill tone="warning" dot>
            {mt(isRtl, 'أوفلاين', 'Offline')}
          </MobileStatusPill>
        </MobileCard>
      )}

      {/* ── Sync Error Retry Banner ─────────────────────────────────────── */}
      {syncError && (
        <MobileCard
          padding="12px 14px"
          style={{
            background: 'var(--m-danger-soft)',
            borderColor: 'var(--m-danger-border)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--m-danger)' }}>
                {mt(isRtl, 'تعذّرت مزامنة السحابة', 'Cloud Sync Issue')}
              </div>
              <div
                dir="ltr"
                style={{
                  fontSize: 11.5,
                  color: 'var(--m-text-secondary)',
                  marginTop: 2,
                  lineHeight: 1.45,
                  wordBreak: 'break-word',
                  textAlign: isRtl ? 'right' : 'left',
                }}
              >
                {syncError}
              </div>
            </div>
            <button
              type="button"
              aria-label={mt(isRtl, 'إخفاء التنبيه', 'Dismiss error')}
              onClick={() => setSyncError(null)}
              className="m-press m-touch-target"
              style={{
                width: 44,
                height: 44,
                borderRadius: 12,
                background: 'transparent',
                border: 'none',
                color: 'var(--m-text-secondary)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" aria-hidden="true">
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
            <MobileButton
              variant="secondary"
              loading={isSyncing}
              onClick={() => performSync({ silent: false })}
              style={{ minHeight: 44, paddingInline: 14, fontSize: 12.5 }}
            >
              {mt(isRtl, 'إعادة المحاولة', 'Retry Sync')}
            </MobileButton>
            {/auth|sign|expired|token/i.test(String(syncError)) && (onNavigateTab || onOpenLogin) && (
              <MobileButton
                variant="primary"
                onClick={() => (onOpenLogin ? onOpenLogin() : onNavigateTab('home'))}
                style={{ minHeight: 44, paddingInline: 14, fontSize: 12.5 }}
              >
                {mt(isRtl, 'تجديد الدخول', 'Sign In Again')}
              </MobileButton>
            )}
          </div>
        </MobileCard>
      )}

      {/* ── Direct Upload Progress Indicator ────────────────────────────── */}
      {isUploading && (
        <MobileCard
          padding="12px 14px"
          style={{
            background: 'var(--m-accent-soft)',
            borderColor: 'var(--m-accent-border)',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              marginBottom: 8,
              fontSize: 12,
              fontWeight: 700,
              color: 'var(--m-accent)',
            }}
          >
            <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {mt(isRtl, `جاري الرفع إلى ${AURASYNC_MOBILE_FOLDER}...`, `Uploading to ${AURASYNC_MOBILE_FOLDER}...`)}
            </span>
            <span dir="ltr" className="m-tabular" style={{ flexShrink: 0 }}>
              {uploadProgress}%
            </span>
          </div>
          <MobileProgressBar value={uploadProgress} tone="accent" height={6} />
        </MobileCard>
      )}

      {/* ── Smart RTL/LTR Search Input with 44px Clear Button ───────────── */}
      <div style={{ position: 'relative' }}>
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            top: '50%',
            insetInlineStart: 14,
            transform: 'translateY(-50%)',
            pointerEvents: 'none',
            color: 'var(--m-text-muted)',
            display: 'flex',
            alignItems: 'center',
          }}
        >
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="11" cy="11" r="8" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
        </div>

        <input
          type="search"
          inputMode="search"
          aria-label={mt(isRtl, 'بحث في ملفات السحابة', 'Search cloud files')}
          placeholder={mt(isRtl, 'ابحث بالاسم في صور وملفات السحابة...', 'Search cloud photos & files...')}
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="m-input"
          style={{
            paddingInlineStart: 42,
            paddingInlineEnd: searchQuery ? 48 : 14,
            textAlign: 'start',
          }}
        />

        {searchQuery && (
          <button
            type="button"
            aria-label={mt(isRtl, 'مسح البحث', 'Clear search')}
            onClick={() => {
              triggerHaptic(10);
              setSearchQuery('');
            }}
            className="m-press m-touch-target"
            style={{
              position: 'absolute',
              top: '50%',
              insetInlineEnd: 2,
              transform: 'translateY(-50%)',
              width: 44,
              height: 44,
              borderRadius: 12,
              background: 'transparent',
              border: 'none',
              color: 'var(--m-text-secondary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        )}
      </div>

      {/* ── Scrollable Horizontal Filter Chips (44px touch targets) ──────── */}
      <div
        role="tablist"
        aria-label={mt(isRtl, 'تصفية حسب النوع', 'Filter by type')}
        className="no-scrollbar"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          overflowX: 'auto',
          paddingBottom: 2,
        }}
      >
        {filterChips.map((chip) => {
          const isActive = activeFilter === chip.id;
          return (
            <button
              key={chip.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => {
                triggerHaptic(10);
                setActiveFilter(chip.id);
              }}
              className="m-press"
              style={{
                minHeight: 44,
                padding: '0 14px',
                borderRadius: 999,
                background: isActive ? 'var(--m-accent)' : 'var(--m-bg-surface)',
                border: `1px solid ${isActive ? 'var(--m-accent)' : 'var(--m-border-subtle)'}`,
                color: isActive ? '#FFFFFF' : 'var(--m-text-secondary)',
                fontSize: 12.5,
                fontWeight: isActive ? 700 : 600,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                flexShrink: 0,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 7,
              }}
            >
              <span>{mt(isRtl, chip.ar, chip.en)}</span>
              <span
                dir="ltr"
                className="m-tabular"
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  padding: '2px 7px',
                  borderRadius: 999,
                  background: isActive ? 'rgba(255, 255, 255, 0.22)' : 'var(--m-bg-surface-2)',
                  color: isActive ? '#FFFFFF' : 'var(--m-text-muted)',
                  lineHeight: 1.2,
                }}
              >
                {chip.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* ── Quick 1-Tap Select-All Category & Batch Restore Strip ─────────── */}
      {filteredFiles.length > 0 && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            flexWrap: 'wrap',
            padding: '6px 10px',
            borderRadius: 12,
            background: 'var(--m-bg-surface)',
            border: '1px solid var(--m-border-subtle)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={handleToggleSelectAllFiltered}
              style={{
                padding: '6px 11px',
                borderRadius: 9,
                border: '1px solid var(--m-accent-border)',
                background: selectedIds.size > 0 ? 'var(--m-accent)' : 'var(--m-accent-soft)',
                color: selectedIds.size > 0 ? '#FFFFFF' : 'var(--m-accent)',
                fontSize: 11.5,
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              {(() => {
                const chip = filterChips.find((c) => c.id === activeFilter) || filterChips[0];
                const allSel = filteredFiles.length > 0 && filteredFiles.every((f) => selectedIds.has(f.id) || !f.cloudFileId || f.status === 'local_only');
                return allSel && selectedIds.size > 0
                  ? mt(isRtl, `✕ إلغاء تحديد ${chip.ar}`, `✕ Clear ${chip.en}`)
                  : mt(isRtl, `☑ تحديد كل ${chip.ar} (${filteredFiles.length})`, `☑ Select All ${chip.en} (${filteredFiles.length})`);
              })()}
            </button>
            <button
              type="button"
              onClick={() => {
                triggerHaptic(10);
                setSelectionMode((prev) => {
                  if (prev) setSelectedIds(new Set());
                  return !prev;
                });
              }}
              style={{
                padding: '6px 10px',
                borderRadius: 9,
                border: '1px solid var(--m-border-subtle)',
                background: selectionMode ? 'var(--m-bg-surface-2)' : 'transparent',
                color: 'var(--m-text-secondary)',
                fontSize: 11.5,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              {selectionMode ? mt(isRtl, 'إنهاء التحديد', 'Done') : mt(isRtl, 'تحديد يدوي', 'Multi-Select')}
            </button>
          </div>

          {selectedIds.size > 0 && (
            <button
              type="button"
              disabled={isBatchDownloading || !online}
              onClick={handleBatchRestoreSelected}
              style={{
                padding: '7px 12px',
                borderRadius: 10,
                border: 'none',
                background: 'linear-gradient(135deg, #10B981, #06B6D4)',
                color: '#FFFFFF',
                fontSize: 11.5,
                fontWeight: 800,
                cursor: isBatchDownloading ? 'wait' : 'pointer',
              }}
            >
              {mt(isRtl, `⬇️ استعادة المحدد (${selectedIds.size})`, `⬇️ Restore (${selectedIds.size})`)}
            </button>
          )}
        </div>
      )}

      {/* ── Initial Sync Skeleton / Empty States / Media Grid ───────────── */}
      {isSyncing && files.length === 0 ? (
        <MobileSkeleton variant="grid" count={9} />
      ) : filteredFiles.length === 0 ? (
        files.length === 0 ? (
          <MobileEmptyState
            icon={<FileTypeGlyph type="image" size={30} color="var(--m-accent)" />}
            title={mt(isRtl, 'لا توجد ملفات سحابية بعد', 'No cloud files yet')}
            description={
              accounts.length === 0
                ? mt(
                    isRtl,
                    'اربط حسابك السحابي (Google Drive أو OneDrive أو Dropbox) ثم ارفع صورك وملفاتك بأمان.',
                    'Connect a cloud account first, then upload photos, videos, and files safely to your cloud folder.'
                  )
                : mt(
                    isRtl,
                    `كل الصور والفيديوهات والملفات التي ترفعها ستظهر هنا داخل مجلد ${AURASYNC_MOBILE_FOLDER}.`,
                    `Photos, videos, audio, and docs you upload will appear here inside ${AURASYNC_MOBILE_FOLDER}.`
                  )
            }
            actionLabel={
              accounts.length === 0
                ? mt(isRtl, 'ربط حساب سحابي', 'Connect Cloud Account')
                : mt(isRtl, 'اختيار ملفات للرفع', 'Choose Photos & Files')
            }
            onAction={() => {
              triggerHaptic(18);
              if (accounts.length === 0) {
                if (onNavigateTab) onNavigateTab('home');
                else if (onOpenLogin) onOpenLogin();
              } else {
                fileInputRef.current?.click();
              }
            }}
            secondaryLabel={
              accounts.length > 0
                ? mt(isRtl, 'مزامنة من السحابة', 'Sync Now')
                : onNavigateTab
                ? mt(isRtl, 'إرسال عبر المشاركة', 'Go to Share Queue')
                : undefined
            }
            onSecondaryAction={
              accounts.length > 0
                ? () => performSync({ silent: false })
                : onNavigateTab
                ? () => onNavigateTab('share')
                : undefined
            }
          />
        ) : (
          <MobileEmptyState
            icon={
              <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="var(--m-accent)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="11" cy="11" r="8" />
                <line x1="21" y1="21" x2="16.65" y2="16.65" />
              </svg>
            }
            title={mt(isRtl, 'لا توجد ملفات مطابقة', 'No matching files')}
            description={mt(
              isRtl,
              'لم يتم العثور على ملفات تطابق البحث أو التصنيف المحدد حالياً.',
              'No items match your active search query or category filter.'
            )}
            actionLabel={
              hasActiveFilter ? mt(isRtl, 'مسح الفلاتر والبحث', 'Clear Filters') : undefined
            }
            onAction={() => {
              triggerHaptic(12);
              setSearchQuery('');
              setActiveFilter('all');
            }}
          />
        )
      ) : (
        <>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
              gap: 8,
            }}
          >
            {filteredFiles.slice(0, visibleCount).map((file) => {
              const isImage = file.type === 'image';
              const isVideo = file.type === 'video';
              const isAudio = file.type === 'audio';
              const isLocalOnly = file.status === 'local_only' || !file.cloudFileId;
              const showThumb = Boolean(isImage && file.preview && !brokenThumbs[file.id]);
              const typeMeta = getFileTypeMeta(file.type, isRtl);

              return (
                <button
                  key={file.id}
                  type="button"
                  onClick={() => {
                    triggerHaptic(12);
                    if (selectionMode) {
                      setSelectedIds((prev) => {
                        const next = new Set(prev);
                        if (next.has(file.id)) next.delete(file.id);
                        else next.add(file.id);
                        return next;
                      });
                    } else {
                      setSelectedFile(file);
                    }
                  }}
                  className="m-press"
                  aria-label={file.name}
                  style={{
                    position: 'relative',
                    width: '100%',
                    aspectRatio: '1 / 1',
                    minHeight: 88,
                    padding: 0,
                    borderRadius: 'var(--m-r-chip)',
                    background: 'var(--m-bg-surface-2)',
                    border: selectionMode && selectedIds.has(file.id)
                      ? '2.5px solid var(--m-accent)'
                      : '1px solid var(--m-border-subtle)',
                    overflow: 'hidden',
                    cursor: 'pointer',
                    textAlign: 'center',
                    contentVisibility: 'auto',
                    containIntrinsicSize: '120px',
                  }}
                >
                  {selectionMode && (
                    <div
                      aria-hidden="true"
                      style={{
                        position: 'absolute',
                        top: 6,
                        insetInlineStart: 6,
                        zIndex: 3,
                        width: 22,
                        height: 22,
                        borderRadius: '50%',
                        background: selectedIds.has(file.id) ? 'var(--m-accent)' : 'rgba(15, 20, 32, 0.72)',
                        border: '2px solid #FFFFFF',
                        color: '#FFFFFF',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: 12,
                        fontWeight: 800,
                      }}
                    >
                      {selectedIds.has(file.id) ? '✓' : ''}
                    </div>
                  )}
                  {showThumb ? (
                    <img
                      src={file.preview}
                      alt={file.name}
                      loading="lazy"
                      decoding="async"
                      onError={() => markThumbBroken(file.id)}
                      style={{
                        width: '100%',
                        height: '100%',
                        objectFit: 'cover',
                        display: 'block',
                      }}
                    />
                  ) : (
                    <div
                      style={{
                        width: '100%',
                        height: '100%',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        padding: '10px 8px 24px',
                        boxSizing: 'border-box',
                        gap: 6,
                      }}
                    >
                      <div
                        style={{
                          width: 36,
                          height: 36,
                          borderRadius: 11,
                          background: typeMeta.bg,
                          border: `1px solid ${typeMeta.border}`,
                          color: typeMeta.color,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                        }}
                      >
                        <FileTypeGlyph type={file.type} size={18} color={typeMeta.color} />
                      </div>
                      <span
                        dir="ltr"
                        style={{
                          fontSize: 11,
                          fontWeight: 700,
                          color: 'var(--m-text-primary)',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                          maxWidth: '100%',
                          display: 'block',
                        }}
                      >
                        {file.name}
                      </span>
                      {file.relativeDir && (
                        <span
                          dir="ltr"
                          style={{
                            fontSize: 9.5,
                            color: 'var(--m-text-muted)',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                            maxWidth: '100%',
                            display: 'block',
                          }}
                        >
                          📁 {file.relativeDir}
                        </span>
                      )}
                    </div>
                  )}

                  {/* Top-end Cloud / Local-only status badge */}
                  <div
                    title={
                      isLocalOnly
                        ? mt(isRtl, 'محفوظ محلياً فقط', 'Local only')
                        : getProviderName(file.provider, isRtl)
                    }
                    style={{
                      position: 'absolute',
                      top: 5,
                      insetInlineEnd: 5,
                      height: 20,
                      minWidth: 20,
                      padding: isLocalOnly ? '0 6px' : '0 4px',
                      borderRadius: 999,
                      background: isLocalOnly ? 'rgba(180, 83, 9, 0.92)' : 'rgba(15, 20, 32, 0.80)',
                      border: '1px solid rgba(255, 255, 255, 0.16)',
                      color: '#FFFFFF',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 3,
                      fontSize: 11,
                      fontWeight: 700,
                      lineHeight: 1,
                    }}
                  >
                    {isLocalOnly ? (
                      <span>{mt(isRtl, 'محلي', 'Local')}</span>
                    ) : (
                      <>
                        <MobileCloudIcon
                          provider={file.provider === 'google' ? 'google-drive' : file.provider}
                          size={12}
                        />
                        <span style={{ color: '#34D399', fontSize: 11, lineHeight: 1 }} aria-hidden="true">
                          ✓
                        </span>
                      </>
                    )}
                  </div>

                  {/* Bottom-start Media indicator (Video/Audio) */}
                  {(isVideo || isAudio) && (
                    <div
                      aria-hidden="true"
                      style={{
                        position: 'absolute',
                        bottom: 5,
                        insetInlineStart: 5,
                        padding: '2px 6px',
                        borderRadius: 6,
                        background: 'rgba(15, 20, 32, 0.80)',
                        color: '#FFFFFF',
                        fontSize: 11,
                        fontWeight: 700,
                        lineHeight: 1.2,
                      }}
                    >
                      {isVideo ? '▶' : '♪'}
                    </div>
                  )}

                  {/* Bottom-end Size tag */}
                  <div
                    dir="ltr"
                    className="m-tabular"
                    style={{
                      position: 'absolute',
                      bottom: 5,
                      insetInlineEnd: 5,
                      padding: '2px 6px',
                      borderRadius: 6,
                      background: 'rgba(15, 20, 32, 0.80)',
                      color: '#FFFFFF',
                      fontSize: 11,
                      fontWeight: 700,
                      lineHeight: 1.2,
                    }}
                  >
                    {file.sizeMB} MB
                  </div>
                </button>
              );
            })}
          </div>

          {filteredFiles.length > visibleCount && (
            <MobileButton
              variant="secondary"
              fullWidth
              onClick={() => {
                triggerHaptic(15);
                setVisibleCount((prev) => prev + 45);
              }}
            >
              {mt(
                isRtl,
                `عرض المزيد (${Math.min(45, filteredFiles.length - visibleCount)} من أصل ${filteredFiles.length - visibleCount} متبقٍ)`,
                `Show More (${filteredFiles.length - visibleCount} remaining)`
              )}
            </MobileButton>
          )}
        </>
      )}

      {/* ── File Preview & Actions Bottom Sheet ─────────────────────────── */}
      <MobileBottomSheet
        open={Boolean(selectedFile)}
        onClose={() => {
          if (isDownloading || isDeleting) return;
          setSelectedFile(null);
        }}
        closeLabel={mt(isRtl, 'إغلاق', 'Close')}
        title={
          selectedFile ? (
            <span
              dir="ltr"
              style={{
                display: 'block',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                textAlign: isRtl ? 'right' : 'left',
              }}
            >
              {selectedFile.name}
            </span>
          ) : null
        }
        subtitle={
          selectedFile ? (
            <span style={{ display: 'inline-flex', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
              <span dir="ltr" className="m-tabular">
                {selectedFile.sizeMB} MB
              </span>
              <span aria-hidden="true">•</span>
              <span>{mt(isRtl, 'مجلد', 'Folder')}</span>
              <span
                dir="ltr"
                style={{ fontFamily: "'JetBrains Mono', ui-monospace, monospace" }}
              >
                {selectedFile.cloudFolder || AURASYNC_MOBILE_FOLDER}
              </span>
            </span>
          ) : null
        }
      >
        {selectedFile && (() => {
          const meta = getFileTypeMeta(selectedFile.type, isRtl);
          const ext = getFileExtension(selectedFile.name);
          const providerLabel = getProviderName(selectedFile.provider, isRtl);
          const uploadedLabel = selectedFile.uploadedAt
            ? new Date(selectedFile.uploadedAt).toLocaleString(isRtl ? 'ar' : 'en-US', {
                dateStyle: 'medium',
                timeStyle: 'short',
              })
            : null;

          return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {/* Rich Visual Preview or Type Card */}
              {selectedFileHasImagePreview ? (
                <div
                  style={{
                    width: '100%',
                    maxHeight: 240,
                    borderRadius: 'var(--m-r-card)',
                    overflow: 'hidden',
                    background: 'var(--m-bg-surface-2)',
                    border: '1px solid var(--m-border-subtle)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <img
                    src={selectedFile.preview}
                    alt={selectedFile.name}
                    onError={() => markThumbBroken(selectedFile.id)}
                    style={{
                      width: '100%',
                      maxHeight: 240,
                      objectFit: 'contain',
                      display: 'block',
                    }}
                  />
                </div>
              ) : (
                <MobileCard
                  padding="18px 16px"
                  style={{
                    background: 'var(--m-bg-surface-2)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 14,
                  }}
                >
                  <div
                    style={{
                      width: 56,
                      height: 56,
                      borderRadius: 16,
                      background: meta.bg,
                      border: `1px solid ${meta.border}`,
                      color: meta.color,
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <FileTypeGlyph type={selectedFile.type} size={26} color={meta.color} />
                  </div>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
                      <MobileStatusPill tone={selectedFileIsLocalOnly ? 'warning' : 'success'} dot>
                        {selectedFileIsLocalOnly
                          ? mt(isRtl, 'محلي فقط', 'Local Only')
                          : mt(isRtl, 'متزامن بالسحابة', 'Synced in Cloud')}
                      </MobileStatusPill>
                      {ext && (
                        <MobileStatusPill tone="neutral">
                          <span dir="ltr">{ext}</span>
                        </MobileStatusPill>
                      )}
                    </div>
                    <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--m-text-primary)' }}>
                      {meta.label}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--m-text-secondary)', marginTop: 2 }}>
                      {selectedFile.type === 'image'
                        ? mt(
                            isRtl,
                            'اضغط "تنزيل إلى الهاتف" لعرض النسخة الكاملة وحفظها',
                            'Tap "Save to Phone" to download full resolution'
                          )
                        : mt(
                            isRtl,
                            'جاهز للتنزيل إلى ذاكرة الهاتف أو المشاركة',
                            'Ready to save to device storage or share'
                          )}
                    </div>
                  </div>
                </MobileCard>
              )}

              {/* Metadata Grid */}
              <MobileCard padding="12px 14px" style={{ background: 'var(--m-bg-surface-2)' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <span style={{ fontSize: 12, color: 'var(--m-text-muted)' }}>
                      {mt(isRtl, 'المزود السحابي', 'Cloud Provider')}
                    </span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 700, color: 'var(--m-text-primary)' }}>
                      {!selectedFileIsLocalOnly && (
                        <MobileCloudIcon
                          provider={selectedFile.provider === 'google' ? 'google-drive' : selectedFile.provider}
                          size={15}
                        />
                      )}
                      <span>{providerLabel}</span>
                    </span>
                  </div>

                  {uploadedLabel && (
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                      <span style={{ fontSize: 12, color: 'var(--m-text-muted)' }}>
                        {mt(isRtl, 'تاريخ الرفع', 'Uploaded')}
                      </span>
                      <span className="m-tabular" style={{ fontSize: 12, fontWeight: 600, color: 'var(--m-text-secondary)' }}>
                        {uploadedLabel}
                      </span>
                    </div>
                  )}

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <span style={{ fontSize: 12, color: 'var(--m-text-muted)' }}>
                      {mt(isRtl, 'حجم الملف', 'File Size')}
                    </span>
                    <span dir="ltr" className="m-tabular" style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--m-text-primary)' }}>
                      {selectedFile.sizeMB} MB
                    </span>
                  </div>
                </div>
              </MobileCard>

              {/* Real Action Feedback */}
              {sheetFeedback && (
                <div
                  role="status"
                  style={{
                    padding: '10px 12px',
                    borderRadius: 'var(--m-r-control)',
                    background:
                      sheetFeedback.type === 'success'
                        ? 'var(--m-success-soft)'
                        : sheetFeedback.type === 'warn'
                        ? 'var(--m-warning-soft)'
                        : 'var(--m-danger-soft)',
                    border: `1px solid ${
                      sheetFeedback.type === 'success'
                        ? 'var(--m-success-border)'
                        : sheetFeedback.type === 'warn'
                        ? 'var(--m-warning-border)'
                        : 'var(--m-danger-border)'
                    }`,
                    color:
                      sheetFeedback.type === 'success'
                        ? 'var(--m-success)'
                        : sheetFeedback.type === 'warn'
                        ? 'var(--m-warning)'
                        : 'var(--m-danger)',
                    fontSize: 12.5,
                    fontWeight: 600,
                    lineHeight: 1.5,
                  }}
                >
                  {sheetFeedback.text}
                </div>
              )}

              {/* Primary Actions: Download & Share */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <MobileButton
                  variant="primary"
                  loading={isDownloading}
                  disabled={isDeleting || selectedFileIsLocalOnly || !online}
                  onClick={() => handleDownloadFile(selectedFile)}
                >
                  {!isDownloading && (
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                      <polyline points="7 10 12 15 17 10" />
                      <line x1="12" y1="15" x2="12" y2="3" />
                    </svg>
                  )}
                  <span>
                    {isDownloading
                      ? mt(isRtl, 'جاري التنزيل...', 'Downloading...')
                      : mt(isRtl, 'تنزيل للهاتف', 'Save to Phone')}
                  </span>
                </MobileButton>

                <MobileButton
                  variant="secondary"
                  disabled={isDownloading || isDeleting}
                  onClick={() => handleShareFile(selectedFile)}
                >
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <circle cx="18" cy="5" r="3" />
                    <circle cx="6" cy="12" r="3" />
                    <circle cx="18" cy="19" r="3" />
                    <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
                    <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
                  </svg>
                  <span>{mt(isRtl, 'مشاركة', 'Share')}</span>
                </MobileButton>
              </div>

              {/* 2-Step Confirmed Delete with Zero-Deletion Policy Awareness */}
              {!confirmDelete ? (
                <MobileButton
                  variant="danger"
                  fullWidth
                  disabled={isDownloading || isDeleting}
                  onClick={() => {
                    triggerHaptic(20);
                    setConfirmDelete(true);
                  }}
                >
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <polyline points="3 6 5 6 21 6" />
                    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
                  </svg>
                  <span>
                    {selectedFileIsLocalOnly
                      ? mt(isRtl, 'إزالة من القائمة', 'Remove Entry')
                      : mt(isRtl, 'خيارات الحذف...', 'Delete Options...')}
                  </span>
                </MobileButton>
              ) : (
                <MobileCard
                  padding="14px"
                  style={{
                    background: 'var(--m-danger-soft)',
                    borderColor: 'var(--m-danger-border)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 10,
                  }}
                >
                  <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--m-danger)' }}>
                    {selectedFileIsLocalOnly
                      ? mt(isRtl, 'تأكيد إزالة هذا العنصر المحلي؟', 'Remove this local entry?')
                      : mt(isRtl, 'تأكيد حذف الملف؟', 'Confirm File Deletion')}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--m-text-secondary)', lineHeight: 1.5 }}>
                    {selectedFileIsLocalOnly
                      ? mt(
                          isRtl,
                          'سيتم مسح السجل من قائمة التطبيق فقط.',
                          'This entry will be removed from the app list.'
                        )
                      : strictZeroDelete
                      ? mt(
                          isRtl,
                          'وضع الحماية بدون حذف (Zero-Deletion) مفعّل في الإعدادات — الحذف من السحابة محظور لحماية ملفاتك. يمكنك إزالته من قائمة التطبيق فقط.',
                          'Zero-Deletion protection is active in Settings — cloud deletion is blocked to protect your backup. You can safely remove it from the app list only.'
                        )
                      : zeroDeleteProtected
                      ? mt(
                          isRtl,
                          'يمكنك إزالة الملف من قائمة التطبيق مع إبقائه في السحابة، أو حذفه نهائياً من السحابة.',
                          'You can remove from the app list while keeping the cloud copy, or permanently delete from cloud.'
                        )
                      : mt(
                          isRtl,
                          'سيؤدي الحذف من السحابة إلى نقل الملف إلى سلة المهملات السحابية أو حذفه.',
                          'Deleting from cloud will trash or remove the remote file.'
                        )}
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {!selectedFileIsLocalOnly && !strictZeroDelete && (
                      <MobileButton
                        variant="danger"
                        fullWidth
                        loading={isDeleting && deleteTargetMode === 'cloud'}
                        disabled={isDeleting || !online}
                        onClick={() => handleDeleteFile(selectedFile, { localOnly: false })}
                      >
                        {mt(isRtl, 'تأكيد الحذف من السحابة', 'Confirm Delete from Cloud')}
                      </MobileButton>
                    )}

                    <MobileButton
                      variant="secondary"
                      fullWidth
                      loading={isDeleting && deleteTargetMode === 'local'}
                      disabled={isDeleting}
                      onClick={() => handleDeleteFile(selectedFile, { localOnly: true })}
                    >
                      {selectedFileIsLocalOnly
                        ? mt(isRtl, 'تأكيد الإزالة', 'Confirm Remove')
                        : mt(isRtl, 'إزالة من التطبيق فقط (يبقى في السحابة)', 'Remove from App List Only (Keep Cloud)')}
                    </MobileButton>

                    <MobileButton
                      variant="ghost"
                      fullWidth
                      disabled={isDeleting}
                      onClick={() => setConfirmDelete(false)}
                    >
                      {mt(isRtl, 'إلغاء', 'Cancel')}
                    </MobileButton>
                  </div>
                </MobileCard>
              )}
            </div>
          );
        })()}
      </MobileBottomSheet>
    </div>
  );
}
