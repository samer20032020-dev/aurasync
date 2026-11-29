import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useTranslation } from '../../i18n';
import { mobileEngine, AURASYNC_MOBILE_FOLDER } from '../../mobile/mobileEngine';

export default function MobileCloudExplorer({
  theme = 'dark',
  onShowToast,
}) {
  const { language } = useTranslation();
  const isRtl = language === 'ar';
  const isDark = theme === 'dark';
  const fileInputRef = useRef(null);

  const [files, setFiles] = useState(() => mobileEngine.uploadedFiles || []);
  const [activeFilter, setActiveFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedFile, setSelectedFile] = useState(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);

  const [isSyncing, setIsSyncing] = useState(false);
  const [visibleCount, setVisibleCount] = useState(45);

  const triggerHaptic = useCallback((ms = 15) => {
    try {
      if (window.AuraSyncAndroid?.vibrate) window.AuraSyncAndroid.vibrate(ms);
      else if (navigator.vibrate) navigator.vibrate(ms);
    } catch (_) {}
  }, []);

  // Subscribe to engine file updates
  useEffect(() => {
    const unsub = mobileEngine.subscribe((event, data) => {
      if (event === 'files_updated') {
        setFiles(data);
      }
    });
    return unsub;
  }, []);

  // Handle file selection from phone & upload to active cloud provider
  const handleSelectFiles = async (e) => {
    const selected = e.target.files;
    if (!selected || selected.length === 0) return;

    const accounts = mobileEngine.accounts || [];
    if (accounts.length === 0) {
      triggerHaptic(25);
      if (fileInputRef.current) fileInputRef.current.value = '';
      if (onShowToast) {
        onShowToast(
          isRtl
            ? '⚠️ يرجى ربط حساب سحابي أولاً من الشاشة الرئيسية قبل رفع الملفات للسحابة!'
            : '⚠️ Please connect a cloud account first from the Home tab before uploading files!',
          'warn'
        );
      }
      return;
    }

    const fileArray = Array.from(selected);
    triggerHaptic(25);
    setIsUploading(true);
    setUploadProgress(5);

    try {
      const uploaded = await mobileEngine.uploadFilesReal(fileArray, (p) => {
        setUploadProgress(Math.max(5, Math.min(99, p?.percent ?? 10)));
      });
      setUploadProgress(100);
      if (fileInputRef.current) fileInputRef.current.value = '';
      if (onShowToast) {
        onShowToast(
          isRtl
            ? `✓ تم رفع ${uploaded.length} ملف بنجاح في مجلد ${AURASYNC_MOBILE_FOLDER} بالسحابة`
            : `✓ Uploaded ${uploaded.length} file(s) to ${AURASYNC_MOBILE_FOLDER} cloud folder`,
          'success'
        );
      }
    } catch (err) {
      if (onShowToast) {
        onShowToast(
          err?.message || (isRtl ? 'تعذّر رفع الملفات للسحابة' : 'Cloud upload failed'),
          'warn'
        );
      }
    } finally {
      setTimeout(() => {
        setIsUploading(false);
        setUploadProgress(0);
      }, 300);
    }
  };

  const handleRefreshCloudFiles = async () => {
    const accounts = mobileEngine.accounts || [];
    if (accounts.length === 0) {
      if (onShowToast) {
        onShowToast(isRtl ? 'يرجى ربط حساب سحابي أولاً' : 'Please connect a cloud account first', 'warn');
      }
      return;
    }
    triggerHaptic(15);
    setIsSyncing(true);
    try {
      const list = await mobileEngine.syncRemoteCloudFiles();
      if (onShowToast) {
        onShowToast(
          isRtl ? `✓ تم تحديث ${list.length} ملف من السحابة` : `✓ Synced ${list.length} cloud file(s)`,
          'success'
        );
      }
    } catch (err) {
      if (onShowToast) onShowToast(err?.message || (isRtl ? 'فشل جلب ملفات السحابة' : 'Cloud sync failed'), 'warn');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleDownloadFile = async (file) => {
    triggerHaptic(20);
    try {
      await mobileEngine.downloadCloudFile(file);
      if (onShowToast) {
        onShowToast(
          isRtl
            ? `تم تنزيل "${file.name}" إلى ذاكرة الهاتف بنجاح ✓`
            : `Saved "${file.name}" to phone storage ✓`,
          'success'
        );
      }
    } catch (err) {
      if (onShowToast) {
        onShowToast(
          err?.message || (isRtl ? `فشل تنزيل "${file.name}"` : `Failed to download "${file.name}"`),
          'warn'
        );
      }
    }
  };

  const handleShareFile = async (file) => {
    triggerHaptic(20);
    const shareUrl =
      file.provider === 'google' && file.cloudFileId
        ? `https://drive.google.com/file/d/${encodeURIComponent(file.cloudFileId)}/view`
        : (file.downloadUrl || '');
    try {
      if (window.AuraSyncAndroid?.triggerNativeShare) {
        window.AuraSyncAndroid.triggerNativeShare(file.name, shareUrl);
        if (onShowToast) {
          onShowToast(isRtl ? 'تم فتح خيارات المشاركة' : 'Share sheet opened', 'info');
        }
        return;
      }
      if (navigator.share) {
        await navigator.share({ title: file.name, url: shareUrl || undefined, text: file.name });
        return;
      }
      if (shareUrl && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        if (onShowToast) onShowToast(isRtl ? 'تم نسخ رابط الملف' : 'File link copied', 'success');
        return;
      }
    } catch (_) {}
    if (onShowToast) {
      onShowToast(isRtl ? 'تعذّرت مشاركة هذا الملف محلياً' : 'Share unavailable for this file', 'warn');
    }
  };

  const handleDeleteFile = async (fileId) => {
    triggerHaptic(30);
    try {
      await mobileEngine.deleteUploadedFile(fileId);
      setSelectedFile(null);
      if (onShowToast) {
        onShowToast(
          isRtl ? 'تم حذف الملف من السحابة' : 'File deleted from cloud',
          'info'
        );
      }
    } catch (err) {
      if (onShowToast) onShowToast(err?.message || (isRtl ? 'تعذّر حذف الملف' : 'Delete failed'), 'warn');
    }
  };

  // Memoized filtering & counts for instant rendering even with thousands of files on low-end devices
  const { filteredFiles, counts } = useMemo(() => {
    const q = searchQuery.toLowerCase();
    let photos = 0;
    let videos = 0;
    let docs = 0;
    const matched = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      if (f.type === 'image') photos++;
      else if (f.type === 'video') videos++;
      else if (f.type === 'doc') docs++;

      if (q && !(f.name || '').toLowerCase().includes(q)) continue;
      if (activeFilter === 'photos' && f.type !== 'image') continue;
      if (activeFilter === 'videos' && f.type !== 'video') continue;
      if (activeFilter === 'audio' && f.type !== 'audio') continue;
      if (activeFilter === 'docs' && f.type !== 'doc') continue;
      matched.push(f);
    }
    return { filteredFiles: matched, counts: { all: files.length, photos, videos, docs } };
  }, [files, searchQuery, activeFilter]);

  useEffect(() => {
    setVisibleCount(45);
  }, [activeFilter, searchQuery]);

  const colors = {
    card: isDark ? '#0f1428' : '#ffffff',
    border: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(226,232,240,0.9)',
    text: isDark ? '#f8fafc' : '#0f172a',
    textMuted: isDark ? '#94a3b8' : '#64748b',
    accent: isDark ? '#3b82f6' : '#2563eb',
    accentLight: isDark ? 'rgba(59,130,246,0.12)' : 'rgba(37,99,235,0.08)',
    tileBg: isDark ? 'rgba(255,255,255,0.04)' : '#f1f5f9',
  };

  const filterChips = [
    { id: 'all',    ar: 'الكل',       en: 'All',    count: counts.all },
    { id: 'photos', ar: 'الصور',      en: 'Photos', count: counts.photos },
    { id: 'videos', ar: 'الفيديوهات', en: 'Videos', count: counts.videos },
    { id: 'docs',   ar: 'المستندات',  en: 'Docs',   count: counts.docs },
  ];

  return (
    <div>
      {/* Hidden Native File Input */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/*,video/*,audio/*,.pdf,.doc,.docx,.zip"
        style={{ display: 'none' }}
        onChange={handleSelectFiles}
      />

      {/* ── Top Bar: Upload Button + Location Tag ─────────────────────── */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
        <div>
          <h2 style={{ fontSize: 18, fontWeight: 900, margin: 0, color: colors.text }}>
            {isRtl ? `ملفات السحابة (${AURASYNC_MOBILE_FOLDER})` : `Cloud Files (${AURASYNC_MOBILE_FOLDER})`}
          </h2>
          <span style={{ fontSize: 11, color: colors.textMuted }}>
            {isRtl
              ? `المجموع: ${files.length} ملف مرفوع من الهاتف`
              : `Total: ${files.length} file(s) uploaded from phone`}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            onClick={handleRefreshCloudFiles}
            disabled={isSyncing}
            title={isRtl ? 'مزامنة من السحابة' : 'Sync from Cloud'}
            style={{
              padding: '9px 11px', borderRadius: 14,
              background: colors.tileBg,
              border: `1px solid ${colors.border}`,
              color: colors.text, fontSize: 12, fontWeight: 700,
              cursor: isSyncing ? 'wait' : 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
              opacity: isSyncing ? 0.65 : 1,
            }}
          >
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2">
              <polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/>
              <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>
            </svg>
          </button>

          <button
            onClick={() => {
              triggerHaptic(20);
              if (fileInputRef.current) fileInputRef.current.click();
            }}
            style={{
              padding: '9px 16px', borderRadius: 14,
              background: 'linear-gradient(135deg, #2563eb, #3b82f6)',
              border: 'none', color: '#fff', fontSize: 12, fontWeight: 700,
              cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6,
              boxShadow: '0 4px 14px rgba(37,99,235,0.35)',
            }}
          >
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.5">
              <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
            </svg>
            <span>{isRtl ? 'رفع ملفات' : 'Upload'}</span>
          </button>
        </div>
      </div>

      {/* Uploading Progress Indicator */}
      {isUploading && (
        <div style={{
          padding: '12px 16px', borderRadius: 16, marginBottom: 14,
          background: isDark ? 'rgba(37,99,235,0.15)' : '#eff6ff',
          border: '1px solid rgba(59,130,246,0.3)',
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, fontWeight: 700, color: '#3b82f6', marginBottom: 6 }}>
            <span>{isRtl ? `جاري الرفع إلى مجلد ${AURASYNC_MOBILE_FOLDER}...` : `Uploading to ${AURASYNC_MOBILE_FOLDER}...`}</span>
            <span>{uploadProgress}%</span>
          </div>
          <div style={{ width: '100%', height: 4, borderRadius: 99, background: 'rgba(59,130,246,0.2)', overflow: 'hidden' }}>
            <div style={{ width: `${uploadProgress}%`, height: '100%', background: '#3b82f6', transition: 'width 0.2s ease' }}/>
          </div>
        </div>
      )}

      {/* ── Search Input ─────────────────────────────────────────────── */}
      <div style={{ position: 'relative', marginBottom: 12 }}>
        <div style={{ position: 'absolute', top: '50%', transform: 'translateY(-50%)', left: 14, pointerEvents: 'none' }}>
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke={colors.textMuted} strokeWidth="2">
            <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
          </svg>
        </div>
        <input
          type="text"
          placeholder={isRtl ? 'بحث في صور وملفات السحابة...' : 'Search uploaded cloud media...'}
          value={searchQuery}
          onChange={e => setSearchQuery(e.target.value)}
          style={{
            width: '100%', boxSizing: 'border-box',
            padding: '11px 16px 11px 40px',
            borderRadius: 14,
            background: isDark ? 'rgba(255,255,255,0.04)' : '#ffffff',
            border: `1px solid ${colors.border}`,
            color: colors.text, fontSize: 13, outline: 'none',
          }}
        />
      </div>

      {/* ── Filter Chips ─────────────────────────────────────────────── */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 16, overflowX: 'auto', paddingBottom: 4 }} className="no-scrollbar">
        {filterChips.map(chip => (
          <button
            key={chip.id}
            onClick={() => {
              triggerHaptic(10);
              setActiveFilter(chip.id);
            }}
            style={{
              padding: '6px 14px', borderRadius: 999,
              background: activeFilter === chip.id ? colors.accent : colors.card,
              border: `1px solid ${activeFilter === chip.id ? colors.accent : colors.border}`,
              color: activeFilter === chip.id ? '#fff' : colors.textMuted,
              fontSize: 12, fontWeight: activeFilter === chip.id ? 700 : 500,
              cursor: 'pointer', whiteSpace: 'nowrap',
              display: 'flex', alignItems: 'center', gap: 6,
            }}
          >
            <span>{isRtl ? chip.ar : chip.en}</span>
            <span style={{
              fontSize: 10, padding: '1px 6px', borderRadius: 999,
              background: activeFilter === chip.id ? 'rgba(255,255,255,0.25)' : colors.tileBg,
            }}>
              {chip.count}
            </span>
          </button>
        ))}
      </div>

      {/* ── Google Photos Style Media Gallery / Files Grid ───────────── */}
      {filteredFiles.length === 0 ? (
        /* Empty State */
        <div style={{
          borderRadius: 24, padding: '40px 20px', textAlign: 'center',
          background: colors.card,
          border: `1px dashed ${colors.border}`,
          marginTop: 10,
        }}>
          <div style={{
            width: 72, height: 72, borderRadius: 24,
            background: colors.accentLight,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            margin: '0 auto 16px',
          }}>
            <svg viewBox="0 0 24 24" width="36" height="36" fill="none" stroke={colors.accent} strokeWidth="2">
              <rect x="3" y="3" width="18" height="18" rx="2" ry="2"/>
              <circle cx="8.5" cy="8.5" r="1.5"/>
              <polyline points="21 15 16 10 5 21"/>
            </svg>
          </div>

          <h3 style={{ fontSize: 16, fontWeight: 800, margin: '0 0 8px', color: colors.text }}>
            {searchQuery ? (isRtl ? 'لا توجد نتائج للبحث' : 'No matching files') : (isRtl ? 'لا توجد ملفات مرفوعة بعد' : 'No uploaded files yet')}
          </h3>

          <p style={{ fontSize: 12, color: colors.textMuted, maxWidth: 300, margin: '0 auto 20px', lineHeight: 1.6 }}>
            {isRtl
              ? 'كل الصور والملفات التي ترفعها من هاتفك ستظهر هنا تلقائياً وتبقى محفوظة في مجلد aurasync-mobile بالسحابة.'
              : 'Photos, videos, and files you upload will appear here and stay safe inside your aurasync-mobile cloud folder.'}
          </p>

          <button
            onClick={() => {
              triggerHaptic(20);
              if (fileInputRef.current) fileInputRef.current.click();
            }}
            style={{
              padding: '12px 24px', borderRadius: 14,
              background: 'linear-gradient(135deg, #2563eb, #3b82f6)',
              border: 'none', color: '#fff', fontSize: 13, fontWeight: 700,
              cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 8,
              boxShadow: '0 4px 16px rgba(37,99,235,0.3)',
            }}
          >
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.5">
              <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
            </svg>
            <span>{isRtl ? 'اختر صور وملفات من الهاتف' : 'Choose Photos & Files'}</span>
          </button>
        </div>
      ) : (
        /* Progressive Windowed Grid for low-RAM potato phones */
        <>
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, 1fr)',
            gap: 6,
          }}>
            {filteredFiles.slice(0, visibleCount).map(file => {
              const isImage = file.type === 'image';
              const isVideo = file.type === 'video';

              return (
                <div
                  key={file.id}
                  onClick={() => {
                    triggerHaptic(12);
                    setSelectedFile(file);
                  }}
                  style={{
                    position: 'relative',
                    aspectRatio: '1 / 1',
                    borderRadius: 12,
                    background: colors.tileBg,
                    overflow: 'hidden',
                    cursor: 'pointer',
                    border: `1px solid ${colors.border}`,
                    contentVisibility: 'auto',
                    containIntrinsicSize: '120px',
                  }}
                >
                  {/* Image / Thumbnail Preview */}
                  {isImage && file.preview ? (
                    <img
                      src={file.preview}
                      alt={file.name}
                      loading="lazy"
                      decoding="async"
                      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                    />
                  ) : (
                  <div style={{
                    width: '100%', height: '100%',
                    display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
                    padding: 8, textAlign: 'center',
                  }}>
                    {isImage && (
                      <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="#3b82f6" strokeWidth="2">
                        <rect x="3" y="3" width="18" height="18" rx="2" ry="2"/>
                        <circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>
                      </svg>
                    )}
                    {isVideo && (
                      <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="#8b5cf6" strokeWidth="2">
                        <polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2" ry="2"/>
                      </svg>
                    )}
                    {!isImage && !isVideo && (
                      <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="#f59e0b" strokeWidth="2">
                        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>
                      </svg>
                    )}
                    <span style={{
                      fontSize: 10, color: colors.text, fontWeight: 700,
                      marginTop: 6, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '90%'
                    }}>
                      {file.name}
                    </span>
                  </div>
                )}

                {/* Cloud Sync badge in top corner */}
                <div style={{
                  position: 'absolute', top: 5, right: 5,
                  width: 16, height: 16, borderRadius: '50%',
                  background: 'rgba(16,185,129,0.9)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  color: '#fff', fontSize: 10,
                }}>
                  ✓
                </div>

                {/* Video Play Badge if video */}
                {isVideo && (
                  <div style={{
                    position: 'absolute', bottom: 5, left: 5,
                    padding: '2px 5px', borderRadius: 4,
                    background: 'rgba(0,0,0,0.65)', color: '#fff',
                    fontSize: 9, fontWeight: 700,
                    display: 'flex', alignItems: 'center', gap: 3,
                  }}>
                    ▶
                  </div>
                )}

                {/* Size tag */}
                <div style={{
                  position: 'absolute', bottom: 5, right: 5,
                  padding: '1px 5px', borderRadius: 4,
                  background: 'rgba(0,0,0,0.65)', color: '#fff',
                  fontSize: 8, fontWeight: 700,
                }}>
                  {file.sizeMB} MB
                </div>
              </div>
            );
          })}
          </div>
          {filteredFiles.length > visibleCount && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic(15);
                setVisibleCount((prev) => prev + 45);
              }}
              style={{
                width: '100%',
                marginTop: 12,
                padding: '11px',
                borderRadius: 14,
                background: colors.card,
                border: `1px solid ${colors.border}`,
                color: colors.accent,
                fontSize: 12,
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              {isRtl
                ? `عرض المزيد (${Math.min(45, filteredFiles.length - visibleCount)} متبقي: ${filteredFiles.length - visibleCount})`
                : `Show More (${filteredFiles.length - visibleCount} remaining)`}
            </button>
          )}
        </>
      )}

      {/* ── File Preview Modal / Sheet ───────────────────────────────── */}
      {selectedFile && (
        <div style={{
          position: 'fixed', inset: 0, zIndex: 85,
          background: 'rgba(0,0,0,0.78)',
          display: 'flex', alignItems: 'flex-end', justifyContent: 'center',
        }}>
          <div style={{
            width: '100%', maxWidth: 480,
            background: colors.card,
            borderTopLeftRadius: 28, borderTopRightRadius: 28,
            padding: '24px 20px',
            border: `1px solid ${colors.border}`,
            boxShadow: '0 -10px 40px rgba(0,0,0,0.4)',
            animation: 'slideUpSheet 0.28s cubic-bezier(0.16,1,0.3,1) both',
          }}>
            {/* Header */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
              <div style={{ overflow: 'hidden', paddingRight: 8 }}>
                <h3 style={{ fontSize: 15, fontWeight: 800, margin: 0, color: colors.text, textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap' }}>
                  {selectedFile.name}
                </h3>
                <span style={{ fontSize: 11, color: colors.textMuted }}>
                  {selectedFile.sizeMB} MB • مجلد {AURASYNC_MOBILE_FOLDER}
                </span>
              </div>
              <button
                onClick={() => setSelectedFile(null)}
                style={{
                  background: 'none', border: 'none', cursor: 'pointer',
                  color: colors.textMuted, fontSize: 18, padding: 4,
                }}
              >
                ✕
              </button>
            </div>

            {/* Media Image Preview */}
            {selectedFile.preview && (
              <div style={{
                width: '100%', maxHeight: 220, borderRadius: 16,
                overflow: 'hidden', marginBottom: 16, background: colors.tileBg,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}>
                <img
                  src={selectedFile.preview}
                  alt={selectedFile.name}
                  style={{ width: '100%', height: '100%', maxHeight: 220, objectFit: 'contain' }}
                />
              </div>
            )}

            {/* Actions: Download to phone / Share / Delete */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 10 }}>
              <button
                onClick={() => handleDownloadFile(selectedFile)}
                style={{
                  padding: '12px', borderRadius: 14,
                  background: colors.accentLight,
                  border: `1px solid ${colors.accent}40`,
                  color: colors.accent, fontSize: 12, fontWeight: 700,
                  cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
                }}
              >
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>
                </svg>
                <span>{isRtl ? 'تنزيل إلى الهاتف' : 'Save to Phone'}</span>
              </button>

              <button
                onClick={() => handleShareFile(selectedFile)}
                style={{
                  padding: '12px', borderRadius: 14,
                  background: colors.tileBg,
                  border: `1px solid ${colors.border}`,
                  color: colors.text, fontSize: 12, fontWeight: 700,
                  cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
                }}
              >
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2">
                  <circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/>
                  <line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/>
                </svg>
                <span>{isRtl ? 'مشاركة' : 'Share'}</span>
              </button>
            </div>

            {/* Delete button */}
            <button
              onClick={() => handleDeleteFile(selectedFile.id)}
              style={{
                width: '100%', padding: '12px', borderRadius: 14,
                background: 'rgba(239,68,68,0.1)',
                border: '1px solid rgba(239,68,68,0.25)',
                color: '#ef4444', fontSize: 12, fontWeight: 700,
                cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
              }}
            >
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2">
                <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>
              </svg>
              <span>{isRtl ? 'حذف من السحابة' : 'Delete from Cloud'}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
