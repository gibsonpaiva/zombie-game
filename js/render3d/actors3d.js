import * as THREE from '../vendor/three/three.module.js';
import { Voxel, hash2 } from './voxel.js';
import { ENEMY_TYPES } from '../config.js';
import { flicker01 } from '../fire.js';
import { revive } from '../cardfx.js';

/**
 * Personagens e itens do jogo em blocos (voxel): jogador, aliado, zumbis (instanciados por tipo e por parte),
 * torreta, barricadas, drone e granadas. Os modelos "olham" para +X; o giro em Y é -ângulo (o mundo é x/y, o Three é X/Z).
 * Tudo vem dos mesmos campos que o 2D usa (x, y, facing, anim, flash, ...).
 */
const MAX_ENEMIES = 540;
const _q = new THREE.Quaternion();
const _qz = new THREE.Quaternion();
const _qa = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();
const _c = new THREE.Color();
const _AX_Y = new THREE.Vector3(0, 1, 0);
const _AX_Z = new THREE.Vector3(0, 0, 1);

const lambert = () => new THREE.MeshLambertMaterial({ vertexColors: true });

/**
 * Silhueta: o mesmo modelo desenhado só nos pixels em que um prédio ou uma árvore está na frente dele
 * (o cenário escreve 1 no stencil e a silhueta só passa onde há 1 e a profundidade é maior). Assim
 * ninguém some atrás da copa de uma árvore, e um zumbi atrás de outro não ganha silhueta.
 */
function silhouetteMaterial(color, opacity = 0.62) {
  return new THREE.MeshBasicMaterial({
    color, transparent: true, opacity, depthFunc: THREE.GreaterDepth, depthWrite: false,
    stencilWrite: true, stencilFunc: THREE.EqualStencilFunc, stencilRef: 1,
    stencilFail: THREE.KeepStencilOp, stencilZFail: THREE.KeepStencilOp, stencilZPass: THREE.KeepStencilOp,
  });
}
function addHumanSilhouette(h, color) {
  const mat = silhouetteMaterial(color, 0.7);
  for (const m of [h.body, h.legL, h.legR, h.gun.children[0]]) {
    const s = new THREE.Mesh(m.geometry, mat);
    s.renderOrder = 10;
    m.add(s);
  }
  return mat;
}

/* ===================== humanoide (jogador e aliado) ===================== */

export const PALETTE_PLAYER = { vest: '#2c3d4e', vestDark: '#1f2b38', pack: '#26323a', helmet: '#2a3442', helmetLight: '#394656', accent: '#4ef2ff', arm: '#263240', pants: '#151b24', skin: '#c9a27c', jet: true };
export const PALETTE_BOT = { vest: '#2f4a3a', vestDark: '#20302a', pack: '#2a3a2c', helmet: '#2a4234', helmetLight: '#3a5646', accent: '#6dff8f', arm: '#263a2c', pants: '#151b24', skin: '#c9a27c' };

/** Monta um humanoide de ~36 de altura: tronco com mochila, cabeça com capacete e viseira, pernas e braços com o rifle. */
function buildHumanoid(pal) {
  const root = new THREE.Group();
  root.rotation.order = 'YXZ';
  // tronco, mochila, cabeça
  const b = new Voxel();
  b.box(-5, 12, -8, 5, 26, 8, pal.vestDark);                   // colete (escuro)
  b.box(-4.6, 13, -7.4, 5.4, 25, 7.4, pal.vest);               // colete (claro, por cima)
  b.box(-1, 24.6, -7.6, 3, 25.4, 7.6, pal.accent, 1.1);        // alças
  b.box(-1, 13.2, -7.6, 3, 14, 7.6, pal.accent, 1.1);
  b.box(-12, 11, -6, -5, 25, 6, pal.pack);                      // mochila
  b.box(-12.2, 18, -1, -11.6, 20, 1, pal.accent, 1.2);          // pixel de luz da mochila
  if (pal.jet) {                                                // dois bicos do jetpack na parte de baixo da mochila
    for (const z of [-3.4, 3.4]) {
      b.box(-15, 11.4, z - 1.8, -12, 15.6, z + 1.8, '#3b4652');
      b.box(-15.2, 11, z - 2.1, -14, 11.6, z + 2.1, '#14181e');
    }
  }
  b.box(-4, 26, -4.5, 5, 36, 4.5, pal.helmet);                  // capacete
  b.box(-3.5, 33, -4, 4.5, 36.4, 4, pal.helmetLight);
  b.box(-4.4, 26.5, -3.4, 5.4, 28.6, 3.4, pal.skin, 0.9);       // queixo
  b.box(5, 29, -3.6, 5.6, 32.4, 3.6, '#101820');                // moldura da viseira
  const body = new THREE.Mesh(b.build(), lambert());
  body.castShadow = true;
  root.add(body);
  // viseira que brilha
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.8, 2.6, 6.4), new THREE.MeshBasicMaterial({ color: pal.accent }));
  visor.position.set(5.6, 30.7, 0);
  root.add(visor);
  // pernas: o eixo fica no quadril
  const mkLeg = (z) => {
    const v = new Voxel();
    v.box(-2.8, -12, -2.8, 2.8, 0, 2.8, pal.pants);
    v.box(-2.4, -12, -2.4, 4.6, -9, 2.4, '#0c1016');            // bota
    const m = new THREE.Mesh(v.build(), lambert());
    m.position.set(0, 12, z);
    m.castShadow = true;
    return m;
  };
  const legL = mkLeg(-4.2), legR = mkLeg(4.2);
  root.add(legL, legR);
  // braços e rifle: recuam juntos no tiro
  const g = new THREE.Group();
  const a = new Voxel();
  a.box(0, 19, -9.6, 11, 23, -6.4, pal.arm);
  a.box(0, 19, 6.4, 9, 23, 9.6, pal.arm);
  a.box(5, 18.6, -2.6, 30, 23.2, 2.6, '#0d1117');               // rifle
  a.box(7, 22.4, -1.2, 21, 23.8, 1.2, '#3a4656');
  a.box(26, 16.4, 2, 30.4, 18.6, 4.6, '#c9d2dc');
  const gun = new THREE.Mesh(a.build(), lambert());
  gun.castShadow = true;
  g.add(gun);
  root.add(g);
  const mats = [body.material, legL.material, gun.material];
  // brilho dos bicos: laranja no dash, ciano discreto quando o jetpack está pronto, apagado na recarga
  let jet = null;
  if (pal.jet) {
    const mat = new THREE.MeshBasicMaterial({ color: 0x1a1f26 });
    const plates = [-3.4, 3.4].map((z) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.9, 2.6, 2.8), mat);
      m.position.set(-15.4, 13.4, z);
      root.add(m);
      return m;
    });
    jet = { mat, plates };
  }
  return { root, legL, legR, gun: g, visor, mats, body, jet };
}

/**
 * Bolha do Escudo Regenerativo: prisma hexagonal de raio e altura 1 (a escala vem por quadro) com painéis ciano muito
 * translúcidos e as arestas acesas, ambos aditivos e sem sombra. Duas malhas, uma chamada de desenho cada.
 */
