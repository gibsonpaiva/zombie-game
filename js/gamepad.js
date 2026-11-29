/**
 * Leitura do controle (DualSense / qualquer controle com mapeamento "standard") pelo Gamepad API.
 *
 * Botões (índices padrão): 0 ✕, 1 ○, 2 □, 3 △, 4 L1, 5 R1, 6 L2, 7 R2, 8 Create, 9 Options,
 * 10 L3, 11 R3, 12 ↑, 13 ↓, 14 ←, 15 →, 16 PS, 17 touchpad.
 * Eixos: 0 e 1 = analógico esquerdo (x, y); 2 e 3 = analógico direito.
 */
export const BTN = {
  CROSS: 0, CIRCLE: 1, SQUARE: 2, TRIANGLE: 3, L1: 4, R1: 5, L2: 6, R2: 7, CREATE: 8, OPTIONS: 9,
  L3: 10, R3: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15, PS: 16, TOUCHPAD: 17,
};

export const DEADZONE = 0.2;
const TRIGGER = 0.5;      // R2 / L2 contam como apertados acima disso
const NAV_THRESHOLD = 0.6; // inclinação do analógico que vale como "seta" nos menus
const REPEAT_FIRST = 0.38;
const REPEAT_EVERY = 0.11;
const ACTIVITY_STICK = 0.45;

/** Zona morta radial: abaixo de DEADZONE é zero; depois cresce suave de 0 a 1. */
export function applyDeadzone(x, y, dz = DEADZONE) {
  const m = Math.hypot(x, y);
  if (m < dz) return { x: 0, y: 0, mag: 0, ang: 0 };
  const mag = Math.min(1, (Math.min(m, 1) - dz) / (1 - dz));
  const k = mag / m;
  return { x: x * k, y: y * k, mag, ang: Math.atan2(y, x) };
}


/** Índice do botão "cru" (DualSense sem mapeamento padrão) -> índice padrão. */
const RAW_TO_STD = [2, 0, 1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 16, 17];
/**
 * Converte qualquer leitura do navegador para o formato padrão: analógicos e 18 botões.
 * Com mapeamento "standard" só copia. Sem ele (alguns navegadores/sistemas entregam o DualSense "cru"),
 * usa o layout do HID: eixos 0 1 = esquerdo, 2 e 5 = direito, 9 = direcional; botões em outra ordem.
 */
export function normalizePad(pad) {
  const ax = pad.axes || [], b = pad.buttons || [];
  const val = (i) => { const x = b[i]; return x ? (x.value || (x.pressed ? 1 : 0)) : 0; };
  const btn = new Array(18).fill(0);
  if (pad.mapping === 'standard' || ax.length < 6) {
    for (let i = 0; i < 18; i++) btn[i] = val(i);
    return { lx: ax[0] || 0, ly: ax[1] || 0, rx: ax[2] || 0, ry: ax[3] || 0, btn };
  }
  for (let i = 0; i < RAW_TO_STD.length; i++) btn[RAW_TO_STD[i]] = val(i);
  if (ax.length > 9 && Math.abs(ax[9]) <= 1.05) {
    const d = Math.round((ax[9] + 1) * 3.5); // 0 cima, 1 cima+dir, 2 dir, 3 dir+baixo, 4 baixo, 5 baixo+esq, 6 esq, 7 esq+cima
    if (d === 0 || d === 1 || d === 7) btn[BTN.UP] = 1;
    if (d >= 1 && d <= 3) btn[BTN.RIGHT] = 1;
    if (d >= 3 && d <= 5) btn[BTN.DOWN] = 1;
    if (d >= 5 && d <= 7) btn[BTN.LEFT] = 1;
  }
  return { lx: ax[0] || 0, ly: ax[1] || 0, rx: ax[2] || 0, ry: ax[5] || 0, btn };
}
export class Pad {
  constructor() {
    this.connected = false;
    this.id = '';
    this.mapping = '';
    this.count = 0;
    this.raw = { lx: 0, ly: 0, rx: 0, ry: 0 };
    this.ls = { x: 0, y: 0, mag: 0, ang: 0 };
    this.rs = { x: 0, y: 0, mag: 0, ang: 0 };
    this.cur = new Array(18).fill(false);
    this.prev = new Array(18).fill(false);
    this.r2 = 0;
    this.l2 = 0;
    this.activity = false;       // houve botão ou analógico novo neste quadro
    this.onConnect = null;
    this.onDisconnect = null;
    this.rumbleEnabled = true;
    this.actuator = null;
    this.rumbleSupported = false;
    this._nav = {};
    this._rumble = { until: 0, power: 0 };
  }

