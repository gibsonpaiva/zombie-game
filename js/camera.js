import { clamp, damp } from './utils.js';
import { settings } from './settings.js';
/** Câmera 3D: inclinada TILT graus sobre o horizonte, alinhada aos eixos do mapa (a tela sobe para o norte, y menor). */
export const TILT = (55 * Math.PI) / 180;
export const FOV = (30 * Math.PI) / 180; // campo de visão vertical

export class Camera {
  constructor() {
    this.x = 0;
    this.y = 0;
    this.zoom = 1;
    this.vw = 1;
    this.vh = 1;
    this.trauma = 0;
    this.kx = 0; // recoil kick
    this.ky = 0;
    this.ox = 0; // final shake offset (screen px)
    this.oy = 0;
    this._foot = null;
  }
  /** Geometria da câmera 3D, que só depende do tamanho da tela: distância e pegada no chão (relativa ao foco). */
  calc3d() {
    this.tanV = Math.tan(FOV / 2);
    this.aspect = this.vw / this.vh;
    this.sinT = Math.sin(TILT);
    this.cosT = Math.cos(TILT);
    // a largura do chão no ponto de foco é a mesma do 2D (vw / zoom)
    this.d3 = this.vh / this.zoom / (2 * this.tanV);
    this.py = this.d3 * this.sinT; // altura da câmera
    this.pz = this.d3 * this.cosT; // recuo da câmera em relação ao foco (sul)
    const pts = [[0, 0], [this.vw, 0], [this.vw, this.vh], [0, this.vh]].map(([sx, sy]) => { const p = this.unproject(sx, sy, 0, 0, 0); return { x: p.x - this.x, y: p.y - this.y }; });
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of pts) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
    // pontos relativos ao foco (x e y do mundo), ordem: topo-esq, topo-dir, base-dir, base-esq
    this._foot = { pts, x0, y0, x1, y1, reach: Math.max(...pts.map((p) => Math.hypot(p.x, p.y))) };
  }
  /** Projeta um ponto do mundo (x, y no chão, altura h) para a tela em px (inclui o tremor). */
  worldToScreen(wx, wy, h = 0, out = null) {
    const vx = wx - this.x, vy = h - this.py, vz = wy - (this.y + this.pz);
    const xc = vx;
    const yc = vy * this.cosT - vz * this.sinT;
    const zc = -vy * this.sinT - vz * this.cosT;
    const nx = xc / (zc * this.tanV * this.aspect), ny = yc / (zc * this.tanV);
    const r = out || {}; // `out` (opcional): objeto reaproveitado, para quem projeta muitos pontos por quadro
    r.x = (nx + 1) / 2 * this.vw + this.ox;
    r.y = (1 - ny) / 2 * this.vh + this.oy;
    r.depth = zc;
    return r;
  }
  /** Ponto do chão (altura h) que aparece no pixel (sx, sy). */
  unproject(sx, sy, h = 0, ox = this.ox, oy = this.oy) {
    const nx = ((sx - ox) / this.vw) * 2 - 1, ny = 1 - ((sy - oy) / this.vh) * 2;
    const dx = nx * this.tanV * this.aspect;
    const dy = -this.sinT + ny * this.tanV * this.cosT;
    const dz = -this.cosT - ny * this.tanV * this.sinT;
    const t = (h - this.py) / dy;
    return { x: this.x + t * dx, y: this.y + this.pz + t * dz };
  }
  /** Distância do foco até a borda do que aparece na tela, na direção `a` (para nascer zumbis logo fora da tela). */
  edgeDist(a) {
    if (!this._foot) return Math.hypot(this.halfW, this.halfH);
    const dx = Math.cos(a), dy = Math.sin(a), P = this._foot.pts;
    let best = Infinity;
    for (let i = 0; i < 4; i++) {
      const A = P[i], B = P[(i + 1) % 4];
      const ex = B.x - A.x, ey = B.y - A.y;
      const den = dx * ey - dy * ex;
      if (Math.abs(den) < 1e-9) continue;
      const t = (A.x * ey - A.y * ex) / den, u = (A.x * dy - A.y * dx) / den;
      if (t > 0 && u >= -1e-6 && u <= 1 + 1e-6) best = Math.min(best, t);
    }
    return best === Infinity ? this._foot.reach : best;
  }
  /** Maior distância do foco a um canto visível. */
  get reach() { return this._foot ? this._foot.reach : Math.hypot(this.halfW, this.halfH); }

  resize(w, h) {
    this.vw = w;
    this.vh = h;
    this.zoom = clamp(Math.min(w, h) / 820, 0.62, 1.5);
    this.calc3d();
  }

  /** Meia-largura / meia-altura máximas do que aparece na tela, em unidades do mundo (no 3D: da pegada no chão). */
  get halfW() { return this._foot ? Math.max(-this._foot.x0, this._foot.x1) : this.vw / 2 / this.zoom; }
  get halfH() { return this._foot ? Math.max(-this._foot.y0, this._foot.y1) : this.vh / 2 / this.zoom; }

  follow(tx, ty, dt, lambda = 6) {
    this.x = damp(this.x, tx, lambda, dt);
    this.y = damp(this.y, ty, lambda, dt);
  }

  snap(x, y) {
    this.x = x;
    this.y = y;
  }

  clampTo(W, H) {
    const f = this._foot;
    const l = f ? -f.x0 : this.halfW, r = f ? f.x1 : this.halfW, t = f ? -f.y0 : this.halfH, b = f ? f.y1 : this.halfH;
    this.x = W > l + r ? clamp(this.x, l, W - r) : W / 2;
    this.y = H > t + b ? clamp(this.y, t, H - b) : H / 2;
  }

  addTrauma(a) {
    this.trauma = Math.min(1, this.trauma + a * settings.shake);
  }

  kick(dx, dy) {
    this.kx += dx * settings.shake;
    this.ky += dy * settings.shake;
  }

  update(dt) {
    this.trauma = Math.max(0, this.trauma - dt * 1.6);
    this.kx = damp(this.kx, 0, 16, dt);
    this.ky = damp(this.ky, 0, 16, dt);
    const s = Math.pow(this.trauma, 1.6) * 20;
    this.ox = this.kx + (Math.random() * 2 - 1) * s;
    this.oy = this.ky + (Math.random() * 2 - 1) * s;
  }

  screenToWorld(sx, sy) {
    return this.unproject(sx, sy, 0);
  }

  view(margin = 0) {
    if (this._foot) {
      const f = this._foot;
      return { x0: this.x + f.x0 - margin, y0: this.y + f.y0 - margin, x1: this.x + f.x1 + margin, y1: this.y + f.y1 + margin };
    }
    const hw = this.halfW + margin, hh = this.halfH + margin;
    return { x0: this.x - hw, y0: this.y - hh, x1: this.x + hw, y1: this.y + hh };
  }
}