function buildShield() {
  const geo = new THREE.CylinderGeometry(1, 1, 1, 6, 1, false);
  const fill = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0x2bc8e0, transparent: true, opacity: 0.1, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: 0x9ff6ff, transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending }));
  fill.renderOrder = edges.renderOrder = 18;
  fill.frustumCulled = edges.frustumCulled = false;
  const group = new THREE.Group();
  group.add(fill, edges);
  group.visible = false;
  return { group, fill, edges };
}

/** Gaiola 54×54 do aliado: piso, 4 postes, barras nos quatro lados, grade no teto e cadeado âmbar. */
function buildCage() {
  const v = new Voxel();
  const S = 27, H = 34;
  v.box(-S, 0, -S, S, 2.5, S, '#2b2f36');
  for (const [x, z] of [[-S, -S], [S, -S], [-S, S], [S, S]]) v.box(x - 2.2, 0, z - 2.2, x + 2.2, H + 2, z + 2.2, '#9aa2b4');
  for (let k = -S + 9; k < S; k += 9) {
    v.box(k - 0.8, 2.5, S - 0.8, k + 0.8, H, S + 0.8, '#aab0bf');
    v.box(k - 0.8, 2.5, -S - 0.8, k + 0.8, H, -S + 0.8, '#aab0bf');
    v.box(S - 0.8, 2.5, k - 0.8, S + 0.8, H, k + 0.8, '#aab0bf');
    v.box(-S - 0.8, 2.5, k - 0.8, -S + 0.8, H, k + 0.8, '#aab0bf');
    v.box(k - 0.8, H, -S, k + 0.8, H + 1.6, S, '#aab0bf');
    v.box(-S, H, k - 0.8, S, H + 1.6, k + 0.8, '#aab0bf');
  }
  v.box(-S - 2, H - 1, -S - 2, S + 2, H + 2.4, -S + 2, '#8a92a4');
  v.box(-S - 2, H - 1, S - 2, S + 2, H + 2.4, S + 2, '#8a92a4');
  v.box(-S - 2, H - 1, -S, -S + 2, H + 2.4, S, '#8a92a4');
  v.box(S - 2, H - 1, -S, S + 2, H + 2.4, S, '#8a92a4');
  v.box(-4, 8, S + 0.4, 4, 16, S + 4.4, '#ffb347', 1.2);       // cadeado
  const m = new THREE.Mesh(v.build(), lambert());
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/* ===================== zumbis ===================== */

/**
 * Modelagem dos zumbis. Cada peça tem a própria geometria, em unidades de raio (r = 1) e centrada na posição `pos`
 * da peça. Os vértices carregam só sombra e mancha (cinza ou tom avermelhado) e multiplicam a cor da instância
 * (pele, roupa, calça), então cada zumbi continua com a sua paleta. Tubos de 6 a 8 lados dão ombros, cabeça, membros
 * e focinho arredondados em vez de caixas.
 */
const W = '#ffffff';
const WOUND = new THREE.Color().setRGB(1, 0.42, 0.38);   // mancha de sangue na roupa e na pele
const SICK = new THREE.Color().setRGB(0.66, 0.8, 0.5);    // mancha esverdeada do Tank
const _tcol = new THREE.Color();
const memo = (fn) => { let g = null; return () => g || (g = fn()); };
const VY = (t, p, q) => [p, t, q];   // eixo vertical: p = frente (x), q = lado (z)
const HX = (t, p, q) => [t, p, q];   // eixo para a frente: p = altura (y), q = lado (z)

/**
 * Tubo com seções (`t` no eixo, raios rp e rq, centro cp e cq) e tampas opcionais. `sh` de cada seção escurece ou
 * clareia o trecho até a próxima; `vary` varia o brilho de cada face (roupa rasgada, pele irregular); `stain` pinta
 * uma parte das faces com um tom. Ordem e normais são resolvidas aqui (faces viradas para fora).
 */
function tube(v, map, secs, color, o = {}) {
  const seg = o.seg || 6, off = o.off ?? 0.5, vary = o.vary || 0, seed = o.seed || 0;
  const rings = secs.map((s) => {
    const pts = [];
    for (let i = 0; i < seg; i++) {
      const th = ((i + off) / seg) * Math.PI * 2;
      pts.push(map(s.t, (s.cp || 0) + Math.cos(th) * s.rp, (s.cq || 0) + Math.sin(th) * s.rq));
    }
    return { pts, c: map(s.t, s.cp || 0, s.cq || 0) };
  });
  for (let k = 0; k < secs.length - 1; k++) {
    const A = rings[k], B = rings[k + 1];
    const base = secs[k].col || color;
    for (let i = 0; i < seg; i++) {
      const j = (i + 1) % seg;
      const a0 = A.pts[i], a1 = A.pts[j], b1 = B.pts[j], b0 = B.pts[i];
      const ux = a1[0] - a0[0], uy = a1[1] - a0[1], uz = a1[2] - a0[2];
      const wx = b0[0] - a0[0], wy = b0[1] - a0[1], wz = b0[2] - a0[2];
      const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
      const mx = (a0[0] + a1[0] + b0[0] + b1[0]) / 4 - (A.c[0] + B.c[0]) / 2;
      const my = (a0[1] + a1[1] + b0[1] + b1[1]) / 4 - (A.c[1] + B.c[1]) / 2;
      const mz = (a0[2] + a1[2] + b0[2] + b1[2]) / 4 - (A.c[2] + B.c[2]) / 2;
      const l = Math.hypot(nx, ny, nz);
      if (l < 1e-7) continue;
      const sg = nx * mx + ny * my + nz * mz < 0 ? -1 / l : 1 / l;
      let c = base;
      if (o.stain && hash2(i, k, seed + 9) < o.stain.p) c = _tcol.set(base).multiply(o.stain.c);
      v.quad(a0, a1, b1, b0, [nx * sg, ny * sg, nz * sg], c, (secs[k].sh ?? 1) * (1 + (hash2(i, k, seed) - 0.5) * vary));
    }
  }
  const cap = (R, other, sh) => {
    const out = [R.c[0] - other.c[0], R.c[1] - other.c[1], R.c[2] - other.c[2]];
    for (let i = 0; i < seg; i++) {
      let b = R.pts[i], c = R.pts[(i + 1) % seg];
      const a = R.c;
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], wx = c[0] - a[0], wy = c[1] - a[1], wz = c[2] - a[2];
      const d = (uy * wz - uz * wy) * out[0] + (uz * wx - ux * wz) * out[1] + (ux * wy - uy * wx) * out[2];
      if (d < 0) [b, c] = [c, b];
      v.tri(a, b, c, o.capCol || color, sh);
    }
  };
  const last = rings.length - 1;
  if (o.capEnd) cap(rings[last], rings[last - 1], o.capSh ?? 1.1);
  if (o.capStart) cap(rings[0], rings[1], o.capSh ?? 0.85);
}

/** Caixa com o espelho dela no outro lado (z negativo). */
function mirrorBox(v, x0, y0, z0, x1, y1, z1, color, shade = 1) {
  v.box(x0, y0, z0, x1, y1, z1, color, shade);
  v.box(x0, y0, -z1, x1, y1, -z0, color, shade);
}
/** Placa de armadura: caixa que afina para cima (tubo de 4 lados), com tampa. */
function slab(v, cx, cz, hx, hz, y0, y1, top, color, shade) {
  const k = Math.SQRT2;
  tube(v, VY, [
    { t: y0, rp: hx * k, rq: hz * k, cp: cx, cq: cz, sh: shade },
    { t: y1, rp: hx * k * top, rq: hz * k * top, cp: cx, cq: cz },
  ], color, { seg: 4, capEnd: true, capSh: shade * 1.25 });
}
/** Eixo inclinado no plano frente-altura (chifres): `t` corre ao longo de (dx, dy). */
const slanted = (bx, by, dx, dy) => (t, p, q) => [bx + dx * t - dy * p, by + dy * t + dx * p, q];

