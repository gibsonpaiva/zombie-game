import { rand, TAU, clamp } from './utils.js';
import { flicker, FIRE_LIGHT } from './fire.js';

/**
 * Visual do jetpack (só aparência; as regras ficam em Game.useJetpack / updateJetpack / fireTrailTick).
 * Tudo usa a simulação de partículas de `Effects` (z, vz, buoy, vdrag, kinds fire / ember / spark / dust / plume),
 * então valem os limites de 1800 partículas e 380 bolotas de fumaça, e `fx.count()` respeita o menu Partículas.
 *
 * Rastro (`t.growing` = durante a investida; `f` = vida restante de 0 a 1):
 *  - `I` = intensidade das chamas: cheia no primeiro ~1 s, depois encolhe até apagar.
 *  - `cool` (multiplica a vida restante na escolha da cor do 'fire' no Fx3D): 1 = branco-amarelo, menor = laranja, vermelho, escuro.
 */

const HOT = [255, 138, 48];
const COLD = [122, 28, 12];
const hex = (c) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
const mixHot = (f) => hex(COLD.map((c, i) => c + (HOT[i] - c) * f));

const heat = (t) => (t.growing ? 1 : clamp(t.life / t.max, 0, 1));

function segInfo(t) {
  const sx = t.x1 - t.x0, sy = t.y1 - t.y0, len = Math.hypot(sx, sy);
  const ux = len > 1e-6 ? sx / len : 1, uy = len > 1e-6 ? sy / len : 0;
  return { sx, sy, len, nx: -uy, ny: ux };
}

/** Língua de fogo: nasce rente ao chão, sobe, dança e encolhe (receita única em `Effects.tongue`). */
function tongue(fx, x, y, tall, size, cool, life) {
  fx.tongue(x, y, size, 70 * tall, life, cool);
}

/**
 * Um pulso do rastro (a cada 0,12 s, junto com a ignição): línguas de fogo e tapete de brasa ao longo do segmento,
 * ponta mais forte enquanto a investida dura, brasas, faíscas, fiapos de fumaça nos últimos segundos e brilho aditivo.
 * Máximo vivo por rastro: ~140 partículas (≤ 30 bolotas de fumaça). Luz: ver `trailLights`.
 */
