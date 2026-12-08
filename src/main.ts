import './style.css';
import font11 from 'galmuri/dist/Galmuri11.woff2?url';
import font11b from 'galmuri/dist/Galmuri11-Bold.woff2?url';
import { Sound } from './audio/sound';
import { loadGame } from './core/save';
import { startApp } from './ui/app';
import { showIntro } from './ui/intro';

async function boot() {
  try {
    const faces = [new FontFace('Galmuri11', `url(${font11})`), new FontFace('Galmuri11', `url(${font11b})`, { weight: 'bold' })];
    await Promise.all(faces.map(async (f) => document.fonts.add(await f.load())));
  } catch {
    /* fall back to system font */
  }
  const root = document.getElementById('app')!;
  const saved = loadGame();
  const sound = new Sound();
  // Nothing runs until the start tap: that tap also unlocks audio (phones only allow it inside a gesture).
  showIntro(root, saved !== null, () => {
    sound.unlock();
    startApp(root, sound, saved);
  });
  if ('serviceWorker' in navigator && import.meta.env.PROD) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

void boot();
