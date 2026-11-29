import * as THREE from '../vendor/three/three.module.js';
import { Voxel } from './voxel.js';
import { TOWN } from '../config.js';
import { FIRE_TUNE } from '../fire.js';
import { mulberry32, TAU } from '../utils.js';
import { settings } from '../settings.js';

/**
 * Postes de luz da cidade (MARLAND). Só aparência: sem colisão, não quebram, não mudam nada da simulação.
 *
 * Onde: no meio-fio das ruas e dos anéis da cidade (a cada ~190 a 280 unidades, em lados alternados) e em volta da
 * praça. As posições saem de um sorteio próprio (`LAMP.seed`), então o mapa 2D e a ordem dos sorteios do mapa não mudam.
 * Cada poste é aceso, apagado (25%) ou falhando (15%, pisca de forma irregular).
 *
 * Desenho: 2 chamadas (um InstancedMesh para a estrutura e outro para as lâmpadas, com a cor da instância servindo de
 * brilho). Os brilhos (halo, cone e poça de luz no chão) vão no lote aditivo do Fx3D (`glow`), só dos postes na tela.
 *
 * Luz: só os `LAMP.realN` postes acesos mais próximos do jogador viram luz de ponto de verdade (entram na lista de
 * `Game.collectLights`, com prioridade abaixo de fogo, torreta, prisão e clarões). A escolha é por distância, com
 * histerese (`keep`) e entrada/saída suave (`w`), então a luz não pula. Os outros só têm a lâmpada brilhando e a poça falsa.
 */
export const LAMP = {
  seed: 90417,
  townR: 640,          // postes de rua só até esta distância do centro da cidade (zona MARLAND: 640)
  plazaR: 122,         // raio dos 5 postes da praça (as árvores ficam em 112, a borda da praça em 135)
  curb: 6.5,           // distância da borda da pista (metade da largura) até o poste
  curbMin: 5,          // folga mínima até qualquer pista (evita cruzamentos)
  wallGap: 3,          // folga mínima até prédios
  minGap: 90,          // distância mínima entre dois postes
  stepMin: 190, stepMax: 280,
  offP: 0.25, failP: 0.15,
  height: 48,          // altura da haste (escala 0,93 a 1,08: 44 a 52)
  realN: 3,            // no máximo 3 postes viram luz de ponto
  realMax: 520,        // distância máxima do jogador para ser luz de ponto
  keep: 80,            // histerese: um poste que já é luz só sai se outro estiver 80 unidades mais perto
  fade: 5,             // velocidade da entrada e saída da luz (1/s)
  lightR: 200, lightA: 0.5, lightColor: '#ffb25c',
  sel: 42,             // prioridade da luz: acima das balas (39,6), abaixo de zumbi queimando (45), torreta, prisão e clarões
  maxGlow: 60,         // no máximo 60 postes com brilho por quadro (5 quadrados aditivos cada = 300 de 6000); se passar, ficam os mais próximos do jogador
  visExtra: 50,        // margem a mais sobre a área `v` (60): 110 cobre o raio da poça (95), sem aparecer de repente na borda
  flickHz: 7,          // as tremidas do poste que falha trocam no máximo 7 vezes por segundo
  poolSize: 190, poolK: 0.42,
  bulb: '#ffb050', core: '#fff0c8',
};

// brilho dos quadrados aditivos por iluminação (de dia o aditivo lavaria o chão claro)
const MOOD_K = { night: 1, dusk: 0.7, day: 0.2 };

const hash01 = (a, b) => { const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return s - Math.floor(s); };