export function trailPulse(fx, t) {
  const { sx, sy, len, nx, ny } = segInfo(t);
  const f = heat(t), I = Math.min(1, f * 1.25), hw = t.w / 2;
  if (I <= 0.02) return;
  const at = (u, j) => [t.x0 + sx * u + nx * j, t.y0 + sy * u + ny * j];
  const tall = 0.55 + 0.45 * I;
  // línguas de fogo (uma a cada ~28 unidades, repartidas ao longo do segmento)
  const n = Math.ceil(len / 28) + 1;
  for (let i = 0; i < n; i++) {
    if (Math.random() > Math.pow(I, 0.8) || !fx.count(1)) continue;
    const j = rand(-hw, hw) * 0.75;
    const [x, y] = at(n > 1 ? (i + Math.random()) / n : 0, j);
    // parede baixa com lambidas irregulares: a maioria é baixa e larga, de vez em quando uma língua sobe alto
    const lick = Math.random() < 0.15 ? rand(1.5, 2.1) : rand(0.55, 1.05);
    tongue(fx, x, y, tall * lick, rand(8, 12) * (0.75 + 0.25 * lick) * (1 - 0.25 * Math.abs(j) / hw), 0.5 + 0.5 * f, rand(0.32, 0.5) * (0.6 + 0.4 * I));
  }
  // tapete de brasa rente ao chão (o brilho da faixa)
  const m = Math.ceil(len / 36) + 1;
  for (let i = 0; i < m; i++) {
    if (Math.random() > I || !fx.count(1)) continue;
    const [x, y] = at(Math.random(), rand(-hw, hw) * 0.9);
    fx.add({
      k: 'fire', x, y, vx: 0, vy: 0, z: rand(1, 3), vz: rand(10, 25), vdrag: 2,
      life: rand(0.22, 0.34), size: rand(9, 13) * (0.6 + 0.4 * I), grow: -6, gd: 0, drag: 0, cool: 0.35 + 0.4 * f, color: '',
    });
  }
  // ponta: enquanto a investida dura, a chama é maior e mais quente
  if (t.growing) {
    for (let i = 0; i < 3; i++) {
      if (!fx.count(1)) continue;
      const [x, y] = at(rand(0.86, 1), rand(-hw, hw) * 0.6);
      fx.tongue(x, y, rand(11, 15), 115, rand(0.35, 0.5), 1);
    }
  }
  // brasas que sobem e piscam (continuam quando as chamas já encolheram)
  const e = Math.ceil(len / 90);
  for (let i = 0; i < e; i++) {
    if (Math.random() > 0.35 + 0.3 * (1 - f) || !fx.count(1)) continue;
    const [x, y] = at(Math.random(), rand(-hw, hw) * 0.8);
    fx.fireEmber(x, y, rand(2, 6), rand(35, 80), rand(0.8, 1.6), rand(3.5, 6.5), 16);
  }
  // faíscas com gravidade
  if (Math.random() < 0.55 * I) {
    for (let i = fx.count(Math.random() < 0.4 ? 2 : 1); i > 0; i--) {
      const [x, y] = at(Math.random(), rand(-hw, hw) * 0.7);
      fx.add({ k: 'spark', hot: 1, long: Math.random() < 0.3 ? 1 : 0, x, y, vx: rand(-50, 50), vy: rand(-50, 50), z: rand(4, 10), vz: rand(110, 260), grav: 900, life: rand(0.45, 0.9), size: rand(1.4, 2.4), color: Math.random() < 0.5 ? '#ffb35c' : '#ffe08a', drag: 1.4 });
    }
  }
  // fiapos de fumaça fina, mais nos últimos segundos; no fim viram cinza clara (mais clara e mais rala que a fuligem)
  if (fx.plumes < 260) {
    const pr = f < 0.7 ? 0.15 + 0.75 * (1 - f / 0.7) : 0.1;
    const s = Math.ceil(len / 110);
    const ash = f < 0.35;
    for (let i = 0; i < s; i++) {
      if (Math.random() > pr || !fx.count(1)) continue;
      const [x, y] = at(Math.random(), rand(-hw, hw) * 0.8);
      fx.plume({
        x, y, vx: rand(-5, 5), vy: rand(-5, 5), z: rand(4, 10), vz: rand(30, 50), vdrag: 0.6, buoy: 14,
        life: rand(2.2, 3.2), size: rand(7, 11), grow: rand(9, 15), drag: 1.5, delay: 0, dens: ash ? rand(0.16, 0.26) : rand(0.22, 0.38), dark: ash ? 0 : 1, color: '',
      });
    }
  }
  // brilho aditivo no chão (sem luz de ponto: `lr` = 1; a luz vem de `trailLights`)
  const g = Math.max(1, Math.ceil(len / 100));
  const col = mixHot(f);
  for (let i = 0; i < g; i++) {
    const [x, y] = at((i + 0.5) / g, 0);
    fx.flash(x, y, hw * 1.25 * (0.7 + 0.3 * I), 0.16, col, 1).flick = 1;
  }
}

/** Luzes de ponto do jato e dos rastros (no máximo 2 por rastro e 1 do jato; as mais fortes ganham as 8 vagas). */
export function trailLights(L, trails, player) {
  const now = performance.now() / 1000;
  for (const t of trails) {
    const f = heat(t), I = Math.min(1, f * 1.25);
    if (I < 0.15) continue;
    const { sx, sy, len } = segInfo(t);
    const fl = flicker(now, t.x0 * 0.1);
    const a0 = 0.95 * Math.pow(I, 1.2), a = a0 * fl; // a0: sem tremor, serve para escolher as 8 luzes (sel)
    const color = f > 0.45 ? FIRE_LIGHT.mid : FIRE_LIGHT.low;
    if (len > 140) {
      const r = 95 + len * 0.28;
      for (const u of [0.28, 0.72]) L.push({ x: t.x0 + sx * u, y: t.y0 + sy * u, r, a, sel: a0 * r, h: 20, color });
    } else {
      L.push({ x: t.x0 + sx * 0.5, y: t.y0 + sy * 0.5, r: 110 + len * 0.5, a, sel: a0 * (110 + len * 0.5), h: 20, color });
    }
  }
  const d = player && player.dash;
  if (d) L.push({ x: player.x - d.dx * 14, y: player.y - d.dy * 14, r: 140, a: 0.75 * flicker(now, 2.1), sel: 0.75 * 140, h: 18, color: FIRE_LIGHT.hot });
}

