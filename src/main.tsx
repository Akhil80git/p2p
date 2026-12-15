import './initGunEnv';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';
import { applyAppearanceToDocument, loadAppearanceSettings } from './utils/themeSettings';

import { callTonePlayer } from './utils/callAudio';

applyAppearanceToDocument(loadAppearanceSettings());

function lockPortraitOrientation() {
  try {
    const orientation = window.screen?.orientation as
      | (ScreenOrientation & { lock?: (mode: string) => Promise<void> })
      | undefined;
    if (orientation && typeof orientation.lock === 'function') {
      void orientation.lock('portrait').catch(() => {});
    }
  } catch {
    // Ignore unsupported orientation lock in desktop/iOS browsers
  }
}

lockPortraitOrientation();
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    lockPortraitOrientation();
  }
});

const unlockAudioOnce = () => {
  callTonePlayer.unlock();
};
window.addEventListener('pointerdown', unlockAudioOnce, { passive: true });
window.addEventListener('keydown', unlockAudioOnce, { passive: true });

registerSW({
  immediate: true,
  onRegisteredSW(_swUrl, registration) {
    if (!registration) return;
    window.setInterval(() => {
      void registration.update();
    }, 60 * 60 * 1000);
  },
});

createRoot(document.getElementById('root')!).render(<App />);