/* ---- Walker: magro, ombros caídos, cabeça menor com cabelo, olhos fundos e mãos pálidas ---- */
const wLeg = memo(() => {
  const v = new Voxel();
  tube(v, VY, [
    { t: -0.34, rp: 0.14, rq: 0.14, sh: 0.78 },
    { t: -0.02, rp: 0.18, rq: 0.18, cp: 0.02 },
    { t: 0.475, rp: 0.23, rq: 0.22 },
  ], W, { seg: 6, vary: 0.3, seed: 1 });
  v.box(-0.17, -0.475, -0.17, 0.38, -0.33, 0.17, W, 0.42);       // bota
  return v.build();
});
const wTorso = memo(() => {
  const v = new Voxel();
  tube(v, VY, [
    { t: -0.475, rp: 0.25, rq: 0.34, sh: 0.72 },
    { t: -0.1, rp: 0.29, rq: 0.43 },
    { t: 0.3, rp: 0.31, rq: 0.52, cp: 0.04 },
    { t: 0.475, rp: 0.19, rq: 0.28, cp: 0.06 },
  ], W, { seg: 8, vary: 0.34, seed: 2, stain: { p: 0.3, c: WOUND }, capEnd: true, capSh: 0.9 });
  return v.build();
});
const wHead = memo(() => {
  const v = new Voxel();
  v.box(-0.09, -0.4, -0.09, 0.09, -0.12, 0.09, W, 0.8);          // pescoço
  tube(v, VY, [
    { t: -0.2, rp: 0.17, rq: 0.2 },
    { t: 0.04, rp: 0.28, rq: 0.3 },
    { t: 0.31, rp: 0.22, rq: 0.22 },
  ], W, { seg: 8, vary: 0.2, seed: 3, capEnd: true, capSh: 0.5 });  // topo escuro = cabelo ralo
  v.box(0.2, 0.0, -0.22, 0.285, 0.14, 0.22, W, 0.3);             // órbitas fundas
  v.box(0.15, -0.14, -0.11, 0.22, -0.09, 0.11, W, 0.2);          // boca
  return v.build();
});
const wArm = memo(() => {
  const v = new Voxel();
  tube(v, HX, [
    { t: -0.5, rp: 0.16, rq: 0.16 },
    { t: -0.02, rp: 0.125, rq: 0.13, sh: 0.9 },
    { t: 0.3, rp: 0.105, rq: 0.11 },
  ], W, { seg: 6, vary: 0.3, seed: 4 });
  v.box(0.26, -0.085, -0.115, 0.5, 0.085, 0.115, W, 1.35);       // mão pálida
  return v.build();
});

/* ---- Runner: esquelético, curvado, boca aberta, braços longos com garras ---- */
const rLeg = memo(() => {
  const v = new Voxel();
  tube(v, VY, [
    { t: -0.4, rp: 0.1, rq: 0.1, sh: 0.8 },
    { t: 0.0, rp: 0.135, rq: 0.13, cp: -0.04 },
    { t: 0.5, rp: 0.18, rq: 0.17 },
  ], W, { seg: 6, vary: 0.34, seed: 5 });
  v.box(-0.12, -0.5, -0.11, 0.3, -0.38, 0.11, W, 0.45);
  return v.build();
});
const rTorso = memo(() => {
  const v = new Voxel();
  tube(v, VY, [
    { t: -0.45, rp: 0.17, rq: 0.24, sh: 0.75 },
    { t: -0.05, rp: 0.2, rq: 0.33 },
    { t: 0.3, rp: 0.22, rq: 0.41, cp: 0.05 },
    { t: 0.45, rp: 0.14, rq: 0.24, cp: 0.08 },
  ], W, { seg: 8, vary: 0.42, seed: 6, stain: { p: 0.4, c: WOUND }, capEnd: true, capSh: 0.9 });
  return v.build();
});
const rHead = memo(() => {
  const v = new Voxel();
  v.box(-0.4, -0.36, -0.08, 0.02, -0.12, 0.08, W, 0.8);          // pescoço esticado para a frente
  tube(v, VY, [
    { t: -0.19, rp: 0.15, rq: 0.16 },
    { t: 0.0, rp: 0.25, rq: 0.24 },
    { t: 0.29, rp: 0.19, rq: 0.19 },
  ], W, { seg: 8, vary: 0.2, seed: 7, capEnd: true, capSh: 0.55 });
  v.box(0.18, -0.02, -0.19, 0.25, 0.13, 0.19, W, 0.28);          // órbitas
  v.box(0.12, -0.16, -0.12, 0.2, -0.06, 0.12, W, 0.12);          // boca aberta
  return v.build();
});
const rArm = memo(() => {
  const v = new Voxel();
  tube(v, HX, [
    { t: -0.475, rp: 0.125, rq: 0.125 },
    { t: -0.02, rp: 0.1, rq: 0.105, sh: 0.9 },
    { t: 0.25, rp: 0.085, rq: 0.09 },
  ], W, { seg: 6, vary: 0.3, seed: 8 });
  v.box(0.22, -0.07, -0.1, 0.475, 0.07, 0.1, W, 1.35);
  return v.build();
});

