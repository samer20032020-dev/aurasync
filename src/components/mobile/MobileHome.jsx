import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useTranslation } from '../../i18n';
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

const CLOUD_OPTIONS = [
  { id: 'google', icon: 'google', label: 'Google Drive', shortLabel: 'Google' },
  { id: 'onedrive', icon: 'onedrive', label: 'Microsoft OneDrive', shortLabel: 'OneDrive' },
  { id: 'dropbox', icon: 'dropbox', label: 'Dropbox', shortLabel: 'Dropbox' },
];

export default function MobileHome({
  version = '1.0.89',
  theme = 'dark',
  isDark: isDarkProp,
  liteMode: liteModeProp,
  language: langProp,
  isRtl: isRtlProp,
  isOnline: isOnlineProp,
  onNavigateTab,
  onShowToast,
  showToast,
  resumePickRequest,
  onClearResumePick,
}) {
  const { language: ctxLanguage } = useTranslation();
  const effectiveLang = langProp || ctxLanguage || mobileEngine.settings?.language || 'ar';
  const isRtl = typeof isRtlProp === 'boolean' ? isRtlProp : effectiveLang === 'ar';
  const isDark = typeof isDarkProp === 'boolean' ? isDarkProp : theme !== 'light';
  const liteMode = typeof liteModeProp === 'boolean' ? liteModeProp : Boolean(mobileEngine.settings?.liteMode);
  const notifyToast = onShowToast || showToast;

  const galleryInputRef = useRef(null);
  const anyFilesInputRef = useRef(null);
  const folderInputRef = useRef(null);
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

  // Gallery / Files Backup & Move state
  const [isBackingUpGallery, setIsBackingUpGallery] = useState(false);
  const [galleryProgress, setGalleryProgress] = useState(0);
  const [galleryCurrentFile, setGalleryCurrentFile] = useState('');
  const [galleryDone, setGalleryDone] = useState(false);
  const [galleryStats, setGalleryStats] = useState({ photos: 0, videos: 0, total: 0 });
  const [transferMode, setTransferMode] = useState('copy'); // 'copy' | 'move'
  const [moveResult, setMoveResult] = useState(null);
  const [showMoveSheet, setShowMoveSheet] = useState(false);
  const [showCopySheet, setShowCopySheet] = useState(false);
  const [showRestoreSheet, setShowRestoreSheet] = useState(false);
  const [restoreAllFilesOk, setRestoreAllFilesOk] = useState(() => Boolean(mobileEngine.hasAllFilesAccess?.()));
  const [transferScope, setTransferScope] = useState('all'); // 'all' | 'folders'
  const [selectedFolders, setSelectedFolders] = useState(() => new Set());
  const [showAccountsSheet, setShowAccountsSheet] = useState(false);
  const [deviceScan, setDeviceScan] = useState(null);
  const [storageInfo, setStorageInfo] = useState(() => mobileEngine.getDeviceStorageInfo?.() || { nativeSupported: false });
  const [isRetryingFailures, setIsRetryingFailures] = useState(false);
  const [desktopPreviewNotice, setDesktopPreviewNotice] = useState('');
  const [lastTransfer, setLastTransfer] = useState(() => mobileEngine.getLastCompletedTransfer?.() || null);
  const transferModeRef = useRef('copy');
  const runtimeInfo = useMemo(() => mobileEngine.getPlatformRuntime?.() || {}, []);

  useEffect(() => {
    if (typeof isOnlineProp === 'boolean') {
      setIsOnline(isOnlineProp);
    }
  }, [isOnlineProp]);

  useEffect(() => {
    if (!resumePickRequest) return;
    if (resumePickRequest.mode === 'move') setShowMoveSheet(true);
    else setShowCopySheet(true);
    if (typeof onClearResumePick === 'function') onClearResumePick();
  }, [resumePickRequest, onClearResumePick]);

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
      } else if (event === 'last_transfer_updated') {
        setLastTransfer(data || null);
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

  useEffect(() => {
    if (!runtimeInfo.isAndroidNative || (!showMoveSheet && !showCopySheet && !showRestoreSheet)) return undefined;
    const refreshScan = () => {
      if (showMoveSheet || showCopySheet) setDeviceScan(mobileEngine.scanDeviceMediaAndFiles());
      if (showRestoreSheet) setRestoreAllFilesOk(Boolean(mobileEngine.hasAllFilesAccess?.()));
    };
    refreshScan();
    document.addEventListener('visibilitychange', refreshScan);
    window.addEventListener('focus', refreshScan);
    return () => {
      document.removeEventListener('visibilitychange', refreshScan);
      window.removeEventListener('focus', refreshScan);
    };
  }, [runtimeInfo.isAndroidNative, showMoveSheet, showCopySheet, showRestoreSheet]);

  const renderScanBreakdownCard = useCallback((modeLabelAr, modeLabelEn) => {
    if (!runtimeInfo.isAndroidNative || !deviceScan || !deviceScan.permissionGranted) return null;
    const cats = deviceScan.categories;
    const pills = cats
      ? [
          cats.images > 0 && { key: 'img', tone: 'info', label: mt(isRtl, `صور: ${cats.images}`, `Photos: ${cats.images}`) },
          cats.videos > 0 && { key: 'vid', tone: 'info', label: mt(isRtl, `فيديو: ${cats.videos}`, `Videos: ${cats.videos}`) },
          cats.audio > 0 && { key: 'aud', tone: 'neutral', label: mt(isRtl, `صوت: ${cats.audio}`, `Audio: ${cats.audio}`) },
          cats.downloads > 0 && { key: 'dl', tone: 'accent', label: mt(isRtl, `تنزيلات: ${cats.downloads}`, `Downloads: ${cats.downloads}`) },
          cats.apks > 0 && { key: 'apk', tone: 'warning', label: `APK: ${cats.apks}` },
          cats.archives > 0 && { key: 'zip', tone: 'warning', label: mt(isRtl, `مضغوطة: ${cats.archives}`, `Archives: ${cats.archives}`) },
          cats.docs > 0 && { key: 'doc', tone: 'success', label: mt(isRtl, `مستندات/أخرى: ${cats.docs}`, `Docs/Other: ${cats.docs}`) },
        ].filter(Boolean)
      : [];

    return (
      <MobileCard padding="12px 14px" style={{ background: 'var(--m-bg-surface-2)' }}>
        <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--m-text-primary)' }}>
          {mt(
            isRtl,
            `تم العثور على ${deviceScan.count.toLocaleString()} ملف (${deviceScan.totalMB} MB)`,
            `Found ${deviceScan.count.toLocaleString()} item(s) (${deviceScan.totalMB} MB)`
          )}
        </div>
        {pills.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 7 }}>
            {pills.map((p) => (
              <MobileStatusPill key={p.key} tone={p.tone} label={p.label} />
            ))}
          </div>
        )}
        <div style={{ fontSize: 11.5, color: 'var(--m-text-secondary)', marginTop: 6, lineHeight: 1.5 }}>
          {mt(isRtl, modeLabelAr, modeLabelEn)}
        </div>
        {!deviceScan.hasAllFilesAccess && (
          <div style={{ marginTop: 8, padding: '8px 10px', borderRadius: 10, background: 'var(--m-warning-soft)', border: '1px solid var(--m-warning-border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--m-warning)', lineHeight: 1.4 }}>
              {mt(isRtl, 'لرفع كل شي حرفياً (التنزيلات + APK + ZIP + المستندات):', 'Enable All-Files Access for Downloads, APKs & ZIPs:')}
            </span>
            <button
              type="button"
              onClick={() => window.AuraSyncAndroid?.requestAllFilesPermission?.()}
              style={{ flexShrink: 0, padding: '6px 10px', borderRadius: 9, border: 'none', background: 'var(--m-warning)', color: '#fff', fontSize: 11, fontWeight: 800, cursor: 'pointer' }}
            >
              {mt(isRtl, 'تفعيل', 'Grant')}
            </button>
          </div>
        )}
      </MobileCard>
    );
  }, [runtimeInfo.isAndroidNative, deviceScan, isRtl]);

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
    const activeMode = transferModeRef.current || 'copy';

    triggerHaptic(25);
    setTransferMode(activeMode);
    setMoveResult(null);
    setIsBackingUpGallery(true);
    setGalleryDone(false);
    setFolderCheckError('');
    setGalleryProgress(2);
    setGalleryStats({ photos, videos, total: fileArray.length });
    setGalleryCurrentFile(fileArray[0]?.name || '');

    try {
      if (activeMode === 'move') {
        const res = await mobileEngine.moveAndFreeSpace(fileArray, (prog) => {
          setGalleryProgress(Math.max(2, prog?.percent || 0));
          if (prog?.currentName) setGalleryCurrentFile(prog.currentName);
        });
        if (res?.cancelled) {
          setGalleryDone(false);
          if (notifyToast) notifyToast(mt(isRtl, 'تم إيقاف وإلغاء النقل', 'Move cancelled'), 'info');
          return;
        }
        setMoveResult(res);
        setStorageInfo(mobileEngine.getDeviceStorageInfo?.() || { nativeSupported: false });
      } else {
        await mobileEngine.uploadFilesReal(fileArray, (prog) => {
          setGalleryProgress(Math.max(2, prog?.percent || 0));
          if (prog?.currentName) setGalleryCurrentFile(prog.currentName);
        });
      }
      setGalleryProgress(100);
      setGalleryCurrentFile(mt(isRtl, '✓ اكتملت العملية بنجاح', '✓ Transfer complete'));
      triggerHaptic(50);
      setGalleryDone(true);
      if (notifyToast) {
        notifyToast(
          mt(
            isRtl,
            `✓ تم حفظ ${fileArray.length.toLocaleString()} ملف بنجاح في ${AURASYNC_MOBILE_FOLDER}`,
            `✓ Saved ${fileArray.length.toLocaleString()} file(s) to ${AURASYNC_MOBILE_FOLDER}`
          ),
          'success'
        );
      }
    } catch (err) {
      setGalleryDone(false);
      if (err?.isCancelled) {
        if (notifyToast) notifyToast(mt(isRtl, 'تم إيقاف وإلغاء العملية', 'Transfer stopped'), 'info');
        return;
      }
      setUploadFailures([...(mobileEngine.uploadFailures || [])]);
      if (notifyToast) {
        notifyToast(
          err?.message || mt(isRtl, 'فشل رفع الملفات للسحابة', 'Failed to upload files'),
          'warn'
        );
      }
    } finally {
      setIsBackingUpGallery(false);
      transferModeRef.current = 'copy';
      if (e.target) e.target.value = '';
    }
  }, [accounts, isRtl, notifyToast]);

  const executeNativeFullBatch = useCallback(async (mode, overrideItems = null) => {
    if (!accounts || accounts.length === 0) {
      setAddSheetError('');
      setShowAddModal(true);
      return;
    }
    setShowMoveSheet(false);
    setShowCopySheet(false);
    triggerHaptic(28);
    setTransferMode(mode);
    setMoveResult(null);
    setIsBackingUpGallery(true);
    setGalleryDone(false);
    setFolderCheckError('');
    setGalleryProgress(2);
    setGalleryCurrentFile(mt(isRtl, 'جاري فحص المعرض وملفات الجهاز...', 'Scanning device gallery & files...'));

    try {
      let items = Array.isArray(overrideItems) && overrideItems.length > 0 ? overrideItems : null;
      if (!items) {
        const scan = mobileEngine.scanDeviceMediaAndFiles();
        if (!scan.permissionGranted) {
          setIsBackingUpGallery(false);
          if (window.AuraSyncAndroid?.requestStoragePermissions) {
            window.AuraSyncAndroid.requestStoragePermissions();
          }
          if (notifyToast) {
            notifyToast(mt(isRtl, 'يرجى منح صلاحية الوصول للصور والملفات أولاً', 'Please grant storage & media permissions first'), 'warn');
          }
          return;
        }
        items = scan.items || [];
      }
      if (items.length === 0) {
        setIsBackingUpGallery(false);
        if (notifyToast) {
          notifyToast(mt(isRtl, 'لم يتم العثور على صور أو ملفات جديدة على الهاتف', 'No local media or files found on device'), 'info');
        }
        return;
      }

      const photos = items.filter((it) => it.type === 'image').length;
      const videos = items.filter((it) => it.type === 'video').length;
      setGalleryStats({ photos, videos, total: items.length });

      if (mode === 'move') {
        const res = await mobileEngine.moveAndFreeSpace(items, (prog) => {
          setGalleryProgress(Math.max(2, prog?.percent || 0));
          if (prog?.currentName) setGalleryCurrentFile(prog.currentName);
        });
        if (res?.cancelled) {
          setGalleryDone(false);
          if (notifyToast) notifyToast(mt(isRtl, 'تم إيقاف وإلغاء النقل', 'Move cancelled'), 'info');
          return;
        }
        setMoveResult(res);
      } else {
        await mobileEngine.uploadFilesReal(items, (prog) => {
          setGalleryProgress(Math.max(2, prog?.percent || 0));
          if (prog?.currentName) setGalleryCurrentFile(prog.currentName);
        });
      }

      setStorageInfo(mobileEngine.getDeviceStorageInfo?.() || { nativeSupported: false });
      setGalleryProgress(100);
      setGalleryCurrentFile(mt(isRtl, '✓ اكتملت العملية بنجاح', '✓ Complete'));
      triggerHaptic(50);
      setGalleryDone(true);
    } catch (err) {
      setGalleryDone(false);
      if (err?.isCancelled) {
        if (notifyToast) notifyToast(mt(isRtl, 'تم إيقاف وإلغاء العملية', 'Transfer stopped'), 'info');
        return;
      }
      setUploadFailures([...(mobileEngine.uploadFailures || [])]);
      if (notifyToast) {
        notifyToast(err?.message || mt(isRtl, 'تعذر إتمام النقل السحابي', 'Cloud transfer failed'), 'warn');
      }
    } finally {
      setIsBackingUpGallery(false);
    }
  }, [accounts, isRtl, notifyToast]);

  const handleOpenMoveAndFreeSpace = useCallback(() => {
    triggerHaptic(22);
    if (!accounts || accounts.length === 0) {
      if (notifyToast) {
        notifyToast(mt(isRtl, '⚠️ اربط حساب Google Drive أو OneDrive أولاً', '⚠️ Connect a cloud account first'), 'warn');
      }
      setAddSheetError('');
      setShowAddModal(true);
      return;
    }
    setTransferScope('all');
    setSelectedFolders(new Set());
    if (runtimeInfo.isAndroidNative) {
      setDeviceScan(mobileEngine.scanDeviceMediaAndFiles());
    }
    setShowMoveSheet(true);
  }, [accounts, isRtl, notifyToast, runtimeInfo.isAndroidNative]);

  const handleStartGalleryBackup = useCallback(() => {
    triggerHaptic(25);
    if (!accounts || accounts.length === 0) {
      if (notifyToast) {
        notifyToast(
          mt(isRtl, '⚠️ أضف حساباً سحابياً أولاً قبل النسخ', '⚠️ Please connect a cloud account first'),
          'warn'
        );
      }
      setAddSheetError('');
      setShowAddModal(true);
      return;
    }
    setTransferScope('all');
    setSelectedFolders(new Set());
    if (runtimeInfo.isAndroidNative) {
      setDeviceScan(mobileEngine.scanDeviceMediaAndFiles());
    }
    setShowCopySheet(true);
  }, [accounts, isRtl, notifyToast, runtimeInfo.isAndroidNative]);

  const executeQuickCategoryRestore = useCallback(async (catKey) => {
    const subset = catKey === 'all'
      ? uploadedFiles
      : uploadedFiles.filter((f) => {
          const t = f.type || mobileEngine.classifyFileType(f.name);
          if (catKey === 'doc') return t !== 'image' && t !== 'video' && t !== 'audio';
          if (catKey === 'music') return t === 'audio' && !mobileEngine.isVoiceRecording?.(f);
          if (catKey === 'voice') return t === 'audio' && Boolean(mobileEngine.isVoiceRecording?.(f));
          return t === catKey;
        });
    if (!subset || subset.length === 0) {
      if (notifyToast) notifyToast(mt(isRtl, 'لا توجد ملفات في هذا القسم حالياً', 'No files in this category yet'), 'info');
      return;
    }
    setShowRestoreSheet(false);
    triggerHaptic(25);
    if (notifyToast) {
      notifyToast(
        mt(isRtl, `بدء استعادة ${subset.length.toLocaleString()} ملف إلى مجلداتها الأصلية...`, `Starting restore of ${subset.length.toLocaleString()} file(s) to original folders...`),
        'info'
      );
    }
    try {
      const doneCount = await mobileEngine.downloadAllCloudFiles(null, subset);
      triggerHaptic(45);
      if (notifyToast) {
        notifyToast(
          mt(isRtl, `✓ تمت استعادة ${doneCount.toLocaleString()} ملف بنجاح`, `✓ Restored ${doneCount.toLocaleString()} file(s)`),
          'success'
        );
      }
    } catch (err) {
      if (!err?.isCancelled && notifyToast) {
        notifyToast(err?.message || mt(isRtl, 'تعذر إتمام الاستعادة', 'Restore failed'), 'warn');
      }
    }
  }, [uploadedFiles, isRtl, notifyToast]);

  const scannedFolders = useMemo(
    () => mobileEngine.groupScannedItemsByFolder?.(deviceScan) || [],
    [deviceScan]
  );

  const selectedFolderPayload = useMemo(() => {
    const items = [];
    let totalBytes = 0;
    for (const f of scannedFolders) {
      if (selectedFolders.has(f.key)) {
        for (const it of f.items) items.push(it);
        totalBytes += f.totalBytes;
      }
    }
    return { items, count: items.length, totalMB: Math.round((totalBytes / 1048576) * 10) / 10 };
  }, [scannedFolders, selectedFolders]);

  const restoreCategoryStats = useMemo(() => {
    const stats = { image: 0, video: 0, music: 0, voice: 0, doc: 0 };
    for (const f of uploadedFiles) {
      const t = f.type || mobileEngine.classifyFileType(f.name);
      if (t === 'image') stats.image += 1;
      else if (t === 'video') stats.video += 1;
      else if (t === 'audio') {
        if (mobileEngine.isVoiceRecording?.(f)) stats.voice += 1;
        else stats.music += 1;
      } else stats.doc += 1;
    }
    return stats;
  }, [uploadedFiles]);

  const renderScopeSelectorAndFolders = (mode) => {
    if (!runtimeInfo.isAndroidNative || !deviceScan?.permissionGranted) return null;
    const isMove = mode === 'move';
    return (
      <>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <button
            type="button"
            onClick={() => { triggerHaptic(10); setTransferScope('all'); }}
            style={{
              padding: '10px 8px',
              borderRadius: 12,
              border: `1.5px solid ${transferScope === 'all' ? 'var(--m-accent)' : 'var(--m-border-subtle)'}`,
              background: transferScope === 'all' ? 'var(--m-accent-soft)' : 'var(--m-bg-surface-2)',
              color: transferScope === 'all' ? 'var(--m-accent)' : 'var(--m-text-secondary)',
              fontSize: 12,
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            {isMove
              ? mt(isRtl, `📱 نقل كامل (${deviceScan.count})`, `📱 Full Phone (${deviceScan.count})`)
              : mt(isRtl, `📱 نسخ كامل (${deviceScan.count})`, `📱 Full Backup (${deviceScan.count})`)}
          </button>
          <button
            type="button"
            onClick={() => { triggerHaptic(10); setTransferScope('folders'); }}
            style={{
              padding: '10px 8px',
              borderRadius: 12,
              border: `1.5px solid ${transferScope === 'folders' ? 'var(--m-accent)' : 'var(--m-border-subtle)'}`,
              background: transferScope === 'folders' ? 'var(--m-accent-soft)' : 'var(--m-bg-surface-2)',
              color: transferScope === 'folders' ? 'var(--m-accent)' : 'var(--m-text-secondary)',
              fontSize: 12,
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            {mt(isRtl, `📁 اختيار مجلدات (${scannedFolders.length})`, `📁 Pick Folders (${scannedFolders.length})`)}
          </button>
        </div>

        {transferScope === 'all' ? (
          <>
            {renderScanBreakdownCard(
              isMove
                ? 'سيتم رفع المعرض والتحميلات والمستندات والملفات إلى Drive ثم حذف النسخ المحلية لتوفير هذه المساحة.'
                : 'سيتم نسخ كل الصور والفيديوهات والتحميلات والمستندات والملفات إلى Drive مع إبقائها على هاتفك.',
              isMove
                ? 'Uploads photos, videos, downloads, APKs, archives & docs to Drive, then clears local copies.'
                : 'Copies photos, videos, downloads, APKs, archives & docs to Drive while keeping local copies.'
            )}
            <MobileButton variant="primary" fullWidth onClick={() => executeNativeFullBatch(mode)}>
              {isMove
                ? mt(isRtl, `ابدأ النقل الكامل والمسح الآن (${deviceScan.count})`, `Move All & Free Space (${deviceScan.count})`)
                : mt(isRtl, `نسخ كل الهاتف الآن (${deviceScan.count} ملف)`, `Backup Entire Phone (${deviceScan.count})`)}
            </MobileButton>
          </>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--m-text-secondary)' }}>
                {isMove
                  ? mt(isRtl, 'اختر المجلدات لنقلها كاملة:', 'Select folders to move completely:')
                  : mt(isRtl, 'اختر المجلدات لنسخها كاملة:', 'Select folders to copy completely:')}
              </span>
              <button
                type="button"
                onClick={() => {
                  if (selectedFolders.size === scannedFolders.length) setSelectedFolders(new Set());
                  else setSelectedFolders(new Set(scannedFolders.map((f) => f.key)));
                }}
                style={{ background: 'none', border: 'none', color: 'var(--m-accent)', fontSize: 11.5, fontWeight: 800, cursor: 'pointer' }}
              >
                {selectedFolders.size === scannedFolders.length ? mt(isRtl, 'إلغاء الكل', 'Clear') : mt(isRtl, 'تحديد الكل', 'Select All')}
              </button>
            </div>
            <div style={{ maxHeight: 220, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
              {scannedFolders.map((folder) => {
                const checked = selectedFolders.has(folder.key);
                return (
                  <button
                    key={folder.key}
                    type="button"
                    onClick={() => {
                      triggerHaptic(8);
                      setSelectedFolders((prev) => {
                        const next = new Set(prev);
                        if (next.has(folder.key)) next.delete(folder.key);
                        else next.add(folder.key);
                        return next;
                      });
                    }}
                    style={{
                      width: '100%',
                      padding: '9px 11px',
                      borderRadius: 11,
                      border: `1.5px solid ${checked ? 'var(--m-accent)' : 'var(--m-border-subtle)'}`,
                      background: checked ? 'var(--m-accent-soft)' : 'var(--m-bg-surface-2)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      cursor: 'pointer',
                      textAlign: 'start',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                      <span style={{ fontSize: 15 }}>{checked ? '☑️' : '⬜'}</span>
                      <span dir="ltr" style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--m-text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        📁 {folder.name}
                      </span>
                    </div>
                    <span className="m-tabular" dir="ltr" style={{ fontSize: 11, fontWeight: 700, color: 'var(--m-text-secondary)', flexShrink: 0 }}>
                      {folder.count} • {folder.totalMB} MB
                    </span>
                  </button>
                );
              })}
            </div>
            <MobileButton
              variant="primary"
              fullWidth
              disabled={selectedFolderPayload.count === 0}
              onClick={() => executeNativeFullBatch(mode, selectedFolderPayload.items)}
            >
              {selectedFolderPayload.count > 0
                ? mt(
                    isRtl,
                    `${isMove ? 'نقل ومسح المحدد' : 'نسخ المجلدات المحددة'} (${selectedFolderPayload.count} ملف • ${selectedFolderPayload.totalMB} MB)`,
                    `${isMove ? 'Move' : 'Copy'} Selected (${selectedFolderPayload.count} • ${selectedFolderPayload.totalMB} MB)`
                  )
                : mt(isRtl, 'اختر مجلداً واحداً على الأقل', 'Select at least 1 folder')}
            </MobileButton>
          </div>
        )}
      </>
    );
  };

  const handleStartAnyFilesUpload = useCallback((mode = 'copy') => {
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
    transferModeRef.current = mode;
    setShowMoveSheet(false);
    setShowCopySheet(false);
    anyFilesInputRef.current?.click();
  }, [accounts, isRtl, notifyToast]);

  const handleCopyIosLink = useCallback(async () => {
    triggerHaptic(18);
    const link = `${mobileEngine.getPlatformRuntime?.().pwaUrl || 'https://samer20032020-dev.github.io/aurasync/mobile/'}?mobile=1`;
    try {
      await navigator.clipboard.writeText(link);
      if (notifyToast) {
        notifyToast(mt(isRtl, '✓ تم نسخ رابط الآيفون والويب', '✓ iPhone & Web link copied'), 'success');
      }
    } catch (_) {
      window.open(link, '_blank', 'noopener');
    }
  }, [isRtl, notifyToast]);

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
      <input
        ref={folderInputRef}
        type="file"
        multiple
        webkitdirectory=""
        directory=""
        style={{ display: 'none' }}
        onChange={handleSelectedFilesUpload}
      />

      {/* ─── SECTION 1: COMPACT CLOUD ACCOUNT STRIP ─── */}
      <MobileCard padding="12px 14px">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: 1 }}>
            <div
              style={{
                width: 40,
                height: 40,
                borderRadius: 12,
                background: hasAccounts ? 'var(--m-bg-surface-2)' : 'var(--m-accent-soft)',
                border: `1px solid ${hasAccounts ? 'var(--m-border-subtle)' : 'var(--m-accent-border)'}`,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              {activeAccount ? (
                <MobileCloudIcon provider={activeAccount.provider} size={21} />
              ) : (
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="var(--m-accent)" strokeWidth="2.1" aria-hidden="true">
                  <path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z" />
                </svg>
              )}
            </div>
            <div style={{ minWidth: 0, flex: 1, textAlign: 'start' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 13.5, fontWeight: 800, color: 'var(--m-text-primary)' }}>
                  {activeAccount ? (activeAccount.label || activeCloudLabel) : mt(isRtl, 'اربط حسابك السحابي', 'Connect Your Cloud')}
                </span>
                <MobileStatusPill tone={heroStatus.tone} dot>
                  {heroStatus.label}
                </MobileStatusPill>
              </div>
              <div
                dir="ltr"
                style={{
                  fontSize: 11.5,
                  color: 'var(--m-text-secondary)',
                  marginTop: 2,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  textAlign: isRtl ? 'right' : 'left',
                }}
              >
                {activeAccount
                  ? `${activeAccount.email}${storageInfo.nativeSupported && storageInfo.freeGB ? ` • ${mt(isRtl, `مساحة حرة ${storageInfo.freeGB} GB`, `${storageInfo.freeGB} GB free`)}` : ''}`
                  : mt(isRtl, 'Google Drive / OneDrive / Dropbox', 'Google Drive / OneDrive / Dropbox')}
              </div>
            </div>
          </div>

          <MobileButton
            variant={hasAccounts ? 'secondary' : 'primary'}
            onClick={() => {
              triggerHaptic(15);
              if (hasAccounts) setShowAccountsSheet(true);
              else openAddCloudSheet();
            }}
          >
            {hasAccounts ? mt(isRtl, 'الحسابات', 'Accounts') : mt(isRtl, 'ربط الآن', 'Connect')}
          </MobileButton>
        </div>

        {ensuringFolderProvider && (
          <div style={{ marginTop: 10, fontSize: 11.5, fontWeight: 700, color: 'var(--m-accent)', textAlign: 'start' }}>
            {mt(isRtl, `جاري تجهيز مجلد ${AURASYNC_MOBILE_FOLDER}...`, `Preparing ${AURASYNC_MOBILE_FOLDER}…`)}
          </div>
        )}

        {folderCheckError && !ensuringFolderProvider && (
          <div style={{ marginTop: 10, fontSize: 11.5, fontWeight: 600, color: 'var(--m-danger)', textAlign: 'start' }}>
            {folderCheckError}
          </div>
        )}
      </MobileCard>

      {/* ─── PERSISTENT LAST COMPLETED OPERATION BADGE ─── */}
      {lastTransfer && !isBackingUpGallery && !galleryDone && (
        <MobileCard
          padding="11px 13px"
          style={{
            background: 'var(--m-success-soft)',
            borderColor: 'var(--m-success-border)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: 1, textAlign: 'start' }}>
              <span
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: 9,
                  background: 'var(--m-success)',
                  color: '#fff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 14,
                  fontWeight: 900,
                  flexShrink: 0,
                }}
              >
                ✓
              </span>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: 12.5, fontWeight: 900, color: 'var(--m-success)' }}>
                  {lastTransfer.mode === 'move'
                    ? mt(isRtl, 'آخر عملية: نقل ومسح مكتمل 100%', 'Last Done: Full Move (100%)')
                    : lastTransfer.mode === 'restore'
                    ? mt(isRtl, 'آخر عملية: استعادة كاملة مكتملة 100%', 'Last Done: Full Restore (100%)')
                    : mt(isRtl, 'آخر عملية: نسخ احتياطي مكتمل 100%', 'Last Done: Full Backup (100%)')}
                </div>
                <div style={{ fontSize: 11, color: 'var(--m-text-secondary)', marginTop: 2 }}>
                  {mt(
                    isRtl,
                    `اكتمل ${lastTransfer.succeeded}/${lastTransfer.total} ملف${lastTransfer.mode === 'move' && lastTransfer.freedMB > 0 ? ` • حُرر ${lastTransfer.freedMB} MB` : ''} • ${new Date(lastTransfer.completedAt).toLocaleTimeString('ar', { hour: '2-digit', minute: '2-digit' })}`,
                    `${lastTransfer.succeeded}/${lastTransfer.total} files done${lastTransfer.mode === 'move' && lastTransfer.freedMB > 0 ? ` • ${lastTransfer.freedMB} MB freed` : ''} • ${new Date(lastTransfer.completedAt).toLocaleTimeString('en', { hour: '2-digit', minute: '2-digit' })}`
                  )}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => mobileEngine.clearLastCompletedTransfer?.()}
              aria-label={mt(isRtl, 'إخفاء الشارة', 'Dismiss')}
              style={{
                background: 'transparent',
                border: 'none',
                color: 'var(--m-text-muted)',
                fontSize: 14,
                fontWeight: 800,
                cursor: 'pointer',
                padding: '4px 6px',
                flexShrink: 0,
              }}
            >
              ✕
            </button>
          </div>
        </MobileCard>
      )}

      {/* ─── ACTIVE PROGRESS OR RESULT BANNER ─── */}
      {(isBackingUpGallery || (galleryDone && !isBackingUpGallery)) && (
        <MobileCard
          padding="14px"
          style={galleryDone && !isBackingUpGallery ? {
            background: 'var(--m-success-soft)',
            borderColor: 'var(--m-success-border)',
          } : undefined}
        >
          {isBackingUpGallery ? (
            <div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 8 }}>
                <span
                  dir="ltr"
                  style={{
                    flex: 1,
                    minWidth: 0,
                    fontSize: 12,
                    fontWeight: 700,
                    color: 'var(--m-text-primary)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    textAlign: 'start',
                  }}
                >
                  {transferMode === 'move'
                    ? mt(isRtl, `جاري النقل والمسح: ${galleryCurrentFile}`, `Moving: ${galleryCurrentFile}`)
                    : galleryCurrentFile}
                </span>
                <span className="m-tabular" dir="ltr" style={{ fontSize: 13, fontWeight: 800, color: 'var(--m-accent)' }}>
                  {galleryProgress}%
                </span>
              </div>
              <MobileProgressBar value={galleryProgress} tone="accent" height={8} />
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, textAlign: 'start' }}>
              <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--m-success)', lineHeight: 1.5 }}>
                {transferMode === 'move' && moveResult
                  ? (moveResult.deletedCount > 0
                    ? mt(
                        isRtl,
                        `✓ تم نقل ${moveResult.uploadedCount} ملف إلى Drive ومسح ${moveResult.deletedCount} من الهاتف — وفّرت ${moveResult.freedMB} MB!`,
                        `✓ Moved ${moveResult.uploadedCount} file(s) & deleted ${moveResult.deletedCount} locally — freed ${moveResult.freedMB} MB!`
                      )
                    : mt(
                        isRtl,
                        `✓ تم حفظ ${moveResult.uploadedCount} ملف (${moveResult.uploadedMB} MB) بأمان في Drive. يمكنك الآن حذفها من تطبيق الصور لتوفير المساحة.`,
                        `✓ Saved ${moveResult.uploadedCount} file(s) (${moveResult.uploadedMB} MB) to Drive. You may now remove them from Photos to free space.`
                      ))
                  : mt(
                      isRtl,
                      `✓ تم نسخ ${galleryStats.total.toLocaleString()} ملف بأمان إلى ${AURASYNC_MOBILE_FOLDER} (باقية أيضاً على هاتفك)`,
                      `✓ Copied ${galleryStats.total.toLocaleString()} file(s) to ${AURASYNC_MOBILE_FOLDER} (kept on device too)`
                    )}
              </div>

              {moveResult?.needsAllFilesAccess && window.AuraSyncAndroid?.requestAllFilesPermission && (
                <MobileButton
                  variant="secondary"
                  fullWidth
                  onClick={() => window.AuraSyncAndroid.requestAllFilesPermission()}
                >
                  {mt(isRtl, 'تفعيل صلاحية المسح التلقائي لكل الملفات', 'Enable All-Files Auto Cleanup Permission')}
                </MobileButton>
              )}

              {onNavigateTab && (
                <MobileButton variant="secondary" fullWidth onClick={() => onNavigateTab('files')}>
                  {mt(isRtl, 'عرض ملفاتي في السحابة', 'View in My Files')}
                </MobileButton>
              )}
            </div>
          )}
        </MobileCard>
      )}

      {/* ─── SECTION 2: THE 3 CORE HERO BUTTONS ─── */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {/* HERO BUTTON 1: Move Gallery & All Files to Drive + Free Space */}
        <button
          type="button"
          disabled={isBackingUpGallery}
          onClick={handleOpenMoveAndFreeSpace}
          className="m-card m-press"
          style={{
            width: '100%',
            padding: '18px 16px',
            display: 'flex',
            alignItems: 'center',
            gap: 14,
            textAlign: 'start',
            cursor: isBackingUpGallery ? 'wait' : 'pointer',
            background: isDark
              ? 'linear-gradient(135deg, rgba(245, 158, 11, 0.14), rgba(244, 63, 94, 0.10))'
              : 'linear-gradient(135deg, #FFF7ED, #FFF1F2)',
            border: '1.5px solid rgba(245, 158, 11, 0.38)',
          }}
        >
          <div
            style={{
              width: 52,
              height: 52,
              borderRadius: 16,
              background: 'linear-gradient(135deg, #F59E0B, #EF4444)',
              color: '#ffffff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
              boxShadow: '0 8px 20px rgba(245, 158, 11, 0.28)',
            }}
          >
            <svg viewBox="0 0 24 24" width="25" height="25" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 3v12" />
              <polyline points="7 8 12 3 17 8" />
              <path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
            </svg>
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 15.5, fontWeight: 800, color: 'var(--m-text-primary)', lineHeight: 1.3 }}>
                {mt(isRtl, 'نقل كل المعرض والملفات وتفريغ الهاتف', 'Move All to Drive & Free Space')}
              </span>
            </div>
            <p style={{ margin: '5px 0 0', fontSize: 12, color: 'var(--m-text-secondary)', lineHeight: 1.55 }}>
              {mt(
                isRtl,
                'يرفع صورك وفيديوهاتك وملفاتك إلى السحابة ثم يمسحها من الهاتف لتوفير المساحة.',
                'Uploads all photos, videos & files safely to Drive, then clears them to free storage.'
              )}
            </p>
          </div>
        </button>

        {/* HERO BUTTON 2: Copy Everything to Drive & Keep on Phone */}
        <button
          type="button"
          disabled={isBackingUpGallery}
          onClick={handleStartGalleryBackup}
          className="m-card m-press"
          style={{
            width: '100%',
            padding: '18px 16px',
            display: 'flex',
            alignItems: 'center',
            gap: 14,
            textAlign: 'start',
            cursor: isBackingUpGallery ? 'wait' : 'pointer',
            background: isDark
              ? 'linear-gradient(135deg, rgba(59, 130, 246, 0.16), rgba(99, 102, 241, 0.12))'
              : 'linear-gradient(135deg, #EFF6FF, #EEF2FF)',
            border: '1.5px solid rgba(59, 130, 246, 0.40)',
          }}
        >
          <div
            style={{
              width: 52,
              height: 52,
              borderRadius: 16,
              background: 'linear-gradient(135deg, #3B82F6, #6366F1)',
              color: '#ffffff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
              boxShadow: '0 8px 20px rgba(59, 130, 246, 0.28)',
            }}
          >
            <svg viewBox="0 0 24 24" width="25" height="25" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z" />
              <polyline points="16 14 12 10 8 14" />
              <line x1="12" y1="10" x2="12" y2="19" />
            </svg>
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 15.5, fontWeight: 800, color: 'var(--m-text-primary)', lineHeight: 1.3 }}>
              {mt(isRtl, 'نسخ كل شي إلى Drive مع البقاء بالهاتف', 'Copy Everything & Keep on Phone')}
            </div>
            <p style={{ margin: '5px 0 0', fontSize: 12, color: 'var(--m-text-secondary)', lineHeight: 1.55 }}>
              {mt(
                isRtl,
                'نسخة احتياطية كاملة في السحابة مع بقاء جميع الصور والفيديوهات والملفات في هاتفك أيضاً.',
                'Backs up everything to Drive while keeping original photos and files intact on your phone.'
              )}
            </p>
          </div>
        </button>

        {/* HERO BUTTON 3: Smart Restore & Download Back to Phone (iPhone + Android) */}
        <button
          type="button"
          onClick={() => {
            triggerHaptic(20);
            if (uploadedFiles.length > 0) {
              setShowRestoreSheet(true);
            } else if (onNavigateTab) {
              onNavigateTab('files');
            }
          }}
          className="m-card m-press"
          style={{
            width: '100%',
            padding: '18px 16px',
            display: 'flex',
            alignItems: 'center',
            gap: 14,
            textAlign: 'start',
            cursor: 'pointer',
            background: isDark
              ? 'linear-gradient(135deg, rgba(16, 185, 129, 0.14), rgba(6, 182, 212, 0.10))'
              : 'linear-gradient(135deg, #ECFDF5, #ECFEFF)',
            border: '1.5px solid rgba(16, 185, 129, 0.36)',
          }}
        >
          <div
            style={{
              width: 52,
              height: 52,
              borderRadius: 16,
              background: 'linear-gradient(135deg, #10B981, #06B6D4)',
              color: '#ffffff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
              boxShadow: '0 8px 20px rgba(16, 185, 129, 0.25)',
            }}
          >
            <svg viewBox="0 0 24 24" width="25" height="25" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="7 10 12 15 17 10" />
              <line x1="12" y1="15" x2="12" y2="3" />
            </svg>
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span style={{ fontSize: 15.5, fontWeight: 800, color: 'var(--m-text-primary)', lineHeight: 1.3 }}>
                {mt(isRtl, 'استعادة وتصفح ملفاتك من Drive', 'Restore & Download to Phone')}
              </span>
              {uploadedFiles.length > 0 && (
                <MobileStatusPill tone="success">
                  <span className="m-tabular">{uploadedFiles.length}</span>
                </MobileStatusPill>
              )}
            </div>
            <p style={{ margin: '5px 0 0', fontSize: 12, color: 'var(--m-text-secondary)', lineHeight: 1.55 }}>
              {mt(
                isRtl,
                'افتح صورك وملفاتك المحفوظة في السحابة، استرجعها لهاتفك أو شاركها بنقرة واحدة.',
                'View cloud photos & files, restore any item back to your phone, or share instantly.'
              )}
            </p>
          </div>
        </button>
      </div>

      {/* ─── COMPACT IPHONE / WEB PWA ACCESS CARD ─── */}
      {!runtimeInfo.isStandalonePWA && (
        <MobileCard padding="12px 14px" style={{ background: 'var(--m-bg-surface-2)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <div style={{ minWidth: 0, flex: 1, textAlign: 'start' }}>
              <div style={{ fontSize: 12.5, fontWeight: 800, color: 'var(--m-text-primary)' }}>
                {mt(isRtl, '🍎 موقع الآيفون والويب (بدون تحميل متجر)', '🍎 iPhone & Web Access (PWA)')}
              </div>
              <div style={{ fontSize: 11, color: 'var(--m-text-secondary)', marginTop: 2, lineHeight: 1.45 }}>
                {mt(
                  isRtl,
                  'افتح الرابط في Safari على الآيفون واضغط مشاركة ← إضافة للشاشة الرئيسية',
                  'Open in iPhone Safari → Share → Add to Home Screen'
                )}
              </div>
            </div>
            <MobileButton variant="secondary" onClick={handleCopyIosLink}>
              {mt(isRtl, 'نسخ الرابط', 'Copy Link')}
            </MobileButton>
          </div>
        </MobileCard>
      )}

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

      {/* ─── MOVE & FREE SPACE CONFIRMATION SHEET (ACTION 1) ─── */}
      <MobileBottomSheet
        open={showMoveSheet}
        onClose={() => setShowMoveSheet(false)}
        title={mt(isRtl, 'نقل المعرض والملفات ومسحها', 'Move to Drive & Free Space')}
        subtitle={mt(isRtl, 'لن يُمسح أي ملف قبل تأكيد حفظه 100% في السحابة', 'No file is deleted until 100% verified in Cloud')}
        closeLabel={mt(isRtl, 'إغلاق', 'Close')}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, textAlign: 'start' }}>
          {runtimeInfo.isAndroidNative ? (
            deviceScan && deviceScan.permissionGranted ? (
              renderScopeSelectorAndFolders('move')
            ) : (
              <MobileButton
                variant="secondary"
                fullWidth
                onClick={() => {
                  window.AuraSyncAndroid?.requestStoragePermissions?.();
                  if (window.AuraSyncAndroid?.requestAllFilesPermission) {
                    window.AuraSyncAndroid.requestAllFilesPermission();
                  }
                  setShowMoveSheet(false);
                }}
              >
                {mt(isRtl, 'منح صلاحية الوصول للمعرض والملفات', 'Grant Photos & All-Files Permission')}
              </MobileButton>
            )
          ) : (
            <div style={{ fontSize: 12.5, color: 'var(--m-text-secondary)', lineHeight: 1.6 }}>
              {mt(
                isRtl,
                'على الآيفون والويب: اختر صورك أو مجلداتك لحفظها فوراً في Drive ثم حذفها بأمان من تطبيق الصور لتوفير المساحة.',
                'On iPhone & Web: pick Photos or whole Folders to upload safely to Drive, then clear local copies.'
              )}
            </div>
          )}

          <MobileButton
            variant={runtimeInfo.isAndroidNative ? 'secondary' : 'primary'}
            fullWidth
            onClick={() => {
              transferModeRef.current = 'move';
              setShowMoveSheet(false);
              galleryInputRef.current?.click();
            }}
          >
            {mt(isRtl, 'اختيار من ألبوم الصور والفيديو', 'Choose from Photo Library')}
          </MobileButton>

          <MobileButton
            variant="secondary"
            fullWidth
            onClick={() => {
              transferModeRef.current = 'move';
              setShowMoveSheet(false);
              folderInputRef.current?.click();
            }}
          >
            {mt(isRtl, '📁 اختيار مجلد كامل من الجهاز', '📁 Pick Whole Folder from Device')}
          </MobileButton>

          <MobileButton variant="secondary" fullWidth onClick={() => handleStartAnyFilesUpload('move')}>
            {mt(isRtl, 'اختيار ملفات أو مستندات محددة', 'Choose Files / Documents')}
          </MobileButton>
        </div>
      </MobileBottomSheet>

      {/* ─── COPY EVERYTHING & KEEP BOTH SHEET (ACTION 2) ─── */}
      <MobileBottomSheet
        open={showCopySheet}
        onClose={() => setShowCopySheet(false)}
        title={mt(isRtl, 'نسخ إلى Drive (يبقى بالهاتف)', 'Copy Everything & Keep on Phone')}
        subtitle={mt(isRtl, 'حفظ مزدوج بدون مسح أي ملف من هاتفك', 'Zero-Deletion backup — keeps local copies')}
        closeLabel={mt(isRtl, 'إغلاق', 'Close')}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {runtimeInfo.isAndroidNative && deviceScan?.permissionGranted
            ? renderScopeSelectorAndFolders('copy')
            : runtimeInfo.isAndroidNative && (
                <MobileButton variant="primary" fullWidth onClick={() => executeNativeFullBatch('copy')}>
                  {mt(isRtl, 'فحص ونسخ كل المعرض والملفات', 'Scan & Copy Entire Phone')}
                </MobileButton>
              )}
          <MobileButton
            variant={runtimeInfo.isAndroidNative ? 'secondary' : 'primary'}
            fullWidth
            onClick={() => {
              transferModeRef.current = 'copy';
              setShowCopySheet(false);
              galleryInputRef.current?.click();
            }}
          >
            {mt(isRtl, 'نسخ الصور والفيديوهات من المعرض', 'Select Photos & Videos')}
          </MobileButton>
          <MobileButton
            variant="secondary"
            fullWidth
            onClick={() => {
              transferModeRef.current = 'copy';
              setShowCopySheet(false);
              folderInputRef.current?.click();
            }}
          >
            {mt(isRtl, '📁 نسخ مجلد كامل من الجهاز', '📁 Copy Whole Folder')}
          </MobileButton>
          <MobileButton variant="secondary" fullWidth onClick={() => handleStartAnyFilesUpload('copy')}>
            {mt(isRtl, 'نسخ أي ملفات أو مستندات', 'Select Files & Documents')}
          </MobileButton>
        </div>
      </MobileBottomSheet>

      {/* ─── QUICK CATEGORY RESTORE SHEET (ACTION 3) ─── */}
      <MobileBottomSheet
        open={showRestoreSheet}
        onClose={() => setShowRestoreSheet(false)}
        title={mt(isRtl, 'استعادة وتنزيل من السحابة', 'Restore & Download by Category')}
        subtitle={mt(isRtl, 'كل صورة وأغنية وملف يعود تلقائياً لمجلده الأصلي (مع فصل التسجيلات عن الأغاني)', 'Restores into original folders & keeps voice recordings separate from Music')}
        closeLabel={mt(isRtl, 'إغلاق', 'Close')}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
          {runtimeInfo.isAndroidNative && !restoreAllFilesOk && (
            <div style={{ padding: '9px 11px', borderRadius: 11, background: 'var(--m-warning-soft)', border: '1px solid var(--m-warning-border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--m-warning)', lineHeight: 1.45, textAlign: 'start' }}>
                {mt(isRtl, 'لإرجاع كل ملف لنفس مجلده الأصلي بالملي (مثل ألبومات 1..10 والموسيقى والتنزيلات)، فعّل إذن الوصول لجميع الملفات:', 'Enable All-Files Access to restore every file to its exact original folder (1..10, Music, Downloads):')}
              </span>
              <button
                type="button"
                onClick={() => window.AuraSyncAndroid?.requestAllFilesPermission?.()}
                style={{ flexShrink: 0, padding: '6px 10px', borderRadius: 9, border: 'none', background: 'var(--m-warning)', color: '#fff', fontSize: 11, fontWeight: 800, cursor: 'pointer' }}
              >
                {mt(isRtl, 'تفعيل', 'Grant')}
              </button>
            </div>
          )}
          {[
            { key: 'music', icon: '🎵', ar: 'استعادة الموسيقى والأغاني فقط', en: 'Restore Music & Songs Only', count: restoreCategoryStats.music },
            { key: 'voice', icon: '🎙️', ar: 'استعادة التسجيلات الصوتية والمكالمات', en: 'Restore Voice Notes & Calls', count: restoreCategoryStats.voice },
            { key: 'image', icon: '🖼️', ar: 'استعادة كل الصور لألبوماتها الأصلية', en: 'Restore Photos to Original Albums', count: restoreCategoryStats.image },
            { key: 'video', icon: '🎬', ar: 'استعادة كل الفيديوهات', en: 'Restore All Videos', count: restoreCategoryStats.video },
            { key: 'doc',   icon: '📄', ar: 'استعادة كل المستندات والملفات', en: 'Restore All Docs & APKs', count: restoreCategoryStats.doc },
            { key: 'all',   icon: '☁️', ar: 'استعادة جميع الملفات بالكامل', en: 'Restore Everything', count: uploadedFiles.length },
          ]
            .filter((row) => row.count > 0)
            .map((row) => (
              <MobileButton
                key={row.key}
                variant={row.key === 'all' ? 'primary' : 'secondary'}
                fullWidth
                onClick={() => executeQuickCategoryRestore(row.key)}
              >
                {row.icon} {mt(isRtl, row.ar, row.en)} ({row.count.toLocaleString()})
              </MobileButton>
            ))}

          {onNavigateTab && (
            <MobileButton
              variant="ghost"
              fullWidth
              onClick={() => {
                setShowRestoreSheet(false);
                onNavigateTab('files');
              }}
            >
              {mt(isRtl, '🔍 تصفح وتحديد ملفات معينة في (ملفاتي)', '🔍 Browse & Select in My Files')}
            </MobileButton>
          )}

          {runtimeInfo.isAndroidNative && (
            <MobileButton
              variant="secondary"
              fullWidth
              onClick={() => {
                triggerHaptic(20);
                const res = mobileEngine.organizeRestoredDownloads?.() || {};
                if (res.needsAllFilesAccess) {
                  window.AuraSyncAndroid?.requestAllFilesPermission?.();
                  if (notifyToast) {
                    notifyToast(mt(isRtl, 'فعّل إذن الوصول لجميع الملفات ثم أعد الضغط لفرز الملفات', 'Grant All-Files Access first'), 'warn', { force: true });
                  }
                  return;
                }
                const total = Number(res.movedMusic || 0) + Number(res.movedVoice || 0) + Number(res.movedPhotos || 0) + Number(res.movedVideos || 0);
                setShowRestoreSheet(false);
                if (notifyToast) {
                  notifyToast(
                    total > 0
                      ? mt(isRtl, `✓ تم فرز ${total} ملف: ${res.movedMusic || 0} أغنية، عزل ${res.movedVoice || 0} تسجيل، ${res.movedPhotos || 0} صورة`, `✓ Sorted ${total} file(s) out of Downloads`)
                      : mt(isRtl, 'مجلد Download/AuraSync منظم بالفعل', 'Download/AuraSync already organized'),
                    total > 0 ? 'success' : 'info',
                    { force: true }
                  );
                }
              }}
            >
              {mt(isRtl, '🧹 فرز وترتيب المستعاد سابقاً (فصل الأغاني عن التسجيلات)', '🧹 Sort Previous Restore (Fix Lark Player)')}
            </MobileButton>
          )}

          {runtimeInfo.isAndroidNative && (
            <MobileButton
              variant="secondary"
              fullWidth
              onClick={async () => {
                triggerHaptic(24);
                if (notifyToast) {
                  notifyToast(mt(isRtl, 'جاري فحص وتنظيف التكرارات والملفات التالفة...', 'Cleaning duplicate & broken files...'), 'info', { force: true });
                }
                const res = await mobileEngine.cleanupDuplicatesEverywhere?.();
                const totalRemoved = Number(res?.deletedDuplicates || 0) + Number(res?.deletedCorrupt || 0) + Number(res?.cloudDeletedDuplicates || 0);
                setShowRestoreSheet(false);
                if (notifyToast) {
                  notifyToast(
                    totalRemoved > 0
                      ? mt(
                          isRtl,
                          `✓ تم تنظيف ${res.deletedDuplicates || 0} نسخة مكررة + ${res.deletedCorrupt || 0} ملف تالف بالهاتف و${res.cloudDeletedDuplicates || 0} بالسحابة (${res.freedMB || 0} MB محررة)`,
                          `✓ Removed ${res.deletedDuplicates || 0} duplicates + ${res.deletedCorrupt || 0} broken on phone & ${res.cloudDeletedDuplicates || 0} on cloud`
                        )
                      : mt(isRtl, 'لا توجد نسخ مكررة أو ملفات تالفة حالياً ✓', 'No duplicates or broken files found ✓'),
                    totalRemoved > 0 ? 'success' : 'info',
                    { force: true }
                  );
                }
              }}
            >
              {mt(isRtl, '✨ حذف التكرارات والفيديوهات التالفة (هاتف + سحابة)', '✨ Remove Duplicate & Broken Restored Files')}
            </MobileButton>
          )}
        </div>
      </MobileBottomSheet>

      {/* ─── CONNECTED ACCOUNTS SHEET (CLEAN DRAWER) ─── */}
      <MobileBottomSheet
        open={showAccountsSheet}
        onClose={() => setShowAccountsSheet(false)}
        title={mt(isRtl, 'الحسابات السحابية', 'Cloud Accounts')}
        subtitle={mt(isRtl, `مجلد الوجهة: ${AURASYNC_MOBILE_FOLDER}`, `Target folder: ${AURASYNC_MOBILE_FOLDER}`)}
        closeLabel={mt(isRtl, 'إغلاق', 'Close')}
        footer={
          <MobileButton
            variant="primary"
            fullWidth
            onClick={() => {
              setShowAccountsSheet(false);
              openAddCloudSheet();
            }}
          >
            {mt(isRtl, '+ ربط سحابة أخرى', '+ Connect Another Cloud')}
          </MobileButton>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {accounts.map((acc) => {
            const isSelected = (settings.selectedCloud || accounts[0]?.id) === acc.id;
            return (
              <MobileCard
                key={acc.id}
                padding="12px 14px"
                style={{ borderColor: isSelected ? 'var(--m-accent)' : undefined }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <MobileCloudIcon provider={acc.provider} size={22} />
                  <div
                    onClick={() => {
                      mobileEngine.updateSettings({ selectedCloud: acc.id });
                      setSettings({ ...mobileEngine.settings });
                      if (notifyToast) notifyToast(mt(isRtl, `الوجهة النشطة: ${acc.email}`, `Active: ${acc.email}`), 'success');
                    }}
                    style={{ flex: 1, minWidth: 0, textAlign: 'start', cursor: 'pointer' }}
                  >
                    <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--m-text-primary)' }}>
                      {acc.label || acc.provider} {isSelected ? '✓' : ''}
                    </div>
                    <div dir="ltr" style={{ fontSize: 11.5, color: 'var(--m-text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', textAlign: 'start' }}>
                      {acc.email}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setShowAccountsSheet(false);
                      setConfirmDisconnectAccount(acc);
                    }}
                    aria-label={mt(isRtl, 'فصل الحساب', 'Remove account')}
                    className="m-press m-touch-target"
                    style={{
                      width: 40,
                      height: 40,
                      borderRadius: 10,
                      background: 'var(--m-danger-soft)',
                      border: '1px solid var(--m-danger-border)',
                      color: 'var(--m-danger)',
                      cursor: 'pointer',
                    }}
                  >
                    ✕
                  </button>
                </div>
              </MobileCard>
            );
          })}
        </div>
      </MobileBottomSheet>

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
