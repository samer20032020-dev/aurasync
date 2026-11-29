---
name: ui-ux-pro-max
description: >-
  Masterclass UI/UX design and frontend engineering skill. Use whenever designing, building, refactoring, or polishing user interfaces, web applications, mobile apps, desktop apps, components, animations, styles, design systems, colors, typography, layout, micro-interactions, responsive ergonomics, and visual hierarchy across any project.
---

# 🎨 UI/UX Pro Max — Masterclass Design & Frontend Engineering Standard

This skill elevates every user interface from standard/functional code to a world-class, commercial-grade digital product. Every screen, component, and interaction must evoke an immediate reaction of luxury, elegance, precision, and high utility.

---

## 💎 Core Philosophy: The "WOW" Factor Standard

1. **Zero Generic Design Policy**:
   - Plain HTML defaults, generic flat primary colors (`#ff0000`, `#0000ff`, `#00ff00`), raw unstyled inputs, standard browser scrollbars, and bare text-heavy pages are strictly prohibited.
   - If an interface looks like a quick bootstrap or a generic minimum viable product (MVP), it is unacceptable.

2. **Depth, Glassmorphism & Ambient Dimensionality**:
   - **Layered Elevation**: Use multi-level surface elevations rather than flat sheets.
   - **Frosted Glass**: Apply `backdrop-filter: blur(16px)` with semi-transparent tinted backgrounds:
     ```css
     background: rgba(15, 23, 42, 0.75);
     backdrop-filter: blur(16px);
     -webkit-backdrop-filter: blur(16px);
     border: 1px solid rgba(255, 255, 255, 0.08);
     box-shadow: 0 8px 32px rgba(0, 0, 0, 0.35), inset 0 1px 1px rgba(255, 255, 255, 0.1);
     ```
   - **Ambient Lighting**: Use subtle radial gradients in the background to create atmospheric depth without visual clutter:
     ```css
     background: radial-gradient(circle at 50% 0%, rgba(59, 130, 246, 0.12), transparent 60%), #090a0f;
     ```

---

## 🎨 Harmonic Color Systems & Tailored Tokens

Always construct interfaces using cohesive semantic token structures:

### 1. Dark Mode Mastery (Default & Recommended)
- **Base Canvas**: Deep, oceanic darks (`#090a0f`, `#0b0f19`, `#0d1117`), never dull washed-out grey.
- **Card / Surface**: `#131926`, `#161f30` with `1px solid rgba(255, 255, 255, 0.08)`.
- **Card Highlight / Hover**: `rgba(255, 255, 255, 0.04)` fill with neon glow borders.
- **Text Primary**: Crisp white `#f8fafc` or `#ffffff` with high contrast.
- **Text Secondary / Muted**: `#94a3b8` or `#cbd5e1` (always maintain WCAG AA readability; never fade text to invisibility).

### 2. Radiant Gradient Accents
- **Cyber / Electric Cyan**: `linear-gradient(135deg, #06b6d4, #3b82f6)`
- **Royal Indigo / Violet**: `linear-gradient(135deg, #6366f1, #8b5cf6)`
- **Emerald Mint**: `linear-gradient(135deg, #10b981, #059669)`
- **Sunset Amber / Rose**: `linear-gradient(135deg, #f59e0b, #ef4444)`
- **Glow Accents**: Accentuate key CTA buttons with matching drop-shadows:
  ```css
  box-shadow: 0 6px 20px rgba(59, 130, 246, 0.4);
  ```

---

## 🔤 Typography & Optical Hierarchy

1. **Curated Modern Typography**:
   - For English/Latin: **Plus Jakarta Sans**, **Inter**, **Outfit**, or **Archivo**.
   - For Arabic / Multilingual: **Cairo** paired with **Plus Jakarta Sans**.
   - For Metrics, Numbers & Code: **JetBrains Mono** or **Fira Code**.
2. **Harmonic Scaling & Tracking**:
   - **Hero / Display Title**: `font-weight: 800; letter-spacing: -0.03em; line-height: 1.1;`
   - **Section Headers**: `font-weight: 700; letter-spacing: -0.015em; font-size: 1.25rem - 1.5rem;`
   - **Body Text**: `font-weight: 400 - 500; line-height: 1.6; font-size: 0.875rem - 0.95rem;`
   - **Badges / Micro-Labels**: `font-size: 0.65rem - 0.75rem; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase;`
3. **Arabic (RTL) Typography Excellence**:
   - Ensure proper letter connectivity, avoid clipping descenders by providing generous `line-height` (`1.6 - 1.8`).
   - Use `dir="auto"` or `dir="rtl"` with appropriate margins and padding mirroring.

---

## ⚡ 60fps Micro-Interactions, Feedback & Animations

1. **Spring-Inspired & Cubic-Bezier Transitions**:
   - Avoid generic `ease` or linear transitions. Use snappy, premium curves:
     ```css
     transition: all 0.22s cubic-bezier(0.16, 1, 0.3, 1);
     ```