/** Saída: clarão, dois anéis, chamas e poeira para trás, faíscas e dois fiapos de fumaça. Bem menor que a granada. */
export function jetLaunch(fx, x, y, dx, dy) {
  const back = Math.atan2(-dy, -dx);
  fx.flash(x, y, 40, 0.2, '#ffcf8a', 150);
  fx.ring(x, y, 6, 46, '#ffb35c', 0.28, 3);
  fx.ring(x, y, 3, 26, '#ffffff', 0.16, 2);
  for (let i = fx.count(7); i > 0; i--) {
    const a = back + rand(-0.55, 0.55), s = rand(140, 300), sz = rand(8, 13);
    fx.add({
      k: 'fire', x: x + Math.cos(a) * 4, y: y + Math.sin(a) * 4, vx: Math.cos(a) * s, vy: Math.sin(a) * s,
      z: rand(5, 10), vz: rand(10, 50), vdrag: 1.5, buoy: 30, life: rand(0.22, 0.36), size: sz, grow: rand(20, 40), gd: 3, drag: 4, cool: 1, color: '',
    });
  }
  for (let i = fx.count(3); i > 0; i--) { // línguas altas na saída: o fogo "pega" na hora
    const a = back + rand(-0.7, 0.7), d = rand(4, 20);
    fx.tongue(x + Math.cos(a) * d, y + Math.sin(a) * d, rand(11, 16), rand(90, 140), rand(0.35, 0.55), 1);
  }
  const dust = Math.max(4, fx.count(7));
  for (let i = 0; i < dust; i++) {
    const a = (i / dust) * TAU + rand(-0.2, 0.2), s = rand(90, 190);
    fx.add({
      k: 'dust', x: x + Math.cos(a) * 6, y: y + Math.sin(a) * 6, vx: Math.cos(a) * s, vy: Math.sin(a) * s,
      z: rand(1, 4), vz: rand(10, 25), buoy: 12, vdrag: 0.5, life: rand(0.5, 0.8), size: rand(7, 11), grow: rand(28, 40), gd: 2, drag: 3.2,
      variant: (Math.random() * 4) | 0, rot: rand(0, TAU), spin: rand(-0.6, 0.6), color: '',
    });
  }
  for (let i = fx.count(9); i > 0; i--) {
    const a = back + rand(-0.8, 0.8), s = rand(180, 420);
    fx.add({ k: 'spark', hot: 1, long: Math.random() < 0.3 ? 1 : 0, x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, z: rand(6, 14), vz: rand(80, 230), grav: 900, life: rand(0.3, 0.65), size: rand(1.4, 2.2), color: Math.random() < 0.5 ? '#ffb35c' : '#ffe08a', drag: 1.8 });
  }
  if (fx.plumes < 300) {
    for (let i = fx.count(2); i > 0; i--) {
      const a = back + rand(-0.5, 0.5), s = rand(20, 50);
      fx.plume({
        x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, z: rand(6, 10), vz: rand(30, 50), vdrag: 0.7, buoy: 15,
        life: rand(1.6, 2.4), size: rand(9, 13), grow: rand(10, 16), drag: 1.8, delay: 0, dens: 0.55, dark: 1, color: '',
      });
    }
  }
}

/**
 * Durante a investida, a cada quadro: jato nas costas (partículas de vida curta que ficam para trás conforme ele corre,
 * ~50 a 80 unidades de comprimento), fumaça pequena, linhas de velocidade, poeira no chão e a semente do fogo do rastro.
 * Cerca de 25 partículas vivas ao mesmo tempo.
 */
