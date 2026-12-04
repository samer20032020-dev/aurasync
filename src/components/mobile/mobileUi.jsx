import React, { useEffect } from 'react';

/**
 * Bilingual text selector for AuraSync Mobile.
 * @param {boolean} isRtl
 * @param {string} ar
 * @param {string} en
 */
export function mt(isRtl, ar, en) {
  return isRtl ? ar : en;
}

/**
 * Lightweight device haptic helper safe across Android WebView, browsers, and desktop preview.
 * @param {number} [ms=15]
 */
export function triggerHaptic(ms = 15) {
  try {
    if (typeof window !== 'undefined' && window.AuraSyncAndroid?.vibrate) {
      window.AuraSyncAndroid.vibrate(ms);
    } else if (typeof navigator !== 'undefined' && navigator.vibrate) {
      navigator.vibrate(ms);
    }
  } catch (_) {}
}

/**
 * Crisp brand SVGs for cloud providers across all mobile screens.
 */
export function MobileCloudIcon({ provider, size = 22 }) {
  const key = String(provider || '').toLowerCase();

  if (key === 'google-drive') {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
        <path fill="#4285F4" d="M7.71 3.5L1.15 15l3.43 6 6.56-11.5L7.71 3.5z" />
        <path fill="#34A853" d="M9.73 15L6.3 21h13.12l3.43-6H9.73z" />
        <path fill="#FBBC05" d="M17.71 13.5l3.43-6H7.71l3.43 6h6.57z" />
      </svg>
    );
  }

  if (key === 'google') {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
        <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
        <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
        <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
        <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
      </svg>
    );
  }

  if (key === 'microsoft') {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
        <path fill="#F25022" d="M1 1h10v10H1z" />
        <path fill="#7FBA00" d="M13 1h10v10H13z" />
        <path fill="#00A4EF" d="M1 13h10v10H1z" />
        <path fill="#FFB900" d="M13 13h10v10H13z" />
      </svg>
    );
  }

  if (key === 'onedrive') {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} fill="#0284C7" aria-hidden="true">
        <path d="M19.35 10.04C18.67 6.59 15.64 4 12 4 9.11 4 6.6 5.64 5.35 8.04 2.34 8.36 0 10.91 0 14c0 3.31 2.69 6 6 6h13c2.76 0 5-2.24 5-5 0-2.64-2.05-4.78-4.65-4.96z" />
      </svg>
    );
  }

  if (key === 'dropbox') {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} fill="#0061FF" aria-hidden="true">
        <path d="M6 2l6 4-6 4-6-4 6-4zm12 0l6 4-6 4-6-4 6-4zM0 14l6 4 6-4-6-4-6 4zm18-4l-6 4 6 4 6-4-6-4zm-6 5l-6 4 6 4 6-4-6-4z" />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z" />
    </svg>
  );
}

/**
 * Soft-luxury card container with optional hero styling and interactive tap feedback.
 */
export function MobileCard({
  children,
  hero = false,
  padding = '16px',
  className = '',
  style,
  onClick,
  ...rest
}) {
  const isClickable = typeof onClick === 'function';
  return (
    <div
      className={`${hero ? 'm-card-hero' : 'm-card'} ${isClickable ? 'm-press' : ''} ${className}`.trim()}
      role={isClickable ? 'button' : undefined}
      tabIndex={isClickable ? 0 : undefined}
      onClick={onClick}
      onKeyDown={isClickable ? (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick(e);
        }
      } : undefined}
      style={{
        padding,
        cursor: isClickable ? 'pointer' : undefined,
        ...style,
      }}
      {...rest}
    >
      {children}
    </div>
  );
}

/**
 * Ergonomic 44px+ button primitive consuming Soft-Luxury Mobile tokens.
 */
