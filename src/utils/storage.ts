import type { ConnectionSettings, ThemeMode, UserSession } from '../types/parking';

const SETTINGS_KEY = 'prk_settings';
const SESSION_KEY = 'prk_session';
const FONT_SCALE_KEY = 'prk_font_scale';
const THEME_KEY = 'prk_theme';

export function getSettings(): Partial<ConnectionSettings> {
  try {
    return JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') || {};
  } catch {
    return {};
  }
}

export function setSettings(value: ConnectionSettings): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(value));
}

export function getSession(): UserSession | null {
  try {
    return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
  } catch {
    return null;
  }
}

export function setSession(value: UserSession | null): void {
  if (value) {
    localStorage.setItem(SESSION_KEY, JSON.stringify(value));
  } else {
    localStorage.removeItem(SESSION_KEY);
  }
}

export function getFontScale(): number {
  const parsed = parseFloat(localStorage.getItem(FONT_SCALE_KEY) || '1');
  return Number.isFinite(parsed) && parsed >= 1.0 ? parsed : 1.0;
}

export function setFontScale(scale: number): void {
  localStorage.setItem(FONT_SCALE_KEY, String(scale));
}

export function getTheme(): ThemeMode {
  return localStorage.getItem(THEME_KEY) === 'day' ? 'day' : 'night';
}

export function setTheme(theme: ThemeMode): void {
  localStorage.setItem(THEME_KEY, theme);
}
