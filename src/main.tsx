import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import { AppStartupErrorBoundary } from './components/AppStartupErrorBoundary';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppStartupErrorBoundary>
      <App />
    </AppStartupErrorBoundary>
  </StrictMode>,
);

window.setTimeout(() => {
  const root = document.getElementById('root');
  if (!root?.textContent?.trim() || root.textContent.includes('Loading KTS School Fees Software')) return;
  try {
    sessionStorage.removeItem('kts_startup_retry');
  } catch {
    // The app can still run when browser storage is unavailable.
  }
}, 2000);