export function jetExhaust(fx, p, dt) {
  const d = p.dash;
  if (!d) return;
  const dx = d.dx, dy = d.dy, nx = -dy, ny = dx;
  const run = d.speed * dt;
  const steps = Math.max(1, Math.ceil(run / 14));
  for (let s = 0; s < steps; s++) {
    const back = (s / steps) * run;
    const bx = p.x - dx * (back + 8), by = p.y - dy * (back + 8);
    for (const side of [-1, 1]) {
      if (!fx.count(1)) continue;
      const sz = rand(5.5, 8.5);
      fx.add({
        k: 'fire', x: bx + nx * side * 3.4 + rand(-1.5, 1.5), y: by + ny * side * 3.4 + rand(-1.5, 1.5),
        vx: -dx * rand(60, 140), vy: -dy * rand(60, 140), z: rand(9, 13), vz: rand(-8, 8), vdrag: 0,
        life: rand(0.05, 0.085), size: sz, grow: -sz * 8, gd: 0, drag: 0, cool: 1, color: '',
      });
    }
  }
  if (fx.plumes < 300 && Math.random() < 0.55 && fx.count(1)) {
    fx.plume({
      x: p.x - dx * 14, y: p.y - dy * 14, vx: -dx * 30 + rand(-10, 10), vy: -dy * 30 + rand(-10, 10), z: rand(8, 12), vz: rand(10, 25), vdrag: 0.8, buoy: 8,
      life: rand(0.9, 1.4), size: rand(5, 7), grow: rand(8, 12), drag: 2, delay: 0, dens: 0.45, dark: 1, color: '',
    });
  }
  // linha de velocidade: traço claro que acompanha o jogador pelo lado
  if (fx.count(1)) {
    const off = rand(14, 30) * (Math.random() < 0.5 ? -1 : 1), a = rand(0, run);
    fx.add({ k: 'spark', x: p.x + nx * off - dx * a, y: p.y + ny * off - dy * a, vx: dx * 1100, vy: dy * 1100, z: rand(6, 30), vz: 0, life: rand(0.06, 0.11), size: rand(1, 1.6), color: '#ffe4bd', drag: 0 });
  }
  // poeira levantada nos pés
  if (fx.count(1)) {
    const side = Math.random() < 0.5 ? -1 : 1, a = rand(0, run);
    fx.add({
      k: 'dust', x: p.x - dx * a, y: p.y - dy * a, vx: nx * side * rand(30, 80) - dx * 40, vy: ny * side * rand(30, 80) - dy * 40,
      z: rand(1, 3), vz: 12, buoy: 10, vdrag: 0.5, life: rand(0.35, 0.55), size: rand(5, 8), grow: rand(30, 50), gd: 2.5, drag: 3,
      variant: (Math.random() * 4) | 0, rot: rand(0, TAU), spin: rand(-0.6, 0.6), color: '',
    });
  }
  // semente do rastro: o fogo já nasce por onde ele passou, quente e alto
  const hw = (d.trail ? d.trail.w : 34) / 2;
  for (let i = 0; i < 2; i++) {
    if (!fx.count(1)) continue;
    const j = rand(-hw, hw) * 0.7, a = rand(0, run);
    tongue(fx, p.x - dx * a + nx * j, p.y - dy * a + ny * j, 1, rand(8, 12), 1, rand(0.35, 0.5));
  }
}

/** Chegada: faíscas à frente, pequena nuvem de poeira e três bolotas de fumaça. */
export function jetArrive(fx, x, y, dx, dy) {
  fx.flash(x, y, 24, 0.12, '#ffb35c', 70);
  fx.ring(x, y, 4, 30, '#ff9a3c', 0.22, 2);
  const n = Math.max(3, fx.count(6));
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + rand(-0.25, 0.25), s = rand(60, 140);
    fx.add({
      k: 'dust', x: x + Math.cos(a) * 6, y: y + Math.sin(a) * 6, vx: Math.cos(a) * s + dx * 60, vy: Math.sin(a) * s + dy * 60,
      z: rand(1, 4), vz: rand(10, 25), buoy: 12, vdrag: 0.5, life: rand(0.6, 0.9), size: rand(9, 14), grow: rand(30, 45), gd: 2, drag: 3,
      variant: (Math.random() * 4) | 0, rot: rand(0, TAU), spin: rand(-0.6, 0.6), color: '',
    });
  }
  const fwd = Math.atan2(dy, dx);
  for (let i = fx.count(4); i > 0; i--) {
    const a = fwd + rand(-0.9, 0.9), s = rand(120, 300);
    fx.add({ k: 'spark', hot: 1, x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, z: rand(5, 10), vz: rand(80, 180), grav: 900, life: rand(0.3, 0.6), size: rand(1.4, 2.2), color: Math.random() < 0.5 ? '#ffb35c' : '#ffe08a', drag: 1.8 });
  }
  if (fx.plumes < 300) {
    for (let i = fx.count(3); i > 0; i--) {
      fx.plume({
        x: x + rand(-8, 8), y: y + rand(-8, 8), vx: rand(-14, 14), vy: rand(-14, 14), z: rand(4, 10), vz: rand(22, 40), vdrag: 0.7, buoy: 12,
        life: rand(1.8, 2.6), size: rand(10, 14), grow: rand(12, 18), drag: 1.8, delay: 0, dens: 0.5, color: '',
      });
    }
  }
}
