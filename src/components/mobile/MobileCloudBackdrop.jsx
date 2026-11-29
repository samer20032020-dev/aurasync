import React from 'react';

/**
 * MobileCloudBackdrop
 * ====================
 * Pixel-perfect recreation of the user's aesthetic screenshot:
 * Deep sapphire midnight background with soft puffy 3D clouds at the edges
 * and a radiant cyan/blue glow shining directly behind the frosted glass card.
 */
export default function MobileCloudBackdrop({ isDark = true, children }) {
  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        minHeight: '100vh',
        background: 'radial-gradient(120% 100% at 50% 30%, #103259 0%, #091a32 52%, #040c19 100%)',
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        contain: 'layout paint',
      }}
    >
      {/* Static GPU-free ambient glow (replaces heavy blur + infinite keyframes for low-end phones) */}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          top: '32%',
          left: '50%',
          transform: 'translate(-50%, -50%)',
          width: 440,
          height: 440,
          borderRadius: '50%',
          background: 'radial-gradient(circle, rgba(56, 189, 248, 0.24) 0%, rgba(37, 99, 235, 0.14) 42%, transparent 72%)',
          pointerEvents: 'none',
          zIndex: 0,
        }}
      />

      {/* Crisp static decorative clouds without blur/drop-shadow overhead */}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          top: '44%',
          left: 'calc(50% - 140px)',
          transform: 'translate(-50%, -50%)',
          width: 240,
          height: 240,
          borderRadius: '50%',
          background: 'radial-gradient(circle at 35% 35%, rgba(56, 189, 248, 0.55) 0%, rgba(37, 99, 235, 0.3) 60%, transparent 78%)',
          pointerEvents: 'none',
          zIndex: 0,
        }}
      />

      {/* ─── Cloud 2: Top Right Puffy 3D Cloud ─── */}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          top: 25,
          right: -25,
          pointerEvents: 'none',
          zIndex: 0,
        }}
      >
        <svg
          viewBox="0 0 200 120"
          width="210"
          height="125"
          style={{
            opacity: 0.78,
            display: 'block',
          }}
        >
          <defs>
            <linearGradient id="cloudGradTR" x1="30%" y1="0%" x2="70%" y2="100%">
              <stop offset="0%" stopColor="#93c5fd" stopOpacity="0.9" />
              <stop offset="50%" stopColor="#38bdf8" stopOpacity="0.8" />
              <stop offset="100%" stopColor="#1e40af" stopOpacity="0.65" />
            </linearGradient>
            <linearGradient id="highlightTR" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0.95" />
              <stop offset="100%" stopColor="#bae6fd" stopOpacity="0.1" />
            </linearGradient>
          </defs>
          <circle cx="100" cy="65" r="42" fill="url(#cloudGradTR)" />
          <circle cx="62" cy="78" r="30" fill="url(#cloudGradTR)" />
          <circle cx="138" cy="75" r="32" fill="url(#cloudGradTR)" />
          <rect x="45" y="72" width="110" height="35" rx="17" fill="url(#cloudGradTR)" />
          {/* Soft highlight curve on top */}
          <path
            d="M 66,62 C 80,38 120,38 134,62"
            fill="none"
            stroke="url(#highlightTR)"
            strokeWidth="3.5"
            strokeLinecap="round"
          />
        </svg>
      </div>

      {/* ─── Cloud 3: Bottom Left Puffy 3D Cloud ─── */}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          bottom: 40,
          left: -35,
          pointerEvents: 'none',
          zIndex: 0,
        }}
      >
        <svg
          viewBox="0 0 200 120"
          width="190"
          height="115"
          style={{
            opacity: 0.8,
            display: 'block',
          }}
        >
          <defs>
            <linearGradient id="cloudGradBL" x1="20%" y1="0%" x2="80%" y2="100%">
              <stop offset="0%" stopColor="#93c5fd" stopOpacity="0.88" />
              <stop offset="50%" stopColor="#38bdf8" stopOpacity="0.78" />
              <stop offset="100%" stopColor="#1e40af" stopOpacity="0.6" />
            </linearGradient>
            <linearGradient id="highlightBL" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0.9" />
              <stop offset="100%" stopColor="#bae6fd" stopOpacity="0.1" />
            </linearGradient>
          </defs>
          <circle cx="100" cy="65" r="42" fill="url(#cloudGradBL)" />
          <circle cx="62" cy="78" r="30" fill="url(#cloudGradBL)" />
          <circle cx="138" cy="75" r="32" fill="url(#cloudGradBL)" />
          <rect x="45" y="72" width="110" height="35" rx="17" fill="url(#cloudGradBL)" />
          <path
            d="M 68,62 C 82,38 118,38 132,62"
            fill="none"
            stroke="url(#highlightBL)"
            strokeWidth="3.5"
            strokeLinecap="round"
          />
        </svg>
      </div>


      {/* ─── Foreground Application Content ─── */}
      <div
        style={{
          position: 'relative',
          zIndex: 1,
          width: '100%',
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {children}
      </div>
    </div>
  );
}
