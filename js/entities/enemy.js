import { settings } from '../settings.js';
import { ENEMY_TYPES, TURRET, BARRICADE, BOT } from '../config.js';
import { rand, pick, TAU, damp, angleLerp, shade } from '../utils.js';

let NEXT_ID = 1;
const near = [];

/**
 * Há passagem livre em (x, y) seguindo na direção -n por `len` unidades?
 * (nenhuma barricada a menos de `clear` do caminho do centro do zumbi)
 */
function passFree(bs, x, y, nx, ny, clear, len) {
  for (let k = 0; k <= len; k += 6) {
    const px = x - nx * k, py = y - ny * k;
    for (let i = 0; i < bs.length; i++) {
      const b = bs[i];
      if (b.dead) continue;
      const dx = px - b.x, dy = py - b.y, reach = b.hw + b.hh + clear;
      if (dx * dx + dy * dy > reach * reach) continue;
      if (b.distTo(px, py) < clear) return false;
    }
  }
  return true;
}

export class Enemy {
  constructor(type, x, y, hpMul = 1, spdMul = 1) {
    const T = ENEMY_TYPES[type];
    this.id = NEXT_ID++;
    this.type = type;
    this.T = T;
    this.x = x;
    this.y = y;
    this.vx = 0;
    this.vy = 0;
    this.kbx = 0;
    this.kby = 0;
    this.radius = T.radius * rand(0.92, 1.08);
    this.maxHp = Math.round(T.hp * hpMul);
    this.hp = this.maxHp;
    this.speed = T.speed * spdMul * rand(0.88, 1.12);
    this.facing = rand(0, TAU);
    this.flash = 0;
    this.anim = rand(0, TAU);
    this.skin = pick(T.skins);
    this.skinDark = shade(this.skin, -0.28);
    this.cloth = pick(T.clothes);
    this.side = Math.random() < 0.5 ? -1 : 1;
    this.state = 'track';
    this.stateT = type === 'rhino' ? rand(2.5, 4) : rand(0.6, 1.4);
    this.chargeDist = 0;  // rinoceronte: quanto já correu na investida
    this.dashX = 0;
    this.dashY = 0;
    this.sx = 0;
    this.sy = 0;
    this.dead = false;
    this.burnT = 0;       // tempo restante de queimadura
    this.burnTick = 0;
    this.fireAcc = 0;     // dano de fogo acumulado para o número flutuante
    this.fireNumAt = -9;
    this.atkT = rand(0, TURRET.enemyAttackInterval); // recarga do ataque à torreta
    this.botAtkT = rand(0, BOT.enemyAttackInterval); // recarga do ataque ao aliado
    this.bTouch = null;   // barricada que está tocando: { b, nx, ny } (normal para fora)
    this.bAtkT = rand(0, BARRICADE.attackInterval); // recarga do ataque à barricada
    this.gap = null;      // desvio em andamento até uma abertura (ver tryGap)
    this.gapRetry = 0;
  }

  steer(game, dx, dy, d) {
    const ux = dx / d, uy = dy / d;
    // perto do jogador, ou perto de uma barricada: linha reta (o flow field anda por eixos e faria o
    // zumbi deslizar paralelo à parede até o buraco antes de encostar)
    if (d < 190 || game.nearBarricade(this.x, this.y, 90)) { this.sx = ux; this.sy = uy; return; }
    const f = game.flow.sample(this.x, this.y);
    if (!f) { this.sx = ux; this.sy = uy; return; }
    const bx = f.x * 0.8 + ux * 0.2, by = f.y * 0.8 + uy * 0.2;
    const l = Math.hypot(bx, by) || 1;
    this.sx = bx / l;
    this.sy = by / l;
  }

