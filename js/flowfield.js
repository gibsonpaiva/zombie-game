import { clamp } from './utils.js';

const N8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

/** BFS flow field toward the player so zombies route around buildings. */
export class FlowField {
  constructor(map, cell = 32) {
    this.cell = cell;
    this.map = map;
    this.cols = Math.ceil(map.W / cell);
    this.rows = Math.ceil(map.H / cell);
    const n = this.cols * this.rows;
    this.blocked = new Uint8Array(n);
    this.dist = new Int32Array(n).fill(-1);
    this.queue = new Int32Array(n);
    this.dir = new Float32Array(n * 2);
    this.target = -1;
    this.out = { x: 0, y: 0 };
    for (let cy = 0; cy < this.rows; cy++) {
      for (let cx = 0; cx < this.cols; cx++) {
        this.blocked[cy * this.cols + cx] = map.isBlocked((cx + 0.5) * cell, (cy + 0.5) * cell, cell * 0.42) ? 1 : 0;
      }
    }
  }

  /** Recalcula as células bloqueadas dentro de um retângulo (um prédio caiu). */
  refresh(x0, y0, x1, y1) {
    const c = this.cell;
    const cx0 = clamp(Math.floor(x0 / c) - 1, 0, this.cols - 1), cx1 = clamp(Math.floor(x1 / c) + 1, 0, this.cols - 1);
    const cy0 = clamp(Math.floor(y0 / c) - 1, 0, this.rows - 1), cy1 = clamp(Math.floor(y1 / c) + 1, 0, this.rows - 1);
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) this.blocked[cy * this.cols + cx] = this.map.isBlocked((cx + 0.5) * c, (cy + 0.5) * c, c * 0.42) ? 1 : 0;
    }
  }
  cellIndex(x, y) {
    const cx = clamp(Math.floor(x / this.cell), 0, this.cols - 1);
    const cy = clamp(Math.floor(y / this.cell), 0, this.rows - 1);
    return cy * this.cols + cx;
  }

  update(x, y, force = false) {
    const t = this.cellIndex(x, y);
    if (t === this.target && !force) return;
    this.target = t;
    const { cols, rows, blocked, dist, queue, dir } = this;
    dist.fill(-1);
    let head = 0, tail = 0;
    queue[tail++] = t;
    dist[t] = 0;
    while (head < tail) {
      const i = queue[head++];
      const ix = i % cols, iy = (i / cols) | 0;
      const nd = dist[i] + 1;
      for (const [dx, dy] of N8) {
        const nx = ix + dx, ny = iy + dy;
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
        const ni = ny * cols + nx;
        if (blocked[ni] || dist[ni] >= 0) continue;
        if (dx && dy && (blocked[iy * cols + nx] || blocked[ny * cols + ix])) continue;
        dist[ni] = nd;
        queue[tail++] = ni;
      }
    }
    for (let i = 0; i < cols * rows; i++) {
      dir[i * 2] = 0;
      dir[i * 2 + 1] = 0;
      if (dist[i] === 0) continue;
      const ix = i % cols, iy = (i / cols) | 0;
      let best = dist[i] < 0 ? Infinity : dist[i], bx = 0, by = 0;
      for (const [dx, dy] of N8) {
        const nx = ix + dx, ny = iy + dy;
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
        const ni = ny * cols + nx;
        if (dist[ni] < 0) continue;
        if (!blocked[i] && dx && dy && (blocked[iy * cols + nx] || blocked[ny * cols + ix])) continue;
        if (dist[ni] < best) { best = dist[ni]; bx = dx; by = dy; }
      }
      if (bx || by) {
        const l = Math.hypot(bx, by);
        dir[i * 2] = bx / l;
        dir[i * 2 + 1] = by / l;
      }
    }
  }

  /** Direction toward the player, or null when the caller should steer directly. */
  sample(x, y) {
    const i = this.cellIndex(x, y);
    const dx = this.dir[i * 2], dy = this.dir[i * 2 + 1];
    if (dx === 0 && dy === 0) return null;
    this.out.x = dx;
    this.out.y = dy;
    return this.out;
  }
}
