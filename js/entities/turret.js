import { settings } from '../settings.js';
import { TURRET } from '../config.js';
import { angleLerp } from '../utils.js';

export class Turret {
  constructor(x, y) {
    this.x = x;
    this.y = y;
    this.radius = TURRET.radius;
    this.hp = this.maxHp = TURRET.hp;
    this.life = this.maxLife = TURRET.duration;
    this.age = 0;
    this.aim = -Math.PI / 2;
    this.target = null;
    this.firing = false;
    this.hit = 0;          // flash ao tomar dano
    this.dead = false;     // destruída pelos zumbis
    this.expired = false;  // tempo acabou
    this.recoil = 0;
    this.tick = 0;
  }

  get alive() {
    return !this.dead && !this.expired;
  }

  /** Zumbi vivo mais próximo dentro do alcance (mantém o alvo atual se ainda for razoável). */
  pickTarget(game) {
    const r2 = TURRET.range * TURRET.range;
    let best = null, bd = Infinity;
    for (const e of game.enemies) {
      if (e.dead) continue;
      const d = (e.x - this.x) ** 2 + (e.y - this.y) ** 2;
      if (d < bd) { bd = d; best = e; }
    }
    const cur = this.target;
    if (cur && !cur.dead) {
      const cd = (cur.x - this.x) ** 2 + (cur.y - this.y) ** 2;
      if (cd < r2 && cd < bd * 1.5) { best = cur; bd = cd; }
    }
    this.target = best && bd < r2 ? best : null;
  }

  update(dt, game) {
    this.age += dt;
    this.life -= dt;
    if (this.hit > 0) this.hit -= dt;
    this.recoil = Math.max(0, this.recoil - dt * 12);
    if (this.life <= 0) {
      this.life = 0;
      this.expired = true;
      this.firing = false;
      return;
    }
    this.pickTarget(game);
    this.firing = !!this.target;
    if (this.target) {
      const a = Math.atan2(this.target.y - this.y, this.target.x - this.x);
      this.aim = angleLerp(this.aim, a, 1 - Math.exp(-TURRET.turnRate * dt));

      const c = Math.cos(this.aim), s = Math.sin(this.aim);
      game.effects.flameJet(this.x + c * (this.radius + 12), this.y + s * (this.radius + 12), this.aim, 300 * dt, TURRET.cone / 2, TURRET.range);
      this.tick -= dt;
      if (this.tick <= 0) {
        this.tick += TURRET.tickInterval;
        game.turretFlameTick(this);
      }
    } else {
      this.tick = 0;
    }
  }

}

