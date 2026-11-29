import * as THREE from '../vendor/three/three.module.js';

/**
 * Montador de geometria "em blocos": caixas, telhados de duas águas, cilindros e anéis, com cor por vértice
 * e normais planas (visual de pixel art / voxel). Usa o espaço do Three: X = x do mundo, Y = altura, Z = y do mundo.
 */
const _c = new THREE.Color();

/** Número pseudo-aleatório estável (0..1) a partir de dois valores: o mapa é sempre igual. */
export function hash2(a, b, k = 0) {
  let h = Math.imul((a * 73856093) ^ (b * 19349663) ^ (k * 83492791), 2654435761);
  h ^= h >>> 15;
  h = Math.imul(h, 2246822519);
  h ^= h >>> 13;
  return ((h >>> 0) % 100000) / 100000;
}

export class Voxel {
  constructor() {
    this.pos = [];
    this.nor = [];
    this.col = [];
    this.idx = [];
    this.n = 0;
  }

  /** Cor (hex ou THREE.Color) × brilho, em espaço linear do Three. */
  rgb(color, shade = 1) {
    _c.set(color);
    return [_c.r * shade, _c.g * shade, _c.b * shade];
  }

  /** Quadrilátero (a, b, c, d) com a normal n; a ordem dos vértices é corrigida para ficar virada para fora. */
  quad(a, b, c, d, n, color, shade = 1) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    if (cx * n[0] + cy * n[1] + cz * n[2] < 0) [b, d] = [d, b];
    const [r, g, bl] = this.rgb(color, shade);
    for (const p of [a, b, c, d]) {
      this.pos.push(p[0], p[1], p[2]);
      this.nor.push(n[0], n[1], n[2]);
      this.col.push(r, g, bl);
    }
    const i = this.n;
    this.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
    this.n += 4;
  }

  tri(a, b, c, color, shade = 1) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    const [r, g, bl] = this.rgb(color, shade);
    for (const p of [a, b, c]) {
      this.pos.push(p[0], p[1], p[2]);
      this.nor.push(nx, ny, nz);
      this.col.push(r, g, bl);
    }
    const i = this.n;
    this.idx.push(i, i + 1, i + 2);
    this.n += 3;
  }

  /** Caixa alinhada aos eixos de (x0,y0,z0) a (x1,y1,z1). `skip`: faces que não aparecem ('bottom', 'top', ...). */
  box(x0, y0, z0, x1, y1, z1, color, shade = 1, skip = 'bottom') {
    const s = (f) => !skip.includes(f);
    if (s('top')) this.quad([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], [0, 1, 0], color, shade);
    if (s('bottom')) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], color, shade);
    if (s('south')) this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], color, shade);
    if (s('north')) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [0, 0, -1], color, shade);
    if (s('east')) this.quad([x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0], [1, 0, 0], color, shade);
    if (s('west')) this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], color, shade);
  }

  /**
   * Telhado de duas águas sobre o retângulo (x0,z0)-(x1,z1), com a base em yb e a cumeeira `rise` acima.
   * O oco triangular das pontas usa `gableColor`. `ov` é o beiral.
   */
  gable(x0, z0, x1, z1, yb, rise, roofColor, gableColor, ov = 3) {
    const alongX = x1 - x0 >= z1 - z0;
    const X0 = x0 - ov, X1 = x1 + ov, Z0 = z0 - ov, Z1 = z1 + ov;
    const yr = yb + rise;
    if (alongX) {
      const zc = (z0 + z1) / 2;
      this.slope([X0, yb, Z0], [X1, yb, Z0], [X1, yr, zc], [X0, yr, zc], roofColor, 1.0);
      this.slope([X0, yb, Z1], [X1, yb, Z1], [X1, yr, zc], [X0, yr, zc], roofColor, 0.92);
      this.tri([x0, yb, z0], [x0, yb, z1], [x0, yr - 0.3, zc], gableColor, 0.95);
      this.tri([x1, yb, z0], [x1, yb, z1], [x1, yr - 0.3, zc], gableColor, 0.95);
    } else {
      const xc = (x0 + x1) / 2;
      this.slope([X0, yb, Z0], [X0, yb, Z1], [xc, yr, Z1], [xc, yr, Z0], roofColor, 1.0);
      this.slope([X1, yb, Z0], [X1, yb, Z1], [xc, yr, Z1], [xc, yr, Z0], roofColor, 0.92);
      this.tri([x0, yb, z0], [x1, yb, z0], [xc, yr - 0.3, z0], gableColor, 0.95);
      this.tri([x0, yb, z1], [x1, yb, z1], [xc, yr - 0.3, z1], gableColor, 0.95);
    }
  }

  /** Água do telhado: quadrilátero inclinado, virado para o lado de cima. */
  slope(a, b, c, d, color, shade) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
    const l = Math.hypot(nx, ny, nz) || 1;
    this.quad(a, b, c, d, [nx / l, ny / l, nz / l], color, shade);
  }

  /** Cilindro de eixo vertical (tampa de cima + parede). */
  cylinder(cx, cz, r, y0, y1, color, seg = 14, shade = 1, topShade = 1.12) {
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
      const x0 = cx + Math.cos(a0) * r, z0 = cz + Math.sin(a0) * r, x1 = cx + Math.cos(a1) * r, z1 = cz + Math.sin(a1) * r;
      const am = (a0 + a1) / 2;
      this.quad([x0, y0, z0], [x1, y0, z1], [x1, y1, z1], [x0, y1, z0], [Math.cos(am), 0, Math.sin(am)], color, shade);
      this.tri([cx, y1, cz], [x1, y1, z1], [x0, y1, z0], color, topShade);
    }
  }

  /** Anel (coroa circular) entre r0 e r1: tampa, parede de fora e parede de dentro. */
  ring(cx, cz, r0, r1, y0, y1, color, seg = 16, shade = 1) {
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2, am = (a0 + a1) / 2;
      const p = (r, a, y) => [cx + Math.cos(a) * r, y, cz + Math.sin(a) * r];
      this.quad(p(r0, a0, y1), p(r1, a0, y1), p(r1, a1, y1), p(r0, a1, y1), [0, 1, 0], color, shade * 1.12);
      this.quad(p(r1, a0, y0), p(r1, a1, y0), p(r1, a1, y1), p(r1, a0, y1), [Math.cos(am), 0, Math.sin(am)], color, shade);
      this.quad(p(r0, a0, y0), p(r0, a1, y0), p(r0, a1, y1), p(r0, a0, y1), [-Math.cos(am), 0, -Math.sin(am)], color, shade * 0.85);
    }
  }

  /** Disco plano. */
  disk(cx, cz, r, y, color, seg = 14, shade = 1) {
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
      this.tri([cx, y, cz], [cx + Math.cos(a1) * r, y, cz + Math.sin(a1) * r], [cx + Math.cos(a0) * r, y, cz + Math.sin(a0) * r], color, shade);
    }
  }

  get empty() {
    return this.n === 0;
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.n > 65000 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}
