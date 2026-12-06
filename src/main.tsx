import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { initStartupMediaPermissions } from './utils/mediaPermissions.ts';
import { installGlobalApiRouting } from './utils/apiUrl.ts';
import './index.css';

installGlobalApiRouting();

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);

initStartupMediaPermissions();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch(() => {});
  });
}

