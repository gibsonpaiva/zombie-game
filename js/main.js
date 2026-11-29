import { Game } from './game.js';
import { loadMuzzle } from './muzzle.js';

function reportError(msg) {
  document.body.dataset.error = msg;
  const el = document.getElementById('loading');
  if (el) el.textContent = `ERRO: ${msg}`;
  console.error(msg);
}

window.addEventListener('error', (e) => reportError(e.message));
window.addEventListener('unhandledrejection', (e) => reportError(String(e.reason && e.reason.stack || e.reason)));

async function boot() {
  loadMuzzle().catch(() => {}); // sprite do clarão do cano: carrega em paralelo, sem travar; se falhar, vale o clarão antigo
  try {
    const font = new FontFace('PixelFont', 'url(assets/fonts/PixelifySans.ttf)', { weight: '400 700' });
    const loaded = await Promise.race([font.load(), new Promise((_, rej) => setTimeout(() => rej(new Error('font timeout')), 2500))]);
    document.fonts.add(loaded);
  } catch {
    /* falls back to monospace */
  }
  // let the loading screen paint before the (synchronous) map generation
  // (rAF não dispara em aba em segundo plano, então há um timeout de segurança)
  await new Promise((r) => {
    requestAnimationFrame(() => setTimeout(r, 0));
    setTimeout(r, 120);
  });
  window.game = new Game();
  document.getElementById('loading').remove();
}

boot();