  update(dt, game) {
    const p = game.player;
    if (this.burnT > 0) {
      game.updateBurn(this, dt);
      if (this.dead) return;
    }
    // alvo: o jogador, ou a torreta / o aliado quando estão perto e mais próximos que o jogador
    const turs = game.turrets; // uma (ou duas, com a carta Torreta Gêmea): vale a mais próxima dentro de TURRET.aggro
    const bot = game.bot && game.bot.state === 'active' ? game.bot : null;
    let tx = p.x, ty = p.y;
    let best = Math.hypot(p.x - this.x, p.y - this.y);
    for (let i = 0; i < turs.length; i++) {
      const tur = turs[i];
      if (!tur.alive) continue;
      const td = Math.hypot(tur.x - this.x, tur.y - this.y);
      if (td < TURRET.aggro && td < best) {
        tx = tur.x;
        ty = tur.y;
        best = td;
      }
    }
    if (bot) {
      const bd = Math.hypot(bot.x - this.x, bot.y - this.y);
      if (bd < BOT.aggro && bd < best) {
        tx = bot.x;
        ty = bot.y;
      }
    }
    const dx = tx - this.x, dy = ty - this.y;
    const d = Math.hypot(dx, dy) || 1;
    let spd = this.speed;
    let accel = this.type === 'tank' || this.type === 'rhino' ? 3 : 7;

    if (this.type === 'runner') {
      this.stateT -= dt;
      switch (this.state) {
        case 'track':
          this.steer(game, dx, dy, d);
          if (this.stateT <= 0) {
            if (d < 480 && d > 90) {
              this.state = 'windup';
              this.stateT = 0.42;
              game.onRunnerWindup(this);
            } else this.stateT = rand(0.3, 0.7);
          }
          break;
        case 'windup':
          if (this.stateT > 0.12) { this.dashX = dx / d; this.dashY = dy / d; }
          this.facing = Math.atan2(this.dashY, this.dashX);
          this.sx = this.dashX; this.sy = this.dashY;
          spd = 0;
          accel = 14;
          if (this.stateT <= 0) { this.state = 'dash'; this.stateT = 0.62; }
          break;
        case 'dash':
          this.sx = this.dashX; this.sy = this.dashY;
          spd = this.T.dashSpeed;
          accel = 30;
          if (Math.random() < 0.5) game.effects.blood(this.x, this.y, Math.atan2(-this.dashY, -this.dashX), 1, ['#3a1a1a'], 1, { noRay: true });
          if (this.stateT <= 0) { this.state = 'recover'; this.stateT = 0.55; }
          break;
        default: // recover
          this.steer(game, dx, dy, d);
          spd *= 0.35;
          if (this.stateT <= 0) { this.state = 'track'; this.stateT = rand(1.0, 1.8); }
      }
    } else if (this.type === 'rhino') {
      const T = this.T;
      this.stateT -= dt;
      switch (this.state) {
        case 'track':
          this.steer(game, dx, dy, d);
          if (this.stateT <= 0) {
            if (d > T.minRange && d < T.maxRange && !this.gap && !this.bTouch) {
              this.state = 'windup';
              this.stateT = T.windup;
              this.dashX = dx / d; this.dashY = dy / d;
              game.onRhinoWindup(this);
            } else this.stateT = rand(0.4, 0.8);
          }
          break;
        case 'windup':
          // mira no alvo; nos últimos `lockAt` s a direção trava (dá tempo de sair da frente)
          if (this.stateT > T.lockAt) { this.dashX = dx / d; this.dashY = dy / d; }
          this.facing = angleLerp(this.facing, Math.atan2(this.dashY, this.dashX), 1 - Math.exp(-10 * dt));
          this.sx = this.dashX; this.sy = this.dashY;
          spd = 0;
          accel = 10;
          if (Math.random() < dt * 14) { // raspa o pé: poeira atrás
            game.effects.add({ k: 'dust', x: this.x - this.dashX * this.radius, y: this.y - this.dashY * this.radius, vx: -this.dashX * 50 + rand(-30, 30), vy: -this.dashY * 50 + rand(-30, 30), life: rand(0.5, 0.8), size: rand(7, 12), grow: 26, gd: 2, drag: 3, variant: (Math.random() * 4) | 0, rot: rand(0, TAU), spin: rand(-0.6, 0.6), color: '' });
          }
          if (this.stateT <= 0) {
            this.state = 'charge';
            this.stateT = T.chargeLen / T.chargeSpeed + 0.8; // tempo de sobra: ele acelera aos poucos
            this.chargeDist = 0;
            game.onRhinoCharge(this);
          }
          break;
        case 'charge':
          this.sx = this.dashX; this.sy = this.dashY;
          spd = T.chargeSpeed;
          accel = 7;
          this.facing = Math.atan2(this.dashY, this.dashX);
          this.chargeStep(game, dt);
          if (this.chargeDist >= T.chargeLen || this.stateT <= 0) { this.state = 'tired'; this.stateT = T.tired; }
          break;
        default: // tired: parado e sem proteção
          this.sx = this.sy = 0;
          spd = 0;
          accel = 5;
          if (this.stateT <= 0) { this.state = 'track'; this.stateT = rand(T.cooldown[0], T.cooldown[1]); }
      }
    } else {
      this.steer(game, dx, dy, d);
    }

    // vai até uma abertura da barricada (só zumbis perto de um buraco fazem isso)
    const gp = this.gap;
    const prevT = this.bTouch;
    if (!gp && prevT && this.sx * prevT.fx + this.sy * prevT.fy < -0.25 && this.state !== 'windup' && this.state !== 'dash' && this.state !== 'charge') {
      // preso numa parede sem abertura por perto: empurra reto contra ela (não escorrega até o buraco)
      this.sx = -prevT.fx;
      this.sy = -prevT.fy;
    }
    if (gp && this.state !== 'windup' && this.state !== 'dash' && this.state !== 'charge') {
      if (gp.phase === 'slide') {
        const gx = gp.tx * gp.dir - gp.nx * 0.15, gy = gp.ty * gp.dir - gp.ny * 0.15;
        const gl = Math.hypot(gx, gy) || 1;
        this.sx = gx / gl;
        this.sy = gy / gl;
        spd *= BARRICADE.slideMul;
      } else {
        this.sx = -gp.nx;
        this.sy = -gp.ny;
      }
    }

    if (this.state !== 'charge' && (game.map.isWater(this.x, this.y) || game.map.inRubble(this.x, this.y))) spd *= this.type === 'tank' || this.type === 'rhino' ? 0.7 : 0.5;
    this.vx = damp(this.vx, this.sx * spd, accel, dt);
    this.vy = damp(this.vy, this.sy * spd, accel, dt);

    // separation from neighbours (mass weighted)
    let px = 0, py = 0;
    game.enemyHash.query(this.x, this.y, this.radius + 32, near);
    for (let i = 0; i < near.length; i++) {
      const o = near[i];
      if (o === this || o.dead) continue;
      const ox = this.x - o.x, oy = this.y - o.y;
      const rr = this.radius + o.radius;
      const d2 = ox * ox + oy * oy;
      if (d2 < rr * rr && d2 > 1e-4) {
        const dd = Math.sqrt(d2);
        const w = o.T.mass / (o.T.mass + this.T.mass);
        px += (ox / dd) * (rr - dd) * w;
        py += (oy / dd) * (rr - dd) * w;
      }
    }
    const sep = Math.min(1, dt * 12);
    this.bTouch = null;
    this.moveBy(game, (this.vx + this.kbx) * dt + px * sep, (this.vy + this.kby) * dt + py * sep);
    this.kbx = damp(this.kbx, 0, 9, dt);
    this.kby = damp(this.kby, 0, 9, dt);

    // a torreta é sólida para zumbis; encostar nela = atacar
    let turAtk = false; // com a Torreta Gêmea: o timer corre uma vez por quadro e só uma torreta leva o golpe
    for (let i = 0; i < turs.length; i++) {
      const tur = turs[i];
      if (!tur.alive) continue;
      const ox = this.x - tur.x, oy = this.y - tur.y, od = Math.hypot(ox, oy) || 1;
      const min = this.radius + tur.radius;
      if (od < min) {
        this.x = tur.x + (ox / od) * min;
        this.y = tur.y + (oy / od) * min;
      }
      if (od < min + 5 && !turAtk) {
        turAtk = true;
        this.atkT -= dt;
        if (this.atkT <= 0) {
          this.atkT = TURRET.enemyAttackInterval * rand(0.85, 1.15);
          game.damageTurret(tur, this.T.damage * TURRET.enemyDamageMul, this);
        }
      }
    }

    // o aliado também é sólido para zumbis; encostar nele = atacar
    if (bot) {
      const ox = this.x - bot.x, oy = this.y - bot.y, od = Math.hypot(ox, oy) || 1;
      const min = this.radius + bot.radius;
      if (od < min) {
        this.x = bot.x + (ox / od) * min;
        this.y = bot.y + (oy / od) * min;
      }
      if (od < min + 5) {
        this.botAtkT -= dt;
        if (this.botAtkT <= 0) {
          this.botAtkT = BOT.enemyAttackInterval * rand(0.85, 1.15);
          game.damageBot(this.T.damage * BOT.enemyDamageMul, this);
        }
      }
    }
    // don't overlap the player
    const pdx = this.x - p.x, pdy = this.y - p.y, pd = Math.hypot(pdx, pdy) || 1;
    const minD = this.radius + p.radius - 4;
    if (pd < minD) {
      this.x = p.x + (pdx / pd) * minD;
      this.y = p.y + (pdy / pd) * minD;
    }

    const mapHit = game.map.resolveCircle(this);
    // última passada: nada (jogador, prédio, outro zumbi) pode deixar o zumbi dentro de uma barricada
    if (game.barricades.length) this.pushOutOfBarricades(game.barricades);
    if ((mapHit || this.bTouch) && this.state === 'dash') {
      this.state = 'recover';
      this.stateT = 0.7;
    }
    // rinoceronte bateu num prédio (ou na borda do mapa): fica tonto
    if (mapHit && this.state === 'charge') {
      this.state = 'tired';
      this.stateT = this.T.crashTired;
      this.vx = this.vy = 0;
      game.onRhinoCrash(this);
    }

    // encostado numa barricada e tentando passar por ela: procura uma abertura por perto; senão, ataca
    const bt = this.bTouch;
    this.gapRetry -= dt;
    if (this.gap) {
      this.stepGap(game, dt);
    } else if (bt && this.sx * bt.fx + this.sy * bt.fy < -0.25) {
      let found = false;
      if (this.gapRetry <= 0) {
        found = this.tryGap(game, bt);
        if (!found) this.gapRetry = 0.5; // a próxima busca só depois de um intervalo
      }
      if (!found) {
        this.bAtkT -= dt;
        if (this.bAtkT <= 0) {
          this.bAtkT = BARRICADE.attackInterval * rand(0.85, 1.15);
          game.damageBarricade(bt.b, BARRICADE.damage[this.type] || 4, this);
        }
      }
    }

    const sp2 = this.vx * this.vx + this.vy * this.vy;
    if (sp2 > 25 && this.state !== 'windup') {
      this.facing = angleLerp(this.facing, Math.atan2(this.vy, this.vx), 1 - Math.exp(-8 * dt));
    }
    this.anim += dt * (2 + Math.sqrt(sp2) * 0.06);
    if (this.flash > 0) this.flash -= dt;

    if (pd < this.radius + p.radius + 2 && !p.dead) {
      // rinoceronte: só a investida dá o dano cheio; andando ou parado é um encostão
      const dmg = this.type === 'rhino' && this.state !== 'charge' ? this.T.touchDamage : this.T.damage;
      if (p.takeDamage(dmg)) game.onPlayerHit(this);
    }
  }

