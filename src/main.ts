import './style.css';
import font11 from 'galmuri/dist/Galmuri11.woff2?url';
import font11b from 'galmuri/dist/Galmuri11-Bold.woff2?url';
import { startApp } from './ui/app';

async function boot() {
  try {
    const faces = [new FontFace('Galmuri11', `url(${font11})`), new FontFace('Galmuri11', `url(${font11b})`, { weight: 'bold' })];
    await Promise.all(faces.map(async (f) => document.fonts.add(await f.load())));
  } catch {
    /* fall back to system font */
  }
  startApp(document.getElementById('app')!);
  if ('serviceWorker' in navigator && import.meta.env.PROD) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

void boot();
