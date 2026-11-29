import { rand, TAU } from './utils.js';

/**
 * Visual das cartas de level up (só aparência: dano, alcance, recarga e regras ficam em game.js e config.js › UPG).
 * Usa a simulação de partículas de `Effects` (limites de 1800 partículas, 380 bolotas de fumaça e 8 luzes de ponto;
 * `fx.count()` respeita o menu Vídeo › Partículas). O tempo vem do `dt` de jogo (`updateCardFx`, chamado por
 * `Effects.update`), então congela na pausa e zera em `Effects.clear` (nova partida e volta ao título).
 *
 * Cores: escudo = ciano, segunda chance = dourado e branco, fogo (incendiárias, jetpack) = receita de js/fire.js.
 */

/* ---------------- Balas Incendiárias ---------------- */

/**
 * O zumbi acabou de pegar fogo por uma bala incendiária: duas línguas baixas e algumas brasas no corpo. Depois disso
 * quem desenha o fogo é o `Fx3D.burningZombies`. No máximo ~5 partículas por ignição.
 */
export function igniteBurst(fx, e) {
  const r = e.radius;
  fx.tongue(e.x, e.y, r * 0.9, 70, rand(0.35, 0.5), 1, r * 1.1);
  if (fx.count(1)) fx.tongue(e.x + rand(-4, 4), e.y + rand(-4, 4), r * 0.7, 55, rand(0.3, 0.45), 0.9, r * 0.7);
  for (let i = fx.count(3); i > 0; i--) fx.fireEmber(e.x, e.y, r * 1.2 + rand(0, r * 0.6), rand(50, 110), rand(0.4, 0.8), rand(3, 5), 10);
}

/* ---------------- Ricochete ---------------- */

const RICO_LIFE = 0.13; // segundos que o traço dura
const RICO_MAX = 12;
const rico = [];
for (let i = 0; i < RICO_MAX; i++) rico.push({ on: false, t: 0, x0: 0, y0: 0, x1: 0, y1: 0 });
const RICO_LAYERS = [[4, 0.22, '#ff8a2a'], [2, 0.85, '#ffb060'], [1, 1, '#fff4e0']]; // largura, alfa, cor (fixo: sem alocar por quadro)
const _a = { x: 0, y: 0, depth: 0 }, _b = { x: 0, y: 0, depth: 0 }; // saída de worldToScreen, reaproveitada

/**
 * A bala saltou de (x0, y0) para o alvo em (x1, y1): traço laranja-branco curto entre os dois (desenhado em 2D por
 * `drawCardFx`), estrela pequena e um anel miúdo no ponto do salto e 3 faíscas na direção do próximo alvo.
 */
export function ricochetFx(fx, x0, y0, x1, y1) {
  const show = fx.count(1); // menu Partículas: o traço e a estrela aparecem em todos os saltos (Alta) ou em parte deles
  if (show) {
    let o = null;
    for (const q of rico) if (!q.on) { o = q; break; }
    if (!o) { o = rico[0]; for (const q of rico) if (q.t > o.t) o = q; } // lotado: reaproveita o mais velho
    o.on = true; o.t = 0; o.x0 = x0; o.y0 = y0; o.x1 = x1; o.y1 = y1;
  }
  const dx = x1 - x0, dy = y1 - y0, d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d;
  if (show) fx.add({ k: 'star', x: x0 + ux * 8, y: y0 + uy * 8, vx: 0, vy: 0, z: 19, life: 0.1, size: rand(13, 17) });
  fx.ring(x0, y0, 3, 20, '#ffd9a8', 0.14, 2);
  fx.sparks(x0, y0, Math.atan2(uy, ux), 3, '#ffe2b0', 300, 0.55);
}

/* ---------------- Escudo Regenerativo ---------------- */

/** O escudo absorveu o golpe: estilhaços ciano que caem com gravidade, anel e clarão (a bolha estoura em Actors3D). */
export function shieldBreakFx(fx, x, y) {
  fx.ring(x, y, 12, 58, '#9ff6ff', 0.3, 4);
  fx.ring(x, y, 6, 36, '#ffffff', 0.18, 2);
  fx.flash(x, y, 46, 0.16, '#8ff5ff', 120);
  for (let i = fx.count(14); i > 0; i--) {
    const a = rand(0, TAU), s = rand(130, 300);
    fx.add({
      k: 'spark', x: x + Math.cos(a) * 18, y: y + Math.sin(a) * 18, vx: Math.cos(a) * s, vy: Math.sin(a) * s,
      z: rand(8, 34), vz: rand(30, 170), grav: 520, life: rand(0.3, 0.6), size: rand(2.6, 4.4), color: i % 3 ? '#4ef2ff' : '#e8ffff', drag: 2.2,
    });
  }
}