  /**
   * Investida do rinoceronte, a cada quadro: destrói barricadas, torreta, árvores e zumbis que o corpo encosta.
   * (Prédios não quebram: quem trata é o `mapHit` no fim do update.)
   */
  chargeStep(game, dt) {
    const ux = this.dashX, uy = this.dashY, r = this.radius;
    this.chargeDist += Math.hypot(this.vx, this.vy) * dt;
    const fx = this.x + ux * 14, fy = this.y + uy * 14;
    for (const b of game.barricades) {
      if (!b.dead && b.distTo(fx, fy) < r + 8) game.damageBarricade(b, 1e6, this);
    }
    for (const tur of game.turrets) {
      if (tur.alive && Math.hypot(tur.x - fx, tur.y - fy) < r + tur.radius + 6) game.damageTurret(tur, 1e6, this);
    }
    game.enemyHash.query(this.x, this.y, r + 40, near);
    const list = near.slice();
    for (const o of list) {
      if (o === this || o.dead || o.type === 'rhino') continue;
      if (Math.hypot(o.x - this.x, o.y - this.y) < r + o.radius) {
        o.hp = 0;
        game.effects.blood(o.x, o.y, Math.atan2(uy, ux), 6, ['#6a1416', '#861c1e'], 1.1);
        game.killEnemy(o, Math.atan2(uy, ux));
      }
    }
    game.destruction.chargeTrees(this.x + ux * 12, this.y + uy * 12, r);
    if (Math.random() < dt * 40) {
      game.effects.add({ k: 'dust', x: this.x - ux * r * 0.8 + rand(-10, 10), y: this.y - uy * r * 0.8 + rand(-10, 10), vx: -ux * 40 + rand(-40, 40), vy: -uy * 40 + rand(-40, 40), life: rand(0.5, 0.9), size: rand(9, 16), grow: 30, gd: 2, drag: 3, variant: (Math.random() * 4) | 0, rot: rand(0, TAU), spin: rand(-0.6, 0.6), color: '' });
    }
  }