/* ---- Tank: peito largo, barriga, colete e ombreiras com pontas, cabeça enterrada com presas, punhos grandes ---- */
const tLeg = memo(() => {
  const v = new Voxel();
  tube(v, VY, [
    { t: -0.28, rp: 0.23, rq: 0.23, sh: 0.8 },
    { t: 0.0, rp: 0.28, rq: 0.28 },
    { t: 0.4, rp: 0.33, rq: 0.32 },
  ], W, { seg: 6, vary: 0.3, seed: 9 });
  v.box(-0.28, -0.4, -0.28, 0.45, -0.25, 0.28, W, 0.42);
  return v.build();
});
const tTorso = memo(() => {
  const v = new Voxel();
  tube(v, VY, [
    { t: -0.625, rp: 0.5, rq: 0.72, sh: 0.72 },
    { t: -0.2, rp: 0.66, rq: 0.88, cp: 0.06 },
    { t: 0.3, rp: 0.6, rq: 0.96 },
    { t: 0.625, rp: 0.36, rq: 0.62 },
  ], W, { seg: 8, vary: 0.38, seed: 10, stain: { p: 0.25, c: SICK }, capEnd: true, capSh: 1.0 });
  return v.build();
});
const tPlates = memo(() => {
  const v = new Voxel();
  tube(v, VY, [                                                   // colete que cobre as costas e os lados
    { t: -0.45, rp: 0.64, rq: 0.9, cp: -0.1, sh: 0.8 },
    { t: -0.1, rp: 0.7, rq: 0.99, cp: -0.08 },
    { t: 0.3, rp: 0.52, rq: 0.92, cp: -0.1 },
  ], W, { seg: 8, vary: 0.3, seed: 11, capEnd: true, capSh: 1.0 });
  for (const s of [-1, 1]) {                                      // ombreiras
    tube(v, VY, [
      { t: -0.15, rp: 0.31, rq: 0.31, cq: 0.93 * s, sh: 0.85 },
      { t: 0.28, rp: 0.31, rq: 0.31, cq: 0.93 * s },
      { t: 0.4, rp: 0.2, rq: 0.2, cq: 0.93 * s },
    ], W, { seg: 6, seed: 12, capEnd: true, capSh: 1.2 });
    v.box(-0.05, 0.4, 0.93 * s - 0.06, 0.07, 0.62, 0.93 * s + 0.06, W, 1.5);   // ponta
  }
  return v.build();
});
const tHead = memo(() => {
  const v = new Voxel();
  tube(v, VY, [
    { t: -0.2, rp: 0.26, rq: 0.32 },
    { t: 0.0, rp: 0.31, rq: 0.36 },
    { t: 0.275, rp: 0.22, rq: 0.28 },
  ], W, { seg: 8, vary: 0.2, seed: 13, capEnd: true, capSh: 0.55 });
  v.box(0.2, 0.04, -0.3, 0.3, 0.12, 0.3, W, 0.5);                // sobrancelha pesada
  v.box(0.2, -0.05, -0.29, 0.29, 0.05, 0.29, W, 0.22);           // órbitas
  mirrorBox(v, 0.18, -0.26, 0.14, 0.27, -0.1, 0.21, W, 1.5);     // presas
  return v.build();
});
const tArm = memo(() => {
  const v = new Voxel();
  tube(v, HX, [
    { t: -0.475, rp: 0.24, rq: 0.24 },
    { t: -0.05, rp: 0.29, rq: 0.29, sh: 0.9 },
    { t: 0.2, rp: 0.27, rq: 0.27 },
  ], W, { seg: 8, vary: 0.34, seed: 14 });
  v.box(0.1, -0.23, -0.23, 0.48, 0.23, 0.23, W, 1.2);            // punho
  v.box(0.42, -0.05, -0.2, 0.5, 0.2, 0.2, W, 0.7);               // nós dos dedos
  return v.build();
});

/* ---- Rhino: tronco em barril, patas grossas, cabeça larga com focinho, chifres, placas de couro ---- */
const hLeg = memo(() => {
  const v = new Voxel();
  tube(v, VY, [
    { t: -0.3, rp: 0.2, rq: 0.2, sh: 0.8 },
    { t: 0.05, rp: 0.26, rq: 0.25 },
    { t: 0.425, rp: 0.31, rq: 0.3 },
  ], W, { seg: 6, vary: 0.3, seed: 15 });
  v.box(-0.28, -0.425, -0.27, 0.36, -0.28, 0.27, W, 0.5);       // casco
  return v.build();
});
const hTorso = memo(() => {
  const v = new Voxel();
  tube(v, HX, [
    { t: -0.9, rp: 0.4, rq: 0.52, sh: 0.85 },
    { t: -0.35, rp: 0.56, rq: 0.7 },
    { t: 0.4, rp: 0.6, rq: 0.74, cp: 0.05 },
    { t: 0.9, rp: 0.46, rq: 0.6 },
  ], W, { seg: 8, vary: 0.3, seed: 16, capStart: true, capEnd: true, capSh: 0.85 });
  v.box(-1.25, 0.0, -0.05, -0.85, 0.15, 0.05, W, 0.55);          // rabo
  v.box(-1.34, -0.07, -0.08, -1.22, 0.12, 0.08, W, 0.35);
  return v.build();
});
const hPlates = memo(() => {
  const v = new Voxel();
  slab(v, -0.55, 0, 0.22, 0.38, -0.2, 0.02, 0.75, W, 0.85);      // placas da coluna
  slab(v, 0.0, 0, 0.22, 0.44, -0.2, 0.12, 0.75, W, 1.0);
  slab(v, 0.5, 0, 0.22, 0.4, -0.2, 0.1, 0.75, W, 0.9);
  mirrorBox(v, -0.45, -0.85, 0.6, 0.0, -0.3, 0.7, W, 0.85);      // placas dos flancos
  mirrorBox(v, 0.05, -0.85, 0.6, 0.4, -0.3, 0.7, W, 1.0);
  return v.build();
});
const hHead = memo(() => {
  const v = new Voxel();
  tube(v, HX, [
    { t: -0.45, rp: 0.4, rq: 0.46, cp: 0 },
    { t: -0.05, rp: 0.4, rq: 0.44, cp: -0.02 },
    { t: 0.3, rp: 0.32, rq: 0.38, cp: -0.06 },
    { t: 0.5, rp: 0.24, rq: 0.32, cp: -0.1 },
  ], W, { seg: 8, vary: 0.28, seed: 17, capEnd: true, capSh: 0.9 });
  mirrorBox(v, 0.47, -0.17, 0.06, 0.54, -0.06, 0.16, W, 0.2);   // narinas
  mirrorBox(v, -0.32, 0.3, 0.28, -0.18, 0.5, 0.36, W, 0.7);      // orelhas
  return v.build();
});
const hHorns = memo(() => {
  const v = new Voxel();
  // chifre grande: base em cima do focinho, aponta para frente e para cima
  tube(v, slanted(-0.3, -0.05, 0.55, 0.83), [
    { t: 0.0, rp: 0.18, rq: 0.18, sh: 0.72 },
    { t: 0.3, rp: 0.13, rq: 0.13 },
    { t: 0.72, rp: 0.02, rq: 0.02 },
  ], W, { seg: 6, seed: 18 });
  // chifre pequeno, logo atrás
  tube(v, slanted(-0.39, -0.08, 0.4, 0.92), [
    { t: 0.0, rp: 0.13, rq: 0.13, sh: 0.72 },
    { t: 0.45, rp: 0.02, rq: 0.02 },
  ], W, { seg: 6, seed: 19 });
  return v.build();
});

/**
 * Peças de cada tipo. `pos` é o centro da peça (em unidades de raio; +X frente, +Y cima, +Z lado) e `geo` a geometria
 * (também em unidades de raio, centrada na peça). `swing` gira a peça em volta de um pivô (quadril/ombro) no plano
 * frente-altura.
 */
