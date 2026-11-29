import { settings } from '../settings.js';
import { BARRICADE } from '../config.js';

/**
 * Parede de sacos de areia. Retângulo girado: `angle` é a direção do comprimento (w);
 * a espessura (h) fica perpendicular. Sólida só para zumbis.
 */
export class Barricade {
  constructor(x, y, angle) {
    this.x = x;
    this.y = y;
    this.angle = angle;
    this.c = Math.cos(angle);
    this.s = Math.sin(angle);
    this.hw = BARRICADE.w / 2;
    this.hh = BARRICADE.h / 2;
    this.hp = this.maxHp = BARRICADE.hp;
    this.age = 0;
    this.hit = 0;
    this.dead = false;
  }

  /** Ponto do mundo em coordenadas locais (x ao longo da parede, y na espessura). */
  local(px, py) {
    const dx = px - this.x, dy = py - this.y;
    return { x: dx * this.c + dy * this.s, y: -dx * this.s + dy * this.c };
  }

  /** Coordenadas locais para o mundo. */
  world(lx, ly) {
    return { x: this.x + lx * this.c - ly * this.s, y: this.y + lx * this.s + ly * this.c };
  }

  /** Menor distância de um ponto ao retângulo (0 se estiver dentro). */
  distTo(px, py) {
    const l = this.local(px, py);
    const dx = Math.max(Math.abs(l.x) - this.hw, 0), dy = Math.max(Math.abs(l.y) - this.hh, 0);
    return Math.hypot(dx, dy);
  }

  update(dt) {
    this.age += dt;
    if (this.hit > 0) this.hit -= dt;
  }

}

/**
 * Teste de sobreposição entre dois retângulos girados (SAT).
 * `tol` é a penetração tolerada: encostar de leve não conta como sobrepor.
 */
export function obbOverlap(a, b, tol = 0) {
  const axes = [[a.c, a.s], [-a.s, a.c], [b.c, b.s], [-b.s, b.c]];
  const dx = b.x - a.x, dy = b.y - a.y;
  for (const [ax, ay] of axes) {
    const ra = a.hw * Math.abs(ax * a.c + ay * a.s) + a.hh * Math.abs(-ax * a.s + ay * a.c);
    const rb = b.hw * Math.abs(ax * b.c + ay * b.s) + b.hh * Math.abs(-ax * b.s + ay * b.c);
    if (Math.abs(dx * ax + dy * ay) >= ra + rb - tol) return false;
  }
  return true;
}