/** O escudo voltou: pulso ciano em anel, clarão curto e fagulhas subindo (a bolha reaparece em Actors3D). */
export function shieldBackFx(fx, x, y) {
  fx.ring(x, y, 8, 54, '#4ef2ff', 0.32, 3);
  fx.ring(x, y, 4, 34, '#ffffff', 0.2, 2);
  fx.flash(x, y, 40, 0.2, '#8ff5ff', 110);
  for (let i = fx.count(6); i > 0; i--) {
    const a = rand(0, TAU), d = rand(14, 24);
    fx.add({
      k: 'spark', x: x + Math.cos(a) * d, y: y + Math.sin(a) * d, vx: Math.cos(a) * 20, vy: Math.sin(a) * 20,
      z: rand(2, 10), vz: rand(90, 190), grav: 0, life: rand(0.3, 0.5), size: rand(2, 3.2), color: '#9ff6ff', drag: 1,
    });
  }
}

/* ---------------- Segunda Chance ---------------- */

/**
 * Estado da ressurreição lido por Actors3D (o corpo levanta) e Fx3D (coluna de luz e brilho no chão): `t` conta de 0
 * a `dur` segundos; fora disso a animação está parada. `rise` = tempo que o corpo leva para ficar de pé.
 */
export const revive = { t: 99, dur: 0.7, rise: 0.5 };

/**
 * Explosão de empurrão da Segunda Chance (raio `R`, o mesmo do empurrão): dupla onda de choque dourada no chão, anel
 * branco, poeira em círculo, fagulhas e plumas douradas que sobem, uma luz curta. A coluna de luz e o brilho no chão
 * saem do `Fx3D` a partir de `revive`. ~60 partículas.
 */
export function secondChanceFx(fx, x, y, R) {
  revive.t = 0;
  fx.ring(x, y, 14, R, '#fff4d0', 0.5, 6);
  fx.add({ k: 'ring', x, y, vx: 0, vy: 0, r0: 10, r1: R * 1.12, life: 0.62, color: '#ffc84a', width: 4, drag: 0, size: 0, delay: 0.1 });
  fx.ring(x, y, 8, R * 0.5, '#ffffff', 0.3, 3);
  fx.flash(x, y, R * 0.7, 0.5, '#fff2c8', R * 1.3); // a luz de ponto curta
  const nd = Math.max(8, fx.count(18));
  for (let i = 0; i < nd; i++) {
    const a = (i / nd) * TAU + rand(-0.1, 0.1), s = R * rand(1.6, 2.6);
    fx.add({
      k: 'dust', x: x + Math.cos(a) * 14, y: y + Math.sin(a) * 14, vx: Math.cos(a) * s, vy: Math.sin(a) * s,
      z: rand(1, 6), vz: rand(10, 36), buoy: 14, vdrag: 0.5, life: rand(0.8, 1.2), size: rand(12, 20), grow: rand(40, 70), gd: 2, drag: 3.2,
      variant: (Math.random() * 4) | 0, rot: rand(0, TAU), spin: rand(-0.6, 0.6), color: '',
    });
  }
  const cols = ['#ffe9a8', '#ffffff', '#ffc84a'];
  for (let i = fx.count(22); i > 0; i--) {
    const a = rand(0, TAU), s = rand(100, 380);
    fx.add({
      k: 'spark', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, z: rand(10, 30), vz: rand(160, 420), grav: 800,
      life: rand(0.5, 1.0), size: rand(1.6, 2.6), color: cols[i % 3], drag: 1.6,
    });
  }
  for (let i = fx.count(10); i > 0; i--) { // plumas de luz que sobem devagar
    fx.add({
      k: 'ember', x: x + rand(-26, 26), y: y + rand(-26, 26), vx: rand(-12, 12), vy: rand(-12, 12), z: rand(4, 26), vz: rand(70, 150),
      vdrag: 0.6, buoy: 30, life: rand(0.7, 1.2), size: rand(4, 7), color: '#ffe08a', drag: 2,
    });
  }
}

/* ---------------- Explosão do Jetpack ---------------- */

/**
 * Explosão do fim da investida, com o raio real `R` (90 a 130): frente de choque de borda dura que cresce em ~0,26 s,
 * poeira em anel, línguas de fogo baixas nas bordas (receita de js/fire.js), faíscas, 3 bolotas de fumaça e uma luz
 * curta com poça no chão. Menor que a granada (raio 150). ~35 partículas.
 */
