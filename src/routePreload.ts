import type { NavItemKey } from './navigation';

export const loadPreferencesPage = () => import('./pages/Preferences');
export const loadReportsPage = () => import('./pages/Reports');
export const loadSettingsPage = () => import('./pages/Settings');

const routeLoaders: Partial<Record<NavItemKey, () => Promise<unknown>>> = {
  preferences: loadPreferencesPage,
  reports: loadReportsPage,
  settings: loadSettingsPage
};

export function preloadRoute(key: NavItemKey) {
  const loader = routeLoaders[key];
  if (loader) {
    void loader();
  }
}

export function preloadSecondaryRoutes() {
  if (typeof window === 'undefined') return () => {};

  const run = () => {
    void loadPreferencesPage();
    void loadSettingsPage();
    void loadReportsPage();
  };

  const w = window as unknown as {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    cancelIdleCallback?: (id: number) => void;
  };

  if (typeof w.requestIdleCallback === 'function') {
    const id = w.requestIdleCallback(run, { timeout: 1500 });
    return () => w.cancelIdleCallback?.(id);
  }

  const timer = window.setTimeout(run, 1000);
  return () => window.clearTimeout(timer);
}