const PARTS = {
  walker: [
    { n: 'legL', geo: wLeg, pos: [0, 0.475, -0.36], pivot: [0, 0.95], col: 'pants', swing: (a) => Math.sin(a) * 0.6 },
    { n: 'legR', geo: wLeg, pos: [0, 0.475, 0.36], pivot: [0, 0.95], col: 'pants', swing: (a) => -Math.sin(a) * 0.6 },
    { n: 'torso', geo: wTorso, pos: [0, 1.42, 0], col: 'cloth' },
    { n: 'head', geo: wHead, pos: [0.08, 2.2, 0], col: 'skin' },
    { n: 'armL', geo: wArm, pos: [0.62, 1.7, -0.62], pivot: [0.1, 1.7], col: 'dark', swing: (a) => Math.sin(a * 0.8) * 0.12 },
    { n: 'armR', geo: wArm, pos: [0.62, 1.7, 0.62], pivot: [0.1, 1.7], col: 'dark', swing: (a) => -Math.sin(a * 0.8) * 0.12 },
  ],
  runner: [
    { n: 'legL', geo: rLeg, pos: [-0.05, 0.5, -0.34], pivot: [-0.05, 1.0], col: 'pants', swing: (a) => Math.sin(a * 1.6) * 0.8 },
    { n: 'legR', geo: rLeg, pos: [-0.05, 0.5, 0.34], pivot: [-0.05, 1.0], col: 'pants', swing: (a) => -Math.sin(a * 1.6) * 0.8 },
    { n: 'torso', geo: rTorso, pos: [0.1, 1.42, 0], col: 'cloth', lean: 0.28 },
    { n: 'head', geo: rHead, pos: [0.5, 2.1, 0], col: 'skin' },
    { n: 'armL', geo: rArm, pos: [0.55, 1.65, -0.58], pivot: [0.1, 1.65], col: 'dark', swing: (a, e) => (e.state === 'dash' ? -2.7 : Math.sin(a * 1.6) * 0.5) },
    { n: 'armR', geo: rArm, pos: [0.55, 1.65, 0.58], pivot: [0.1, 1.65], col: 'dark', swing: (a, e) => (e.state === 'dash' ? -2.7 : -Math.sin(a * 1.6) * 0.5) },
  ],
  tank: [
    { n: 'legL', geo: tLeg, pos: [0, 0.4, -0.5], pivot: [0, 0.8], col: 'pants', swing: (a) => Math.sin(a * 0.7) * 0.35 },
    { n: 'legR', geo: tLeg, pos: [0, 0.4, 0.5], pivot: [0, 0.8], col: 'pants', swing: (a) => -Math.sin(a * 0.7) * 0.35 },
    { n: 'torso', geo: tTorso, pos: [0, 1.4, 0], col: 'skin' },
    { n: 'plates', geo: tPlates, pos: [-0.05, 1.7, 0], col: 'cloth' },
    { n: 'head', geo: tHead, pos: [0.55, 2.2, 0], col: 'skin' },
    { n: 'armL', geo: tArm, pos: [0.55, 1.45, -1.05], pivot: [0, 1.7], col: 'dark', swing: (a) => Math.sin(a * 0.6) * 0.1 },
    { n: 'armR', geo: tArm, pos: [0.55, 1.45, 1.05], pivot: [0, 1.7], col: 'dark', swing: (a) => -Math.sin(a * 0.6) * 0.1 },
  ],
  // rinoceronte (quatro patas, cabeça baixa com dois chifres; na investida a cabeça abaixa e as patas correm)
  rhino: [
    { n: 'legRL', geo: hLeg, pos: [-0.6, 0.425, -0.55], pivot: [-0.6, 0.85], col: 'dark', swing: (a, e) => Math.sin(a * (e.state === 'charge' ? 2.2 : 0.8)) * 0.55 },
    { n: 'legRR', geo: hLeg, pos: [-0.6, 0.425, 0.55], pivot: [-0.6, 0.85], col: 'dark', swing: (a, e) => -Math.sin(a * (e.state === 'charge' ? 2.2 : 0.8)) * 0.55 },
    { n: 'legFL', geo: hLeg, pos: [0.6, 0.425, -0.55], pivot: [0.6, 0.85], col: 'dark', swing: (a, e) => -Math.sin(a * (e.state === 'charge' ? 2.2 : 0.8)) * 0.55 },
    { n: 'legFR', geo: hLeg, pos: [0.6, 0.425, 0.55], pivot: [0.6, 0.85], col: 'dark', swing: (a, e) => Math.sin(a * (e.state === 'charge' ? 2.2 : 0.8)) * 0.55 },
    { n: 'torso', geo: hTorso, pos: [-0.15, 1.2, 0], col: 'skin' },
    { n: 'plates', geo: hPlates, pos: [-0.25, 1.8, 0], col: 'cloth' },
    { n: 'head', geo: hHead, pos: [1.0, 1.0, 0], pivot: [0.4, 1.3], col: 'skin', swing: (a, e) => (e.state === 'charge' ? -0.4 : e.state === 'windup' ? -0.2 + Math.sin(a * 6) * 0.08 : 0) },
    { n: 'horns', geo: hHorns, pos: [1.55, 1.3, 0], pivot: [0.4, 1.3], col: 'horn', swing: (a, e) => (e.state === 'charge' ? -0.4 : e.state === 'windup' ? -0.2 + Math.sin(a * 6) * 0.08 : 0) },
  ],
};
// olhos: onde ficam na cabeça de cada tipo (x à frente, y altura, z ± lado), em unidades de raio
const EYES = { walker: [0.4, 2.26, 0.17], runner: [0.8, 2.15, 0.15], tank: [0.88, 2.26, 0.2], rhino: [1.38, 1.02, 0.34] };

/* ===================== principal ===================== */

export class Actors3D {
  constructor(scene) {
    this.scene = scene;
    this.unit = new THREE.BoxGeometry(1, 1, 1);
    this.colors = new Map();
    this.enemyColors = new WeakMap();
    this.glowBuf = new Float32Array(2600 * 8); // brilhos aditivos que o Fx3D desenha: x, y, z, tamanho, r, g, b, alfa
    this.glowN = 0;
    this.buildPlayers();
    this.buildEnemies();
    this.buildBarricades();
    this.buildTurret();
    this.buildDrone();
    this.buildGrenades();
  }

  color(hex) {
    let c = this.colors.get(hex);
    if (!c) { c = new THREE.Color(hex); this.colors.set(hex, c); }
    return c;
  }

  buildPlayers() {
    this.player = buildHumanoid(PALETTE_PLAYER);
    this.bot = buildHumanoid(PALETTE_BOT);
    addHumanSilhouette(this.player, '#4ef2ff');
    addHumanSilhouette(this.bot, '#6dff8f');
    this.cage = buildCage();
    this.scene.add(this.player.root, this.bot.root, this.cage);
    this.player.root.visible = this.bot.root.visible = this.cage.visible = false;
    this.shield = buildShield(); // bolha do Escudo Regenerativo (carta)
    this.shState = { p: null, ready: false, a: 0, burst: 0, t: 0 };
    this.scene.add(this.shield.group);
  }

