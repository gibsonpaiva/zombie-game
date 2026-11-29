import { WORLD, TOWN, SHADOW } from './config.js';
import { mulberry32, makeNoise, clamp, TAU } from './utils.js';

const snap = (v) => Math.round(v / 4) * 4;

function distToSeg(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  const t = l2 ? clamp(((px - ax) * dx + (py - ay) * dy) / l2, 0, 1) : 0;
  const x = ax + dx * t - px, y = ay + dy * t - py;
  return Math.sqrt(x * x + y * y);
}

/** Liang–Barsky segment vs AABB intersection. */
function segRect(x0, y0, x1, y1, rx0, ry0, rx1, ry1) {
  let t0 = 0, t1 = 1;
  const dx = x1 - x0, dy = y1 - y0;
  const p = [-dx, dx, -dy, dy];
  const q = [x0 - rx0, rx1 - x0, y0 - ry0, ry1 - y0];
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      if (q[i] < 0) return false;
    } else {
      const t = q[i] / p[i];
      if (p[i] < 0) {
        if (t > t1) return false;
        if (t > t0) t0 = t;
      } else {
        if (t < t0) return false;
        if (t < t1) t1 = t;
      }
    }
  }
  return true;
}

const GRASS = [[66, 94, 56], [74, 104, 61], [82, 114, 66], [91, 124, 72]];
const TREE_DARK = ['#1d3622', '#21402a', '#264a2d', '#1a3020'];
const TREE_LIGHT = ['#2f5a36', '#356440', '#3a6b3e'];
const CONCRETE = ['#7d8287', '#8c9196', '#9ea3a7', '#6f757b', '#878a80'];
const ROOFS = ['#8a5442', '#9b6a4e', '#7c4c3c', '#a7826a', '#6e6e72', '#5f6a75'];
export { TREE_DARK, TREE_LIGHT };

export class GameMap {
  constructor(seed = 1337) {
    this.W = WORLD.W;
    this.H = WORLD.H;
    this.PIX = WORLD.PIX;
    this.seed = seed;
    this.riverHalf = 70;
    this.bridgeX = TOWN.x;
    this.buildings = [];
    this.trees = []; // {x, y, r, dark, light, kind}: guardadas ao pintar (a pintura é a fonte, o 3D só lê)
    this.cellSize = 256;
    this.rubble = [];   // prédios que desabaram (os registros de this.buildings, com .dead)
    this._stamp = 0;
    this.generate();
  }

  /* ---------- geometry queries ---------- */

  riverY(x) {
    return 640 + Math.sin(x * 0.0016 + 0.7) * 90 + Math.sin(x * 0.0047) * 28;
  }

  onBridge(x) {
    return Math.abs(x - this.bridgeX) < 34;
  }

  isWater(x, y) {
    return Math.abs(y - this.riverY(x)) < this.riverHalf && !this.onBridge(x);
  }

  roadDist(x, y) {
    let best = Infinity;
    for (const r of this.roads) {
      for (let i = 0; i < r.pts.length - 1; i++) {
        const [ax, ay] = r.pts[i], [bx, by] = r.pts[i + 1];
        best = Math.min(best, distToSeg(x, y, ax, ay, bx, by) - r.w / 2);
      }
    }
    for (const r of this.rings) {
      best = Math.min(best, Math.abs(Math.hypot(x - r.x, y - r.y) - r.r) - r.w / 2);
    }
    return best;
  }

  /**
   * No mapa 2D as árvores da floresta são pintadas primeiro e ruas, praça, pátio do óleo, terreiros e prédios
   * ficam por cima, escondendo as que estão embaixo. No 3D não há "por cima", então essas árvores não entram.
   */
  treeVisible3d(t) {
    if (t.kind === 'plaza') return true;
    const { x, y, r } = t;
    if (this.roadDist(x, y) < 4 + r * 0.35) return false;
    if (Math.hypot(x - TOWN.x, y - TOWN.y) < 135 + r * 0.3) return false;
    const by = this.riverY(this.bridgeX);
    if (Math.abs(x - this.bridgeX) < 34 + r * 0.3 && y > by - this.riverHalf - 24 && y < by + this.riverHalf + 24) return false;
    const o = this.oil;
    if (o && x > o.x - r * 0.3 && x < o.x + o.w + r * 0.3 && y > o.y - r * 0.3 && y < o.y + o.h + r * 0.3) return false;
    for (const yd of this.yards || []) if (x > yd.x && x < yd.x + yd.w && y > yd.y && y < yd.y + yd.h) return false;
    return !this.isBlockedRaw(x, y, 6 + r * 0.3);
  }
  forestAt(x, y) {
    const d = Math.hypot(x - TOWN.x, y - TOWN.y);
    if (d < 700) return false;
    const east = 0.11 * Math.exp(-(((x - 3300) ** 2) / 700 ** 2 + ((y - 1500) ** 2) / 520 ** 2));
    const north = 0.09 * Math.exp(-(((x - 2350) ** 2) / 380 ** 2 + ((y - 1450) ** 2) / 260 ** 2));
    return this.fbm(x * 0.0011 + 11.3, y * 0.0011 - 4.1, 4) + east + north > 0.585;
  }