/** Planeja os postes: [{x, z, ax, az (direção do braço), kind 0 aceso | 1 apagado | 2 falhando, tx, tz, scale, rate, ph}]. */
export function planLamps(map) {
  const rng = mulberry32(LAMP.seed);
  const out = [];
  const T = TOWN;
  const ok = (x, z, plaza) => {
    const dt = Math.hypot(x - T.x, z - T.y);
    if (dt > LAMP.townR) return false;
    if (!plaza) {
      if (dt < 152) return false; // a praça (raio 135) cobre as ruas
      if (Math.abs(z - map.riverY(x)) < map.riverHalf + 16) return false;
      if (map.roadDist(x, z) < LAMP.curbMin) return false;
    }
    if (map.isBlockedRaw(x, z, LAMP.wallGap)) return false;
    for (const q of out) if (Math.hypot(q.x - x, q.z - z) < LAMP.minGap) return false;
    let tree = false;
    map.treesNear(x, z, 10, (t) => { if (Math.hypot(t.x - x, t.y - z) < t.r * 0.9 + 3) tree = true; });
    return !tree;
  };
  const add = (x, z, ax, az, force) => {
    const u = rng(), bent = rng(), a1 = rng(), a2 = rng(), sc = rng(), rate = rng(), ph = rng();
    let kind = u < LAMP.offP ? 1 : u < LAMP.offP + LAMP.failP ? 2 : 0;
    if (force !== undefined) kind = force;
    // inclinação: 22% levemente tortos, 4% bem tortos
    const amp = bent < 0.04 ? 0.12 + 0.05 * a1 : bent < 0.26 ? 0.03 + 0.06 * a1 : 0.006;
    const dir = a2 * TAU;
    out.push({
      x, z, ax, az, kind,
      tx: Math.cos(dir) * amp, tz: Math.sin(dir) * amp,
      scale: 0.93 + 0.15 * sc, rate: 0.11 + 0.1 * rate, ph,
    });
  };

  // praça: 5 postes entre as árvores, com o braço virado para a fonte
  const pk = [0, 0, 2, 0, 1];
  for (let k = 0; k < 5; k++) {
    const a = 0.05 * TAU + (k / 5) * TAU, ca = Math.cos(a), sa = Math.sin(a);
    const x = T.x + ca * LAMP.plazaR, z = T.y + sa * LAMP.plazaR;
    if (ok(x, z, true)) add(x, z, -ca, -sa, pk[k]);
  }

  // anéis
  for (const r of map.rings) {
    const circ = TAU * r.r;
    let s = rng() * 120, side = rng() < 0.5 ? -1 : 1;
    while (s < circ) {
      const a = s / r.r, ca = Math.cos(a), sa = Math.sin(a);
      let placed = false;
      for (const sd of [side, -side]) {
        const rr = r.r + sd * (r.w / 2 + LAMP.curb);
        const x = r.x + ca * rr, z = r.y + sa * rr;
        if (ok(x, z, false)) { add(x, z, -sd * ca, -sd * sa); side = -sd; placed = true; break; }
      }
      s += placed ? LAMP.stepMin + rng() * (LAMP.stepMax - LAMP.stepMin) : 28;
    }
  }

  // ruas e estradas (polilinhas)
  for (const road of map.roads) {
    const pts = road.pts, segs = [];
    let total = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
      const l = Math.hypot(bx - ax, by - ay);
      segs.push({ ax, ay, tx: (bx - ax) / l, ty: (by - ay) / l, l, s0: total });
      total += l;
    }
    let s = 30 + rng() * 120, side = rng() < 0.5 ? -1 : 1;
    while (s < total) {
      const sg = segs.find((q) => s <= q.s0 + q.l) || segs[segs.length - 1];
      const px = sg.ax + sg.tx * (s - sg.s0), py = sg.ay + sg.ty * (s - sg.s0);
      const nx = -sg.ty, ny = sg.tx, off = road.w / 2 + LAMP.curb;
      let placed = false;
      if (Math.hypot(px - T.x, py - T.y) < LAMP.townR + 40) {
        for (const sd of [side, -side]) {
          const x = px + nx * sd * off, z = py + ny * sd * off;
          if (ok(x, z, false)) { add(x, z, -nx * sd, -ny * sd); side = -sd; placed = true; break; }
        }
      }
      s += placed ? LAMP.stepMin + rng() * (LAMP.stepMax - LAMP.stepMin) : 28;
    }
  }
  return out;
}

/** Poste em coordenadas locais (braço para +X, base em y = 0). */
function poleGeometry() {
  const v = new Voxel(), H = LAMP.height;
  v.box(-3.4, 0, -3.4, 3.4, 3.2, 3.4, '#363a42', 1, 'bottom');
  v.box(-2.4, 3.2, -2.4, 2.4, 6.5, 2.4, '#40454e', 1, 'bottom');
  v.box(-1.15, 6.5, -1.15, 1.15, H + 0.4, 1.15, '#4d535d', 1, 'bottom');
  v.box(-1.8, 17, -1.8, 1.8, 18.6, 1.8, '#40454e', 1, 'bottom');   // colar
  v.box(0, H - 1.2, -0.9, 9.4, H + 0.4, 0.9, '#4d535d', 1, 'bottom'); // braço
  v.box(6.4, H - 1.2, -2.8, 12.0, H + 0.9, 2.8, '#2f3339', 1.1, 'bottom'); // capuz da luminária
  return v.build();
}

/** Lâmpada em coordenadas locais: caixa laranja com o núcleo claro aparecendo nas faces sul e norte. */
function bulbGeometry() {
  const v = new Voxel(), H = LAMP.height;
  v.box(7.2, H - 4.6, -1.8, 11.2, H - 1.2, 1.8, LAMP.bulb, 1, 'top');
  v.box(7.8, H - 4.1, -2.05, 10.6, H - 1.7, 2.05, LAMP.core, 1, 'top-bottom');
  return v.build();
}

