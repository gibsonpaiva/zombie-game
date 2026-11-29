import * as THREE from '../vendor/three/three.module.js';
import { Voxel, hash2 } from './voxel.js';
import { TOWN } from '../config.js';
import { TREE_DARK, TREE_LIGHT } from '../map.js';
import { patchOcclusion } from './occlusion.js';

/**
 * Cenário em 3D: casas, celeiros, prédios de concreto, tanques, árvores, fonte, ponte e cerca do campo de óleo,
 * todos em blocos. Tudo nasce dos mesmos dados do mapa 2D (`map.buildings`, `map.trees`), então as posições e
 * os tamanhos batem com a colisão. O mapa é dividido em quadrantes (chunks) para o Three descartar o que está fora da tela.
 */
export const CHUNK = 512;

const WALL = '#d4cdbf';
const SKIRT = '#a39a86';
const GLASS = '#2f4a66';
const DOOR = '#9c2f2f';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();
const _c = new THREE.Color();
const _d = new THREE.Color();

function shadeHex(hex, k) {
  _c.set(hex);
  _c.multiplyScalar(k);
  return _c.clone();
}

export class World3D {
  constructor(scene, map) {
    this.scene = scene;
    this.map = map;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.chunks = new Map();
    this.ranges = [];         // por prédio: onde ele está nos índices da malha da sua área (para escondê-lo)
    this.items = [];          // {kind, i, x0, z0, x1, z1}: o que foi montado a partir de cada prédio (para conferência)
    this.stats = { buildings: 0, trees: 0, tanks: 0 };
    this.matStruct = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.matGlass = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.matTrunk = new THREE.MeshLambertMaterial({ color: 0x4a3524 });
    this.matCanopy = new THREE.MeshLambertMaterial({ vertexColors: true });
    for (const mt of [this.matStruct, this.matGlass, this.matTrunk, this.matCanopy]) {
      patchOcclusion(mt);
      // o cenário marca o stencil: é por onde as silhuetas dos personagens aparecem
      mt.stencilWrite = true;
      mt.stencilFunc = THREE.AlwaysStencilFunc;
      mt.stencilRef = 1;
      mt.stencilZPass = THREE.ReplaceStencilOp;
    }
    this.buildBuildings();
    this.buildProps();
    this.buildTrees();
    this.finish();
  }

  chunk(x, y) {
    const cx = Math.floor(x / CHUNK), cy = Math.floor(y / CHUNK);
    const key = cx + ',' + cy;
    let c = this.chunks.get(key);
    if (!c) {
      c = { cx, cy, st: new Voxel(), glass: new Voxel(), trees: [] };
      this.chunks.set(key, c);
    }
    return c;
  }

  /* ---------------- prédios ---------------- */

  buildBuildings() {
    const list = this.map.buildings;
    list.forEach((b, i) => {
      const c = this.chunk(b.circle ? b.cx : b.x + b.w / 2, b.circle ? b.cy : b.y + b.h / 2);
      this.stats.buildings++;
      if (b.circle) { this.tank(c, b, i); return; }
      const s0 = c.st.idx.length, g0 = c.glass.idx.length;
      if (b.style === 'concrete') this.concrete(c, b, i);
      else if (b.style === 'barn') this.barn(c, b, i);
      else this.house(c, b, i);
      this.ranges[i] = { c, s0, s1: c.st.idx.length, g0, g1: c.glass.idx.length, saved: null };
    });
  }

  /**
   * Esconde o modelo liso de um prédio (ele passou a ser desenhado em blocos): zera os índices dele na malha da
   * área. `showBuilding` devolve. A malha não é refeita, só o buffer de índices é reenviado.
   */
  hideBuilding(i) {
    const r = this.ranges[i];
    if (!r || r.saved) return;
    r.saved = [];
    for (const [mesh, a, z] of [[r.c.stMesh, r.s0, r.s1], [r.c.glMesh, r.g0, r.g1]]) {
      if (!mesh || z <= a) { r.saved.push(null); continue; }
      const arr = mesh.geometry.index.array;
      r.saved.push(arr.slice(a, z));
      arr.fill(0, a, z);
      mesh.geometry.index.needsUpdate = true;
    }
  }
  showBuilding(i) {
    const r = this.ranges[i];
    if (!r || !r.saved) return;
    [[r.c.stMesh, r.s0], [r.c.glMesh, r.g0]].forEach(([mesh, a], k) => {
      const s = r.saved[k];
      if (!mesh || !s) return;
      mesh.geometry.index.array.set(s, a);
      mesh.geometry.index.needsUpdate = true;
    });
    r.saved = null;
  }

