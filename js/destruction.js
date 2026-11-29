import { DESTRUCT } from './config.js';
import { rand, clamp, TAU } from './utils.js';
import { TREE_DARK, TREE_LIGHT } from './map.js';
import { sfx } from './audio.js';

/**
 * Destruição de casas, celeiros, prédios de concreto e árvores, em blocos.
 *
 * Um prédio inteiro continua sendo o modelo liso de sempre (render3d/world3d.js). No primeiro dano ele vira um
 * `BlockBuilding`: uma grade de blocos de 4 unidades (a mesma forma e as mesmas cores do modelo liso). Os blocos
 * arrancados viram pedaços (`pieces`) que voam, quicam e ficam no chão. Quando o prédio perde `collapseLoss` dos
 * blocos (ou toma dano de granada demais) ele desaba: sai da colisão, vira um monte de entulho e deixa o chão lento.
 * Este arquivo é só a simulação; o desenho está em render3d/blocks3d.js.
 */
const BS = DESTRUCT.block;
const GRAVITY = 900;
const hex = (s) => (typeof s === 'number' ? s : parseInt(s.slice(1), 16));
function shade(c, k) {
  const r = Math.min(255, Math.round(((c >> 16) & 255) * k)), g = Math.min(255, Math.round(((c >> 8) & 255) * k)), b = Math.min(255, Math.round((c & 255) * k));
  return (r << 16) | (g << 8) | b;
}
function hash3(a, b, c) {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const kindOf = (b) => (b.style === 'concrete' ? 'concrete' : b.style === 'barn' ? 'barn' : 'house');
const GLASS = 0x2f4a66;

/** Grade de blocos. Índice (y, z, x); x vai para leste, z para o sul (y do mundo) e y é a altura. */
export class Grid {
  constructor(nx, ny, nz, ox, oz) {
    this.nx = nx; this.ny = ny; this.nz = nz;
    this.ox = ox; this.oz = oz;     // canto (x, y do mundo) da célula 0,0
    this.solid = new Uint8Array(nx * ny * nz);
    this.col = new Uint32Array(nx * ny * nz);
    this.count = 0;
    this.wallRows = 0;              // andares de parede (o que fica abaixo é "dentro" do prédio)
  }
  i(x, y, z) { return (y * this.nz + z) * this.nx + x; }
  inside(x, y, z) { return x >= 0 && y >= 0 && z >= 0 && x < this.nx && y < this.ny && z < this.nz; }
  has(x, y, z) { return this.inside(x, y, z) && this.solid[this.i(x, y, z)] === 1; }
  set(x, y, z, c) {
    if (!this.inside(x, y, z)) return;
    const i = this.i(x, y, z);
    if (!this.solid[i]) { this.solid[i] = 1; this.count++; }
    this.col[i] = c;
  }
  /** Só troca a cor se já existe bloco (janela, porta). */
  paint(x, y, z, c) {
    if (this.has(x, y, z)) this.col[this.i(x, y, z)] = c;
  }
  del(x, y, z) {
    const i = this.i(x, y, z);
    if (!this.solid[i]) return -1;
    this.solid[i] = 0;
    this.count--;
    return this.col[i];
  }
  wx(x) { return this.ox + (x + 0.5) * BS; }
  wz(z) { return this.oz + (z + 0.5) * BS; }
  wy(y) { return (y + 0.5) * BS; }
}

/* ---------------- montagem dos modelos de blocos ---------------- */

function windows(g, nx, nz, y, step, width, door, s) {
  const put = (x, z, side) => { for (let k = 0; k < width; k++) { if (side === 'x') g.paint(x + k, y, z, GLASS); else g.paint(x, y, z + k, GLASS); } };
  for (let x = 2; x + width <= nx; x += step) {
    if (!(door && y < door.rows && x + width > door.x0 && x < door.x1) && hash3(x + s, y, 1) < 0.85) put(x, nz, 'x');
    if (hash3(x + s, y, 2) < 0.85) put(x, 1, 'x');
  }
  for (let z = 2; z + width <= nz; z += step) {
    if (hash3(z + s, y, 3) < 0.85) put(nx, z, 'z');
    if (hash3(z + s, y, 4) < 0.85) put(1, z, 'z');
  }
}

function buildGabled(b, barn) {
  const nx = Math.round(b.w / BS), nz = Math.round(b.h / BS);
  const gx = nx + 2, gz = nz + 2;
  const wallRows = barn ? 9 : 7, riseC = barn ? 6 : 4;
  const g = new Grid(gx, wallRows + riseC + 2, gz, b.x - BS, b.y - BS);
  g.wallRows = wallRows;
  const s = (b.x * 7 + b.y * 13) | 0;
  const wall = barn ? 0xb4604c : 0xd4cdbf, skirt = barn ? 0x6e4036 : 0xa39a86, roof = hex(b.color || '#8a5442');
  const jit = (c, x, y, z, a = 0.07) => shade(c, 1 - a / 2 + hash3(x + s, y, z) * a);
  const perim = (x, z) => x === 1 || x === nx || z === 1 || z === nz;
  for (let z = 1; z <= nz; z++) for (let x = 1; x <= nx; x++) {
    if (!perim(x, z)) continue;
    for (let y = 0; y < wallRows; y++) g.set(x, y, z, jit(y === 0 ? skirt : wall, x, y, z));
  }
  const alongX = b.w >= b.h;
  const U = alongX ? gz : gx, center = (U - 1) / 2, half = U / 2;
  const lvl = (x, z) => {
    const u = alongX ? z : x;
    return wallRows + Math.max(0, Math.ceil(riseC * (1 - Math.abs(u - center) / half)) - 1);
  };
  for (let z = 0; z < gz; z++) for (let x = 0; x < gx; x++) {
    const L = lvl(x, z);
    g.set(x, L, z, jit(roof, x, L, z, 0.12 + (L % 2) * 0.04));
  }
  // oitões (o triângulo da parede nas pontas do telhado)
  for (let z = 1; z <= nz; z++) for (let x = 1; x <= nx; x++) {
    const end = alongX ? (x === 1 || x === nx) : (z === 1 || z === nz);
    if (!end) continue;
    for (let y = wallRows; y < lvl(x, z); y++) g.set(x, y, z, jit(wall, x, y, z));
  }
  // porta (casa) ou portão com cruz (celeiro) na parede sul
  let door;
  if (!barn) {
    const x0 = 1 + Math.max(1, Math.round(nx * 0.25) - 1);
    door = { x0, x1: x0 + 2, rows: 4 };
    for (let y = 0; y < 4; y++) for (let x = x0; x < x0 + 2; x++) g.paint(x, y, nz, 0x9c2f2f);
  } else {
    const gw = Math.max(2, Math.round(Math.min(26, b.w * 0.4) / BS)), x0 = 1 + Math.floor((nx - gw) / 2);
    door = { x0, x1: x0 + gw, rows: 6 };
    for (let y = 0; y < 6; y++) for (let x = x0; x < x0 + gw; x++) g.paint(x, y, nz, y === 2 || x === x0 + (gw >> 1) ? 0xefe7d6 : 0x6b2f26);
  }
  windows(g, nx, nz, barn ? 6 : 3, barn ? 5 : 4, barn ? 1 : 2, door, s);
  // chaminé
  if (!barn && hash3(s, 6, 0) < 0.6) {
    const cx = 1 + Math.floor(nx * (0.2 + hash3(s, 7, 0) * 0.6)), cz = 1 + Math.floor(nz * 0.3);
    for (let y = wallRows; y <= wallRows + riseC; y++) g.set(cx, y, cz, shade(0x7a4a3c, 0.95 + hash3(cx, y, s) * 0.1));
  }
  return { g, top: (wallRows + riseC) * BS };
}

function buildConcrete(b) {
  const nx = Math.round(b.w / BS), nz = Math.round(b.h / BS);
  const gx = nx + 2, gz = nz + 2;
  const floors = 1 + Math.min(3, Math.floor((b.w * b.h) / 2600));
  const H = 36 + floors * 14, wallRows = Math.round(H / BS);
  const g = new Grid(gx, wallRows + 5, gz, b.x - BS, b.y - BS);
  g.wallRows = wallRows;
  const s = (b.x * 7 + b.y * 13) | 0;
  const base = hex(b.color || '#8c9196'), wall = shade(base, 0.8), para = shade(base, 1.1);
  const jit = (c, x, y, z, a = 0.07) => shade(c, 1 - a / 2 + hash3(x + s, y, z) * a);
  const perim = (x, z) => x === 1 || x === nx || z === 1 || z === nz;
  for (let z = 1; z <= nz; z++) for (let x = 1; x <= nx; x++) {
    if (perim(x, z)) for (let y = 0; y < wallRows; y++) g.set(x, y, z, jit(y === 0 ? 0x4d5156 : wall, x, y, z));
    g.set(x, wallRows, z, jit(base, x, wallRows, z));                         // laje
    if (perim(x, z)) g.set(x, wallRows + 1, z, jit(para, x, wallRows + 1, z)); // mureta
  }
  const vents = 1 + Math.floor(hash3(s, 8, 0) * 3);
  for (let v = 0; v < vents; v++) {
    const vx = 3 + Math.floor(hash3(s, 10 + v, 0) * Math.max(1, nx - 6)), vz = 3 + Math.floor(hash3(s, 20 + v, 0) * Math.max(1, nz - 6));
    const vh = 1 + Math.floor(hash3(s, 30 + v, 0) * 2);
    for (let dz = 0; dz < 2; dz++) for (let dx = 0; dx < 2; dx++) for (let y = wallRows + 1; y <= wallRows + vh; y++) g.set(vx + dx, y, vz + dz, 0x3d4247);
  }
  const dx0 = 1 + Math.floor((nx - 3) / 2);
  const door = { x0: dx0, x1: dx0 + 3, rows: 4 };
  for (let y = 0; y < 4; y++) for (let x = dx0; x < dx0 + 3; x++) g.paint(x, y, nz, 0x2b2f36);
  for (let r = 0; r < floors; r++) {
    const y = Math.round((12 + 14 * r) / BS);
    if (y + 1 > wallRows - 1) break;
    windows(g, nx, nz, y, 4, 2, door, s);
  }
  return { g, top: (wallRows + 1) * BS };
}

/** Prédio em blocos. `g` tem as paredes e o telhado; depois do desabamento sobra só `rubble`. */
export class BlockBuilding {
  constructor(b) {
    this.b = b;
    this.id = b.id;
    this.kind = kindOf(b);
    const { g, top } = this.kind === 'concrete' ? buildConcrete(b) : buildGabled(b, this.kind === 'barn');
    this.g = g;
    this.top = top;
    this.total = g.count;
    this.removed = 0;
    this.dmg = 0;        // dano de granada acumulado (1 = desaba)
    this.state = 'blocks';
    this.rubble = null;
    this.dirty = true;
    this.shown = false;  // o renderer já escondeu o modelo liso?
  }
  loss() { return this.removed / this.total; }
}

/* ---------------- simulação ---------------- */

export class Destruction {
  constructor(game) {
    this.game = game;
    this.map = game.map;
    this.models = new Map();
    this.pieces = [];
    this.touched = new Set();   // árvores mexidas (voltam ao normal na nova partida)
    this.treeDirty = new Set(); // árvores que o renderer ainda precisa atualizar
    this.resetSeq = 0;
    this.stats = { collapsed: 0, chipped: 0 };
    this.map.buildings.forEach((b, i) => { b.id = i; });
  }

  model(b, create = true) {
    let m = this.models.get(b.id);
    if (!m && create) { m = new BlockBuilding(b); this.models.set(b.id, m); }
    return m || null;
  }

  buildingAt(x, y) {
    const m = this.map;
    if (x < 0 || y < 0 || x > m.W || y > m.H) return null;
    const cell = m.grid[clamp(Math.floor(y / m.cellSize), 0, m.grows - 1) * m.gcols + clamp(Math.floor(x / m.cellSize), 0, m.gcols - 1)];
    for (const b of cell) if (!b.circle && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return b;
    return null;
  }

  /* ----- pedaços soltos ----- */

  addPiece(x, y, h, vx, vy, vh, col, size = BS, free = false) {
    const list = this.pieces;
    if (list.length >= DESTRUCT.maxPieces) {
      let k = list.findIndex((p) => p.rest);
      if (k < 0) k = 0;
      list.splice(k, 1);
    }
    const p = {
      x, y, h, vx, vy, vh, col, s: size, free, rest: false, t: 0, trail: 0, tt: 0,
      rx: rand(0, TAU), ry: rand(0, TAU), rz: rand(0, TAU), wx: rand(-9, 9), wy: rand(-9, 9), wz: rand(-9, 9),
    };
    list.push(p);
    return p;
  }

  /** Torrões de terra e pedra arrancados pela granada: voam em arco, quicam e ficam no chão; os grandes largam fumaça. */
  blastDirt(x, y, R) {
    const cols = [0x4a3c2e, 0x3a2f26, 0x5a4a38, 0x2b2622, 0x6b665e, 0x7a6f5c];
    for (let i = 0; i < 38; i++) {
      const a = rand(0, TAU), sp = rand(0.25, 1) * R * 3.2, big = Math.random() < 0.22;
      const p = this.addPiece(x + Math.cos(a) * 8, y + Math.sin(a) * 8, rand(4, 14), Math.cos(a) * sp, Math.sin(a) * sp, rand(280, 640), cols[(Math.random() * cols.length) | 0], BS * (big ? rand(0.9, 1.3) : rand(0.45, 0.8)), true);
      if (big) p.trail = rand(0.5, 0.9);
    }
  }

  /** Zumbi morto pela granada: blocos da pele e da roupa dele voam (só visual) e fica uma marca chamuscada. */
  corpseBurst(e, ux, uy) {
    const cols = [hex(e.skin), hex(e.cloth), hex(e.skin), 0x3a1a1a];
    const big = e.radius > 20, sc = Math.sqrt(e.radius / 15);
    for (let i = big ? 12 : 7; i > 0; i--) {
      this.addPiece(e.x + rand(-6, 6), e.y + rand(-6, 6), rand(8, 26) * sc, ux * rand(80, 360) + rand(-90, 90), uy * rand(80, 360) + rand(-90, 90), rand(180, 520), cols[(Math.random() * cols.length) | 0], BS * rand(0.5, 0.9) * sc, true);
    }
    this.map.stain(e.x, e.y, e.radius * 0.9, 'rgba(14,10,8,0.6)');
  }


  update(dt) {
    const list = this.pieces, map = this.map, life = DESTRUCT.pieceLife;
    for (let i = list.length - 1; i >= 0; i--) {
      const p = list[i];
      if (p.rest) {
        p.t += dt;
        if (p.t > life) {
          p.fade = (p.fade || 0) + dt / 1.2;
          if (p.fade >= 1) { list[i] = list[list.length - 1]; list.pop(); }
        }
        continue;
      }
      if (p.trail > 0) { // torrão grande: deixa um rastro de fumaça e brasa enquanto voa
        p.trail -= dt;
        p.tt -= dt;
        if (p.tt <= 0) {
          p.tt = 0.05;
          const fx = this.game.effects;
          fx.plume({ x: p.x, y: p.y, z: p.h, vx: 0, vy: 0, vz: 14, vdrag: 1, buoy: 10, life: rand(1.2, 1.9), size: rand(7, 11), grow: 12, drag: 2, delay: 0, dark: 1, dens: 0.6, color: '' });
          // pedra em chamas: brasa que esfria e, de vez em quando, uma língua de fogo presa à pedra
          if (fx.count(1)) fx.fireEmber(p.x, p.y, p.h, 10, rand(0.3, 0.6), rand(3.5, 5.5), 10); // respeita o menu Partículas
          if (Math.random() < 0.4 && fx.count(1)) fx.tongue(p.x, p.y, rand(5, 8), rand(25, 45), rand(0.25, 0.4), 0.8, p.h);
        }
      }
      const ox = p.x, oy = p.y;
      p.vh -= GRAVITY * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.h += p.vh * dt;
      p.rx += p.wx * dt; p.ry += p.wy * dt; p.rz += p.wz * dt;
      const blocked = map.pointBlocked(p.x, p.y);
      if (!p.free) { if (!blocked) p.free = true; } else if (blocked) {
        p.x = ox; p.y = oy; p.vx *= -0.3; p.vy *= -0.3;
      }
      const floor = p.s * 0.5;
      if (p.h <= floor) {
        p.h = floor;
        if (Math.abs(p.vh) > 70) {
          p.vh = -p.vh * 0.32; p.vx *= 0.6; p.vy *= 0.6; p.wx *= 0.5; p.wy *= 0.5; p.wz *= 0.5;
        } else {
          p.rest = true; p.vx = p.vy = p.vh = 0;
          const q = Math.PI / 2;
          p.rx = Math.round(p.rx / q) * q; p.rz = Math.round(p.rz / q) * q;
        }
      } else { p.vx *= 1 - 0.4 * dt; p.vy *= 1 - 0.4 * dt; }
    }
  }

  /* ----- tiro ----- */

  /** A bala bateu num prédio (posição atual dentro da área dele). Devolve true se soltou um bloco. */
  bulletHit(o, dt) {
    const b = this.buildingAt(o.x, o.y);
    if (!b || Math.random() >= DESTRUCT.bulletChip) return false;
    let m = this.model(b, false);
    if (m && (m.state !== 'blocks' || m.loss() >= DESTRUCT.bulletMaxLoss)) return false;
    const tmp = m || new BlockBuilding(b);
    const g = tmp.g;
    const px = o.x - o.vx * dt, py = o.y - o.vy * dt;
    const dx = o.x - px, dy = o.y - py, n = Math.max(1, Math.ceil(Math.hypot(dx, dy)));
    const ly = Math.floor(19 / BS) + (Math.random() < 0.3 ? (Math.random() < 0.5 ? -1 : 1) : 0);
    for (let k = 0; k <= n; k++) {
      const x = px + (dx * k) / n, y = py + (dy * k) / n;
      const cx = Math.floor((x - g.ox) / BS), cz = Math.floor((y - g.oz) / BS);
      if (!g.has(cx, ly, cz)) continue;
      if (!m) { m = tmp; this.models.set(b.id, m); }
      const sp = Math.hypot(o.vx, o.vy) || 1, ux = o.vx / sp, uy = o.vy / sp;
      const col = g.del(cx, ly, cz);
      m.removed++; m.dirty = true;
      const wx = g.wx(cx), wz = g.wz(cz), wy = g.wy(ly);
      this.addPiece(wx, wz, wy, ux * rand(60, 150), uy * rand(60, 150), rand(80, 220), col, BS);
      for (let j = 0, nn = 2 + ((Math.random() * 2) | 0); j < nn; j++) {
        this.addPiece(wx, wz, wy, -ux * rand(40, 180) + rand(-90, 90), -uy * rand(40, 180) + rand(-90, 90), rand(100, 300), col, BS * rand(0.25, 0.4));
      }
      this.settle(m, wx, wz, 60);
      this.stats.chipped++;
      return true;
    }
    return false;
  }

  /** A bala passou pela copa de uma árvore: solta folhas e encolhe a copa um pouco. */
  bulletTree(o) {
    this.map.treesNear(o.x, o.y, 4, (t) => {
      if (t.stump || (t.leaf ?? 1) <= DESTRUCT.treeMinLeaf + 1e-6) return;
      if (Math.hypot(t.x - o.x, t.y - o.y) > t.r * 0.85) return;
      const hit = o.th || (o.th = []);
      if (hit.includes(t)) return;
      hit.push(t);
      if (Math.random() > 0.5) return;
      t.leaf = Math.max(DESTRUCT.treeMinLeaf, (t.leaf ?? 1) - 0.03);
      this.touched.add(t); this.treeDirty.add(t);
      for (let i = 0, n = 2 + ((Math.random() * 3) | 0); i < n; i++) {
        this.addPiece(o.x + rand(-4, 4), o.y + rand(-4, 4), rand(16, 30), rand(-70, 70), rand(-70, 70), rand(40, 160), this.leafColor(t), BS * rand(0.6, 0.9), true);
      }
    });
  }

  /** O rinoceronte passou por cima das árvores: a copa explode em blocos e fica só o toco. */
  chargeTrees(x, y, r) {
    this.map.treesNear(x, y, r + 20, (t) => {
      if (t.stump || Math.hypot(t.x - x, t.y - y) > r + t.r * 0.45) return;
      t.stump = true; t.leaf = 0;
      this.touched.add(t); this.treeDirty.add(t);
      for (let i = 0; i < 10; i++) {
        const a = rand(0, TAU), rr = rand(0, t.r * 0.7);
        this.addPiece(t.x + Math.cos(a) * rr, t.y + Math.sin(a) * rr, 12 + t.r * rand(0.3, 1.8), Math.cos(a) * rand(40, 200), Math.sin(a) * rand(40, 200), rand(120, 300), this.leafColor(t), BS * rand(0.8, 1.4), true);
      }
    });
  }

  leafColor(t) {
    return hex(Math.random() < 0.45 && t.light >= 0 ? TREE_LIGHT[t.light] : TREE_DARK[t.dark]);
  }

  /* ----- granada ----- */

  blast(x, y) {
    let budget = 260;
    for (const b of this.map.buildings) {
      if (b.circle || b.dead) continue;
      const dist = Math.hypot(x - clamp(x, b.x, b.x + b.w), y - clamp(y, b.y, b.y + b.h));
      const kind = kindOf(b), Rv = DESTRUCT.blast[kind];
      if (dist > Rv * 1.8) continue;
      const m = this.model(b);
      if (m.state !== 'blocks') continue;
      const g = m.g;
      const cy = dist === 0 ? m.top * 0.9 : 6;
      if (dist < Rv) {
        const x0 = Math.floor((x - Rv * 1.3 - g.ox) / BS), x1 = Math.floor((x + Rv * 1.3 - g.ox) / BS);
        const z0 = Math.floor((y - Rv * 1.3 - g.oz) / BS), z1 = Math.floor((y + Rv * 1.3 - g.oz) / BS);
        const y1 = Math.floor((cy + Rv * 1.3) / BS);
        for (let yy = Math.max(0, Math.floor((cy - Rv * 1.3) / BS)); yy <= Math.min(g.ny - 1, y1); yy++) {
          for (let zz = Math.max(0, z0); zz <= Math.min(g.nz - 1, z1); zz++) {
            for (let xx = Math.max(0, x0); xx <= Math.min(g.nx - 1, x1); xx++) {
              if (!g.has(xx, yy, zz)) continue;
              const ddx = g.wx(xx) - x, ddy = g.wy(yy) - cy, ddz = g.wz(zz) - y;
              const d = Math.hypot(ddx, ddy, ddz);
              if (d > Rv * (0.78 + 0.45 * hash3(xx + b.id, yy, zz))) continue;
              const col = g.del(xx, yy, zz);
              m.removed++;
              if (budget > 0 && Math.random() < 0.4) {
                budget--;
                const l = d || 1, sp = rand(140, 380) * (1 - 0.4 * clamp(d / Rv, 0, 1));
                this.addPiece(g.wx(xx), g.wz(zz), g.wy(yy), (ddx / l) * sp, (ddz / l) * sp, rand(120, 380) + (ddy / l) * 160, col, BS * rand(0.8, 1.3));
              }
            }
          }
        }
        m.dirty = true;
      }
      m.dmg += DESTRUCT.resist[kind] * clamp(1 - dist / (Rv * 1.8), 0, 1);
      if (m.dmg >= 1 || m.loss() >= DESTRUCT.collapseLoss) this.collapse(m, x, y);
      else this.settle(m, x, y, budget);
    }
    this.blastTrees(x, y);
  }

  blastTrees(x, y) {
    const R = DESTRUCT.treeBlast;
    const list = [];
    this.map.treesNear(x, y, R, (t) => { if (!t.stump && Math.hypot(t.x - x, t.y - y) < R + t.r * 0.3) list.push(t); });
    const per = Math.max(6, Math.min(20, Math.floor(280 / Math.max(1, list.length))));
    for (const t of list) {
      t.stump = true; t.leaf = 0;
      this.touched.add(t); this.treeDirty.add(t);
      const dx = t.x - x, dy = t.y - y, l = Math.hypot(dx, dy) || 1;
      for (let i = 0; i < per; i++) {
        const a = rand(0, TAU), rr = rand(0, t.r * 0.7);
        this.addPiece(t.x + Math.cos(a) * rr, t.y + Math.sin(a) * rr, 12 + t.r * rand(0.3, 1.8), (dx / l) * rand(60, 260) + Math.cos(a) * 60, (dy / l) * rand(60, 260) + Math.sin(a) * 60, rand(120, 340), this.leafColor(t), BS * rand(0.8, 1.4), true);
      }
    }
  }

  /** Blocos sem ligação com o chão (nem pelas diagonais) caem como pedaços. */
  settle(m, cx, cy, budget = 120) {
    const g = m.g;
    const seen = new Uint8Array(g.solid.length), queue = new Int32Array(g.solid.length);
    let head = 0, tail = 0;
    for (let z = 0; z < g.nz; z++) for (let x = 0; x < g.nx; x++) {
      const i = g.i(x, 0, z);
      if (g.solid[i]) { seen[i] = 1; queue[tail++] = i; }
    }
    const plane = g.nx * g.nz;
    while (head < tail) {
      const i = queue[head++];
      const y = Math.floor(i / plane), r = i - y * plane, z = Math.floor(r / g.nx), x = r - z * g.nx;
      for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (!(dx | dy | dz)) continue;
        const xx = x + dx, yy = y + dy, zz = z + dz;
        if (!g.inside(xx, yy, zz)) continue;
        const j = g.i(xx, yy, zz);
        if (g.solid[j] && !seen[j]) { seen[j] = 1; queue[tail++] = j; }
      }
    }
    let fell = 0;
    for (let y = 0; y < g.ny; y++) for (let z = 0; z < g.nz; z++) for (let x = 0; x < g.nx; x++) {
      const i = g.i(x, y, z);
      if (!g.solid[i] || seen[i]) continue;
      const col = g.del(x, y, z);
      m.removed++; fell++;
      if (budget-- > 0) {
        const ddx = g.wx(x) - cx, ddz = g.wz(z) - cy, l = Math.hypot(ddx, ddz) || 1;
        this.addPiece(g.wx(x), g.wz(z), g.wy(y), (ddx / l) * rand(10, 70), (ddz / l) * rand(10, 70), rand(0, 90), col, BS * rand(0.8, 1.2));
      }
    }
    if (fell) {
      m.dirty = true;
      if (m.loss() >= DESTRUCT.collapseLoss) this.collapse(m, cx, cy);
    }
    return fell;
  }

  /** O prédio desaba: o que restou cai, sobra entulho baixo e o chão fica livre (e lento). */
  collapse(m, cx, cy) {
    if (m.state !== 'blocks') return;
    const g = m.g, b = m.b;
    const cells = [];
    for (let y = 0; y < g.ny; y++) for (let z = 0; z < g.nz; z++) for (let x = 0; x < g.nx; x++) if (g.solid[g.i(x, y, z)]) cells.push([x, y, z, g.col[g.i(x, y, z)]]);
    const palette = cells.length ? cells.map((c) => c[3]) : [0x8c9196];
    const stride = Math.max(1, Math.ceil(cells.length / 240));
    const mx = b.x + b.w / 2, my = b.y + b.h / 2;
    for (let k = 0; k < cells.length; k += stride) {
      const [x, y, z, col] = cells[k];
      const wx = g.wx(x), wz = g.wz(z);
      const ddx = wx - (cx ?? mx), ddz = wz - (cy ?? my), l = Math.hypot(ddx, ddz) || 1;
      this.addPiece(wx, wz, g.wy(y), (ddx / l) * rand(20, 150) + rand(-30, 30), (ddz / l) * rand(20, 150) + rand(-30, 30), rand(0, 160), col, BS * rand(1, 1.7));
    }
    m.removed = m.total;
    // entulho
    const nx = g.nx - 2, nz = g.nz - 2;
    const r = new Grid(g.nx, 3, g.nz, g.ox, g.oz);
    const s = (b.x * 7 + b.y * 13) | 0;
    for (let z = 1; z <= nz; z++) for (let x = 1; x <= nx; x++) {
      const h = hash3(x + s, 3, z);
      if (h > 0.62) continue;
      const hh = h < 0.35 ? 1 : h < 0.55 ? 2 : 3;
      const c = palette[Math.floor(hash3(x + s, 5, z) * palette.length)];
      for (let y = 0; y < hh; y++) r.set(x, y, z, shade(c, 0.8 + hash3(x + s, y, z) * 0.2));
    }
    m.rubble = r;
    m.g = null;
    m.state = 'rubble';
    m.dirty = true;
    this.stats.collapsed++;
    const game = this.game;
    this.map.removeBuilding(b);
    this.map.markRubble(b);
    game.flow.refresh(b.x, b.y, b.x + b.w, b.y + b.h);
    if (game.player) game.flow.update(game.player.x, game.player.y, true);
    // poeira, fumaça, som
    const fx = game.effects;
    for (let i = 0, n = Math.max(10, fx.count(24)); i < n; i++) {
      const a = rand(0, TAU), sp = rand(60, 200);
      fx.add({
        k: 'dust', x: mx + Math.cos(a) * b.w * 0.3, y: my + Math.sin(a) * b.h * 0.3, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: rand(0.8, 1.3), size: rand(12, 22), grow: rand(30, 60), gd: 2, drag: 2.6, variant: (Math.random() * 4) | 0, rot: rand(0, TAU), spin: rand(-0.6, 0.6), color: '',
      });
    }
    fx.smoke(mx, my, 10, 18);
    sfx.collapse();
    if (game.camera) game.camera.addTrauma(Math.hypot(mx - game.player.x, my - game.player.y) < 800 ? 0.3 : 0.12);
  }

  /** Nova partida: tudo de pé de novo. */
  reset() {
    const dead = this.map.buildings.filter((b) => b.dead);
    this.models.clear();
    this.pieces.length = 0;
    for (const t of this.touched) { t.leaf = 1; t.stump = false; this.treeDirty.add(t); }
    this.touched.clear();
    this.map.restoreBuildings();
    for (const b of dead) this.game.flow.refresh(b.x, b.y, b.x + b.w, b.y + b.h);
    this.resetSeq++;
  }
}