  /** Chamar uma vez por quadro (inclusive em pausa e level up). */
  poll(dt) {
    const pads = [];
    try {
      const list = (navigator.getGamepads && navigator.getGamepads()) || [];
      for (const g of list) if (g && g.connected) pads.push(g);
    } catch { /* getGamepads pode lançar em contextos não seguros */ }
    this.activity = false;
    if (!pads.length) {
      if (this.connected) {
        this.connected = false;
        this.actuator = null;
        this.rumbleSupported = false;
        this.ls = { x: 0, y: 0, mag: 0, ang: 0 };
        this.rs = { x: 0, y: 0, mag: 0, ang: 0 };
        this.cur.fill(false);
        this.prev.fill(false);
        this.r2 = this.l2 = 0;
        if (this.onDisconnect) this.onDisconnect();
      }
      return;
    }
    const first = !this.connected;
    this.connected = true;
    // O sistema às vezes lista o mesmo controle mais de uma vez: junta tudo (analógico mais inclinado e botões de qualquer um)
    const main = pads.find((g) => g.mapping === 'standard') || pads[0];
    this.id = main.id || '';
    this.mapping = main.mapping || '';
    this.count = pads.length;
    const withAct = pads.find((g) => g.vibrationActuator && typeof g.vibrationActuator.playEffect === 'function');
    this.actuator = withAct ? withAct.vibrationActuator : null;
    this.rumbleSupported = !!this.actuator;
    let L = { x: 0, y: 0 }, R = { x: 0, y: 0 };
    const merged = new Array(18).fill(0);
    for (const g of pads) {
      const n = normalizePad(g);
      if (Math.hypot(n.lx, n.ly) > Math.hypot(L.x, L.y)) L = { x: n.lx, y: n.ly };
      if (Math.hypot(n.rx, n.ry) > Math.hypot(R.x, R.y)) R = { x: n.rx, y: n.ry };
      for (let i = 0; i < 18; i++) if (n.btn[i] > merged[i]) merged[i] = n.btn[i];
    }
    this.raw = { lx: L.x, ly: L.y, rx: R.x, ry: R.y };
    this.ls = applyDeadzone(L.x, L.y);
    this.rs = applyDeadzone(R.x, R.y);
    const rawL = Math.hypot(L.x, L.y), rawR = Math.hypot(R.x, R.y);
    const t = this.prev;
    this.prev = this.cur;
    this.cur = t;
    for (let i = 0; i < 18; i++) {
      this.cur[i] = i === BTN.L2 || i === BTN.R2 ? merged[i] > TRIGGER : merged[i] > 0.5;
    }
    this.l2 = merged[BTN.L2];
    this.r2 = merged[BTN.R2];
    let anyNew = false;
    for (let i = 0; i < 18; i++) if (this.cur[i] && !this.prev[i]) anyNew = true;
    this.activity = anyNew || rawL > ACTIVITY_STICK || rawR > ACTIVITY_STICK;

    this._updateNav(dt);
    if (first && this.onConnect) this.onConnect();
  }

  /** Botão apertado agora (borda de subida). */
  pressed(i) {
    return this.cur[i] && !this.prev[i];
  }

  down(i) {
    return this.cur[i];
  }

  /**
   * Setas virtuais para os menus: ↑ ↓ ← → do direcional ou do analógico esquerdo.
   * `navPressed(dir)` é true no primeiro toque e depois repete enquanto segurado.
   */
  _updateNav(dt) {
    const held = {
      up: this.cur[BTN.UP] || this.ls.y < -NAV_THRESHOLD,
      down: this.cur[BTN.DOWN] || this.ls.y > NAV_THRESHOLD,
      left: this.cur[BTN.LEFT] || this.ls.x < -NAV_THRESHOLD,
      right: this.cur[BTN.RIGHT] || this.ls.x > NAV_THRESHOLD,
    };
    for (const dir of Object.keys(held)) {
      const s = this._nav[dir] || (this._nav[dir] = { held: false, t: 0, fire: false });
      s.fire = false;
      if (held[dir]) {
        if (!s.held) { s.held = true; s.t = REPEAT_FIRST; s.fire = true; }
        else {
          s.t -= dt;
          if (s.t <= 0) { s.t += REPEAT_EVERY; s.fire = true; }
        }
      } else {
        s.held = false;
      }
    }
  }

  navPressed(dir) {
    const s = this._nav[dir];
    return !!s && s.fire;
  }

  /**
   * Vibração (dual-rumble). Um efeito fraco não atropela um forte que ainda está tocando.
   * Não faz nada se o navegador não expõe o atuador.
   */
  rumble(strong, weak, ms) {
    if (!this.rumbleEnabled || !this.rumbleSupported) return false;
    const now = performance.now();
    const power = strong + weak;
    if (now < this._rumble.until && power < this._rumble.power) return false;
    this._rumble = { until: now + ms, power };
    try {
      const p = this.actuator.playEffect('dual-rumble', { startDelay: 0, duration: ms, weakMagnitude: Math.min(1, weak), strongMagnitude: Math.min(1, strong) });
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch { /* ignora */ }
    return true;
  }
}
