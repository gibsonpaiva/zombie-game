import { settings } from '../settings.js';
import { BOT, FONT } from '../config.js';
import { TAU, damp, angleLerp, angleDiff, rand, clamp } from '../utils.js';

const ACC = '#6dff8f'; // cor de destaque do aliado (o jogador usa ciano)
const AMBER = '#ffb347';

/**
 * Bot aliado. Estados:
 *  - jailed: preso numa gaiola; o jogador liberta encostando
 *  - active: acompanha o jogador (faixa followNear..followFar) e atira no zumbi mais perto
 *  - down:   caiu (vida zerou); levanta sozinho depois de BOT.reviveTime, mais rápido com o jogador perto
 */
export class Bot {
  constructor(x, y) {
    this.jx = x;
    this.jy = y;
    this.x = x;
    this.y = y;
    this.vx = 0;
    this.vy = 0;
    this.radius = BOT.radius;
    this.maxHp = this.hp = BOT.hp;
    this.state = 'jailed';
    this.aim = Math.PI / 2;
    this.walk = 0;
    this.moving = false;
    this.fireCd = 0.3;
    this.recoil = 0;
    this.iframes = 0;
    this.hurt = 0;
    this.downT = 0;
    this.following = false;
    this.strafe = Math.random() < 0.5 ? 1 : -1;
    this.strafeT = rand(1, 2.5);
    this.retarget = 0;
    this.target = null;
    this.stuckT = 0;
    this.lostT = 0;
    this.t = rand(0, 10);
    this.hpShow = 0; // tempo restante mostrando a barra de vida
  }

  get active() {
    return this.state === 'active';
  }

  update(dt, game) {
    this.t += dt;
    if (this.iframes > 0) this.iframes -= dt;
    if (this.hurt > 0) this.hurt -= dt;
    if (this.hpShow > 0) this.hpShow -= dt;
    this.recoil = damp(this.recoil, 0, 18, dt);
    const p = game.player;
    const pd = Math.hypot(p.x - this.x, p.y - this.y);
    if (this.state === 'jailed') {
      if (pd < BOT.freeRadius) game.freeBot();
      return;
    }
    if (this.state === 'down') {
      this.vx = damp(this.vx, 0, 10, dt);
      this.vy = damp(this.vy, 0, 10, dt);
      this.moving = false;
      this.downT += dt * (pd < BOT.reviveNear ? BOT.reviveBoost : 1);
      if (this.downT >= BOT.reviveTime) game.reviveBot();
      return;
    }
    this.updateMove(dt, game, pd);
    this.updateShoot(dt, game);
  }

  updateMove(dt, game, pd) {
    const p = game.player;
    if (pd > BOT.followFar) this.following = true;
    else if (pd < BOT.followNear) this.following = false;
    const ux = (p.x - this.x) / (pd || 1), uy = (p.y - this.y) / (pd || 1);
    let dx = 0, dy = 0, sp = BOT.speed;
    let lost = false;
    if (pd < BOT.tooClose) {
      dx = -ux; dy = -uy; sp *= 0.75;
    } else if (this.following) {
      dx = ux; dy = uy;
      // longe, ou com um prédio no meio: segue o campo de caminho (80%) misturado com a direção reta (20%)
      if (pd >= 190 || !game.lineClear(this.x, this.y, p.x, p.y)) {
        const f = game.flow.sample(this.x, this.y);
        if (f) {
          dx = f.x * 0.8 + ux * 0.2;
          dy = f.y * 0.8 + uy * 0.2;
        } else if (pd > 260) lost = true;
      }
    } else if (this.target && !this.target.dead) {
      // dentro da faixa e com alvo: anda de lado devagar, para não ficar parado
      this.strafeT -= dt;
      if (this.strafeT <= 0) { this.strafe = -this.strafe; this.strafeT = rand(1.5, 3); }
      const tx = this.target.x - this.x, ty = this.target.y - this.y, tl = Math.hypot(tx, ty) || 1;
      dx = (-ty / tl) * this.strafe;
      dy = (tx / tl) * this.strafe;
      sp *= 0.18;
    }
    if (game.map.isWater(this.x, this.y) || game.map.inRubble(this.x, this.y)) sp *= 0.55;
    const m = Math.hypot(dx, dy);
    const wx = m > 0.01 ? (dx / m) * sp : 0, wy = m > 0.01 ? (dy / m) * sp : 0;
    this.moving = m > 0.01;
    this.vx = damp(this.vx, wx, 10, dt);
    this.vy = damp(this.vy, wy, 10, dt);
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    game.map.resolveCircle(this);
    const spd = Math.hypot(this.vx, this.vy);
    this.walk += spd * dt * 0.045;
    if (!this.target && spd > 30) this.aim = angleLerp(this.aim, Math.atan2(this.vy, this.vx), 1 - Math.exp(-8 * dt));
    else if (!this.target && !this.moving) this.aim = angleLerp(this.aim, Math.atan2(uy, ux), 1 - Math.exp(-3 * dt));
    // preso longe demais, ou sem caminho até o jogador: reaparece perto dele
    this.stuckT = pd > BOT.teleportFar ? this.stuckT + dt : 0;
    this.lostT = lost ? this.lostT + dt : 0;
    if (this.stuckT > BOT.teleportAfter || this.lostT > 1.5) {
      this.stuckT = this.lostT = 0;
      game.teleportBotNear();
    }
  }