export function jetBlastFx(fx, x, y, R) {
  const k = R / 150;
  fx.flash(x, y, R * 0.45, 0.1, '#fff0cf', R * 1.4);
  fx.flash(x, y, R * 0.8, 0.3, '#ff9a3a', R * 2.2).flick = 1; // luz laranja e poça de luz no chão
  fx.ring(x, y, 8, R, '#ffe2b0', 0.26, 6);
  fx.ring(x, y, 6, R * 0.68, '#ffffff', 0.16, 3);
  fx.ring(x, y, 10, R * 1.18, '#ff9a3c', 0.2, 2);
  const nd = Math.max(5, fx.count(10));
  for (let i = 0; i < nd; i++) {
    const a = (i / nd) * TAU + rand(-0.2, 0.2), s = R * rand(2.2, 3.2);
    fx.add({
      k: 'dust', x: x + Math.cos(a) * 8, y: y + Math.sin(a) * 8, vx: Math.cos(a) * s, vy: Math.sin(a) * s,
      z: rand(1, 5), vz: rand(10, 30), buoy: 12, vdrag: 0.5, life: rand(0.6, 0.95), size: rand(9, 15) * (0.7 + 0.5 * k), grow: rand(34, 56), gd: 2, drag: 3.2,
      variant: (Math.random() * 4) | 0, rot: rand(0, TAU), spin: rand(-0.6, 0.6), color: '',
    });
  }
  const nt = Math.max(3, fx.count(7)); // línguas baixas nas bordas: aparecem quando a onda passa
  for (let i = 0; i < nt; i++) {
    const a = (i / nt) * TAU + rand(-0.3, 0.3), d = R * rand(0.78, 0.96), n0 = fx.p.length;
    fx.tongue(x + Math.cos(a) * d, y + Math.sin(a) * d, rand(9, 13) * (0.8 + 0.4 * k), rand(45, 80), rand(0.3, 0.5), 1);
    if (fx.p.length > n0) fx.p[n0].delay = rand(0.05, 0.14);
  }
  for (let i = fx.count(12); i > 0; i--) {
    const a = rand(0, TAU), s = rand(0.4, 1) * 330;
    fx.add({
      k: 'spark', hot: 1, long: Math.random() < 0.3 ? 1 : 0, x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, z: rand(6, 16), vz: rand(80, 220), grav: 900,
      life: rand(0.3, 0.7), size: rand(1.4, 2.3), color: Math.random() < 0.5 ? '#ffb35c' : '#ffe08a', drag: 1.8,
    });
  }
  if (fx.plumes < 300) {
    for (let i = fx.count(3); i > 0; i--) {
      fx.plume({
        x: x + rand(-10, 10), y: y + rand(-10, 10), vx: rand(-18, 18), vy: rand(-18, 18), z: rand(4, 10), vz: rand(28, 48), vdrag: 0.7, buoy: 14,
        life: rand(1.3, 2.1), size: rand(10, 15), grow: rand(12, 18), drag: 1.8, delay: 0, dens: 0.5, dark: 1, color: '',
      });
    }
  }
}

/* ---------------- tempo, limpeza e desenho ---------------- */

/** Avança o tempo do traço do ricochete e da ressurreição (tempo de jogo). Chamado por `Effects.update`. */
export function updateCardFx(dt) {
  for (const o of rico) {
    if (!o.on) continue;
    o.t += dt;
    if (o.t >= RICO_LIFE) o.on = false;
  }
  if (revive.t < revive.dur) revive.t += dt;
}

/** Zera tudo (nova partida, volta ao título). */
export function clearCardFx() {
  for (const o of rico) o.on = false;
  revive.t = 99;
}

/**
 * Traço do ricochete: a ponta corre até o alvo em ~0,05 s e a cauda a segue e apaga (laranja largo e fraco, laranja
 * claro e núcleo quase branco). 2D por cima da cena, na altura 19 do traçante das balas.
 */
export function drawCardFx(ctx, cam) {
  let any = false;
  for (const o of rico) if (o.on) { any = true; break; }
  if (!any) return;
  ctx.save();
  ctx.lineCap = 'butt';
  for (const o of rico) {
    if (!o.on) continue;
    const head = Math.min(1, o.t / 0.05), tail = o.t < 0.05 ? 0 : Math.min(1, (o.t - 0.05) / (RICO_LIFE - 0.05));
    if (head <= tail) continue;
    const p0 = cam.worldToScreen(o.x0, o.y0, 19, _a), p1 = cam.worldToScreen(o.x1, o.y1, 19, _b);
    const dx = p1.x - p0.x, dy = p1.y - p0.y;
    const ax = p0.x + dx * tail, ay = p0.y + dy * tail, bx = p0.x + dx * head, by = p0.y + dy * head;
    const fade = 1 - tail * 0.5;
    for (const [w, al, col] of RICO_LAYERS) {
      ctx.globalAlpha = al * fade;
      ctx.strokeStyle = col;
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
    }
  }
  ctx.restore();
}