export function MobileButton({
  variant = 'primary',
  loading = false,
  disabled = false,
  fullWidth = false,
  type = 'button',
  children,
  onClick,
  className = '',
  style,
  ...rest
}) {
  const variantClass =
    variant === 'secondary'
      ? 'm-btn-secondary'
      : variant === 'danger'
      ? 'm-btn-danger'
      : variant === 'ghost'
      ? ''
      : 'm-btn-primary';

  return (
    <button
      type={type}
      disabled={disabled || loading}
      onClick={onClick}
      className={`m-btn m-press ${variantClass} ${className}`.trim()}
      style={{
        width: fullWidth ? '100%' : undefined,
        background: variant === 'ghost' ? 'transparent' : undefined,
        color: variant === 'ghost' ? 'var(--m-text-secondary)' : undefined,
        ...style,
      }}
      {...rest}
    >
      {loading && (
        <svg
          viewBox="0 0 24 24"
          width="16"
          height="16"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          className="m-spin"
          aria-hidden="true"
        >
          <path d="M21 12a9 9 0 1 1-6.219-8.56" />
        </svg>
      )}
      {children}
    </button>
  );
}

/**
 * GPU-only RTL-aware toggle switch with an expanded 44px vertical touch target.
 */
export function MobileToggle({
  value,
  onChange,
  disabled = false,
  label,
  color,
  style,
}) {
  const active = Boolean(value);
  return (
    <button
      type="button"
      role="switch"
      aria-checked={active}
      aria-label={label}
      disabled={disabled}
      onClick={onChange}
      className={`m-toggle ${active ? 'is-on' : ''}`}
      style={{
        background: active && color ? color : undefined,
        opacity: disabled ? 0.48 : 1,
        cursor: disabled ? 'not-allowed' : 'pointer',
        ...style,
      }}
    >
      <span className="m-toggle-knob" aria-hidden="true" />
    </button>
  );
}

/**
 * Logical-CSS setting row (safe for Arabic RTL & English LTR).
 */
export function MobileSettingRow({
  icon,
  iconBg,
  iconColor,
  title,
  subtitle,
  children,
  last = false,
  onClick,
  style,
}) {
  const interactive = typeof onClick === 'function';
  return (
    <div
      role={interactive ? 'button' : undefined}
      tabIndex={interactive ? 0 : undefined}
      onClick={onClick}
      onKeyDown={interactive ? (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick(e);
        }
      } : undefined}
      className={interactive ? 'm-press' : undefined}
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        minHeight: 54,
        padding: '12px 0',
        borderBottom: last ? 'none' : '1px solid var(--m-border-subtle)',
        cursor: interactive ? 'pointer' : undefined,
        ...style,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          flex: 1,
          minWidth: 0,
          marginInlineEnd: 12,
        }}
      >
        {icon && (
          <div
            style={{
              width: 40,
              height: 40,
              borderRadius: 'var(--m-r-chip)',
              flexShrink: 0,
              background: iconBg || 'var(--m-accent-soft)',
              color: iconColor || 'var(--m-accent)',
              border: '1px solid var(--m-border-subtle)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {icon}
          </div>
        )}
        <div style={{ minWidth: 0, flex: 1, textAlign: 'start' }}>
          <div
            style={{
              fontSize: 13.5,
              fontWeight: 600,
              lineHeight: 1.45,
              color: 'var(--m-text-primary)',
            }}
          >
            {title}
          </div>
          {subtitle && (
            <div
              style={{
                fontSize: 12,
                fontWeight: 500,
                lineHeight: 1.5,
                color: 'var(--m-text-secondary)',
                marginTop: 2,
              }}
            >
              {subtitle}
            </div>
          )}
        </div>
      </div>
      <div style={{ flexShrink: 0, display: 'flex', alignItems: 'center' }}>
        {children}
      </div>
    </div>
  );
}

/**
 * Clean section header label with RTL-safe tracking.
 */
export function MobileSectionLabel({ icon, label, action, isRtl = false, style }) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 8,
        marginBottom: 10,
        ...style,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
        {icon}
        <span
          style={{
            fontSize: 11.5,
            fontWeight: 700,
            color: 'var(--m-text-muted)',
            textTransform: isRtl ? 'none' : 'uppercase',
            letterSpacing: isRtl ? 0 : '0.05em',
          }}
        >
          {label}
        </span>
      </div>
      {action && <div style={{ flexShrink: 0 }}>{action}</div>}
    </div>
  );
}

