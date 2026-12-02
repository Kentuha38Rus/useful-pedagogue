import React from 'react';
import ReactDOM from 'react-dom/client';
import { Provider } from 'react-redux';
import { store } from './store';
import App from './App';
import './App.css';
import './assets/styles/responsive.css';

// Сохраняем последнюю ошибку, чтобы её можно было показать и передать разработчику
const rememberError = (value) => {
  try {
    localStorage.setItem('adminLastError', String(value || 'unknown'));
  } catch (_) {
    /* noop */
  }
};

window.addEventListener('error', (event) => {
  rememberError(event.error?.stack || event.message);
});
window.addEventListener('unhandledrejection', (event) => {
  rememberError(
    event.reason?.stack || event.reason?.message || String(event.reason)
  );
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/service-worker.js').catch((err) => {
      console.warn('[admin-sw] registration failed:', err);
    });
  });
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <Provider store={store}>
      <App />
    </Provider>
  </React.StrictMode>
);

const removeBrandSplash = () => {
  const splash = document.getElementById('brand-splash');
  if (!splash) return;
  splash.classList.add('brand-splash--hide');
  setTimeout(() => splash.remove(), 400);
};

if (document.readyState === 'complete') {
  setTimeout(removeBrandSplash, 250);
} else {
  window.addEventListener('load', () => setTimeout(removeBrandSplash, 250), {
    once: true,
  });
}