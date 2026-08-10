import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { initTheme } from './stores/theme';
import './index.css';

// Applies the stored theme to <html> before first paint, so a dark-mode user
// never sees a flash of light. Must stay above createRoot.
initTheme();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary variant="app">
      <App />
    </ErrorBoundary>
  </StrictMode>
);