  cellsFor(x0, y0, x1, y1, fn) {
    const cs = this.cellSize;
    const cx0 = clamp(Math.floor(x0 / cs), 0, this.gcols - 1), cx1 = clamp(Math.floor(x1 / cs), 0, this.gcols - 1);
    const cy0 = clamp(Math.floor(y0 / cs), 0, this.grows - 1), cy1 = clamp(Math.floor(y1 / cs), 0, this.grows - 1);
    for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) fn(this.grid[cy * this.gcols + cx]);
  }

  /** Push a circle entity ({x, y, radius}) out of buildings and world bounds. Returns true on contact. */
  resolveCircle(e) {
    const r = e.radius;
    const stamp = ++this._stamp;
    let hit = false;
    this.cellsFor(e.x - r, e.y - r, e.x + r, e.y + r, (cell) => {
      for (const b of cell) {
        if (b._s === stamp) continue;
        b._s = stamp;
        if (b.circle) {
          const dx = e.x - b.cx, dy = e.y - b.cy;
          const d = Math.hypot(dx, dy), min = r + b.r;
          if (d < min && d > 1e-4) {
            const k = (min - d) / d;
            e.x += dx * k;
            e.y += dy * k;
            hit = true;
          }
          continue;
        }
        const cx = clamp(e.x, b.x, b.x + b.w), cy = clamp(e.y, b.y, b.y + b.h);
        const dx = e.x - cx, dy = e.y - cy;
        const d2 = dx * dx + dy * dy;
        if (d2 >= r * r) continue;
        hit = true;
        if (d2 > 1e-6) {
          const d = Math.sqrt(d2), k = (r - d) / d;
          e.x += dx * k;
          e.y += dy * k;
        } else {
          const l = e.x - b.x, rr = b.x + b.w - e.x, t = e.y - b.y, bt = b.y + b.h - e.y;
          const m = Math.min(l, rr, t, bt);
          if (m === l) e.x = b.x - r;
          else if (m === rr) e.x = b.x + b.w + r;
          else if (m === t) e.y = b.y - r;
          else e.y = b.y + b.h + r;
        }
      }
    });
    if (e.x < r) { e.x = r; hit = true; }
    if (e.y < r) { e.y = r; hit = true; }
    if (e.x > this.W - r) { e.x = this.W - r; hit = true; }
    if (e.y > this.H - r) { e.y = this.H - r; hit = true; }
    return hit;
  }

  isBlocked(x, y, r = 0) {
    if (x < r || y < r || x > this.W - r || y > this.H - r) return true;
    let blocked = false;
    this.cellsFor(x - r, y - r, x + r, y + r, (cell) => {
      if (blocked) return;
      for (const b of cell) {
        if (b.circle) {
          if (Math.hypot(x - b.cx, y - b.cy) < r + b.r) { blocked = true; return; }
        } else {
          const dx = x - clamp(x, b.x, b.x + b.w), dy = y - clamp(y, b.y, b.y + b.h);
          if (dx * dx + dy * dy < r * r || (dx === 0 && dy === 0)) { blocked = true; return; }
        }
      }
    });
    return blocked;
  }

  /* ---------- destruição ---------- */

  /** Árvores (as que existem no 3D) a menos de `r` de (x, y). */
  treesNear(x, y, r, fn) {
    if (!this.treeGrid) {
      const cs = 128, cols = Math.ceil(this.W / cs), rows = Math.ceil(this.H / cs);
      const cells = Array.from({ length: cols * rows }, () => []);
      for (const t of this.trees) if (t._cm) cells[clamp(Math.floor(t.y / cs), 0, rows - 1) * cols + clamp(Math.floor(t.x / cs), 0, cols - 1)].push(t);
      this.treeGrid = { cs, cols, rows, cells };
    }
    const { cs, cols, rows, cells } = this.treeGrid;
    const x0 = clamp(Math.floor((x - r - 24) / cs), 0, cols - 1), x1 = clamp(Math.floor((x + r + 24) / cs), 0, cols - 1);
    const y0 = clamp(Math.floor((y - r - 24) / cs), 0, rows - 1), y1 = clamp(Math.floor((y + r + 24) / cs), 0, rows - 1);
    for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) for (const t of cells[cy * cols + cx]) fn(t);
  }
  /** O prédio desabou: sai da colisão (a grade é refeita). */
  removeBuilding(b) {
    b.dead = true;
    this.buildGrid();
  }
  /** Entulho de prédios caídos: quem passa por cima fica lento. */
  inRubble(x, y) {
    const r = this.rubble;
    for (let i = 0; i < r.length; i++) {
      const b = r[i];
      if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return true;
    }
    return false;
  }
  /** Pinta o terreno do prédio caído no minimapa (e no fundo que o desbotamento das manchas devolve). */
  markRubble(b) {
    const P = this.PIX, T = this.canvas.width, pad = 12;
    const x0 = Math.max(0, Math.floor((b.x - pad) / P)), y0 = Math.max(0, Math.floor((b.y - pad) / P));
    const x1 = Math.min(T, Math.ceil((b.x + b.w + pad) / P)), y1 = Math.min(T, Math.ceil((b.y + b.h + pad) / P));
    const pc = this.pristine.getContext('2d');
    // guarda o pedaço original em canvases pequenos (cópia placa-a-placa; getImageData trava o quadro)
    const copy = (src) => {
      const c = document.createElement('canvas');
      c.width = x1 - x0; c.height = y1 - y0;
      c.getContext('2d').drawImage(src, x0, y0, c.width, c.height, 0, 0, c.width, c.height);
      return c;
    };
    b._saved = { x0, y0, g: copy(this.canvas), p: copy(this.pristine) };
    this.g.fillStyle = '#6d675e';
    this.g.fillRect(b.x, b.y, b.w, b.h);
    pc.fillStyle = '#6d675e';
    pc.fillRect(b.x / P, b.y / P, b.w / P, b.h / P);
    this.rubble.push(b);
    this.dirty = true;
  }
  /** Volta todos os prédios de pé (nova partida). */
  restoreBuildings() {
    const pc = this.pristine.getContext('2d');
    for (const b of this.buildings) {
      if (!b.dead) continue;
      b.dead = false;
      if (b._saved) {
        const s = b._saved;
        for (const [ctx, src] of [[this.g, s.g], [pc, s.p]]) {
          ctx.save();
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.clearRect(s.x0, s.y0, src.width, src.height);
          ctx.drawImage(src, s.x0, s.y0);
          ctx.restore();
        }
        b._saved = null;
      }
    }
    this.rubble.length = 0;
    this.buildGrid();
    this.dirty = true;
  }

  pointBlocked(x, y) {
    if (x < 0 || y < 0 || x > this.W || y > this.H) return true;
    const cell = this.grid[clamp(Math.floor(y / this.cellSize), 0, this.grows - 1) * this.gcols + clamp(Math.floor(x / this.cellSize), 0, this.gcols - 1)];
    for (const b of cell) {
      if (b.circle) {
        if (Math.hypot(x - b.cx, y - b.cy) < b.r) return true;
      } else if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return true;
    }
    return false;
  }

  zoneAt(x, y) {
    let best = null, bd = Infinity;
    for (const z of this.zones) {
      const d = Math.hypot(x - z.x, y - z.y);
      if (d < z.r && d < bd) { bd = d; best = z; }
    }
    return best;
  }

  /* ---------- generation ---------- */

  generate() {
    const rng = (this.rng = mulberry32(this.seed));
    this.fbm = makeNoise(this.seed).fbm;
    this.defineRoads();
    this.zones = [
      { name: 'MARLAND', x: TOWN.x, y: TOWN.y, r: 640, ly: TOWN.y - 150 },
      { name: 'NORTHWEST REACH', x: 1350, y: 1900, r: 520, ly: 1880 },
      { name: 'BROOKLAND OIL FIELD', x: 730, y: 1240, r: 380, ly: 1060 },
      { name: 'RIVER CROSSING', x: 2048, y: 640, r: 420, ly: 830 },
      { name: 'EASTWOOD', x: 3300, y: 1500, r: 620, ly: 1500 },
      { name: 'SOUTH FARMS', x: 2750, y: 3400, r: 700, ly: 3300 },
      { name: 'WESTFIELD', x: 820, y: 2750, r: 560, ly: 2560 },
    ];

    const T = this.W / this.PIX;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = T;
    const g = canvas.getContext('2d');
    this.canvas = canvas;
    this.g = g;

    this.paintGround(g, T, rng);
    this.baseGround = document.createElement('canvas'); // terreno puro, para o chão do 3D
    this.baseGround.width = this.baseGround.height = T;
    this.baseGround.getContext('2d').drawImage(canvas, 0, 0);
    g.setTransform(1 / this.PIX, 0, 0, 1 / this.PIX, 0, 0);
    this.paintForest(g, rng);
    this.paintTrails(g);
    this.paintRoads(g);
    this.paintPlaza(g, rng);
    this.placeBuildings(rng);
    this.paintLoneTrees(g, rng);
    this.paintBuildings(g, rng);
    this.buildGrid();

    this.pristine = document.createElement('canvas');
    this.pristine.width = this.pristine.height = T;
    this.pristine.getContext('2d').drawImage(canvas, 0, 0);
  }
  /**
   * Chão para o desenho 3D: o mesmo terreno, trilhas, ruas, praça e terreiros, mas sem prédios, árvores
   * e sombras pintadas (no 3D esses são modelos). Os decais (sangue, queimado) são pintados aqui também.
   */
  buildGround3d() {
    if (this.ground3d) return this.ground3d;
    const T = this.W / this.PIX;
    const c = document.createElement('canvas');
    c.width = c.height = T;
    const g = c.getContext('2d');
    g.drawImage(this.baseGround, 0, 0);
    g.setTransform(1 / this.PIX, 0, 0, 1 / this.PIX, 0, 0);
    this.paintTrails(g);
    this.paintRoads(g);
    this.paintPlaza(g, null, false);
    this.paintYards(g);
    this.paintOilPad(g); // (g fica na escala do mundo, como o 2D: os decais usam unidades do mundo)
    this.ground3d = c;
    this.g3 = g;
    this.pristine3 = document.createElement('canvas');
    this.pristine3.width = this.pristine3.height = T;
    this.pristine3.getContext('2d').drawImage(c, 0, 0);
    return c;
  }

  defineRoads() {
    const t = TOWN;
    this.roads = [
      { pts: [[2048, -60], [2048, 4160]], w: 46, major: true },
      { pts: [[t.x, t.y], [3000, 2230], [4160, 2120]], w: 40, major: true },
      { pts: [[t.x, t.y], [1350, 2860], [-60, 3700]], w: 40, major: true },
      { pts: [[1780, 2090], [1200, 1700], [720, 1430]], w: 26 },
      { pts: [[t.x, t.y], [2700, 3050], [3300, 4160]], w: 28 },
      { pts: [[2048, 1300], [2800, 1250], [3500, 1450]], w: 22 },
    ];
    this.rings = [
      { x: t.x, y: t.y, r: 360, w: 28 },
      { x: t.x, y: t.y, r: 190, w: 22 },
    ];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU + 0.39;
      this.roads.push({
        pts: [[t.x + Math.cos(a) * 190, t.y + Math.sin(a) * 190], [t.x + Math.cos(a) * 560, t.y + Math.sin(a) * 560]],
        w: 20, street: true,
      });
    }
  }

  paintGround(g, T, rng) {
    const img = g.createImageData(T, T);
    const d = img.data;
    const P = this.PIX, half = this.riverHalf;
    for (let py = 0; py < T; py++) {
      const wy = (py + 0.5) * P;
      for (let px = 0; px < T; px++) {
        const wx = (px + 0.5) * P;
        const i = (py * T + px) * 4;
        const dither = rng();
        let r, gg, b;
        const dy = Math.abs(wy - this.riverY(wx));
        if (dy < half) {
          const k = dy / half;
          r = 24 + k * 22; gg = 62 + k * 34; b = 92 + k * 30;
          if (dither < 0.025 && k < 0.8) { r += 30; gg += 40; b += 40; }
        } else if (dy < half + 18) {
          r = 172; gg = 156; b = 112;
          if (dither < 0.2) { r -= 12; gg -= 12; b -= 10; }
        } else {
          const n = this.fbm(wx * 0.0016, wy * 0.0016, 3);
          const c = GRASS[clamp(Math.floor(((n - 0.32) / 0.36) * 4), 0, 3)];
          r = c[0]; gg = c[1]; b = c[2];
          if (dither < 0.05) { r += 7; gg += 8; b += 5; } else if (dither > 0.96) { r -= 6; gg -= 7; b -= 5; }
        }
        d[i] = r; d[i + 1] = gg; d[i + 2] = b; d[i + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
  }

  paintForest(g, rng) {
    const step = 20;
    // árvores soltas, com folga entre elas (nada de mata fechada): uma a cada ~100 unidades, no mínimo 70 de distância
    const KEEP = 0.04, MIN_DIST = 70;
    const cells = new Map();
    const sparse = (x, y) => {
      let h = Math.imul(Math.floor(x * 7.31) ^ 0x2f1b, 73856093) ^ Math.imul(Math.floor(y * 5.17) ^ 0x6a3d, 19349663);
      h ^= h >>> 13; h = Math.imul(h, 1274126177); h ^= h >>> 16;
      if (((h >>> 0) % 100000) / 100000 >= KEEP) return false;
      const cx = Math.floor(x / MIN_DIST), cy = Math.floor(y / MIN_DIST);
      for (let ix = cx - 1; ix <= cx + 1; ix++) for (let iy = cy - 1; iy <= cy + 1; iy++) {
        for (const p of cells.get(ix + ',' + iy) || []) if (Math.hypot(p[0] - x, p[1] - y) < MIN_DIST) return false;
      }
      const k = cx + ',' + cy;
      if (!cells.has(k)) cells.set(k, []);
      cells.get(k).push([x, y]);
      return true;
    };
    for (let y = 0; y < this.H; y += step) {
      for (let x = 0; x < this.W; x += step) {
        const jx = x + rng() * step, jy = y + rng() * step;
        if (Math.abs(jy - this.riverY(jx)) < this.riverHalf + 24) continue;
        if (!this.forestAt(jx, jy)) continue;
        const r = 9 + rng() * 9;
        const di = (rng() * TREE_DARK.length) | 0;
        const hasLight = rng() < 0.7;
        const li = hasLight ? (rng() * TREE_LIGHT.length) | 0 : -1;
        if (!sparse(jx, jy)) continue;
        g.fillStyle = TREE_DARK[di];
        g.beginPath(); g.arc(jx, jy, r, 0, TAU); g.fill();
        if (hasLight) {
          g.fillStyle = TREE_LIGHT[li];
          g.beginPath(); g.arc(jx - r * 0.3, jy - r * 0.3, r * 0.5, 0, TAU); g.fill();
        }
        this.trees.push({ x: jx, y: jy, r: r * 1.15, dark: di, light: li, kind: 'forest' });
      }
    }
  }

  paintTrails(g) {
    g.save();
    g.strokeStyle = 'rgba(190,170,120,0.85)';
    g.lineWidth = 10;
    g.setLineDash([16, 10]);
    g.lineCap = 'butt';
    const curves = [
      [[1500, 1950], [1200, 1500], [1000, 1200], [880, 980]],
      [[2600, 1650], [2900, 1300], [3300, 1100], [3700, 1000]],
      [[1300, 3000], [1500, 3400], [1900, 3600], [2300, 3950]],
      [[3000, 2600], [3300, 2800], [3500, 3100], [3950, 3200]],
      [[500, 1900], [700, 2100], [600, 2400], [700, 2600]],
      [[2200, 900], [2500, 1000], [2700, 950], [3000, 1050]],
    ];
    for (const c of curves) {
      g.beginPath();
      g.moveTo(c[0][0], c[0][1]);
      g.bezierCurveTo(c[1][0], c[1][1], c[2][0], c[2][1], c[3][0], c[3][1]);
      g.stroke();
    }
    g.beginPath();
    g.ellipse(820, 2760, 230, 140, 0, 0, TAU);
    g.stroke();
    g.restore();
  }

  strokeRoad(g, r) {
    g.beginPath();
    g.moveTo(r.pts[0][0], r.pts[0][1]);
    for (let i = 1; i < r.pts.length; i++) g.lineTo(r.pts[i][0], r.pts[i][1]);
    g.stroke();
  }

  paintRoads(g) {
    g.save();
    g.lineCap = 'round';
    g.lineJoin = 'round';
    const all = [...this.roads, ...this.rings.map((r) => ({ ring: r, w: r.w }))];
    const path = (r) => {
      if (r.ring) { g.beginPath(); g.arc(r.ring.x, r.ring.y, r.ring.r, 0, TAU); g.stroke(); }
      else this.strokeRoad(g, r);
    };
    g.strokeStyle = '#a7aba6';
    for (const r of all) { g.lineWidth = r.w + 8; path(r); }
    g.strokeStyle = '#7f8482';
    for (const r of all) { g.lineWidth = r.w; path(r); }
    g.strokeStyle = 'rgba(214,206,150,0.55)';
    g.setLineDash([24, 26]);
    g.lineWidth = 3;
    for (const r of this.roads) if (r.major) path(r);
    g.setLineDash([]);

    // bridge
    const bx = this.bridgeX, top = this.riverY(bx) - this.riverHalf - 20, bot = this.riverY(bx) + this.riverHalf + 20;
    g.fillStyle = '#6d6a63';
    g.fillRect(bx - 30, top, 60, bot - top);
    g.fillStyle = '#8f8b82';
    g.fillRect(bx - 24, top, 48, bot - top);
    g.fillStyle = '#3a3833';
    g.fillRect(bx - 32, top, 6, bot - top);
    g.fillRect(bx + 26, top, 6, bot - top);
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.fillRect(bx + 32, top + 10, 8, bot - top - 20);
    g.restore();
  }

  paintPlaza(g, rng, withProps = true) {
    const { x, y } = TOWN;
    g.fillStyle = '#b8b5a8';
    g.beginPath(); g.arc(x, y, 135, 0, TAU); g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.08)';
    g.lineWidth = 4;
    for (let k = -130; k <= 130; k += 24) {
      g.beginPath(); g.moveTo(x + k, y - 130); g.lineTo(x + k, y + 130); g.stroke();
      g.beginPath(); g.moveTo(x - 130, y + k); g.lineTo(x + 130, y + k); g.stroke();
    }
    if (!withProps) return; // no 3D a fonte e as árvores da praça viram modelos
    g.fillStyle = '#8e8b80';
    g.beginPath(); g.arc(x, y, 30, 0, TAU); g.fill();
    g.fillStyle = '#4b88a8';
    g.beginPath(); g.arc(x, y, 22, 0, TAU); g.fill();
    g.fillStyle = '#d9d6cc';
    g.beginPath(); g.arc(x, y, 6, 0, TAU); g.fill();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * TAU;
      const tx = x + Math.cos(a) * 112, ty = y + Math.sin(a) * 112;
      this.trees.push({ x: tx, y: ty, r: 13, dark: i % TREE_DARK.length, light: i % TREE_LIGHT.length, kind: 'plaza' });
      g.fillStyle = TREE_DARK[i % TREE_DARK.length];
      g.beginPath(); g.arc(tx, ty, 13, 0, TAU); g.fill();
      g.fillStyle = TREE_LIGHT[i % TREE_LIGHT.length];
      g.beginPath(); g.arc(tx - 4, ty - 4, 6, 0, TAU); g.fill();
    }
  }

  canPlace(x, y, w, h, margin, gap) {
    if (x < 40 || y < 40 || x + w > this.W - 40 || y + h > this.H - 40) return false;
    for (const sx of [x, x + w / 2, x + w]) {
      const ry = this.riverY(sx);
      if (y + h > ry - this.riverHalf - 40 && y < ry + this.riverHalf + 40) return false;
    }
    const pcx = clamp(TOWN.x, x, x + w), pcy = clamp(TOWN.y, y, y + h);
    if (Math.hypot(TOWN.x - pcx, TOWN.y - pcy) < 150) return false;
    for (const r of this.roads) {
      const hw = r.w / 2 + margin;
      for (let i = 0; i < r.pts.length - 1; i++) {
        const [ax, ay] = r.pts[i], [bx, by] = r.pts[i + 1];
        if (segRect(ax, ay, bx, by, x - hw, y - hw, x + w + hw, y + h + hw)) return false;
      }
    }
    for (const r of this.rings) {
      const hw = r.w / 2 + margin;
      const minD = Math.hypot(r.x - clamp(r.x, x, x + w), r.y - clamp(r.y, y, y + h));
      const maxD = Math.max(
        Math.hypot(r.x - x, r.y - y), Math.hypot(r.x - x - w, r.y - y),
        Math.hypot(r.x - x, r.y - y - h), Math.hypot(r.x - x - w, r.y - y - h),
      );
      if (minD <= r.r + hw && maxD >= r.r - hw) return false;
    }
    for (const b of this.buildings) {
      const bx = b.circle ? b.cx - b.r : b.x, by = b.circle ? b.cy - b.r : b.y;
      const bw = b.circle ? b.r * 2 : b.w, bh = b.circle ? b.r * 2 : b.h;
      if (x < bx + bw + gap && x + w + gap > bx && y < by + bh + gap && y + h + gap > by) return false;
    }
    return true;
  }

  tryBuilding(x, y, w, h, style, margin, gap) {
    x = snap(x); y = snap(y); w = snap(w); h = snap(h);
    if (!this.canPlace(x, y, w, h, margin, gap)) return false;
    this.buildings.push({ x, y, w, h, style });
    return true;
  }

  placeBuildings(rng) {
    // Oil field compound (fixed landmark)
    this.oil = { x: 540, y: 1090, w: 380, h: 300 };
    for (const [cx, cy] of [[620, 1170], [720, 1170], [620, 1290]]) {
      this.buildings.push({ circle: true, cx, cy, r: 38, style: 'tank' });
    }
    this.buildings.push({ x: 760, y: 1240, w: 100, h: 72, style: 'concrete' });

    // Town
    for (let i = 0; i < 3200; i++) {
      const a = rng() * TAU, r = 150 + Math.sqrt(rng()) * 480;
      const big = r < 420;
      const w = big ? 48 + rng() * 84 : 40 + rng() * 52;
      const h = big ? 48 + rng() * 84 : 36 + rng() * 46;
      this.tryBuilding(TOWN.x + Math.cos(a) * r - w / 2, TOWN.y + Math.sin(a) * r - h / 2, w, h, big ? 'concrete' : (rng() < 0.6 ? 'house' : 'concrete'), 10, 16);
    }

    // Houses along roads
    for (const road of this.roads) {
      if (road.street) continue;
      for (let i = 0; i < road.pts.length - 1; i++) {
        const [ax, ay] = road.pts[i], [bx, by] = road.pts[i + 1];
        const len = Math.hypot(bx - ax, by - ay);
        const ux = (bx - ax) / len, uy = (by - ay) / len, nx = -uy, ny = ux;
        for (let t = 60; t < len; t += 70) {
          if (rng() > 0.3) continue;
          const px = ax + ux * t, py = ay + uy * t;
          if (Math.hypot(px - TOWN.x, py - TOWN.y) < 660) continue;
          const side = rng() < 0.5 ? -1 : 1;
          const w = 32 + rng() * 36, h = 28 + rng() * 30;
          const off = road.w / 2 + 22 + rng() * 46 + Math.max(w, h) / 2;
          const cx = px + nx * off * side, cy = py + ny * off * side;
          if (this.forestAt(cx, cy)) continue;
          this.tryBuilding(cx - w / 2, cy - h / 2, w, h, 'house', 8, 14);
        }
      }
    }

    // Farm clusters
    this.yards = [];
    for (let k = 0; k < 40 && this.yards.length < 10; k++) {
      const x = 300 + rng() * (this.W - 600), y = 1000 + rng() * (this.H - 1300);
      if (Math.hypot(x - TOWN.x, y - TOWN.y) < 800 || this.forestAt(x, y)) continue;
      if (Math.hypot(x - 730, y - 1240) < 400) continue;
      const placed = [];
      const barn = this.tryBuilding(x, y, 70 + rng() * 30, 50 + rng() * 20, 'barn', 8, 12);
      if (!barn) continue;
      placed.push(this.buildings[this.buildings.length - 1]);
      for (let j = 0; j < 3; j++) {
        if (this.tryBuilding(x + (rng() - 0.3) * 160, y + (rng() - 0.3) * 140, 30 + rng() * 26, 28 + rng() * 22, 'house', 8, 12)) {
          placed.push(this.buildings[this.buildings.length - 1]);
        }
      }
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const b of placed) { x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); }
      this.yards.push({ x: x0 - 24, y: y0 - 24, w: x1 - x0 + 48, h: y1 - y0 + 48 });
    }
    this.scatterBuildings();
  }

  /**
   * Casas e prédios isolados ao longo do mapa, fora da cidade. Cada um fica a pelo menos SPACING de qualquer
   * outro prédio e longe de ruas e do rio. Usa um sorteio próprio, então o resto do mapa não muda.
   */
  scatterBuildings() {
    const SPACING = 230, WANT = 130;
    const rng = mulberry32(this.seed * 31 + 7);
    let placed = 0;
    for (let k = 0; k < 12000 && placed < WANT; k++) {
      const x = 80 + rng() * (this.W - 160), y = 80 + rng() * (this.H - 160);
      if (Math.hypot(x - TOWN.x, y - TOWN.y) < 720) continue;
      const big = rng() < 0.28;
      const w = big ? 52 + rng() * 60 : 32 + rng() * 36, h = big ? 46 + rng() * 52 : 28 + rng() * 30;
      if (this.tryBuilding(x - w / 2, y - h / 2, w, h, big ? 'concrete' : 'house', 14, SPACING)) placed++;
    }
    this.scattered = placed;
  }

  paintLoneTrees(g, rng) {
    for (let i = 0; i < 700; i++) {
      const x = rng() * this.W, y = rng() * this.H;
      if (Math.abs(y - this.riverY(x)) < this.riverHalf + 30) continue;
      if (this.forestAt(x, y) || this.roadDist(x, y) < 14 || Math.hypot(x - TOWN.x, y - TOWN.y) < 150) continue;
      if (this.isBlockedRaw(x, y, 22)) continue;
      const r = 8 + rng() * 7;
      g.fillStyle = 'rgba(0,0,0,0.25)';
      g.beginPath(); g.arc(x + 4, y + 5, r, 0, TAU); g.fill();
      const di = (rng() * TREE_DARK.length) | 0;
      g.fillStyle = TREE_DARK[di];
      g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
      const li = (rng() * TREE_LIGHT.length) | 0;
      g.fillStyle = TREE_LIGHT[li];
      g.beginPath(); g.arc(x - r * 0.3, y - r * 0.3, r * 0.5, 0, TAU); g.fill();
      this.trees.push({ x, y, r, dark: di, light: li, kind: 'lone' });
    }
  }

  isBlockedRaw(x, y, r) {
    for (const b of this.buildings) {
      if (b.dead) continue;
      if (b.circle) { if (Math.hypot(x - b.cx, y - b.cy) < r + b.r) return true; continue; }
      const dx = x - clamp(x, b.x, b.x + b.w), dy = y - clamp(y, b.y, b.y + b.h);
      if (dx * dx + dy * dy < r * r) return true;
    }
    return false;
  }

  paintBuildings(g, rng) {
    this.paintYards(g);
    this.paintOilPad(g);
    this.paintBuildingBodies(g, rng);
  }
  /** Terreiros de terra das fazendas. */
  paintYards(g) {
    g.fillStyle = 'rgba(176,156,110,0.75)';
    for (const y of this.yards) g.fillRect(snap(y.x), snap(y.y), snap(y.w), snap(y.h));
  }
  /** Pátio do campo de óleo e a cerca pontilhada. */
  paintOilPad(g) {
    const o = this.oil;
    g.fillStyle = '#8d8a86';
    g.fillRect(o.x, o.y, o.w, o.h);
    g.fillStyle = '#9c99a6';
    g.fillRect(o.x + 8, o.y + 8, o.w - 16, o.h - 16);
    g.strokeStyle = '#d6d3de';
    g.lineWidth = 4;
    g.setLineDash([10, 6]);
    g.strokeRect(o.x, o.y, o.w, o.h);
    g.setLineDash([]);
    g.strokeStyle = '#5a5866';
    g.lineWidth = 6;
    g.beginPath();
    g.moveTo(620, 1170); g.lineTo(810, 1170); g.lineTo(810, 1240);
    g.moveTo(620, 1290); g.lineTo(760, 1290);
    g.stroke();
  }
  paintBuildingBodies(g, rng) {
    // sombras longas e macias: o prédio é "arrastado" na direção da lua com transparência
    // decrescente (perto da base fica mais escuro) e depois uma sombra de contato curta
    const L = 34, steps = 9;
    for (let k = steps; k >= 1; k--) {
      const t = k / steps, ox = SHADOW.dx * L * t, oy = SHADOW.dy * L * t;
      g.fillStyle = `rgba(0,0,0,${0.035 + (1 - t) * 0.05})`;
      for (const b of this.buildings) {
        if (b.circle) { g.beginPath(); g.arc(b.cx + ox, b.cy + oy, b.r + 3 * t, 0, TAU); g.fill(); }
        else g.fillRect(b.x + ox - 2 * t, b.y + oy - 2 * t, b.w + 4 * t, b.h + 4 * t);
      }
    }
    g.fillStyle = 'rgba(0,0,0,0.22)';
    for (const b of this.buildings) {
      if (b.circle) { g.beginPath(); g.arc(b.cx + SHADOW.dx * 5, b.cy + SHADOW.dy * 5, b.r, 0, TAU); g.fill(); }
      else g.fillRect(b.x + SHADOW.dx * 5, b.y + SHADOW.dy * 5, b.w, b.h);
    }

    for (const b of this.buildings) {
      if (b.circle) {
        g.fillStyle = '#c9cccc'; g.beginPath(); g.arc(b.cx, b.cy, b.r, 0, TAU); g.fill();
        g.fillStyle = '#e4e6e6'; g.beginPath(); g.arc(b.cx - 4, b.cy - 4, b.r - 8, 0, TAU); g.fill();
        g.strokeStyle = '#a3a7a8'; g.lineWidth = 4; g.beginPath(); g.arc(b.cx, b.cy, b.r - 14, 0, TAU); g.stroke();
        continue;
      }
      const { x, y, w, h } = b;
      if (b.style === 'concrete') {
        const base = CONCRETE[(rng() * CONCRETE.length) | 0];
        b.color = base;
        g.fillStyle = '#4d5156';
        g.fillRect(x, y + h - 10, w, 10);
        g.fillStyle = base;
        g.fillRect(x, y, w, h - 10);
        g.fillStyle = 'rgba(255,255,255,0.18)';
        g.fillRect(x, y, w, 4);
        g.fillRect(x, y, 4, h - 10);
        g.fillStyle = 'rgba(0,0,0,0.12)';
        g.fillRect(x + 8, y + 8, w - 16, h - 26);
        g.fillStyle = 'rgba(0,0,0,0.25)';
        const vents = 1 + ((rng() * 3) | 0);
        for (let v = 0; v < vents; v++) {
          g.fillRect(snap(x + 12 + rng() * (w - 32)), snap(y + 12 + rng() * (h - 40)), 8, 8);
        }
        // windows on facade
        g.fillStyle = 'rgba(255,214,120,0.35)';
        for (let wx = x + 6; wx < x + w - 8; wx += 12) if (rng() < 0.35) g.fillRect(wx, y + h - 8, 4, 4);
        if (w * h > 8500 && rng() < 0.35) {
          const cx = x + w / 2, cy = y + (h - 10) / 2;
          g.strokeStyle = 'rgba(240,240,220,0.7)'; g.lineWidth = 4;
          g.beginPath(); g.arc(cx, cy, Math.min(w, h) * 0.25, 0, TAU); g.stroke();
          g.beginPath(); g.moveTo(cx - 8, cy - 10); g.lineTo(cx - 8, cy + 10); g.moveTo(cx + 8, cy - 10); g.lineTo(cx + 8, cy + 10); g.moveTo(cx - 8, cy); g.lineTo(cx + 8, cy); g.stroke();
        }
      } else {
        const roof = b.style === 'barn' ? '#8f3f34' : ROOFS[(rng() * ROOFS.length) | 0];
        b.color = roof;
        g.fillStyle = '#d4cdbf';
        g.fillRect(x, y + h - 8, w, 8);
        g.fillStyle = roof;
        g.fillRect(x, y, w, h - 8);
        g.fillStyle = 'rgba(0,0,0,0.22)';
        if (w >= h) g.fillRect(x, y + (h - 8) / 2, w, (h - 8) / 2);
        else g.fillRect(x + w / 2, y, w / 2, h - 8);
        g.fillStyle = b.style === 'barn' ? 'rgba(255,255,255,0.55)' : 'rgba(255,255,255,0.2)';
        if (w >= h) g.fillRect(x, snap(y + (h - 8) / 2 - 2), w, 4);
        else g.fillRect(snap(x + w / 2 - 2), y, 4, h - 8);
      }
    }
  }

  buildGrid() {
    const cs = this.cellSize;
    this.gcols = Math.ceil(this.W / cs);
    this.grows = Math.ceil(this.H / cs);
    this.grid = Array.from({ length: this.gcols * this.grows }, () => []);
    for (const b of this.buildings) {
      if (b.dead) continue; // prédio que desabou não bloqueia mais
      const x0 = b.circle ? b.cx - b.r : b.x, y0 = b.circle ? b.cy - b.r : b.y;
      const x1 = b.circle ? b.cx + b.r : b.x + b.w, y1 = b.circle ? b.cy + b.r : b.y + b.h;
      this.cellsFor(x0, y0, x1, y1, (cell) => cell.push(b));
    }
  }

  /* ---------- runtime drawing ---------- */

  /** Os decais (sangue, queimado) vão para o mapa 2D (minimapa) e, quando existe, para o chão do 3D. */
  decalCtxs() {
    return this.g3 ? [this.g, this.g3] : [this.g];
  }
  resetDecals() {
    this.dirty = true;
    for (const [g, src] of [[this.g, this.pristine], [this.g3, this.pristine3]]) {
      if (!g) continue;
      g.save();
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.drawImage(src, 0, 0);
      g.restore();
    }
  }
  /** Gota de sangue que caiu: 1 a 2 pixels do mapa. */
  drip(x, y, size, color) {
    this.dirty = true;
    const second = size > 2.8 ? (Math.random() < 0.5 ? -4 : 4) : 0;
    for (const g of this.decalCtxs()) {
      g.globalAlpha = 0.6;
      g.fillStyle = color;
      g.fillRect(snap(x - 2), snap(y - 2), 4, 4);
      if (size > 2.8) g.fillRect(snap(x - 2 + second), snap(y - 2), 4, 4);
      g.globalAlpha = 1;
    }
  }
  /**
   * Desbota as manchas (sangue, queimado) devolvendo um pouco do chão original.
   * Uma faixa por chamada (1/8 do mapa), para não pesar num quadro só.
   */
  fadeDecals(amount) {
    this.dirty = true;
    const T = this.canvas.width, band = T / 8;
    this._fadeBand = ((this._fadeBand || 0) + 1) % 8;
    const y = this._fadeBand * band;
    for (const [g, src] of [[this.g, this.pristine], [this.g3, this.pristine3]]) {
      if (!g) continue;
      g.save();
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalAlpha = amount;
      g.drawImage(src, 0, y, T, band, 0, y, T, band);
      g.restore();
    }
  }
  /** Pinta no mapa uma imagem em pixels do mapa, com o canto em (ox, oy) do mundo. */
  paintCanvas(c, ox, oy, P) {
    this.dirty = true;
    for (const g of this.decalCtxs()) g.drawImage(c, ox, oy, c.width * P, c.height * P);
  }
  /**
   * Cratera da granada, pintada no chão (e no minimapa): buraco escuro, borda de terra revirada, chamuscado
   * pontilhado em volta e raios de fuligem. Contorno irregular; não pinta na água. Desbota como as outras manchas.
   */
  crater(x, y, R) {
    this.dirty = true;
    const S = 4, TAU2 = Math.PI * 2;
    const x0 = Math.floor((x - R * 1.15) / S) * S, y0 = Math.floor((y - R * 1.15) / S) * S, n = Math.ceil((R * 2.3) / S);
    const seed = (Math.random() * 1e6) | 0;
    const hash = (a, b) => {
      let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ seed;
      h = Math.imul(h ^ (h >>> 13), 1274126177);
      return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
    };
    const STY = ['', 'rgba(20,14,10,0.30)', 'rgba(14,10,8,0.52)', 'rgba(92,78,58,0.75)', 'rgba(26,18,13,0.92)'];
    const rows = [];
    for (let j = 0; j < n; j++) {
      const row = new Uint8Array(n);
      for (let i = 0; i < n; i++) {
        const wx = x0 + i * S + S / 2, wy = y0 + j * S + S / 2;
        if (this.isWater(wx, wy)) continue;
        const dx = wx - x, dy = wy - y, ang = Math.atan2(dy, dx) + Math.PI;
        const edge = 1 + (hash(Math.floor((ang / TAU2) * 28), 7) - 0.5) * 0.24;
        const dd = Math.hypot(dx, dy) / R / edge;
        let c = 0;
        if (dd < 0.34) c = 4;
        else if (dd < 0.46) c = 3;
        else if (dd < 1 && hash(i, j) < 0.55 + 0.45 * (1 - dd)) c = dd < 0.7 ? 2 : 1;
        if (c < 2 && dd > 0.3 && dd < 1.12 && hash(Math.floor((ang / TAU2) * 40), 31) > 0.72 && hash(j, i) < 0.85) c = 2; // raios de fuligem
        row[i] = c;
      }
      rows.push(row);
    }
    for (const g of this.decalCtxs()) {
      for (let j = 0; j < n; j++) {
        const row = rows[j], wy = y0 + j * S;
        let i = 0;
        while (i < n) {
          const c = row[i];
          if (!c) { i++; continue; }
          let k = i;
          while (k < n && row[k] === c) k++;
          g.fillStyle = STY[c];
          g.fillRect(x0 + i * S, wy, (k - i) * S, S);
          i = k;
        }
      }
    }
  }
  /**
   * Faixa chamuscada do rastro do jetpack, pintada no chão (e no minimapa): miolo escuro pontilhado com falhas, borda
   * rala e contorno irregular, em células de 4×4 como a cratera. Não pinta na água. Desbota como as outras manchas.
   */
  scorchLine(x0, y0, x1, y1, w) {
    this.dirty = true;
    const S = 4, hw = (w / 2) * 1.15, pad = hw + S * 2;
    const sx = x1 - x0, sy = y1 - y0, l2 = sx * sx + sy * sy, len = Math.sqrt(l2);
    const bx = Math.floor((Math.min(x0, x1) - pad) / S) * S, by = Math.floor((Math.min(y0, y1) - pad) / S) * S;
    const nx = Math.ceil((Math.max(x0, x1) + pad - bx) / S), ny = Math.ceil((Math.max(y0, y1) + pad - by) / S);
    const seed = (Math.random() * 1e6) | 0;
    const hash = (a, b) => {
      let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ seed;
      h = Math.imul(h ^ (h >>> 13), 1274126177);
      return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
    };
    const STY = ['', 'rgba(20,14,10,0.26)', 'rgba(14,10,8,0.46)', 'rgba(10,8,6,0.68)'];
    const rows = [];
    for (let j = 0; j < ny; j++) {
      const row = new Uint8Array(nx);
      for (let i = 0; i < nx; i++) {
        const wx = bx + i * S + S / 2, wy = by + j * S + S / 2;
        if (this.isWater(wx, wy) || this.pointBlocked(wx, wy)) continue;
        const u = l2 > 1e-6 ? clamp(((wx - x0) * sx + (wy - y0) * sy) / l2, 0, 1) : 0;
        const d = Math.hypot(wx - (x0 + sx * u), wy - (y0 + sy * u));
        const edge = 1 + (hash(Math.floor((u * len) / 12), 7) - 0.5) * 0.35;
        const dd = d / hw / edge, h = hash(i, j);
        let c = 0;
        if (dd < 0.5) c = h < 0.82 ? (hash(j, i) < 0.35 ? 3 : 2) : 1;
        else if (dd < 0.85) c = h < 0.7 ? 2 : h < 0.9 ? 1 : 0;
        else if (dd < 1) c = h < 0.4 ? 1 : 0;
        row[i] = c;
      }
      rows.push(row);
    }
    for (const g of this.decalCtxs()) {
      for (let j = 0; j < ny; j++) {
        const row = rows[j], wy = by + j * S;
        let i = 0;
        while (i < nx) {
          const c = row[i];
          if (!c) { i++; continue; }
          let k = i;
          while (k < nx && row[k] === c) k++;
          g.fillStyle = STY[c];
          g.fillRect(bx + i * S, wy, (k - i) * S, S);
          i = k;
        }
      }
    }
  }
  stain(x, y, size, color) {
    this.dirty = true;
    const n = 4 + (size | 0);
    const pts = [];
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, d = Math.random() * size;
      pts.push([snap(x + Math.cos(a) * d), snap(y + Math.sin(a) * d)]);
    }
    for (const g of this.decalCtxs()) {
      g.fillStyle = color;
      for (const [px, py] of pts) g.fillRect(px, py, 4, 4);
    }
  }
}