const BULB_LOCAL = [9.2, LAMP.height - 2.9, 0]; // centro da lâmpada no espaço local

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

export class Lamps3D {
  constructor(scene, map) {
    this.scene = scene;
    this.list = planLamps(map);
    this.t = 0;
    this.last = performance.now() / 1000;
    this.token = 0;
    this.mood = 1;
    this.stats = { lamps: this.list.length, off: 0, failing: 0, on: 0 };
    const n = this.list.length;
    this.struct = this.bulbs = null;
    this._ds = new Float32Array(n);
    this._cut = Infinity;
    if (!n) return;
    this.struct = new THREE.InstancedMesh(poleGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), n);
    this.bulbs = new THREE.InstancedMesh(bulbGeometry(), new THREE.MeshBasicMaterial({ vertexColors: true }), n);
    const c = new THREE.Color();
    this.list.forEach((l, i) => {
      _e.set(l.tx, Math.atan2(-l.az, l.ax), l.tz, 'YXZ');
      _q.setFromEuler(_e);
      _p.set(l.x, 0, l.z);
      _s.set(l.scale, l.scale, l.scale);
      _m.compose(_p, _q, _s);
      this.struct.setMatrixAt(i, _m);
      this.bulbs.setMatrixAt(i, _m);
      _p.set(BULB_LOCAL[0], BULB_LOCAL[1], BULB_LOCAL[2]).applyMatrix4(_m);
      l.bx = _p.x; l.by = _p.y; l.bz = _p.z;
      l.base = l.kind === 1 ? 0 : 1;   // 0 apagado, 1 aceso (os que falham mudam a cada quadro)
      l.level = l.base;                // brilho do quadro, com o tremor
      l.cv = l.kind === 1 ? 0.05 : 1;  // cor da instância (brilho da lâmpada)
      l.w = 0; l.real = false; l.pick = -1; l.d = 1e9; l.vis = false; l.elig = false;
      c.setRGB(l.cv, l.cv, l.cv);
      this.bulbs.setColorAt(i, c);
      if (l.kind === 1) this.stats.off++; else if (l.kind === 2) this.stats.failing++; else this.stats.on++;
    });
    this.struct.instanceMatrix.needsUpdate = true;
    this.bulbs.instanceMatrix.needsUpdate = true;
    this.bulbs.instanceColor.needsUpdate = true;
    this.struct.computeBoundingSphere();
    this.bulbs.computeBoundingSphere();
    this.struct.castShadow = this.struct.receiveShadow = false; // sem sombra própria
    this.bulbs.castShadow = this.bulbs.receiveShadow = false;
    this.scene.add(this.struct, this.bulbs);
  }

  /**
   * Por quadro: brilho de cada poste (o que falha pisca), escolha dos postes que viram luz de ponto (por distância
   * ao jogador, com histerese) e a entrada na lista de luzes `L` (a lista do `Game.collectLights`).
   * `v` = área visível (`cam.view`).
   */
  update(game, v, cam, L) {
    const list = this.list, n = list.length;
    if (!n) return;
    const now = performance.now() / 1000;
    let dt = now - this.last;
    this.last = now;
    if (!(dt > 0)) dt = 0; else if (dt > 0.1) dt = 0.1;
    const t = (this.t = now);
    this.mood = MOOD_K[settings.lighting] ?? 1;
    const p = game.player;
    const fx = game.state !== 'title' && p ? p.x : cam.x, fz = game.state !== 'title' && p ? p.y : cam.y;
    const tok = ++this.token;
    const ex = LAMP.visExtra; // a margem de `v` (60) + visExtra cobre o raio da poça (poolSize / 2 = 95)
    let dirty = false;
    for (let i = 0; i < n; i++) {
      const l = list[i];
      l.d = Math.hypot(l.bx - fx, l.bz - fz);
      l.vis = l.bx > v.x0 - ex && l.bx < v.x1 + ex && l.bz > v.y0 - ex && l.bz < v.y1 + ex;
      // brilho: aceso treme de leve e devagar; o que falha pisca de forma irregular; apagado fica 0
      // `sOn` é o estado estrutural (aceso ou falhando, sem o tremor): só ele decide quem ocupa uma vaga de luz de ponto
      let b = 0, sOn = false;
      if (l.kind !== 1) {
        b = 1; sOn = true;
        if (l.kind === 2) {
          const u = (t * l.rate + l.ph) % 1;
          if (u < 0.5) b = 1;
          else if (u < 0.64) b = hash01(Math.floor(t * LAMP.flickHz), l.ph * 97) > 0.5 ? 1 : 0; // tremidas rápidas (no máximo flickHz por s)
          else if (u < 0.78) { b = 0; sOn = false; }
          else if (u < 0.82) b = 1;
          else if (u < 0.9) { b = 0; sOn = false; }
          const cv = 0.05 + 0.95 * b;
          if (cv !== l.cv) {
            l.cv = cv;
            const a = this.bulbs.instanceColor.array, k = i * 3;
            a[k] = a[k + 1] = a[k + 2] = cv;
            dirty = true;
          }
        }
      }
      l.base = b;
      l.level = b * (0.96 + 0.03 * Math.sin(t * 1.7 + l.ph * 6.283) + 0.015 * Math.sin(t * 4.1 + l.ph * 17));
      l.elig = l.vis && sOn && l.d < LAMP.realMax;
    }
    if (dirty) this.bulbs.instanceColor.needsUpdate = true;

    // brilho: se passar de `maxGlow` postes na tela, ficam os mais próximos do jogador (corte por distância, não pela ordem da lista)
    const ds = this._ds;
    let cnt = 0;
    for (let i = 0; i < n; i++) {
      const l = list[i];
      l.glow = l.vis && l.level >= 0.02;
      if (l.glow) ds[cnt++] = l.d;
    }
    let cut = Infinity;
    if (cnt > LAMP.maxGlow) {
      for (let i = 1; i < cnt; i++) { // ordenação por inserção, só quando passa do limite (sem alocar)
        const x = ds[i];
        let j = i - 1;
        while (j >= 0 && ds[j] > x) { ds[j + 1] = ds[j]; j--; }
        ds[j + 1] = x;
      }
      cut = ds[LAMP.maxGlow - 1];
    }
    this._cut = cut;

    // os `realN` mais próximos (quem já é luz tem `keep` unidades de vantagem)
    for (let k = 0; k < LAMP.realN; k++) {
      let best = -1, bs = 1e9;
      for (let i = 0; i < n; i++) {
        const l = list[i];
        if (!l.elig || l.pick === tok) continue;
        const sc = l.d - (l.real ? LAMP.keep : 0);
        if (sc < bs) { bs = sc; best = i; }
      }
      if (best >= 0) list[best].pick = tok;
    }
    const f = Math.min(1, dt * LAMP.fade);
    for (let i = 0; i < n; i++) {
      const l = list[i];
      l.real = l.pick === tok;
      l.w += ((l.real ? 1 : 0) - l.w) * f;
      if (l.w < 0.01 && !l.real) l.w = 0;
      if (l.w > 0 && l.level > 0.02) {
        L.push({ x: l.bx, y: l.bz, r: LAMP.lightR, a: LAMP.lightA * l.w * l.level, sel: LAMP.sel - l.d * 0.003, color: LAMP.lightColor, h: l.by - 6 });
      }
    }
  }

  /** Brilhos aditivos dos postes na tela: halo e núcleo da lâmpada, cone de luz e poça no chão (poça mais fraca se já há luz de ponto). */
  glow(fx) {
    const list = this.list;
    if (!list.length) return;
    const A = fx.add, m = this.mood;
    const [br, bg, bb] = fx.rgb(LAMP.bulb), [cr, cg, cb] = fx.rgb(LAMP.core);
    let drawn = 0;
    const cut = this._cut;
    for (let i = 0; i < list.length; i++) {
      const l = list[i];
      if (!l.glow || l.d > cut) continue;
      if (++drawn > LAMP.maxGlow) break; // só por segurança (empate exato de distância)
      const k = l.level * m;
      // lâmpada: halo laranja e núcleo claro
      A.push(l.bx, l.by - 1.5, l.bz, 44, br * k, bg * k, bb * k, 0.5, 1);
      A.push(l.bx, l.by - 2.6, l.bz, 14, cr * k, cg * k, cb * k, 0.9, 1);
      // cone de luz: dois discos fracos sob a lâmpada (aparecem na chuva e na névoa)
      const ck = 0.5 * k;
      A.push(l.bx, l.by - 14, l.bz, 56, br * ck, bg * ck, bb * ck, 0.2, 1);
      A.push(l.bx, l.by - 30, l.bz, 92, br * ck, bg * ck, bb * ck, 0.2, 1);
      // poça no chão (estável em alpha; o brilho vem da cor). Com luz de ponto real a poça cai pela metade
      const pk = LAMP.poolK * k * (1 - 0.5 * l.w);
      A.push(l.bx, FIRE_TUNE.ground, l.bz, LAMP.poolSize, br * pk, bg * pk, bb * pk, 0.34, 3, 1, 0, l.ph * 40);
    }
  }

  /** Tira os postes da cena e libera geometria, materiais e buffers de instância. */
  dispose() {
    for (const m of [this.struct, this.bulbs]) {
      if (!m) continue;
      this.scene.remove(m);
      m.geometry.dispose();
      m.material.dispose();
      m.dispose();
    }
    this.struct = this.bulbs = null;
    this.list = [];
  }
}