  /** Janelas nas quatro paredes: `rows` alturas, a cada `step` unidades. */
  windows(c, b, y0, rows, rowH, step, wallH, doorSide = null) {
    const G = c.glass;
    const { x, y, w, h } = b;
    const wh = 6, ww = 6, d = 0.6;
    for (let r = 0; r < rows; r++) {
      const yy = y0 + r * rowH;
      if (yy + wh > wallH - 3) break;
      // sul e norte
      for (let px = x + step * 0.6; px + ww < x + w - 3; px += step) {
        if (doorSide === 'south' && r === 0 && Math.abs(px + ww / 2 - (x + w * 0.25)) < 9) continue;
        if (hash2(px, yy, 1) < 0.85) G.box(px, yy, y + h, px + ww, yy + wh, y + h + d, GLASS, 1, 'bottom');
        if (hash2(px, yy, 2) < 0.85) G.box(px, yy, y - d, px + ww, yy + wh, y, GLASS, 1, 'bottom');
      }
      // leste e oeste
      for (let pz = y + step * 0.6; pz + ww < y + h - 3; pz += step) {
        if (hash2(pz, yy, 3) < 0.85) G.box(x + w, yy, pz, x + w + d, yy + wh, pz + ww, GLASS, 1, 'bottom');
        if (hash2(pz, yy, 4) < 0.85) G.box(x - d, yy, pz, x, yy + wh, pz + ww, GLASS, 1, 'bottom');
      }
    }
  }

  house(c, b, i) {
    const { x, y, w, h } = b;
    const S = c.st;
    const wallH = 28, rise = 16;
    const j = 0.94 + hash2(x, y, 5) * 0.12;
    S.box(x, 0, y, x + w, wallH, y + h, WALL, j);
    S.box(x - 0.6, 0, y - 0.6, x + w + 0.6, 3, y + h + 0.6, SKIRT);
    S.gable(x, y, x + w, y + h, wallH, rise, b.color, WALL);
    // porta vermelha na parede sul e janelas
    const dx = x + w * 0.25 - 4;
    S.box(dx, 0, y + h, dx + 8, 16, y + h + 0.7, DOOR, 1, 'bottom');
    S.box(dx - 1.2, 0, y + h, dx, 17, y + h + 0.8, '#efe7d6', 1, 'bottom');
    S.box(dx + 8, 0, y + h, dx + 9.2, 17, y + h + 0.8, '#efe7d6', 1, 'bottom');
    this.windows(c, b, 12, 1, 0, 14, wallH, 'south');
    // chaminé
    if (hash2(x, y, 6) < 0.6) {
      const cxn = x + w * (0.2 + hash2(x, y, 7) * 0.6), czn = y + h * 0.3;
      S.box(cxn, wallH, czn, cxn + 5, wallH + rise + 3, czn + 5, '#7a4a3c', 1, 'bottom');
    }
    this.items.push({ kind: 'house', i, x0: x, z0: y, x1: x + w, z1: y + h, top: wallH + rise });
  }