/**
 * Semantic status pill badge (11px minimum, zero neon shadow overhead).
 */
export function MobileStatusPill({ tone = 'neutral', dot = false, children, style }) {
  const toneMap = {
    neutral: {
      bg: 'var(--m-bg-surface-2)',
      border: 'var(--m-border-subtle)',
      color: 'var(--m-text-secondary)',
      dotColor: 'var(--m-text-muted)',
    },
    accent: {
      bg: 'var(--m-accent-soft)',
      border: 'var(--m-accent-border)',
      color: 'var(--m-accent)',
      dotColor: 'var(--m-accent)',
    },
    success: {
      bg: 'var(--m-success-soft)',
      border: 'var(--m-success-border)',
      color: 'var(--m-success)',
      dotColor: 'var(--m-success)',
    },
    warning: {
      bg: 'var(--m-warning-soft)',
      border: 'var(--m-warning-border)',
      color: 'var(--m-warning)',
      dotColor: 'var(--m-warning)',
    },
    danger: {
      bg: 'var(--m-danger-soft)',
      border: 'var(--m-danger-border)',
      color: 'var(--m-danger)',
      dotColor: 'var(--m-danger)',
    },
  };
  const palette = toneMap[tone] || toneMap.neutral;

  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        padding: '4px 10px',
        borderRadius: 999,
        background: palette.bg,
        border: `1px solid ${palette.border}`,
        color: palette.color,
        fontSize: 11,
        fontWeight: 700,
        lineHeight: 1.2,
        whiteSpace: 'nowrap',
        ...style,
      }}
    >
      {dot && (
        <span
          aria-hidden="true"
          style={{
            width: 7,
            height: 7,
            borderRadius: '50%',
            background: palette.dotColor,
            flexShrink: 0,
          }}
        />
      )}
      {children}
    </span>
  );
}

/**
 * Thumb-ergonomic bottom sheet modal with grab bar, Escape/backdrop close,
 * safe-area bottom clearance, 44x44px close hit target, and keyboard-safe scroll body.
 */