  buildEnemies() {
    this.parts = {};
    this.eyes = {};
    this.silMats = { walker: silhouetteMaterial('#ff5a5a'), runner: silhouetteMaterial('#ffb020'), tank: silhouetteMaterial('#c34bff'), rhino: silhouetteMaterial('#ff7a1a') };
    for (const type of Object.keys(PARTS)) {
      this.parts[type] = PARTS[type].map((def) => {
        const geo = def.geo();
        const im = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true }), MAX_ENEMIES);
        im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        im.count = 0;
        im.frustumCulled = false;
        im.castShadow = true;
        this.scene.add(im);
        // silhueta: compartilha as matrizes das instâncias
        const sil = new THREE.InstancedMesh(geo, this.silMats[type], MAX_ENEMIES);
        sil.instanceMatrix = im.instanceMatrix;
        sil.count = 0;
        sil.frustumCulled = false;
        sil.renderOrder = 10;
        this.scene.add(sil);
        return { def, mesh: im, sil };
      });
      const eye = new THREE.InstancedMesh(this.unit, new THREE.MeshBasicMaterial({ color: ENEMY_TYPES[type].eye }), MAX_ENEMIES * 2);
      eye.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      eye.count = 0;
      eye.frustumCulled = false;
      this.scene.add(eye);
      this.eyes[type] = eye;
    }
  }

  /** Cores do zumbi como THREE.Color (guardadas por zumbi para não recriar a cada quadro). */
  paints(e) {
    let c = this.enemyColors.get(e);
    if (!c) {
      c = { skin: new THREE.Color(e.skin), dark: new THREE.Color(e.skinDark), cloth: new THREE.Color(e.cloth), pants: new THREE.Color(e.cloth).multiplyScalar(0.5), horn: new THREE.Color('#e4dcc6') };
      this.enemyColors.set(e, c);
    }
    return c;
  }

  buildBarricades() {
    const v = new Voxel();
    // 2 fileiras de sacos de areia (5 embaixo, 4 em cima) ao longo de X, uma tábua e 3 estacas
    const cols = ['#8a7b55', '#7a6c49', '#93845c'];
    for (let i = 0; i < 5; i++) v.box(-50 + i * 20 + 0.8, 0, -9, -30 + i * 20 - 0.8, 8, 9, cols[i % 3], 0.95 + (i % 2) * 0.08, 'bottom');
    for (let i = 0; i < 4; i++) v.box(-40 + i * 20 + 0.8, 8, -8, -20 + i * 20 - 0.8, 15.5, 8, cols[(i + 1) % 3], 1.0, 'bottom');
    v.box(-48, 15.5, -2.4, 48, 17.5, 2.4, '#4a3a22', 1, 'bottom');
    for (const px of [-40, 0, 40]) v.box(px - 2, 0, -10.6, px + 2, 22, -7, '#2c2214', 1, 'bottom');
    const geo = v.build();
    const im = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }), 20);
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    im.count = 0;
    im.frustumCulled = false;
    im.castShadow = im.receiveShadow = true;
    this.scene.add(im);
    this.barricades = im;
  }

  /** Duas torretas prontas (a segunda só aparece com a carta Torreta Gêmea); `this.turret` fica como a primeira. */
  buildTurret() {
    // a 1ª tem a faixa laranja; a 2ª (Torreta Gêmea) tem a faixa amarelo-esverdeada e uma luz no topo
    this.turrets = [this.makeTurretView('#ff7a2a', false), this.makeTurretView('#b4e03c', true)];
    this.turret = this.turrets[0];
  }

  makeTurretView(accent = '#ff7a2a', beacon = false) {
    const g = new THREE.Group();
    const base = new Voxel();
    base.cylinder(0, 0, 14, 0, 5, '#2b313c', 8, 1, 1.15);
    base.cylinder(0, 0, 14.6, 1.5, 3, '#566174', 8, 1, 1);
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2 + 0.5, cx = Math.cos(a) * 15, cz = Math.sin(a) * 15;
      base.box(cx - 2.2, 0, cz - 2.2, cx + 2.2, 8, cz + 2.2, '#1b1f27');
    }
    const baseMesh = new THREE.Mesh(base.build(), lambert());
    baseMesh.castShadow = baseMesh.receiveShadow = true;
    g.add(baseMesh);
    const head = new THREE.Group();
    const h = new Voxel();
    h.cylinder(0, 0, 9, 5, 15, '#3a4150', 10, 1, 1.15);
    h.ring(0, 0, 4, 9.8, 15, 16.2, accent, 10);
    if (beacon) h.box(-1.8, 16.2, -1.8, 1.8, 19.4, 1.8, accent, 1.3); // luzinha no topo da 2ª torreta
    h.box(3, 8, -3.2, 30, 14, 3.2, '#12161c');
    h.box(30, 7.4, -3.8, 34.4, 14.6, 3.8, '#ff7a2a', 1.15);
    const headMesh = new THREE.Mesh(h.build(), lambert());
    headMesh.castShadow = true;
    head.add(headMesh);
    g.add(head);
    g.visible = false;
    this.scene.add(g);
    return { group: g, head, mesh: headMesh };
  }

  buildDrone() {
    const g = new THREE.Group();
    g.rotation.order = 'YXZ';
    const v = new Voxel();
    v.box(-11, -4, -8.5, 11, 4, 8.5, '#1c1f26');
    v.box(-6, 4, -5, 7, 5.6, 5, '#4ef2ff', 1.1);                // vidro
    v.box(-9, -5.2, -4, 5, -4, 4, '#2d323d');                   // bateria
    v.box(-22, -0.8, -1.3, 22, 1.2, 1.3, '#0a0c10');            // braço em X
    v.box(-1.3, -0.8, -22, 1.3, 1.2, 22, '#0a0c10');            // braço em Z
    v.box(11, -2, -1.2, 22, 0.6, 1.2, '#12161c');               // cano
    v.box(21.6, -2.4, -1.5, 23.4, 1, 1.5, '#4ef2ff', 1.2);
    const body = new THREE.Mesh(v.build(), lambert());
    body.castShadow = true;
    g.add(body);
    this.rotors = [];
    for (const [x, z] of [[19, 0], [-19, 0], [0, 19], [0, -19]]) {
      const r = new THREE.Group();
      r.position.set(x, 1.8, z);
      const bl = new Voxel();
      bl.box(-9, 0, -1.1, 9, 0.7, 1.1, '#9097a6');
      bl.box(-1.1, 0, -9, 1.1, 0.7, 9, '#9097a6');
      bl.box(-2, -0.4, -2, 2, 1.4, 2, '#1a1d23');
      const blades = new THREE.Mesh(bl.build(), lambert());
      r.add(blades);
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(9.5, 9.5, 0.3, 14), new THREE.MeshBasicMaterial({ color: 0x9fb6c8, transparent: true, opacity: 0.18, depthWrite: false }));
      disc.position.y = 0.4;
      r.add(disc);
      g.add(r);
      this.rotors.push(r);
    }
    g.visible = false;
    this.scene.add(g);
    this.drone = g;
  }

  buildGrenades() {
    const im = new THREE.InstancedMesh(this.unit, new THREE.MeshLambertMaterial({ color: 0x4a5a38 }), 12);
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    im.count = 0;
    im.frustumCulled = false;
    im.castShadow = true;
    this.scene.add(im);
    this.grenades = im;
  }

  /* ---------------- atualização por quadro ---------------- */

  sync(game) {
    const playing = game.state !== 'title';
    this.syncHumans(game, playing);
    this.syncShield(game, playing);
    this.syncEnemies(game, playing);
    this.syncBarricades(game, playing);
    this.syncTurret(game, playing);
    this.syncDrone(game, playing);
    this.syncGrenades(game, playing);
  }

  /** Pose de um humanoide: passos, recuo do rifle, piscar de invencibilidade e vermelho de dano. */
  poseHuman(h, e, opts = {}) {
    const moving = e.moving;
    const walk = e.walk || 0;
    const swing = moving ? Math.sin(walk * 2.2) * 0.75 : 0;
    h.legL.rotation.z = swing;
    h.legR.rotation.z = -swing;
    h.gun.position.x = -(e.recoil || 0) * 0.7;
    h.root.position.set(e.x, opts.lift || 0, e.y);
    h.root.rotation.y = -e.aim;
    h.root.rotation.x = opts.roll || 0;
    h.root.scale.setScalar(opts.scale || 1);
    const hurt = e.hurt > 0 ? Math.min(1, e.hurt * 3) : 0;
    const blink = e.iframes > 0 && Math.floor(e.iframes * 22) % 2 === 0 ? 0.28 : 0;
    for (const m of h.mats) {
      m.emissive.setRGB(0.55 * hurt + blink, 0.05 * hurt + blink, 0.12 * hurt + blink);
      m.color.setScalar(opts.dim || 1);
    }
  }

  /** Jetpack do jogador: inclina o corpo para a frente no dash e acende os bicos (laranja no dash, ciano quando pronto). */
  poseJetpack(game, p) {
    const h = this.player, j = h.jet, it = game.jetItem;
    if (!j || !it) return;
    const d = p.dash;
    const now = performance.now() / 1000;
    // Ordem YXZ: z inclina à frente do corpo (eixo local +x = mira) e x inclina de lado (+z local = mira girada +90°).
    // A inclinação é repartida pelo ângulo entre a direção do dash e a mira, para o corpo sempre pender PARA onde vai.
    let lz = 0, lx = 0;
    if (d) {
      const k = 0.34 * Math.sin(Math.PI * Math.min(1, d.t / d.dur));
      const l = Math.hypot(d.dx, d.dy) || 1, ux = d.dx / l, uy = d.dy / l;
      const ca = Math.cos(p.aim), sa = Math.sin(p.aim);
      lz = -k * (ux * ca + uy * sa);
      lx = k * (-ux * sa + uy * ca);
    }
    h.root.rotation.z = lz;
    h.root.rotation.x = lx;
    let sc = 1;
    if (d) {
      const fl = 0.8 + 0.2 * Math.sin(now * 90);
      j.mat.color.setRGB(1, 0.66 * fl, 0.28 * fl);
      sc = 1.5;
    } else if (it.cd <= 0) {
      const pulse = it.pop > 0 ? 1 : 0.45 + 0.15 * Math.sin(now * 3);
      j.mat.color.setRGB(0.1 * pulse + 0.4 * (it.pop > 0 ? 1 : 0), 0.62 * pulse, 0.72 * pulse);
    } else {
      j.mat.color.setRGB(0.08, 0.09, 0.11);
    }
    for (const m of j.plates) m.scale.set(sc, sc, sc);
  }

  syncHumans(game, playing) {
    const p = game.player;
    this.player.root.visible = playing && game.state !== 'dying' && !!p;
    if (this.player.root.visible) {
      this.poseHuman(this.player, p);
      this.poseJetpack(game, p);
      if (revive.t < revive.rise) { // Segunda Chance: o corpo levanta de costas no chão até ficar de pé (~0,5 s)
        const u = revive.t / revive.rise, e = u * u * (3 - 2 * u), r = this.player.root;
        r.rotation.z = Math.PI * 0.485 * (1 - e);
        r.position.y = 6 * (1 - e);
      }
    }
    const b = game.bot;
    const bo = this.bot.root;
    this.cage.visible = playing && !!b && b.state === 'jailed';
    bo.visible = playing && !!b;
    if (!bo.visible) return;
    if (b.state === 'jailed') {
      this.cage.position.set(b.x, 0, b.y);
      this.poseHuman(this.bot, { ...b, moving: false, recoil: 0 }, { scale: 0.88, lift: 3, dim: 1 });
      bo.rotation.y = -(1.25 + Math.sin(b.t * 0.9) * 0.18);
      bo.scale.set(0.88, 0.76, 0.88);
    } else if (b.state === 'down') {
      this.poseHuman(this.bot, { ...b, moving: false, recoil: 0, iframes: 0, hurt: 0 }, { roll: Math.PI / 2, lift: 5, dim: 0.55 });
      bo.rotation.y = -0.6;
    } else {
      this.poseHuman(this.bot, b, {});
    }
  }

  /**
   * Bolha do Escudo Regenerativo em volta do jogador: aparece em ~0,28 s quando o escudo carrega, respira de leve,
   * e quando ele absorve um golpe cresce e some em ~0,28 s (os estilhaços saem de `shieldBreakFx`). O tempo vem
   * de `game.effects.t` (congela na pausa). Troca de Player (nova partida) zera o estado.
   */
  syncShield(game, playing) {
    const S = this.shield, st = this.shState, p = game.player, g = S.group;
    if (!playing || !p || p.dead || game.state === 'dying') { g.visible = false; st.p = null; return; }
    const t = game.effects.t;
    if (st.p !== p) { st.p = p; st.ready = p.shieldReady; st.a = st.ready ? 1 : 0; st.burst = 0; st.t = t; }
    const dt = Math.min(0.1, Math.max(0, t - st.t));
    st.t = t;
    if (p.shieldReady !== st.ready) {
      st.ready = p.shieldReady;
      if (st.ready) st.a = 0; else st.burst = 0.28;
    }
    let sc, fade;
    if (st.ready) {
      st.a = Math.min(1, st.a + dt / 0.28);
      const e = 1 - (1 - st.a) * (1 - st.a);
      sc = 0.55 + 0.45 * e + 0.025 * Math.sin(t * 4);
      fade = e * (0.85 + 0.15 * Math.sin(t * 6));
    } else if (st.burst > 0) {
      st.burst = Math.max(0, st.burst - dt);
      const u = 1 - st.burst / 0.28;
      sc = 1 + 0.5 * u;
      fade = 1 - u;
    } else { g.visible = false; return; }
    g.visible = fade > 0.02;
    g.position.set(p.x, 21 * sc + 1.5, p.y); // +1,5: a base não fica no plano do chão (z-fighting)
    g.scale.set(24 * sc, 42 * sc, 24 * sc);
    g.rotation.y = t * 0.6;
    S.fill.material.opacity = 0.1 * fade;
    S.edges.material.opacity = 0.75 * fade;
  }

  syncEnemies(game, playing) {
    const n = {};
    for (const t of Object.keys(PARTS)) n[t] = 0;
    const eyeN = { walker: 0, runner: 0, tank: 0, rhino: 0 };
    this.glowN = 0;
    const scNow = performance.now() / 1000;
    const scDt = Math.min(0.1, Math.max(0, scNow - (this.scorchT ?? scNow))); // tempo entre quadros (só para o chamuscado)
    this.scorchT = scNow;
    if (playing) {
      for (const e of game.enemies) {
        if (e.dead) continue;
        const t = e.type;
        const i = n[t];
        if (i >= MAX_ENEMIES) continue;
        n[t] = i + 1;
        const r = e.radius;
        const flash = e.flash > 0;
        // queimando: o corpo pisca entre laranja fraco e forte (mesmo tremor das luzes) e esfria no fim da queimadura
        const fl = e.burnT > 0 ? flicker01(performance.now() / 1000, e.id * 1.7) : 0;
        const burn = e.burnT > 0 ? (0.14 + 0.3 * fl) * Math.min(1, e.burnT / 0.7) : 0;
        // chamuscado (só visual): `e.scorch` sobe em 3 s de fogo e decai em ~6 s depois; escurece o corpo até 42%, o laranja vai por cima
        const sc0 = e.scorch || 0;
        e.scorch = e.burnT > 0 ? Math.min(1, sc0 + scDt / 3) : Math.max(0, sc0 - scDt / 6);
        const char = 0.42 * e.scorch;
        const col = this.paints(e);
        const yaw = -e.facing;
        const cy = Math.cos(yaw), sy = Math.sin(yaw);
        const shake = e.state === 'windup' ? 0.1 : 0;
        const ex = e.x + (shake ? (Math.random() - 0.5) * 3 : 0), ez = e.y + (shake ? (Math.random() - 0.5) * 3 : 0);
        const bob = Math.abs(Math.sin(e.anim)) * 0.06;
        _q.setFromAxisAngle(_AX_Y, yaw);
        for (const { def, mesh } of this.parts[t]) {
          let [px, py, pz] = def.pos;
          let ang = 0;
          if (def.swing) {
            ang = def.swing(e.anim, e);
            const [vx, vy] = def.pivot;
            const dx = px - vx, dy = py - vy;
            // gira em volta do pivô, no plano X-Y local
            px = vx + dx * Math.cos(ang) - dy * Math.sin(ang);
            py = vy + dx * Math.sin(ang) + dy * Math.cos(ang);
          }
          if (def.lean) ang = -def.lean;
          py += bob;
          // posição no mundo: gira em Y e escala por r
          const wx = ex + r * (px * cy + pz * sy), wz = ez + r * (-px * sy + pz * cy);
          _p.set(wx, r * py, wz);
          _qz.setFromAxisAngle(_AX_Z, ang);
          _qa.copy(_q).multiply(_qz);
          _m.compose(_p, _qa, _s.set(r, r, r));
          mesh.setMatrixAt(i, _m);
          const base = col[def.col];
          if (flash) _c.setRGB(3.2, 3.2, 3.2);
          else if (burn || char) _c.copy(base).multiplyScalar(1 - char).lerp(this.color('#ff6a1c'), burn);
          else _c.copy(base);
          mesh.setColorAt(i, _c);
        }
        // brilho dos olhos e das chamas de quem está queimando
        if (this.glowN < 2590) {
          const B = this.glowBuf, k = this.glowN++ * 8, ec = this.color(e.T.eye), wl = e.state === 'windup' ? 1 : 0;
          B[k] = ex + r * (EYES[t][0] * cy); B[k + 1] = r * (EYES[t][1] + bob); B[k + 2] = ez + r * (-EYES[t][0] * sy);
          B[k + 3] = r * (0.95 + wl * 0.7); B[k + 4] = ec.r; B[k + 5] = ec.g; B[k + 6] = ec.b; B[k + 7] = 0.5 + wl * 0.35;
          if (burn && this.glowN < 2590) {
            const k2 = this.glowN++ * 8, oc = this.color('#ff8a2a');
            B[k2] = ex; B[k2 + 1] = r * 1.2; B[k2 + 2] = ez; B[k2 + 3] = r * 3.4; B[k2 + 4] = oc.r; B[k2 + 5] = oc.g; B[k2 + 6] = oc.b; B[k2 + 7] = 0.26 + 0.2 * fl;
          }
        }
        // olhos: dois cubos que brilham
        const [exl, eyl, ezl] = EYES[t];
        const eye = this.eyes[t];
        const es = r * (t === 'tank' ? 0.2 : t === 'rhino' ? 0.17 : 0.14) * (e.state === 'windup' ? 1.7 : 1);
        for (const side of [-1, 1]) {
          const lx = exl, lz = ezl * side;
          _p.set(ex + r * (lx * cy + lz * sy), r * (eyl + bob), ez + r * (-lx * sy + lz * cy));
          _m.compose(_p, _q, _s.set(es, es, es));
          eye.setMatrixAt(eyeN[t]++, _m);
        }
      }
    }
    for (const t of Object.keys(PARTS)) {
      for (const { mesh, sil } of this.parts[t]) {
        mesh.count = n[t];
        sil.count = n[t];
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
      this.eyes[t].count = eyeN[t];
      this.eyes[t].instanceMatrix.needsUpdate = true;
    }
  }

  syncBarricades(game, playing) {
    let n = 0;
    if (playing) {
      for (const b of game.barricades) {
        if (b.dead || n >= 20) continue;
        const grow = Math.min(1, 0.55 + 3 * b.age);
        _p.set(b.x, 0, b.y);
        _q.setFromAxisAngle(_AX_Y, -b.angle);
        _m.compose(_p, _q, _s.set(1, grow, 1));
        this.barricades.setMatrixAt(n, _m);
        const hp = Math.max(0, b.hp / b.maxHp);
        if (b.hit > 0) _c.setRGB(2.4, 2.4, 2.4);
        else _c.setRGB(0.6 + 0.4 * hp, 0.55 + 0.45 * hp, 0.55 + 0.45 * hp);
        this.barricades.setColorAt(n, _c);
        n++;
      }
    }
    this.barricades.count = n;
    this.barricades.instanceMatrix.needsUpdate = true;
    if (this.barricades.instanceColor) this.barricades.instanceColor.needsUpdate = true;
  }

  syncTurret(game, playing) {
    for (const V of this.turrets) V.group.visible = false;
    if (!playing) return;
    // cada torreta guarda o modelo que usa (`vid`: 0 laranja, 1 amarelo-esverdeado); se uma acaba, a outra mantém a cor
    let used0 = false;
    for (const t of game.turrets) if (t.vid === 0 && !t.dead) used0 = true;
    for (const t of game.turrets) {
      if (t.vid !== undefined) continue;
      t.vid = used0 ? 1 : 0;
      if (t.vid === 0) used0 = true;
    }
    for (const t of game.turrets) { // com a carta Torreta Gêmea são até 2; cada uma tem seu modelo
      if (t.dead) continue;
      const T = this.turrets[t.vid] || this.turrets[0];
      T.group.visible = true;
      const grow = Math.min(1, 0.55 + 1.8 * t.age);
      T.group.position.set(t.x, 0, t.y);
      T.group.scale.setScalar(grow);
      T.head.rotation.y = -t.aim;
      T.head.position.x = -(t.recoil || 0) * 0.5;
      // pisca quando falta pouco para acabar
      T.group.visible = !(t.life < 3 && Math.floor(t.life * 6) % 2 === 0);
      T.mesh.material.emissive.setRGB(t.hit > 0 ? 0.6 : 0, t.hit > 0 ? 0.6 : 0, t.hit > 0 ? 0.6 : 0);
    }
  }

  syncDrone(game, playing) {
    const d = game.drone;
    const g = this.drone;
    g.visible = playing && !!d;
    if (!g.visible) return;
    g.position.set(d.x, d.h, d.y);
    g.rotation.y = -d.angle;
    const [tx, tz] = d.tilt ? d.tilt() : [0, 0];
    g.rotation.z = -tx * 0.28;
    g.rotation.x = tz * 0.28;
    g.scale.setScalar(0.7 + 0.3 * d.fade);
    for (let i = 0; i < 4; i++) this.rotors[i].rotation.y = d.rot * (i % 2 ? -1 : 1);
  }

  syncGrenades(game, playing) {
    let n = 0;
    if (playing) {
      for (const o of game.grenades) {
        if (n >= 12) break;
        _p.set(o.x, o.h + 5, o.y);
        _e.set(o.rot * 0.6, o.rot, o.rot * 0.3);
        _q.setFromEuler(_e);
        _m.compose(_p, _q, _s.set(7, 9, 7));
        this.grenades.setMatrixAt(n++, _m);
      }
    }
    this.grenades.count = n;
    this.grenades.instanceMatrix.needsUpdate = true;
  }
}