  /**
   * Procura, ao longo da barricada que está empurrando, uma abertura por onde o corpo caiba
   * (a até BARRICADE.gapSeekRange). Se achar, começa a deslizar até lá. Quem está longe de
   * qualquer abertura não acha nada e continua atacando a parede.
   */
  tryGap(game, bt) {
    const bs = game.barricades;
    const nx = bt.fx, ny = bt.fy;
    const tx = -ny, ty = nx;
    const clear = this.radius + BARRICADE.gapMargin / 2;
    const len = 2 * bt.b.hh + 2 * this.radius + 6;
    let best = null;
    for (const dir of [1, -1]) {
      for (let s = 6; s <= BARRICADE.gapSeekRange; s += 6) {
        if (passFree(bs, this.x + tx * dir * s, this.y + ty * dir * s, nx, ny, clear, len)) {
          if (!best || s < best.s) best = { dir, s };
          break;
        }
      }
    }
    if (!best) return false;
    this.gap = {
      dir: best.dir, nx, ny, tx, ty, len, clear, phase: 'slide',
      timer: best.s / (this.speed * BARRICADE.slideMul) + 1.2, sx: 0, sy: 0,
    };
    return true;
  }

  /** Avança o desvio: desliza até a abertura, depois atravessa em linha reta. */
  stepGap(game, dt) {
    const gp = this.gap;
    gp.timer -= dt;
    if (gp.phase === 'slide') {
      if (passFree(game.barricades, this.x, this.y, gp.nx, gp.ny, gp.clear, gp.len)) {
        gp.phase = 'through';
        gp.timer = gp.len / Math.max(20, this.speed) + 1.0; // tempo de sobra para o corpo atravessar
        gp.sx = this.x;
        gp.sy = this.y;
      } else if (gp.timer <= 0) {
        this.gap = null;
        this.gapRetry = 0.5;
      }
    } else {
      const moved = (this.x - gp.sx) * -gp.nx + (this.y - gp.sy) * -gp.ny;
      if (moved >= gp.len || gp.timer <= 0) {
        this.gap = null;
        this.gapRetry = 0;
      }
    }
  }

