import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Minimal runtime shims for older iPad Safari (iOS 10 / 12)
if (typeof globalThis === 'undefined' && typeof window !== 'undefined') {
  (window as unknown as {globalThis: Window}).globalThis = window;
}
if (typeof window !== 'undefined' && typeof window.queueMicrotask !== 'function') {
  window.queueMicrotask = (cb: VoidFunction) => {
    Promise.resolve()
      .then(cb)
      .catch((err) => {
        window.setTimeout(() => {
          throw err;
        }, 0);
      });
  };
}

createRoot(document.getElementById('root')!).render(<App />);
