import * as THREE from '../vendor/three/three.module.js';
import { Voxel } from './voxel.js';
import { DESTRUCT } from '../config.js';
/**
 * Desenho da destruição (a simulação está em js/destruction.js):
 *  - prédios que levaram dano viram uma malha de blocos própria (o modelo liso da área é escondido);
 *  - prédios que desabaram viram um monte de entulho;
 *  - os blocos soltos (`pieces`) são cubos numa única InstancedMesh;
 *  - copas de árvore encolhidas e tocos.
 */
const BS = DESTRUCT.block;
const MAX_REBUILD = 2; // prédios remontados por quadro
const FACES = [
  [1, 0, 0, 'e'], [-1, 0, 0, 'w'], [0, 1, 0, 't'], [0, -1, 0, 'b'], [0, 0, 1, 's'], [0, 0, -1, 'n'],
];
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();

/** Malha de uma grade de blocos: só as faces que dão para um bloco vazio. Por dentro das paredes é escuro. */
export function meshGrid(g, { floor = true } = {}) {
  const v = new Voxel();
  const nxF = g.nx - 2, nzF = g.nz - 2;
  for (let y = 0; y < g.ny; y++) for (let z = 0; z < g.nz; z++) for (let x = 0; x < g.nx; x++) {
    const i = g.i(x, y, z);
    if (!g.solid[i]) continue;
    const x0 = g.ox + x * BS, x1 = x0 + BS, y0 = y * BS, y1 = y0 + BS, z0 = g.oz + z * BS, z1 = z0 + BS;
    const col = g.col[i];
    for (const [dx, dy, dz, f] of FACES) {
      const X = x + dx, Y = y + dy, Z = z + dz;
      if (g.has(X, Y, Z)) continue;
      if (f === 'b' && y === 0) continue;
      // por dentro do prédio (abaixo do teto, dentro do anel das paredes): escuro
      const dark = g.wallRows > 0 && (f === 'b' || (Y < g.wallRows && X >= 2 && X <= nxF - 1 + 0 && Z >= 2 && Z <= nzF - 1 + 0 && f !== 't'));
      const sh = dark ? 0.42 : f === 'b' ? 0.5 : 1;
      switch (f) {
        case 't': v.quad([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], [0, 1, 0], col, sh); break;
        case 'b': v.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], col, sh); break;
        case 's': v.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], col, sh); break;
        case 'n': v.quad([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [0, 0, -1], col, sh); break;
        case 'e': v.quad([x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0], [1, 0, 0], col, sh); break;
        default: v.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], col, sh); break;
      }
    }
  }
  if (floor && g.wallRows > 0) {
    // chão escuro por dentro (senão pelo buraco se veria a grama)
    const fx0 = g.ox + BS, fz0 = g.oz + BS, fx1 = g.ox + (g.nx - 1) * BS, fz1 = g.oz + (g.nz - 1) * BS;
    v.quad([fx0, 0.35, fz0], [fx1, 0.35, fz0], [fx1, 0.35, fz1], [fx0, 0.35, fz1], [0, 1, 0], 0x16171b, 1);
  }
  return v;
}

export class Blocks3D {
  constructor(scene, world) {
    this.scene = scene;
    this.world = world;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.items = new Map();  // id -> { block, rubble, state }
    this.seq = 0;
    this.buildPieces();
  }

  buildPieces() {
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    this.pieces = new THREE.InstancedMesh(geo, mat, DESTRUCT.maxPieces);
    this.pieces.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.pieces.count = 0;
    this.pieces.frustumCulled = false;
    this.pieces.castShadow = true;
    this.pieces.receiveShadow = true;
    _c.set(0xffffff);
    for (let i = 0; i < DESTRUCT.maxPieces; i++) this.pieces.setColorAt(i, _c);
    this.pieces.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.colors = new Map();
    this.scene.add(this.pieces);
  }

  color(c) {
    let k = this.colors.get(c);
    if (!k) { k = new THREE.Color(c); this.colors.set(c, k); }
    return k;
  }

  mesh(v) {
    if (v.empty) return null;
    const m = new THREE.Mesh(v.build(), this.world.matStruct);
    m.castShadow = m.receiveShadow = true;
    this.group.add(m);
    return m;
  }

  drop(m) {
    if (!m) return;
    this.group.remove(m);
    m.geometry.dispose();
  }

  clear() {
    for (const [id, it] of this.items) { this.drop(it.block); this.drop(it.rubble); this.world.showBuilding(id); }
    this.items.clear();
  }

  /** Chamado todo quadro, antes de desenhar. */
  sync(d) {
    if (d.resetSeq !== this.seq) { this.clear(); this.seq = d.resetSeq; }
    // prédios
    let budget = MAX_REBUILD;
    for (const m of d.models.values()) {
      let it = this.items.get(m.id);
      if (!it) {
        it = { block: null, rubble: null, state: 'blocks' };
        this.items.set(m.id, it);
        this.world.hideBuilding(m.id);
        m.dirty = true;
      }
      if (!m.dirty || budget <= 0) continue;
      budget--;
      m.dirty = false;
      if (m.state === 'blocks') {
        this.drop(it.block);
        it.block = this.mesh(meshGrid(m.g));
      } else {
        this.drop(it.block); it.block = null;
        this.drop(it.rubble);
        it.rubble = this.mesh(meshGrid(m.rubble, { floor: false }));
      }
    }
    // árvores
    for (const t of d.treeDirty) this.world.setTree(t, t.leaf ?? 1, !!t.stump);
    d.treeDirty.clear();
    this.syncPieces(d);
  }

  syncPieces(d) {
    const list = d.pieces, im = this.pieces;
    const n = Math.min(list.length, DESTRUCT.maxPieces);
    for (let i = 0; i < n; i++) {
      const p = list[i];
      _e.set(p.rx, p.ry, p.rz);
      _q.setFromEuler(_e);
      _p.set(p.x, p.h, p.y);
      const k = p.fade ? Math.max(0.01, 1 - p.fade) : 1;
      _s.setScalar(p.s * k);
      _m.compose(_p, _q, _s);
      im.setMatrixAt(i, _m);
      im.setColorAt(i, this.color(p.col));
    }
    // sempre desenha pelo menos 1 (escala 0): o programa de sombra/cor com instâncias compila no 1º quadro, não na 1ª explosão
    if (n === 0) { _m.makeScale(0, 0, 0); im.setMatrixAt(0, _m); }
    im.count = Math.max(1, n);
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
  }
}
