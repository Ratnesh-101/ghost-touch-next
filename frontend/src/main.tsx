import { lazy, StrictMode, Suspense, useEffect, useSyncExternalStore, type JSX } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { applyDisplaySettings, subscribePrefersContrast, subscribeSettings } from './drivers';
import { installGlobalHandlers } from './drivers/crashGuard';
import { clearHash, parseResultHash, readHash, subscribeHash } from './drivers/hashRoute';
import { t } from './i18n';
import './styles/global.css';

const LazyResult = lazy(() =>
  import('./screens/Result').then((mod) => ({ default: mod.Result })),
);

export function Root(): JSX.Element {
  const hash = useSyncExternalStore(subscribeHash, readHash, readHash);

  useEffect(() => {
    const syncDisplay = (): void => {
      applyDisplaySettings();
    };
    syncDisplay();
    const unsubSettings = subscribeSettings(syncDisplay);
    const unsubMedia = subscribePrefersContrast(syncDisplay);
    return () => {
      unsubSettings();
      unsubMedia();
    };
  }, []);

  if (parseResultHash(hash) !== null) {
    return (
      <Suspense fallback={<main className="gt-result">{t('result.loading')}</main>}>
        <LazyResult key={hash} hash={hash} onGoToStart={clearHash} />
      </Suspense>
    );
  }

  return <App />;
}

installGlobalHandlers();
applyDisplaySettings();

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('Root element #root not found');

createRoot(rootElement).render(
  <StrictMode>
    <ErrorBoundary>
      <Root />
    </ErrorBoundary>
  </StrictMode>,
);
