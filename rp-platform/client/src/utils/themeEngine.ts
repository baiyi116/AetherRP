import { useEffect, useState } from 'react';
import type { UiThemeConfig, UiThemeProfile } from '../types';

const STYLE_TAG_ID = 'aether-live-theme-style';

/**
 * Reactive hook resolving whether the UI should render in Mobile Layout:
 * - 'mobile': always mobile overlay drawer + full-screen sheets
 * - 'desktop': always desktop 3-column layout
 * - 'auto' (default): mobile when viewport width < 768px
 */
export function useIsMobileLayout(mode: 'auto' | 'desktop' | 'mobile' = 'auto'): boolean {
  const [narrowViewport, setNarrowViewport] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.innerWidth < 768;
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 767px)');
    const update = () => setNarrowViewport(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  if (mode === 'mobile') return true;
  if (mode === 'desktop') return false;
  return narrowViewport;
}

export function resolveActiveTheme(cfg?: UiThemeConfig | null): UiThemeProfile | null {
  if (!cfg || !Array.isArray(cfg.themes) || cfg.themes.length === 0) return null;
  return cfg.themes.find((t) => t.id === cfg.activeThemeId) || cfg.themes[0];
}

/**
 * Apply the active UI theme & orientation-specific user custom CSS live to the document.
 * Desktop (landscape) and Mobile (portrait) custom CSS are completely independent.
 */
export function applyUiThemeToDocument(
  theme: UiThemeProfile | null,
  activeCharacterId?: string | null,
  isMobileLayout = false
): void {
  if (typeof document === 'undefined' || !theme) return;

  const root = document.documentElement;
  root.style.setProperty('--rp-chat-bg', theme.chatBg || '#09090b');
  root.style.setProperty('--rp-ai-bubble-bg', theme.aiBubbleBg || 'rgba(24,24,27,0.88)');
  root.style.setProperty('--rp-user-bubble-bg', theme.userBubbleBg || 'rgba(79,70,229,0.22)');
  root.style.setProperty('--rp-text-color', theme.textColor || '#e4e4e7');
  root.style.setProperty('--rp-accent', theme.accentColor || '#6366f1');
  root.style.setProperty('--rp-font-family', theme.fontFamily || 'system-ui, sans-serif');
  root.style.setProperty('--rp-font-size', `${Math.max(12, Math.min(24, theme.fontSize || 14))}px`);
  root.style.setProperty('--rp-line-height', String(Math.max(1.3, Math.min(2.4, theme.lineHeight || 1.75))));
  root.style.setProperty('--rp-chat-max-w', `${Math.max(600, Math.min(1400, theme.chatMaxWidth || 896))}px`);

  const charBg = activeCharacterId && theme.characterBgMap ? theme.characterBgMap[activeCharacterId] : '';
  const effectiveBg = charBg || theme.bgImageDataUrl || '';
  const bgOpacity = Math.max(0, Math.min(1, Number(theme.bgOpacity ?? 0.28)));
  const bgBlur = Math.max(0, Math.min(24, Number(theme.bgBlur ?? 2)));

  const novelLayoutCss =
    theme.layoutMode === 'novel'
      ? `
.aether-msg-row { justify-content: center !important; }
.aether-msg-ai, .aether-msg-user {
  max-width: 100% !important;
  width: 100% !important;
  border-radius: 12px !important;
  border-left: 3px solid var(--rp-accent) !important;
  border-top: none !important;
  border-right: none !important;
  border-bottom: 1px solid rgba(255,255,255,0.06) !important;
}
.aether-msg-user {
  border-left-color: rgba(148,163,184,0.45) !important;
}`
      : '';

  const bgCss = effectiveBg
    ? `
.aether-chat-area {
  position: relative;
  background-color: var(--rp-chat-bg) !important;
}
.aether-chat-area::before {
  content: "";
  position: fixed;
  inset: 0;
  background-image: url("${effectiveBg.replace(/"/g, '\\"')}");
  background-size: cover;
  background-position: center;
  background-repeat: no-repeat;
  opacity: ${bgOpacity};
  filter: blur(${bgBlur}px);
  pointer-events: none;
  z-index: 0;
}
.aether-chat-area > * {
  position: relative;
  z-index: 1;
}`
    : `
.aether-chat-area {
  background-color: var(--rp-chat-bg) !important;
}`;

  const orientationCss = isMobileLayout
    ? theme.mobileCustomCss ?? ''
    : theme.desktopCustomCss ?? theme.customCss ?? '';

  const css = `
/* AetherRP Managed Theme Styles (${isMobileLayout ? 'mobile' : 'desktop'}) */
${bgCss}
.aether-chat-stream {
  max-width: var(--rp-chat-max-w) !important;
}
.aether-msg-ai {
  background-color: var(--rp-ai-bubble-bg) !important;
  color: var(--rp-text-color) !important;
  font-family: var(--rp-font-family) !important;
  font-size: var(--rp-font-size) !important;
  line-height: var(--rp-line-height) !important;
}
.aether-msg-user {
  background-color: var(--rp-user-bubble-bg) !important;
  color: var(--rp-text-color) !important;
  font-family: var(--rp-font-family) !important;
  font-size: var(--rp-font-size) !important;
  line-height: var(--rp-line-height) !important;
}
${novelLayoutCss}

/* User Custom CSS (${isMobileLayout ? 'Mobile / Portrait' : 'Desktop / Landscape'}) */
${orientationCss}
`;

  let styleEl = document.getElementById(STYLE_TAG_ID) as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = STYLE_TAG_ID;
    document.head.appendChild(styleEl);
  }
  styleEl.textContent = css;
}