  barn(c, b, i) {
    const { x, y, w, h } = b;
    const S = c.st;
    const wallH = 34, rise = 24;
    const wall = '#b4604c';
    S.box(x, 0, y, x + w, wallH, y + h, wall, 0.96 + hash2(x, y, 5) * 0.08);
    S.box(x - 0.6, 0, y - 0.6, x + w + 0.6, 3, y + h + 0.6, '#6e4036');
    S.gable(x, y, x + w, y + h, wallH, rise, b.color, wall);
    // portão grande com cruz branca
    const gw = Math.min(26, w * 0.4), gx = x + w / 2 - gw / 2;
    S.box(gx, 0, y + h, gx + gw, 24, y + h + 0.8, '#6b2f26', 1, 'bottom');
    S.box(gx, 11, y + h + 0.8, gx + gw, 13, y + h + 1.4, '#efe7d6', 1, 'bottom');
    S.box(gx + gw / 2 - 1, 0, y + h + 0.8, gx + gw / 2 + 1, 24, y + h + 1.4, '#efe7d6', 1, 'bottom');
    this.windows(c, b, 24, 1, 0, 20, wallH + 4);
    this.items.push({ kind: 'barn', i, x0: x, z0: y, x1: x + w, z1: y + h, top: wallH + rise });
  }

  concrete(c, b, i) {
    const { x, y, w, h } = b;
    const S = c.st;
    const floors = 1 + Math.min(3, Math.floor((w * h) / 2600));
    const H = 36 + floors * 14;
    const wall = shadeHex(b.color, 0.8);
    S.box(x, 0, y, x + w, H, y + h, wall, 0.95 + hash2(x, y, 5) * 0.1);
    S.box(x - 0.6, 0, y - 0.6, x + w + 0.6, 5, y + h + 0.6, '#4d5156');
    // laje e mureta
    S.box(x - 1, H, y - 1, x + w + 1, H + 2.5, y + h + 1, b.color);
    const pc = shadeHex(b.color, 1.1), pt = 3.5, ph = H + 2.5 + 4;
    S.box(x - 1, H + 2.5, y - 1, x + w + 1, ph, y - 1 + pt, pc, 1, 'bottom');
    S.box(x - 1, H + 2.5, y + h + 1 - pt, x + w + 1, ph, y + h + 1, pc, 1, 'bottom');
    S.box(x - 1, H + 2.5, y - 1 + pt, x - 1 + pt, ph, y + h + 1 - pt, pc, 1, 'bottom');
    S.box(x + w + 1 - pt, H + 2.5, y - 1 + pt, x + w + 1, ph, y + h + 1 - pt, pc, 1, 'bottom');
    // dutos e caixas no telhado
    const vents = 1 + Math.floor(hash2(x, y, 8) * 3);
    for (let v = 0; v < vents; v++) {
      const vx = x + 8 + hash2(x, y, 10 + v) * Math.max(1, w - 24), vz = y + 8 + hash2(x, y, 20 + v) * Math.max(1, h - 24);
      S.box(vx, H + 2.5, vz, vx + 8, H + 2.5 + 5 + hash2(x, y, 30 + v) * 4, vz + 8, '#3d4247', 1, 'bottom');
    }
    // porta e janelas
    S.box(x + w / 2 - 6, 0, y + h, x + w / 2 + 6, 15, y + h + 0.7, '#2b2f36', 1, 'bottom');
    this.windows(c, b, 12, floors, 14, 12, H, null);
    this.items.push({ kind: 'concrete', i, x0: x, z0: y, x1: x + w, z1: y + h, top: H + 6.5 });
  }

  tank(c, b, i) {
    const S = c.st;
    const { cx, cy, r } = b;
    const H = 54;
    S.cylinder(cx, cy, r, 0, H, '#b9bcbd', 16, 0.95, 1.1);
    S.cylinder(cx, cy, r + 1.2, 10, 14, '#7d8387', 16, 1, 1);
    S.cylinder(cx, cy, r + 1.2, 38, 42, '#7d8387', 16, 1, 1);
    S.cylinder(cx, cy, r - 6, H, H + 3, '#dfe2e2', 14, 1, 1.1);
    S.box(cx - 4, H + 3, cy - 4, cx + 4, H + 7, cy + 4, '#6d7378', 1, 'bottom');
    this.items.push({ kind: 'tank', i, x0: cx - r, z0: cy - r, x1: cx + r, z1: cy + r, top: H + 7 });
    this.stats.tanks++;
  }

  /* ---------------- fonte, ponte, cerca ---------------- */

