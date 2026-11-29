import { settings } from '../settings.js';
import { PLAYER_BASE, JETPACK, UPG } from '../config.js';
import { shieldCooldown } from '../upgrades.js';
import { damp } from '../utils.js';

export class Player {
  constructor(x, y) {
    this.x = x;
    this.y = y;
    this.vx = 0;
    this.vy = 0;
    this.stats = { ...PLAYER_BASE };
    this.radius = this.stats.radius;
    this.hp = this.stats.maxHp;
    this.iframes = 0;
    this.hurt = 0;
    this.aim = -Math.PI / 2;
    this.walk = 0;
    this.fireCd = 0.25;
    this.recoil = 0;
    this.levels = {};
    this.dead = false;
    this.auraT = 0;
    this.moving = false;
    // investida do jetpack: null ou { t, dur, k (0 a 1), dx, dy, speed, trail } (ver Game.useJetpack)
    this.dash = null;
    // carta Escudo Regenerativo (config.js › UPG.shield): `shieldReady` = carregado; `shieldT` = segundos até voltar
    this.shieldReady = false;
    this.shieldT = 0;
    this.shieldBroke = false; // o último golpe foi absorvido pelo escudo (lido e limpo por Game.onPlayerHit)
  }

  /** Chamado ao pegar a carta do escudo (antes de `levels.shield` subir): o primeiro nível já nasce carregado. */
  onShieldCard() {
    const lvl = (this.levels.shield || 0) + 1;
    if (lvl === 1) {
      this.shieldReady = true;
      this.shieldT = 0;
    } else if (!this.shieldReady) {
      this.shieldT = Math.min(this.shieldT, shieldCooldown(lvl)); // a recarga nova nunca é maior que o tempo que faltava
    }
  }

  /** Zera o estado das cartas (voltar ao título). Uma partida nova cria outro Player. */
  resetCardState() {
    this.shieldReady = false;
    this.shieldT = 0;
    this.shieldBroke = false;
  }

  /** Investida do jetpack: anda em passos curtos (não atravessa prédio) e acaba no tempo ou ao bater. */
  updateDash(dt, game) {
    const d = this.dash;
    const sp = this.stats.moveSpeed;
    this.moving = true;
    // a velocidade "de caminhada" segue a direção da investida: pernas, câmera e a inércia no fim ficam sem tranco
    this.vx = d.dx * sp;
    this.vy = d.dy * sp;
    const run = Math.min(dt, d.dur - d.t);
    const total = d.speed * run;
    const n = Math.max(1, Math.ceil(total / JETPACK.step));
    const step = total / n;
    let hit = false;
    for (let i = 0; i < n && !hit; i++) {
      const bx = this.x, by = this.y;
      this.x += d.dx * step;
      this.y += d.dy * step;
      game.map.resolveCircle(this);
      // só "bateu" se o avanço real na direção da investida ficou abaixo de blockedRatio do previsto;
      // encostar de raspão deixa deslizar pela parede e seguir
      const adv = (this.x - bx) * d.dx + (this.y - by) * d.dy;
      d.moved += Math.max(0, adv);
      hit = adv < step * JETPACK.blockedRatio;
    }
    d.t += run;
    d.k = Math.min(1, d.t / d.dur);
    if (d.trail) {
      d.trail.x1 = this.x;
      d.trail.y1 = this.y;
    }
    if (hit || d.t >= d.dur - 1e-6) {
      if (d.trail) d.trail.growing = false; // o rastro termina onde ele parou
      if (hit) { this.vx = 0; this.vy = 0; }
      const moved = d.moved;
      this.dash = null;
      // bateu de frente: se andou pouco, devolve a recarga (e então não há explosão do jetpack)
      const refunded = hit ? game.jetBlocked(moved) === true : false;
      if (!refunded) game.jetBlast(this.x, this.y); // carta Explosão do Jetpack (não faz nada sem ela)
    }
  }

  update(dt, game) {
    if (this.dash) {
      this.updateDash(dt, game);
    } else {
      const mv = game.input.moveVector();
      let sp = this.stats.moveSpeed;
      if (game.map.isWater(this.x, this.y) || game.map.inRubble(this.x, this.y)) sp *= 0.55;
      this.moving = mv.x !== 0 || mv.y !== 0;
      const lam = this.moving ? this.stats.accel : this.stats.decel;
      this.vx = damp(this.vx, mv.x * sp, lam, dt);
      this.vy = damp(this.vy, mv.y * sp, lam, dt);
      this.x += this.vx * dt;
      this.y += this.vy * dt;
      game.map.resolveCircle(this);
    }

    this.walk += Math.hypot(this.vx, this.vy) * dt * 0.045;
    if (this.iframes > 0) this.iframes -= dt;
    if (this.hurt > 0) this.hurt -= dt;
    if (!this.shieldReady && this.levels.shield) { // o escudo volta depois da recarga (tempo de jogo)
      this.shieldT -= dt;
      if (this.shieldT <= 0) {
        this.shieldT = 0;
        this.shieldReady = true;
        game.onShieldBack();
      }
    }
    this.recoil = damp(this.recoil, 0, 18, dt);
    if (this.stats.regen > 0 && this.hp < this.stats.maxHp) {
      this.hp = Math.min(this.stats.maxHp, this.hp + this.stats.regen * dt);
    }
  }

  takeDamage(n) {
    if (this.iframes > 0 || this.dead) return false;
    if (this.shieldReady) { // o escudo absorve o golpe inteiro (o empurrão ainda acontece em Game.onPlayerHit)
      this.shieldReady = false;
      this.shieldT = shieldCooldown(this.levels.shield || 1);
      this.shieldBroke = true;
      this.iframes = UPG.shield.breakIframes;
      return true;
    }
    this.hp -= n;
    this.iframes = 0.55;
    this.hurt = 0.3;
    if (this.hp <= 0) {
      this.hp = 0;
      this.dead = true;
    }
    return true;
  }

}
