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
if (typeof window !== 'undefined' && typeof (window as unknown as {AbortController?: unknown}).AbortController === 'undefined') {
  class FallbackAbortController {
    signal = {aborted: false, addEventListener() {}, removeEventListener() {}, dispatchEvent() { return false; }};
    abort() { this.signal.aborted = true; }
  }
  (window as unknown as {AbortController: unknown}).AbortController = FallbackAbortController;
}

const rootEl = document.getElementById('root')!;
createRoot(rootEl).render(<App />);
(window as unknown as {__dayboard_mounted?: boolean}).__dayboard_mounted = true;
