/**
 * Contexto 2D "falso" que desenha no chão da cena 3D. As funções de mira e fantasmas do jogo (granada, torreta,
 * barricada, alvo, mira do controle, números de dano) foram escritas em coordenadas do mundo; este adaptador
 * recebe esses mesmos comandos (translate, rotate, arc, moveTo, lineTo, fillRect, fillText...), projeta cada ponto
 * pela câmera 3D e desenha no canvas de verdade. Assim o código não é duplicado e o resultado tem perspectiva.
 */
const TAU = Math.PI * 2;

const STYLE_KEYS = ['fillStyle', 'strokeStyle', 'lineWidth', 'globalAlpha', 'font', 'textAlign', 'textBaseline', 'lineDashOffset', 'lineCap', 'lineJoin'];

export class GroundCtx {
  constructor(ctx, cam) {
    this.c = ctx;
    this.cam = cam;
    this.h = 0.6;          // altura (acima do chão) onde os pontos são projetados
    this.stack = [];
    this.begin();
  }

  /** Recomeça um desenho: transformação identidade e estilos padrão. */
  begin(h = 0.6) {
    this.h = h;
    this.m = [1, 0, 0, 1, 0, 0];
    this.stack.length = 0;
    this.fillStyle = '#000';
    this.strokeStyle = '#000';
    this.lineWidth = 1;
    this.globalAlpha = 1;
    this.font = '10px sans-serif';
    this.textAlign = 'start';
    this.textBaseline = 'alphabetic';
    this.lineDashOffset = 0;
    this.lineCap = 'butt';
    this.lineJoin = 'miter';
    this.dash = [];
    this.sub = [];
  }

  save() {
    const s = { m: this.m.slice(), dash: this.dash.slice() };
    for (const k of STYLE_KEYS) s[k] = this[k];
    this.stack.push(s);
  }

  restore() {
    const s = this.stack.pop();
    if (!s) return;
    this.m = s.m;
    this.dash = s.dash;
    for (const k of STYLE_KEYS) this[k] = s[k];
  }

  translate(x, y) {
    const m = this.m;
    m[4] += m[0] * x + m[2] * y;
    m[5] += m[1] * x + m[3] * y;
  }

  rotate(a) {
    const m = this.m, c = Math.cos(a), s = Math.sin(a);
    const a0 = m[0], b0 = m[1], c0 = m[2], d0 = m[3];
    m[0] = a0 * c + c0 * s;
    m[1] = b0 * c + d0 * s;
    m[2] = -a0 * s + c0 * c;
    m[3] = -b0 * s + d0 * c;
  }

  scale(sx, sy) {
    const m = this.m;
    m[0] *= sx; m[1] *= sx; m[2] *= sy; m[3] *= sy;
  }

  /** Ponto local -> tela. */
  P(x, y, h = this.h) {
    const m = this.m;
    const wx = m[0] * x + m[2] * y + m[4], wy = m[1] * x + m[3] * y + m[5];
    return this.cam.worldToScreen(wx, wy, h);
  }

  /* ---- caminhos ---- */
  beginPath() { this.sub = []; }
  moveTo(x, y) { const p = this.P(x, y); this.sub.push({ pts: [p], closed: false }); }
  lineTo(x, y) {
    const p = this.P(x, y);
    if (!this.sub.length) this.sub.push({ pts: [p], closed: false });
    else this.sub[this.sub.length - 1].pts.push(p);
  }
  closePath() { if (this.sub.length) this.sub[this.sub.length - 1].closed = true; }
  arc(cx, cy, r, a0, a1, ccw = false) {
    let d = a1 - a0;
    if (!ccw && d < 0) d += TAU * Math.ceil(-d / TAU);
    if (ccw && d > 0) d -= TAU * Math.ceil(d / TAU);
    if (Math.abs(d) > TAU) d = Math.sign(d) * TAU;
    const n = Math.max(6, Math.ceil((Math.abs(d) / TAU) * 56));
    for (let i = 0; i <= n; i++) {
      const a = a0 + (d * i) / n, x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
      if (i === 0 && !this.sub.length) this.moveTo(x, y);
      else if (i === 0) this.lineTo(x, y);
      else this.lineTo(x, y);
    }
    if (Math.abs(d) >= TAU - 1e-6) this.closePath();
  }
  rect(x, y, w, h) {
    this.moveTo(x, y); this.lineTo(x + w, y); this.lineTo(x + w, y + h); this.lineTo(x, y + h); this.closePath();
  }

  /* ---- pintura ---- */
  applyStyle(stroke) {
    const c = this.c, z = this.cam.zoom;
    c.globalAlpha = this.globalAlpha;
    if (stroke) {
      c.strokeStyle = this.strokeStyle;
      c.lineWidth = Math.max(1, this.lineWidth * z);
      c.lineCap = this.lineCap;
      c.lineJoin = this.lineJoin;
      c.setLineDash(this.dash.map((d) => d * z));
      c.lineDashOffset = this.lineDashOffset * z;
    } else c.fillStyle = this.fillStyle;
  }
  trace() {
    const c = this.c;
    c.beginPath();
    for (const s of this.sub) {
      s.pts.forEach((p, i) => (i === 0 ? c.moveTo(p.x, p.y) : c.lineTo(p.x, p.y)));
      if (s.closed) c.closePath();
    }
  }
  fill() { this.c.save(); this.applyStyle(false); this.trace(); this.c.fill(); this.c.restore(); }
  stroke() { this.c.save(); this.applyStyle(true); this.trace(); this.c.stroke(); this.c.restore(); }
  fillRect(x, y, w, h) { const keep = this.sub; this.sub = []; this.rect(x, y, w, h); this.fill(); this.sub = keep; }
  strokeRect(x, y, w, h) { const keep = this.sub; this.sub = []; this.rect(x, y, w, h); this.stroke(); this.sub = keep; }
  setLineDash(d) { this.dash = d.slice(); }

  /* ---- texto: tamanho acompanha a perspectiva, o texto fica em pé na tela ---- */
  textSetup(x, y) {
    const p = this.P(x, y, this.h);
    const f = (this.cam.zoom * this.cam.d3) / Math.max(1, p.depth);
    const c = this.c;
    c.font = this.font.replace(/(\d+(?:\.\d+)?)px/, (m, n) => `${Math.max(7, Number(n) * f).toFixed(1)}px`);
    c.textAlign = this.textAlign;
    c.textBaseline = this.textBaseline;
    c.globalAlpha = this.globalAlpha;
    c.lineJoin = 'round';
    return p;
  }
  fillText(t, x, y) { this.c.save(); const p = this.textSetup(x, y); this.c.fillStyle = this.fillStyle; this.c.fillText(t, p.x, p.y); this.c.restore(); }
  strokeText(t, x, y) { this.c.save(); const p = this.textSetup(x, y); this.c.strokeStyle = this.strokeStyle; this.c.lineWidth = Math.max(2, this.lineWidth * 0.8); this.c.strokeText(t, p.x, p.y); this.c.restore(); }
  measureText(t) { return this.c.measureText(t); }
}