  updateShoot(dt, game) {
    this.fireCd -= dt;
    this.retarget -= dt;
    if (this.retarget <= 0 || (this.target && this.target.dead)) {
      this.retarget = 0.15;
      this.target = game.botPickTarget(this);
    }
    const t = this.target;
    if (!t || t.dead) {
      this.fireCd = Math.max(this.fireCd, 0);
      return;
    }
    const want = Math.atan2(t.y - this.y, t.x - this.x);
    this.aim = angleLerp(this.aim, want, 1 - Math.exp(-12 * dt));
    if (this.fireCd <= 0 && Math.abs(angleDiff(this.aim, want)) < 0.12) {
      this.fireCd = Math.max(this.fireCd + 1 / BOT.fireRate, 0);
      game.botShoot(this);
    }
  }

  /* ---------------- desenho ---------------- */

  /** Por cima de tudo (sem escuridão): barra de vida, anel de recuperação e dica de resgate. */
  drawOverlay(ctx, game) {
    const p = game.player;
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (this.state === 'jailed') {
      const pd = Math.hypot(p.x - this.x, p.y - this.y);
      if (pd < 460) {
        const label = 'ALIADO PRESO · ENCOSTE';
        ctx.font = `700 12px ${FONT}`;
        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(8,6,14,0.85)';
        ctx.strokeText(label, 0, -44);
        ctx.fillStyle = AMBER;
        ctx.fillText(label, 0, -44);
      }
    } else if (this.state === 'down') {
      const pct = clamp(this.downT / BOT.reviveTime, 0, 1);
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(8,6,14,0.7)';
      ctx.beginPath(); ctx.arc(0, 0, 22, 0, TAU); ctx.stroke();
      ctx.strokeStyle = ACC;
      ctx.beginPath(); ctx.arc(0, 0, 22, -Math.PI / 2, -Math.PI / 2 + TAU * pct); ctx.stroke();
      ctx.font = `700 11px ${FONT}`;
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(8,6,14,0.85)';
      ctx.strokeText('ALIADO CAÍDO', 0, -36);
      ctx.fillStyle = '#ffb3b3';
      ctx.fillText('ALIADO CAÍDO', 0, -36);
    } else if (this.hp < this.maxHp || this.hpShow > 0) {
      const w = 32, y = -26, pct = clamp(this.hp / this.maxHp, 0, 1);
      ctx.fillStyle = 'rgba(8,6,14,0.75)';
      ctx.fillRect(-w / 2 - 1, y - 1, w + 2, 6);
      ctx.fillStyle = pct > 0.35 ? ACC : '#ff6b6b';
      ctx.fillRect(-w / 2, y, w * pct, 4);
    }
    ctx.restore();
  }
}
