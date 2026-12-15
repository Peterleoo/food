/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Suspense, lazy, useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import Layout from './components/Layout';
import Home from './pages/Home';
import { LanguageProvider } from './contexts/LanguageContext';
import { getInitialNavPath, NAV_PATHS } from './navigation';
import { cleanupCloudSync, initializeCloudSync } from './services/sync';
import { initializeAiModels } from './services/ai';
import {
  loadPreferencesPage,
  loadReportsPage,
  loadSettingsPage,
  preloadSecondaryRoutes
} from './routePreload';

const Preferences = lazy(loadPreferencesPage);
const Reports = lazy(loadReportsPage);
const Settings = lazy(loadSettingsPage);

function InitialRoute() {
  return <Navigate to={getInitialNavPath()} replace />;
}

function PageFallback() {
  return (
    <div className="max-w-2xl mx-auto px-4 space-y-4 page-skeleton">
      <div className="h-9 w-36 rounded-2xl bg-gray-200/70 animate-pulse" />
      <div className="h-32 rounded-[28px] bg-white shadow-[0_8px_30px_rgb(0,0,0,0.04)] animate-pulse" />
      <div className="h-32 rounded-[28px] bg-white shadow-[0_8px_30px_rgb(0,0,0,0.04)] animate-pulse" />
    </div>
  );
}

function KeepAlivePages() {
  const location = useLocation();
  const activePath = location.pathname;
  const [visitedPaths, setVisitedPaths] = useState<Set<string>>(() => new Set([activePath]));

  useEffect(() => {
    setVisitedPaths(prev => {
      if (prev.has(activePath)) return prev;
      const next = new Set(prev);
      next.add(activePath);
      return next;
    });
  }, [activePath]);

  return (
    <Layout>
      <section className={activePath === NAV_PATHS.today ? 'block' : 'hidden'} aria-hidden={activePath !== NAV_PATHS.today}>
        <Home />
      </section>
      {visitedPaths.has(NAV_PATHS.preferences) && (
        <section className={activePath === NAV_PATHS.preferences ? 'block' : 'hidden'} aria-hidden={activePath !== NAV_PATHS.preferences}>
          <Suspense fallback={<PageFallback />}>
            <Preferences />
          </Suspense>
        </section>
      )}
      {visitedPaths.has(NAV_PATHS.reports) && (
        <section className={activePath === NAV_PATHS.reports ? 'block' : 'hidden'} aria-hidden={activePath !== NAV_PATHS.reports}>
          <Suspense fallback={<PageFallback />}>
            <Reports />
          </Suspense>
        </section>
      )}
      {visitedPaths.has(NAV_PATHS.settings) && (
        <section className={activePath === NAV_PATHS.settings ? 'block' : 'hidden'} aria-hidden={activePath !== NAV_PATHS.settings}>
          <Suspense fallback={<PageFallback />}>
            <Settings />
          </Suspense>
        </section>
      )}
    </Layout>
  );
}

export default function App() {
  useEffect(() => {
    initializeCloudSync();
    void initializeAiModels();
    const cancelPreload = preloadSecondaryRoutes();
    return () => {
      cancelPreload();
      cleanupCloudSync();
    };
  }, []);

  useEffect(() => {
    const isStandalone = window.matchMedia('(display-mode: standalone)').matches || (window.navigator as any).standalone;
    if (!isStandalone) return;

    const handleTouchEnd = (event: TouchEvent) => {
      const target = event.target;
      if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement)) return;
      window.requestAnimationFrame(() => {
        if (document.activeElement !== target) target.focus({ preventScroll: false });
      });
    };

    document.addEventListener('touchend', handleTouchEnd, true);
    return () => document.removeEventListener('touchend', handleTouchEnd, true);
  }, []);

  return (
    <LanguageProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<InitialRoute />} />
          <Route path="/today" element={<KeepAlivePages />} />
          <Route path="/preferences" element={<KeepAlivePages />} />
          <Route path="/reports" element={<KeepAlivePages />} />
          <Route path="/settings" element={<KeepAlivePages />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </LanguageProvider>
  );
}