  buildProps() {
    const map = this.map;
    // fonte da praça
    const f = this.chunk(TOWN.x, TOWN.y).st;
    f.ring(TOWN.x, TOWN.y, 24, 31, 0, 8, '#8e8b80', 16);
    f.disk(TOWN.x, TOWN.y, 24.2, 5.5, '#4b88a8', 16);
    f.cylinder(TOWN.x, TOWN.y, 5, 0, 15, '#d9d6cc', 10, 1, 1.15);
    f.cylinder(TOWN.x, TOWN.y, 2.2, 15, 21, '#e8e5db', 8, 1, 1.15);
    // ponte: balaústres dos dois lados
    const bx = map.bridgeX, top = map.riverY(bx) - map.riverHalf - 20, bot = map.riverY(bx) + map.riverHalf + 20;
    const br = this.chunk(bx, (top + bot) / 2).st;
    for (const side of [-1, 1]) {
      const rx = bx + side * 29;
      br.box(rx - 1.5, 0, top, rx + 1.5, 7, bot, '#5a5750', 1, 'bottom');
      br.box(rx - 2, 7, top, rx + 2, 9, bot, '#8f8b82', 1, 'bottom');
      for (let z = top; z <= bot; z += 24) br.box(rx - 2.5, 0, z - 2, rx + 2.5, 11, z + 2, '#6d6a63', 1, 'bottom');
    }
    // cerca do campo de óleo
    const o = map.oil;
    const fence = (x0, z0, x1, z1) => {
      const n = Math.max(1, Math.round(Math.hypot(x1 - x0, z1 - z0) / 20));
      const c = this.chunk((x0 + x1) / 2, (z0 + z1) / 2).st;
      for (let k = 0; k <= n; k++) {
        const px = x0 + ((x1 - x0) * k) / n, pz = z0 + ((z1 - z0) * k) / n;
        this.chunk(px, pz).st.box(px - 1.5, 0, pz - 1.5, px + 1.5, 13, pz + 1.5, '#5a5866', 1, 'bottom');
      }
      if (x0 === x1) { c.box(x0 - 0.6, 5, Math.min(z0, z1), x0 + 0.6, 6.4, Math.max(z0, z1), '#9c99a6', 1, 'bottom'); c.box(x0 - 0.6, 10, Math.min(z0, z1), x0 + 0.6, 11.4, Math.max(z0, z1), '#9c99a6', 1, 'bottom'); }
      else { c.box(Math.min(x0, x1), 5, z0 - 0.6, Math.max(x0, x1), 6.4, z0 + 0.6, '#9c99a6', 1, 'bottom'); c.box(Math.min(x0, x1), 10, z0 - 0.6, Math.max(x0, x1), 11.4, z0 + 0.6, '#9c99a6', 1, 'bottom'); }
    };
    fence(o.x, o.y, o.x + o.w, o.y);
    fence(o.x, o.y + o.h, o.x + o.w, o.y + o.h);
    fence(o.x, o.y, o.x, o.y + o.h);
    fence(o.x + o.w, o.y, o.x + o.w, o.y + o.h);
  }

  /* ---------------- árvores ---------------- */

  buildTrees() {
    for (const t of this.map.trees) {
      if (!this.map.treeVisible3d(t)) { this.stats.treesHidden = (this.stats.treesHidden || 0) + 1; continue; }
      this.chunk(t.x, t.y).trees.push(t);
      this.stats.trees++;
      this.map.treeGrid = null; // a grade de busca de árvores (map.treesNear) é refeita com as que existem no 3D
    }
  }

  /** Copa de uma árvore de raio 1: 4 camadas que afinam para cima. O brilho por camada fica nas cores dos vértices. */
  static canopyGeometry() {
    const v = new Voxel();
    const tiers = [[0, 0.9, 1.0, 0.78], [0.9, 1.7, 0.78, 0.95], [1.7, 2.3, 0.52, 1.12], [2.3, 2.75, 0.28, 1.3]];
    for (const [y0, y1, hw, br] of tiers) v.box(-hw, y0, -hw, hw, y1, hw, '#ffffff', br, 'bottom');
    return v.build();
  }

