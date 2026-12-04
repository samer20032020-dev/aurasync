import React from 'react';

/**
 * MobileCloudBackdrop
 * Lightweight 60fps Soft-Luxury backdrop consuming unified CSS theme variables.
 * Automatically adapts between Soft Obsidian Sapphire (dark) and Porcelain Pearl (light)
 * with zero blur filters or stacked SVG overdraw on low-end devices.
 */
export default function MobileCloudBackdrop({
  isDark = true,
  theme,
  liteMode = false,
  children,
}) {
  const darkMode = theme ? theme !== 'light' : isDark;

  return (
    <div
      className={`m-shell ${darkMode ? 'mobile-theme-dark' : 'mobile-theme-light'}`}
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        minHeight: '100dvh',
        backgroundColor: 'var(--m-bg-canvas)',
        overflowY: 'auto',
        overflowX: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        contain: 'layout paint',
        boxSizing: 'border-box',
      }}
    >
      {!liteMode && (
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            top: 0,
            left: '50%',
            transform: 'translateX(-50%)',
            width: '100%',
            maxWidth: 540,
            height: 280,
            background: darkMode
              ? 'radial-gradient(ellipse 80% 70% at 50% 0%, rgba(79, 134, 247, 0.16) 0%, transparent 72%)'
              : 'radial-gradient(ellipse 80% 70% at 50% 0%, rgba(37, 99, 235, 0.10) 0%, transparent 72%)',
            pointerEvents: 'none',
            zIndex: 0,
          }}
        />
      )}

      <div
        style={{
          position: 'relative',
          zIndex: 1,
          width: '100%',
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          paddingTop: 'max(16px, env(safe-area-inset-top))',
          paddingBottom: 'max(20px, env(safe-area-inset-bottom))',
          paddingInline: 16,
          boxSizing: 'border-box',
        }}
      >
        <div
          style={{
            width: '100%',
            maxWidth: 420,
            margin: 'auto 0',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
          }}
        >
          {children}
        </div>
      </div>
    </div>
  );
}