export function MobileBottomSheet({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  maxWidth = 480,
  showClose = true,
  closeLabel = 'Close',
}) {
  useEffect(() => {
    if (!open || typeof window === 'undefined') return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && typeof onClose === 'function') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="m-sheet-scrim"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget && typeof onClose === 'function') {
          onClose();
        }
      }}
    >
      <div
        className="m-sheet-panel"
        style={{
          maxWidth,
          paddingBottom: 'max(16px, env(safe-area-inset-bottom))',
        }}
      >
        <div
          aria-hidden="true"
          style={{
            width: 36,
            height: 4,
            borderRadius: 999,
            background: 'var(--m-border-strong)',
            margin: '10px auto 6px',
            flexShrink: 0,
          }}
        />

        {(title || (onClose && showClose)) && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              padding: '4px 20px 14px',
              flexShrink: 0,
            }}
          >
            <div style={{ minWidth: 0, flex: 1, textAlign: 'start' }}>
              {title && (
                <h3
                  style={{
                    margin: 0,
                    fontSize: 17.5,
                    fontWeight: 800,
                    lineHeight: 1.35,
                    color: 'var(--m-text-primary)',
                  }}
                >
                  {title}
                </h3>
              )}
              {subtitle && (
                <div
                  style={{
                    fontSize: 12,
                    fontWeight: 500,
                    lineHeight: 1.45,
                    color: 'var(--m-text-secondary)',
                    marginTop: 2,
                  }}
                >
                  {subtitle}
                </div>
              )}
            </div>

            {onClose && showClose && (
              <button
                type="button"
                aria-label={closeLabel}
                onClick={onClose}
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
                  cursor: 'pointer',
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

        <div
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: 'auto',
            overscrollBehavior: 'contain',
            padding: '0 20px 12px',
          }}
        >
          {children}
        </div>

        {footer && (
          <div
            style={{
              padding: '12px 20px 0',
              borderTop: '1px solid var(--m-border-subtle)',
              flexShrink: 0,
            }}
          >
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Commercial-grade empty state card with primary CTA and optional secondary action.
 */
export function MobileEmptyState({
  icon,
  title,
  description,
  actionLabel,
  onAction,
  secondaryLabel,
  onSecondaryAction,
  style,
}) {
  return (
    <div
      className="m-card"
      style={{
        padding: '32px 20px',
        textAlign: 'center',
        borderStyle: 'dashed',
        borderColor: 'var(--m-border-strong)',
        ...style,
      }}
    >
      {icon && (
        <div
          style={{
            width: 64,
            height: 64,
            borderRadius: 20,
            background: 'var(--m-accent-soft)',
            border: '1px solid var(--m-accent-border)',
            color: 'var(--m-accent)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            margin: '0 auto 14px',
          }}
        >
          {icon}
        </div>
      )}
      {title && (
        <h3
          style={{
            margin: '0 0 6px',
            fontSize: 16,
            fontWeight: 800,
            lineHeight: 1.35,
            color: 'var(--m-text-primary)',
          }}
        >
          {title}
        </h3>
      )}
      {description && (
        <p
          style={{
            margin: '0 auto 18px',
            maxWidth: 300,
            fontSize: 12.5,
            fontWeight: 500,
            lineHeight: 1.6,
            color: 'var(--m-text-secondary)',
          }}
        >
          {description}
        </p>
      )}
      {(actionLabel || secondaryLabel) && (
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 10,
          }}
        >
          {actionLabel && onAction && (
            <MobileButton variant="primary" onClick={onAction}>
              {actionLabel}
            </MobileButton>
          )}
          {secondaryLabel && onSecondaryAction && (
            <MobileButton variant="secondary" onClick={onSecondaryAction}>
              {secondaryLabel}
            </MobileButton>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Shimmering placeholder skeleton (automatically static under perf-lite).
 */
export function MobileSkeleton({ variant = 'card', count = 3, height, style }) {
  const items = Array.from({ length: count });

  if (variant === 'grid') {
    return (
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(3, 1fr)',
          gap: 8,
          ...style,
        }}
      >
        {items.map((_, idx) => (
          <div
            key={idx}
            className="m-skeleton"
            style={{ aspectRatio: '1 / 1', borderRadius: 12 }}
          />
        ))}
      </div>
    );
  }

  if (variant === 'row') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, ...style }}>
        {items.map((_, idx) => (
          <div
            key={idx}
            className="m-card"
            style={{ padding: 14, display: 'flex', alignItems: 'center', gap: 12 }}
          >
            <div className="m-skeleton" style={{ width: 40, height: 40, borderRadius: 12, flexShrink: 0 }} />
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div className="m-skeleton" style={{ height: 13, width: '62%' }} />
              <div className="m-skeleton" style={{ height: 11, width: '38%' }} />
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, ...style }}>
      {items.map((_, idx) => (
        <div
          key={idx}
          className="m-skeleton"
          style={{
            width: '100%',
            height: height || 96,
            borderRadius: 'var(--m-r-card)',
          }}
        />
      ))}
    </div>
  );
}

/**
 * Smooth, low-cost progress bar using Soft-Luxury tokens.
 */
export function MobileProgressBar({ value = 0, tone = 'accent', height = 6 }) {
  const clamped = Math.min(100, Math.max(0, Number(value) || 0));
  const fill =
    tone === 'success'
      ? 'var(--m-success)'
      : tone === 'warning'
      ? 'var(--m-warning)'
      : tone === 'danger'
      ? 'var(--m-danger)'
      : 'var(--m-accent-grad)';

  return (
    <div
      role="progressbar"
      aria-valuenow={Math.round(clamped)}
      aria-valuemin={0}
      aria-valuemax={100}
      style={{
        width: '100%',
        height,
        borderRadius: 999,
        background: 'var(--m-bg-surface-2)',
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          height: '100%',
          width: `${clamped}%`,
          borderRadius: 999,
          background: fill,
          transition: 'width 200ms var(--m-ease)',
        }}
      />
    </div>
  );
}