  buildTreeMeshes(c, group) {
    const n = c.trees.length;
    if (!n) return;
    if (!World3D.canopy) {
      World3D.canopy = World3D.canopyGeometry();
      World3D.trunk = new THREE.BoxGeometry(1, 1, 1);
      World3D.trunk.translate(0, 0.5, 0);
    }
    const canopy = new THREE.InstancedMesh(World3D.canopy, this.matCanopy, n);
    const trunk = new THREE.InstancedMesh(World3D.trunk, this.matTrunk, n);
    c.trees.forEach((t, k) => {
      const trunkH = 8 + t.r * 0.35;
      const yaw = hash2(t.x, t.y, 9) * Math.PI * 2;
      _e.set(0, yaw, 0);
      _q.setFromEuler(_e);
      t._cm = canopy; t._tm = trunk; t._k = k; // para encolher a copa / deixar o toco depois (setTree)
      // tronco
      const tw = 2.6 + t.r * 0.14;
      _p.set(t.x, 0, t.y);
      _s.set(tw, trunkH + 3, tw);
      _m.compose(_p, _q, _s);
      trunk.setMatrixAt(k, _m);
      // copa
      const sc = t.r * 1.12;
      _p.set(t.x, trunkH - 1, t.y);
      _s.set(sc, sc * 0.95, sc);
      _m.compose(_p, _q, _s);
      canopy.setMatrixAt(k, _m);
      _c.set(TREE_DARK[t.dark]);
      if (t.light >= 0) { _d.set(TREE_LIGHT[t.light]); _c.lerp(_d, 0.38); }
      _c.multiplyScalar(0.9 + hash2(t.x, t.y, 11) * 0.3);
      canopy.setColorAt(k, _c);
    });
    canopy.instanceMatrix.needsUpdate = true;
    if (canopy.instanceColor) canopy.instanceColor.needsUpdate = true;
    canopy.castShadow = canopy.receiveShadow = true;
    trunk.castShadow = true;
    canopy.computeBoundingSphere();
    trunk.computeBoundingSphere();
    group.add(trunk, canopy);
    this.stats.treeInstances = (this.stats.treeInstances || 0) + n;
  }

  /** Copa encolhida (`leaf` de 0 a 1) e, se `stump`, só o toco do tronco. */
  setTree(t, leaf, stump) {
    if (!t._cm) return;
    const trunkH = 8 + t.r * 0.35, yaw = hash2(t.x, t.y, 9) * Math.PI * 2, tw = 2.6 + t.r * 0.14;
    _e.set(0, yaw, 0);
    _q.setFromEuler(_e);
    _p.set(t.x, 0, t.y);
    _s.set(tw, stump ? 5 : trunkH + 3, tw);
    _m.compose(_p, _q, _s);
    t._tm.setMatrixAt(t._k, _m);
    const sc = t.r * 1.12 * (stump ? 0 : leaf);
    _p.set(t.x, trunkH - 1, t.y);
    _s.set(sc, sc * 0.95, sc);
    _m.compose(_p, _q, _s);
    t._cm.setMatrixAt(t._k, _m);
    t._tm.instanceMatrix.needsUpdate = true;
    t._cm.instanceMatrix.needsUpdate = true;
  }

  /* ---------------- montagem ---------------- */

  finish() {
    for (const c of this.chunks.values()) {
      const group = new THREE.Group();
      group.userData.chunk = c;
      if (!c.st.empty) {
        const m = new THREE.Mesh(c.st.build(), this.matStruct);
        m.userData.kind = 'struct';
        m.castShadow = m.receiveShadow = true;
        group.add(m);
        c.stMesh = m;
      }
      if (!c.glass.empty) {
        const m = new THREE.Mesh(c.glass.build(), this.matGlass);
        m.userData.kind = 'glass';
        m.receiveShadow = true;
        group.add(m);
        c.glMesh = m;
      }
      this.buildTreeMeshes(c, group);
      c.group = group;
      this.group.add(group);
      c.st = c.glass = null; // a geometria já está na GPU
    }
  }
}
