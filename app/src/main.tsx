import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { ensureDemoSeed } from './lib/demo';
import './styles.css';

ensureDemoSeed();

const params = new URLSearchParams(location.search);
if (params.get('mode') === 'widget') {
  document.documentElement.classList.add('is-widget');
}

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}
