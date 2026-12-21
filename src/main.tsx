import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import {ErrorBoundary} from './components/ErrorBoundary.tsx';
import {OfflineIndicator} from './components/OfflineIndicator.tsx';
import './index.css';

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  registerSW({
    immediate: true,
    onRegisterError() {
      // Ignore registration issues in restricted embedded contexts
    },
  });
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
    <OfflineIndicator />
  </ErrorBoundary>,
);
