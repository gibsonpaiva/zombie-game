const KEY = 'deadlight.settings.v1';

const DEFAULTS = {
  muted: false,
  volume: 0.75,
  aimMode: 'auto',      // 'auto' | 'manual'
  shake: 1,             // 0 | 0.5 | 1 | 1.5
  damageNumbers: true,
  particles: 'high',    // 'high' | 'medium' | 'low'
  lighting: 'night',    // 'night' | 'dusk' | 'day'
  shadows: 'high',      // 'high' (lanterna + suaves) | 'low' (só suaves) | 'off'
  fog: true,
  rain: true,           // chuva (ON/OFF); a quantidade segue o menu Partículas
  padAim: 'stick',      // mira no controle: 'stick' (analógico direito) | 'auto'
  padRumble: true,      // vibração do controle
  minimap: true,
  showFps: false,
};

function load() {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
  } catch {
    return { ...DEFAULTS };
  }
}

export const settings = load();

export function saveSettings() {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    /* storage unavailable: settings stay in memory */
  }
}

export const PARTICLE_MUL = { high: 1, medium: 0.55, low: 0.25 };
export const DARKNESS = { night: 0.8, dusk: 0.5, day: 0 };
