// Title screen shown before the game starts: our home at night, the title and one start button.
// The start tap is the user gesture that unlocks audio on phones. Layer art starts loading here.

import { preloadLayerArt } from '../art/layerArt';
import { BULB_COLORS } from '../art/sprites';
import { LAYERS } from '../data/layers';
import { t } from '../i18n';
import { el } from './dom';

const TWINKLES = 18;
const FADE_MS = 450;
/** Layer art behind the title. */
const BACKDROP = LAYERS.find((l) => l.id === 'home')?.image;

/** Show the title screen; `onStart` runs inside the tap on the start button. */
export function showIntro(root: HTMLElement, hasSave: boolean, onStart: () => void) {
  preloadLayerArt();
  const intro = el('div', 'intro');
  const bg = el('div', 'intro-bg px');
  if (BACKDROP) bg.style.backgroundImage = `url(${BACKDROP})`;
  const lights = el('div', 'intro-lights');
  for (let i = 0; i < TWINKLES; i++) {
    const d = el('span', 'intro-twinkle');
    d.style.left = `${8 + ((i * 53) % 84)}%`;
    d.style.top = `${10 + ((i * 37) % 70)}%`;
    d.style.background = BULB_COLORS[i % BULB_COLORS.length];
    d.style.color = BULB_COLORS[i % BULB_COLORS.length];
    d.style.animationDelay = `${(i * 0.37) % 2.2}s`;
    lights.append(d);
  }
  const title = el('h1', 'intro-title', t('app.title'));
  const tagline = el('div', 'intro-tagline', t('intro.tagline'));
  const start = el('button', 'btn gold intro-start', hasSave ? t('intro.continue') : t('intro.start'));
  const sound = el('div', 'intro-sound muted', t('intro.sound'));
  const version = el('div', 'intro-version muted', t('intro.version', { v: __APP_VERSION__ }));
  const panel = el('div', 'intro-panel');
  panel.append(title, tagline, start, sound);
  intro.append(bg, lights, panel, version);
  root.replaceChildren(intro);

  start.addEventListener(
    'click',
    () => {
      onStart();
      // The game replaced the page; keep the title on top for a moment while it fades out.
      root.append(intro);
      intro.classList.add('leaving');
      setTimeout(() => intro.remove(), FADE_MS);
    },
    { once: true },
  );
}