  /**
   * Move o zumbi em passos curtos (<= 8 unidades) para que nem investida nem empurrão
   * atravessem uma barricada fina.
   */
  moveBy(game, mx, my) {
    const bs = game.barricades;
    if (!bs.length) {
      this.x += mx;
      this.y += my;
      return;
    }
    const n = Math.min(8, Math.max(1, Math.ceil(Math.hypot(mx, my) / 8)));
    for (let i = 0; i < n; i++) {
      this.x += mx / n;
      this.y += my / n;
      this.pushOutOfBarricades(bs);
    }
  }

  /**
   * Empurra o círculo do zumbi para fora de qualquer barricada que ele esteja tocando.
   * Guarda em `bTouch` a barricada e a normal (da barricada para o zumbi) e tira a
   * velocidade que apontava para dentro dela. Retorna true se houve contato.
   */
  pushOutOfBarricades(bs) {
    const r = this.radius;
    let touched = false;
    for (let i = 0; i < bs.length; i++) {
      const b = bs[i];
      if (b.dead) continue;
      const ddx = this.x - b.x, ddy = this.y - b.y;
      const reach = b.hw + b.hh + r;
      if (ddx * ddx + ddy * ddy > reach * reach) continue;
      const l = b.local(this.x, this.y);
      const cx = l.x < -b.hw ? -b.hw : l.x > b.hw ? b.hw : l.x;
      const cy = l.y < -b.hh ? -b.hh : l.y > b.hh ? b.hh : l.y;
      const ex = l.x - cx, ey = l.y - cy;
      const d2 = ex * ex + ey * ey;
      // folga de 1,5: quem está parado encostado na face também conta como "tocando"
      if (d2 >= (r + 1.5) * (r + 1.5)) continue;
      let nlx, nly;
      if (d2 > 1e-6) {
        const d = Math.sqrt(d2);
        nlx = ex / d;
        nly = ey / d;
        if (d < r) {
          l.x = cx + nlx * r;
          l.y = cy + nly * r;
          const w = b.world(l.x, l.y);
          this.x = w.x;
          this.y = w.y;
        }
      } else {
        // centro dentro da caixa: sai pelo lado mais curto
        if (b.hh - Math.abs(l.y) < b.hw - Math.abs(l.x)) {
          nly = l.y >= 0 ? 1 : -1;
          nlx = 0;
          l.y = nly * (b.hh + r);
        } else {
          nlx = l.x >= 0 ? 1 : -1;
          nly = 0;
          l.x = nlx * (b.hw + r);
        }
        const w = b.world(l.x, l.y);
        this.x = w.x;
        this.y = w.y;
      }
      const nx = nlx * b.c - nly * b.s;
      const ny = nlx * b.s + nly * b.c;
      const vn = this.vx * nx + this.vy * ny;
      if (vn < 0) { this.vx -= vn * nx; this.vy -= vn * ny; }
      const kn = this.kbx * nx + this.kby * ny;
      if (kn < 0) { this.kbx -= kn * nx; this.kby -= kn * ny; }
      // normal da face (perpendicular à parede, do lado do zumbi): evita direção diagonal ao encostar numa quina
      const side = (this.x - b.x) * -b.s + (this.y - b.y) * b.c >= 0 ? 1 : -1;
      this.bTouch = { b, nx, ny, fx: -b.s * side, fy: b.c * side };
      touched = true;
    }
    return touched;
  }

  hit(dmg, kx, ky) {
    this.hp -= dmg;
    this.flash = 0.09;
    const inv = 1 / this.T.mass;
    this.kbx += kx * inv;
    this.kby += ky * inv;
    return this.hp <= 0;
  }

}
