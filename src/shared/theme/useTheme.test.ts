import { beforeEach, describe, expect, it } from 'vitest';
import {
  applyThemeToDocument,
  getStoredThemePreference,
  initTheme,
  resolveTheme,
} from './useTheme';

describe('useTheme helpers', () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.classList.remove('dark');
    document.documentElement.style.colorScheme = '';
  });

  it('defaults to system preference when nothing is stored', () => {
    expect(getStoredThemePreference()).toBe('system');
    expect(resolveTheme('light')).toBe('light');
    expect(resolveTheme('dark')).toBe('dark');
  });

  it('applies dark and light classes and colorScheme to documentElement', () => {
    expect(applyThemeToDocument('dark')).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.documentElement.style.colorScheme).toBe('dark');

    expect(applyThemeToDocument('light')).toBe('light');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(document.documentElement.style.colorScheme).toBe('light');
  });

  it('reads persisted theme on initTheme()', () => {
    window.localStorage.setItem('anglo_theme_preference', 'dark');
    expect(initTheme()).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
  });
});