2. **Tactile Interactive States**:
   - **Hover**: Subtle lift (`transform: translateY(-2px);`) + gentle border lighting + shadow spread.
   - **Active (Click / Tap)**: Micro-scale down (`transform: scale(0.97);`) to simulate real physical compression.
   - **Focus-Visible**: Clean accessible focus ring (`outline: none; box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.4);`).
   - **Disabled**: Clear reduced opacity (`0.5`), `pointer-events: none`, no cursor confusion.
3. **Skeleton Loading over Spinners**:
   - Use shimmering placeholder cards that mirror the exact shape of incoming content:
     ```css
     @keyframes shimmer {
       0% { background-position: -200% 0; }
       100% { background-position: 200% 0; }
     }
     background: linear-gradient(90deg, rgba(255,255,255,0.03) 25%, rgba(255,255,255,0.08) 50%, rgba(255,255,255,0.03) 75%);
     background-size: 200% 100%;
     animation: shimmer 1.5s infinite;
     ```
4. **Haptics for Touch & Mobile**:
   - Fire a light vibration (`15ms`) on primary mobile actions (toggles, deletions, completions).

---

## 📱 Cross-Platform Ergonomics & Responsive Engineering

1. **Touch Ergonomics (Mobile & Tablet)**:
   - Minimum touch target size: **44px × 44px** for all interactive elements.
   - Prevent default grey tap highlight: `-webkit-tap-highlight-color: transparent;`.
   - Prevent 300ms double-tap zoom delay: `touch-action: manipulation;`.
   - Support safe areas on notch devices: `padding-top: max(16px, env(safe-area-inset-top)); padding-bottom: max(16px, env(safe-area-inset-bottom));`.
2. **Fluid Layouts with CSS Math**:
   - Use `clamp()`, `min()`, `max()` for responsive typography and spacing instead of jumping breakpoints:
     ```css
     padding: clamp(16px, 4vw, 32px);
     font-size: clamp(1rem, 2.5vw, 1.5rem);
     grid-template-columns: repeat(auto-fill, minmax(min(100%, 280px), 1fr));
     ```
3. **Desktop App Ergonomics (Electron, Windows, macOS)**:
   - Provide custom smooth scrollbars (`width: 6px; background: transparent; thumb: rgba(255,255,255,0.15)`).
   - Support window drag regions (`-webkit-app-region: drag`) with interactive exceptions (`no-drag` on buttons and inputs).
   - Provide quick keyboard shortcuts and tooltips.

---

## 🧩 Component Architecture Blueprint

When creating or modifying components, follow these blueprints:

### 1. High-Impact Action Button
```jsx
<button
  style={{
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '8px',
    padding: '12px 24px',
    borderRadius: '14px',
    background: 'linear-gradient(135deg, #3b82f6, #6366f1)',
    color: '#ffffff',
    fontSize: '14px',
    fontWeight: '700',
    border: 'none',
    cursor: 'pointer',
    boxShadow: '0 8px 24px rgba(59, 130, 246, 0.35)',
    transition: 'all 0.22s cubic-bezier(0.16, 1, 0.3, 1)',
    touchAction: 'manipulation',
    WebkitTapHighlightColor: 'transparent',
  }}
  onMouseEnter={(e) => {
    e.currentTarget.style.transform = 'translateY(-2px)';
    e.currentTarget.style.boxShadow = '0 12px 30px rgba(59, 130, 246, 0.5)';
  }}
  onMouseLeave={(e) => {
    e.currentTarget.style.transform = 'translateY(0)';
    e.currentTarget.style.boxShadow = '0 8px 24px rgba(59, 130, 246, 0.35)';
  }}
  onMouseDown={(e) => { e.currentTarget.style.transform = 'scale(0.97)'; }}
  onMouseUp={(e) => { e.currentTarget.style.transform = 'translateY(-2px)'; }}
>
  {children}
</button>
```

### 2. High-Utility Empty State (Never Leave User Stranded)
When an interface is empty (0 files, 0 items, 0 notifications):
- Display a beautifully styled ambient icon container (with soft accent background).
- Clear, welcoming headline explaining that the system is ready.
- Concise 1-2 sentence description.
- **At least 1 prominent Primary Action Button** enabling the user to immediately populate or start using the feature.
- Never show a blank void or a raw "No data" message.

---

## 🚀 Pre-Delivery UI/UX Audit Checklist
Before declaring any UI task complete, perform this audit:
- [ ] **Contrast & Readability**: Are all text elements comfortably readable in both high and low ambient light?
- [ ] **Interactive States**: Does every button, chip, tab, and card react visibly to hover and active states?
- [ ] **Mobile Touch Test**: Are touch targets at least 44x44px? Is there zero unwanted horizontal scroll?
- [ ] **Emotional Impression**: Does the screen look like a $50M commercial application that wows the user immediately?
