import { SPAWN } from './config.js';
import { rand, TAU } from './utils.js';
import { Enemy } from './entities/enemy.js';

export class Spawner {
  constructor(game) {
    this.game = game;
    this.reset();
  }

  reset() {
    this.acc = 0;
    this.tier = 0;
    this.phase = 'combat'; // 'combat' (zumbis nascem) | 'rest' (pausa de preparação)
    this.phaseT = 0;       // tempo dentro da fase atual
    this.combatTime = 0;   // tempo total de combate, sem contar as pausas
    this.stillT = 0;       // há quanto tempo o jogador está (quase) parado
    this.pressure = 0;     // 0..1: quanto o ficar parado está apertando o nascimento
    this.quad = 0;         // próximo quadrante da tela (nascimento repartido pelos 4 lados)
  }

  /** Segundos que faltam para a pausa acabar (0 fora da pausa). */
  get restLeft() {
    return this.phase === 'rest' ? Math.max(0, SPAWN.restSeconds - this.phaseT) : 0;
  }

  get hpMul() {
    return 1 + this.tier * 0.14 + this.combatTime * 0.001;
  }

  get spdMul() {
    return 1 + Math.min(0.25, this.tier * 0.03);
  }

  /** Ficar parado esquenta o nascimento; andar esfria rápido. */
  updatePressure(dt) {
    const p = this.game.player;
    const speed = p ? Math.hypot(p.vx, p.vy) : 99;
    this.stillT = speed < SPAWN.stillSpeed ? this.stillT + dt : Math.max(0, this.stillT - dt * 3);
    this.pressure = Math.min(1, Math.max(0, (this.stillT - SPAWN.stillDelay) / SPAWN.stillRamp));
  }

  update(dt) {
    this.phaseT += dt;
    this.updatePressure(dt);

    if (this.phase === 'rest') {
      this.acc = 0; // nada nasce durante a pausa; os zumbis vivos continuam normalmente
      if (this.phaseT >= SPAWN.restSeconds) {
        const over = this.phaseT - SPAWN.restSeconds;
        this.phase = 'combat';
        this.phaseT = over;
        this.combatTime += over;
        this.tier++;
        this.game.onTier(this.tier);
        this.burst(this.tier);
      }
      return;
    }

    this.combatTime += dt;
    if (this.phaseT >= SPAWN.tierSeconds) {
      const over = this.phaseT - SPAWN.tierSeconds;
      this.combatTime -= over;
      this.phase = 'rest';
      this.phaseT = over;
      this.acc = 0;
      this.game.onRestStart(this.tier);
      return;
    }

    const t = this.combatTime;
    const rate = SPAWN.baseRate + this.tier * SPAWN.ratePerTier + t * SPAWN.ratePerSec;
    const cap = Math.min(SPAWN.baseCap + this.tier * SPAWN.capPerTier, SPAWN.maxCap);
    this.acc += rate * (1 + (SPAWN.stillMul - 1) * this.pressure) * dt;
    while (this.acc >= 1) {
      this.acc -= 1;
      if (this.game.enemies.length < cap) {
        // com pressão, cada zumbi nasce num quadrante diferente (os 4 lados da tela)
        const angle = this.pressure > 0 ? ((this.quad++ & 3) + Math.random()) * (TAU / 4) : null;
        this.spawn(this.pickType(), angle);
      }
    }
  }

  pickType() {
    const t = this.tier;
    const w = {
      walker: 1,
      runner: t >= 1 ? 0.22 + Math.min(0.2, t * 0.03) : 0,
      tank: t >= 2 ? 0.05 + Math.min(0.12, (t - 2) * 0.02) : 0,
      rhino: t >= SPAWN.rhinoTier && this.game.enemies.filter((e) => e.type === 'rhino' && !e.dead).length < SPAWN.rhinoMax
        ? 0.025 + Math.min(0.035, (t - SPAWN.rhinoTier) * 0.01) : 0,
    };
    let r = Math.random() * (w.walker + w.runner + w.tank + w.rhino);
    for (const k of ['rhino', 'tank', 'runner', 'walker']) {
      r -= w[k];
      if (r <= 0) return k;
    }
    return 'walker';
  }

  /** Random point on a ring just outside the visible area, inside the map and not in a building. */
  spawnPoint(angle = null, extra = 0) {
    const { camera: cam, map } = this.game;
    const pad = rand(50, 170) * (1 - SPAWN.stillNear * this.pressure) + extra; // parado: nasce mais perto da borda
    for (let i = 0; i < 14; i++) {
      const a = angle !== null && i < 3 ? angle + rand(-0.15, 0.15) : rand(0, TAU);
      const R = cam.edgeDist(a) + pad;
      const x = cam.x + Math.cos(a) * R, y = cam.y + Math.sin(a) * R;
      if (x < 40 || y < 40 || x > map.W - 40 || y > map.H - 40) continue;
      if (!map.isBlocked(x, y, 30)) return { x, y };
    }
    return null;
  }

  spawn(type, angle = null) {
    const pt = this.spawnPoint(angle);
    if (!pt) return null;
    const e = new Enemy(type, pt.x, pt.y, this.hpMul, this.spdMul);
    this.game.enemies.push(e);
    return e;
  }

  burst(tier) {
    const n = 12 + tier * 4;
    const base = rand(0, TAU);
    for (let i = 0; i < n; i++) {
      const type = tier >= 1 && i % 4 === 0 ? 'runner' : tier >= 2 && i % 9 === 0 ? 'tank' : 'walker';
      this.spawn(type, base + (i / n) * TAU);
    }
  }

  /** Move an enemy that drifted too far back into the spawn ring. */
  relocate(e) {
    const pt = this.spawnPoint();
    if (!pt) return;
    e.x = pt.x;
    e.y = pt.y;
    e.vx = e.vy = e.kbx = e.kby = 0;
  }
}
