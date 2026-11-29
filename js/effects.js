import { settings, PARTICLE_MUL } from './settings.js';
import { rand, TAU, damp } from './utils.js';
import { FONT } from './config.js';
import { FIRE_SHAPE, FIRE_TUNE, gust01 } from './fire.js';
import { spawnMuzzle, updateMuzzle, clearMuzzle } from './muzzle.js';
import { updateCardFx, clearCardFx } from './cardfx.js';

const MAX_PARTICLES = 1800;
const MAX_DROPS = 450;   // gotas de sangue no ar ao mesmo tempo
const MAX_PLUMES = 380;  // bolotas de fumaça de explosão vivas ao mesmo tempo
const GRAVITY = 900;
const WIND = { x: 15, y: -7 }; // vento leve que leva a fumaça (unidades por segundo)

const _dark = new Map();
/** Cor `#rrggbb` escurecida por `k` (em cache: os cacos de sangue são quase pretos). */
function darker(hex, k) {
  const key = hex + k;
  let c = _dark.get(key);
  if (!c) {
    const v = parseInt(hex.slice(1), 16);
    const f = (n) => Math.max(0, Math.min(255, Math.round(n * k))).toString(16).padStart(2, '0');
    c = `#${f((v >> 16) & 255)}${f((v >> 8) & 255)}${f(v & 255)}`;
    _dark.set(key, c);
  }
  return c;
}


/**
 * Particle kinds:
 *  spark (additive line), ember (additive dot), ring (additive circle),
 *  blood, shell, smoke (drawn before lighting).
 */
export class Effects {
  constructor() {
    this.p = [];
    this.numbers = [];
    this.bolts = [];
    this.flashes = [];
    this._pb = new Float32Array(21); // 7 manchas (x, y, raio) da poça de sangue, reaproveitado
    this._po = {};                   // dados da poça em desenho, reaproveitado
    this._poolCv = new Map();        // canvas de rascunho da poça por tamanho (em células)
    this.drops = 0;
    this.plumes = 0;
    this.emitters = []; // brasas e fumaça fininha que ficam depois de uma explosão
    this.ground = null; // mapa: onde as gotas e as poças ficam pintadas
    this.t = 0;         // relógio das partículas (rajada de vento e turbulência do fogo)
  }

  clear() {
    this.emitters.length = 0;
    this.drops = 0;
    this.plumes = 0;
    this.p.length = 0;
    this.numbers.length = 0;
    this.bolts.length = 0;
    this.flashes.length = 0;
    clearMuzzle();
    clearCardFx();
  }

  count(n) {
    const m = n * (PARTICLE_MUL[settings.particles] ?? 1);
    return Math.floor(m) + (Math.random() < m % 1 ? 1 : 0);
  }

  add(o) {
    if (this.p.length < MAX_PARTICLES) {
      o.max = o.life;
      o.ph = Math.random() * 60; // fase própria: o contorno recortado da chama não pisca quando ela se move
      this.p.push(o);
    }
  }

  sparks(x, y, ang, n = 6, color = '#ffd27a', speed = 320, spread = 0.9) {
    for (let i = this.count(n); i > 0; i--) {
      const a = ang + rand(-spread, spread), s = rand(0.35, 1) * speed;
      this.add({ k: 'spark', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rand(0.12, 0.3), size: rand(1.2, 2.4), color, drag: 6 });
    }
  }

  embers(x, y, n, color, speed = 120) {
    for (let i = this.count(n); i > 0; i--) {
      const a = rand(0, TAU), s = rand(0.2, 1) * speed;
      this.add({ k: 'ember', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rand(0.3, 0.7), size: rand(6, 12), color, drag: 3 });
    }
  }

  /**
   * Jato de sangue em arco: gotas com altura (z) que sobem, caem com gravidade e, ao tocar o chão,
   * viram uma mancha pintada no mapa. `ang` é a direção do tiro (o jato sai pelo lado de trás).
   */
  blood(x, y, ang, n, colors, power = 1, o = null) {
    // Sangue em pixels duros (sem gradiente): muitos pixels pequenos que voam longe, cacos escuros que quicam, raios
    // finos de pixels na direção do tiro e para os lados e, na morte, um miolo laranja que esfria em ~0,25 s.
    // `o`: { death, big, core } (`core` = cor do miolo; sem ela, o miolo é de fogo: laranja a vermelho escuro).
    // `o.noRay`: só as gotinhas, sem raio nem respingo (rastro do Runner, chamado quase todo quadro).
    const death = !!(o && o.death), big = !!(o && o.big), crit = power > 1.3 && !death;
    const nc = colors.length;
    // Perto do limite de gotas, os pixels comuns encolhem (de metade em diante, até 15%) e deixam 40 vagas livres: cacos
    // e raios da morte têm prioridade, e uma horda morrendo não esgota as gotas nas primeiras mortes.
    const fill = this.drops / MAX_DROPS, scale = fill < 0.5 ? 1 : Math.max(0.15, 1 - (fill - 0.5) * 1.7);
    for (let i = this.count(n * (death ? 2.6 : 1.6) * scale); i > 0; i--) {
      if (this.drops >= MAX_DROPS - 40 || this.p.length >= MAX_PARTICLES) break;
      const wide = Math.random() < (death ? 0.4 : 0.18); // parte dos pixels sai para todos os lados
      const a = wide ? rand(0, TAU) : ang + rand(-0.6, 0.6) * (0.5 + 0.5 * Math.random());
      const s = rand(40, 280) * power * (wide ? 0.8 : 1) * (Math.random() < 0.12 ? 1.5 : 1); // alguns vão bem longe
      this.drops++;
      this.p.push({
        k: 'drop', x: x + rand(-4, 4), y: y + rand(-4, 4), z: rand(6, 16), vz: rand(70, 300) * (0.7 + 0.3 * power),
        vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 3, max: 3, size: rand(1.6, 2.8),
        color: colors[(Math.random() * nc) | 0], drag: 1.1,
      });
    }
    // cacos escuros (quase pretos): maiores, voam e quicam duas vezes antes de virar mancha
    for (let i = this.count(death ? (big ? 7 : 3) : crit ? 1 : 0); i > 0; i--) {
      if (this.drops >= MAX_DROPS || this.p.length >= MAX_PARTICLES) break;
      const a = rand(0, TAU), s = rand(70, 210) * power;
      this.drops++;
      this.p.push({
        k: 'drop', bounce: 0.4, x: x + rand(-4, 4), y: y + rand(-4, 4), z: rand(8, 16), vz: rand(160, 340),
        vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 3, max: 3, size: rand(5, 8),
        color: darker(colors[(Math.random() * nc) | 0], 0.4), drag: 1.8,
      });
    }
    // raios longos e finos de pixels: os dois primeiros seguem o tiro, os outros saem para os lados
    const rays = o && o.noRay ? 0 : death ? (big ? 7 : 5) : crit ? 3 : 1;
    let j = 0;
    for (let i = this.count(rays); i > 0; i--, j++) {
      if (this.p.length >= MAX_PARTICLES) break;
      const along = j < 2, a = along ? ang + rand(-0.3, 0.3) : rand(0, TAU);
      this.add({
        k: 'bray', x, y, vx: 0, vy: 0, z: rand(4, 10), dx: Math.cos(a), dy: Math.sin(a),
        len: rand(death ? 70 : 40, death ? 150 : 85) * Math.min(1.4, power) * (along ? 1 : 0.7),
        life: rand(0.32, 0.5), size: 1.5, color: colors[(Math.random() * nc) | 0],
      });
    }
    if ((death || crit) && this.p.length < MAX_PARTICLES && this.count(1)) { // Média/Baixa: o miolo some em parte das mortes
      this.add({ k: 'bcore', x, y, vx: 0, vy: 0, z: 9, life: death ? 0.26 : 0.16, size: death ? (big ? 24 : 15) : 9, tone: (o && o.core) || '' });
    }
  }

  /** Respingo no chão onde o raio de pixels termina (3 pontos ao longo dele). */
  rayStain(o) {
    if (!this.ground) return;
    for (const f of [0.55, 0.8, 1]) {
      if (Math.random() < 0.7) this.ground.drip(o.x + o.dx * o.len * f, o.y + o.dy * o.len * f, 1.8, o.color);
    }
  }

  /**
   * Poça de sangue granulada que fica pintada no chão: células de 1 pixel do mapa, borda rala e salpicos soltos em volta
   * (nada de mancha lisa). `color` é uma cor rgba ou uma lista delas (escolhida célula a célula). Pintada na hora.
   */
  pool(x, y, r, color) {
    // Pintada na hora (sem crescer): o crescimento não aparecia (a poça só era desenhada ao fim) e custava um canvas
    // por morte. Agora há um canvas por tamanho (uns poucos: Walker, Runner, Tank, Rinoceronte), reaproveitado.
    if (!this.ground) return;
    const cols = color;
    const blobs = this._pb;
    for (let i = 0; i < 6; i++) {
      const a = rand(0, TAU), d = rand(0.15, 0.55) * r;
      blobs[i * 3] = Math.cos(a) * d; blobs[i * 3 + 1] = Math.sin(a) * d; blobs[i * 3 + 2] = rand(0.45, 0.8) * r;
    }
    blobs[18] = 0; blobs[19] = 0; blobs[20] = r * 0.75;
    // a poça é desenhada em pixels do mapa (1 px = 4 unidades), alinhada à grade dele; a margem extra é dos salpicos
    const P = this.ground.PIX || 4;
    const R = r * 2.3;
    const ox = Math.floor((x - R - P) / P) * P, oy = Math.floor((y - R - P) / P) * P;
    const size = Math.ceil((R * 2 + P * 3) / P);
    let c = this._poolCv.get(size);
    if (!c) {
      c = document.createElement('canvas');
      c.width = c.height = size;
      c.g = c.getContext('2d');
      this._poolCv.set(size, c);
    }
    const o = this._po;
    o.x = x; o.y = y; o.r = r; o.cols = cols; o.blobs = blobs; o.c = c; o.g = c.g; o.ox = ox; o.oy = oy; o.P = P;
    this.drawPoolInto(o);
    this.ground.paintCanvas(c, ox, oy, P);
  }

  drawPoolInto(o) {
    const g = o.g, P = o.P, n = o.c.width, cols = o.cols, nc = cols.length, bl = o.blobs;
    // Partículas Média/Baixa: borda mais rala e menos salpicos (a poça continua aparecendo)
    const mul = PARTICLE_MUL[settings.particles] ?? 1, dens = 0.5 + 0.5 * mul;
    g.clearRect(0, 0, n, n);
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const wx = o.ox + (i + 0.5) * P, wy = o.oy + (j + 0.5) * P;
        let f = 0; // 0 = fora, 1 = no centro de uma das manchas
        for (let b = 0; b < 21; b += 3) {
          const v = 1 - Math.hypot(wx - (o.x + bl[b]), wy - (o.y + bl[b + 1])) / bl[b + 2];
          if (v > f) f = v;
        }
        if (f <= 0 || Math.random() > (0.3 + f * 1.6) * dens) continue; // a borda é rala: nem toda célula entra
        g.fillStyle = cols[(Math.random() * nc) | 0];
        g.fillRect(i, j, 1, 1);
      }
    }
    // salpicos: células soltas em volta, de 0,9 a 2,2 vezes o raio
    for (let s = this.count(Math.round(8 + o.r * 0.5)); s > 0; s--) {
      const a = rand(0, TAU), d = o.r * rand(0.9, 2.2);
      const i = Math.floor((o.x + Math.cos(a) * d - o.ox) / P), j = Math.floor((o.y + Math.sin(a) * d - o.oy) / P);
      if (i < 0 || j < 0 || i >= n || j >= n) continue;
      g.fillStyle = cols[(Math.random() * nc) | 0];
      g.fillRect(i, j, 1, 1);
    }
  }

  shell(x, y, ang) {
    if (this.count(1) === 0) return;
    const a = ang + Math.PI / 2 + rand(-0.35, 0.35), s = rand(90, 150);
    this.add({ k: 'shell', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.6, size: 3, color: '#e2b84a', drag: 5, rot: rand(0, TAU), spin: rand(-20, 20) });
  }

  smoke(x, y, n, size = 12) {
    for (let i = this.count(n); i > 0; i--) {
      const a = rand(0, TAU), s = rand(10, 60);
      this.add({ k: 'smoke', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rand(0.6, 1.1), size: rand(size * 0.6, size * 1.4), color: '#2a2c33', drag: 2 });
    }
  }

  ring(x, y, r0, r1, color, life = 0.4, width = 3) {
    this.add({ k: 'ring', x, y, vx: 0, vy: 0, r0, r1, life, color, width, drag: 0, size: 0 });
  }

  /** Clarão aditivo. `lr` é o raio da luz que ele abre na escuridão (padrão: 1,4 × r). */
  flash(x, y, r, life, color = '#ffe2a8', lr = 0) {
    if (this.flashes.length > 80) this.flashes.shift();
    const f = { x, y, r, life, max: life, color, lr, flick: 0 };
    this.flashes.push(f);
    return f;
  }

  /**
   * Disparo do rifle (jogador ou, com `bot`, o aliado): o clarão é o sprite de js/muzzle.js (acompanha `owner`).
   * A luz de ponto do cano continua (um clarão de raio 2, quase invisível, só para abrir a luz). Se o sprite não
   * carregou, volta ao clarão laranja antigo.
   */
  muzzle(x, y, ang, owner = null, bot = false, hot = false) { // `hot`: tiro com bala incendiária (sprite e luz mais quentes)
    if (spawnMuzzle(x, y, ang, bot ? 0.85 : 1, hot ? 2 : false, owner, 19)) {
      this.flash(x, y, 2, 0.06, hot ? '#ffb040' : '#ff9a52', bot ? 110 : 160);
      if (bot) return;
      for (let i = this.count(2); i > 0; i--) {
        const a = ang + rand(-0.32, 0.32), s = rand(300, 520);
        this.add({ k: 'spark', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rand(0.05, 0.11), size: rand(1, 1.8), color: i % 2 ? (hot ? '#ffc040' : '#ff9a52') : '#ffe2b0', drag: 4 });
      }
      return;
    }
    if (bot) { this.flash(x, y, 40, 0.06, '#ff9a52', 110); return; }
    // reserva (sprite indisponível): clarão pequeno e quente que ilumina o chão por um instante
    this.flash(x, y, 52, 0.06, '#ff9a52', 160);
    this.flash(x, y, 22, 0.045, '#fff0d8');
    for (let i = this.count(4); i > 0; i--) {
      const a = ang + rand(-0.32, 0.32), s = rand(300, 520);
      this.add({ k: 'spark', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rand(0.05, 0.11), size: rand(1, 1.8), color: i % 2 ? '#ff9a52' : '#ffe2b0', drag: 4 });
    }
  }

  /**
   * Acerto da bala (zumbi ou prédio): estrela de faíscas (raios curtos e retos de pixels, miolo quase branco, desenhada
   * pelo Fx3D como `star`), mini clarão, duas faíscas soltas e um ponto laranja que sobra. Quatro partículas no máximo.
   */
  impact(x, y) {
    // luz de 42 (força 37,8 no início): abaixo das balas (39,6), para o clarão do acerto não trocar as 8 luzes de ponto
    this.flash(x, y, 20, 0.07, '#ff9a52', 42);
    if (this.count(1)) this.add({ k: 'star', x, y, vx: 0, vy: 0, z: 15, life: 0.12, size: rand(20, 30) }); // Média/Baixa: só parte dos acertos
    this.sparks(x, y, 0, 2, '#ffb35c', 300, Math.PI);
    if (this.count(1)) this.add({ k: 'ember', x, y, vx: rand(-20, 20), vy: rand(-20, 20), life: rand(0.35, 0.6), size: 1.6, color: '#ff7a2a', drag: 4 });
  }

  explosion(x, y, scale = 1) {
    this.flash(x, y, 170 * scale, 0.3, '#c78bff');
    this.sparks(x, y, 0, 26 * scale, '#ffb35c', 520, Math.PI);
    this.embers(x, y, 12 * scale, '#b46cff', 160);
    this.smoke(x, y, 10 * scale, 16);
    this.ring(x, y, 10, 140 * scale, '#d6a6ff', 0.35, 5);
    this.fireBurst(x, y, scale);
  }

  /**
   * Língua de fogo (receita única do jogo): nasce rente ao chão, sobe, esfria (branco-amarelo → laranja → vermelho)
   * e encolhe, com o topo balançando (o Fx3D desenha a forma quando `tall` > 1). `cool` < 1 = chama mais fria.
   */
  tongue(x, y, size, up, life, cool = 1, z0 = 0) {
    this.add({
      k: 'fire', x, y, vx: rand(-12, 12), vy: rand(-12, 12),
      z: z0 + rand(2, 6), vz: up * rand(0.8, 1.1), vdrag: 1, buoy: up * 0.7,
      life, size, grow: -size * 1.1, gd: 0.3, drag: 2, cool, tall: FIRE_SHAPE.tall * rand(0.9, 1.15), color: '',
      turb: rand(50, 110), // balanço lateral irregular enquanto sobe (ver update)
      soot: this.plumes < 200 && size >= 8 && Math.random() < 0.07 ? 0.3 : 0, // de vez em quando a ponta apagada vira um fiapo de fuligem
    });
  }

  /**
   * Brasa de fogo: esfria de laranja a vermelho escuro e pisca (desenho: Fx3D.fireEmber). Metade sobe com o calor;
   * a outra metade sobe em arco, perde força e cai apagando.
   */
  fireEmber(x, y, z, vz, life, size = rand(3.5, 6.5), spread = 16) { // quem chama decide a quantidade (`count`)
    const falls = Math.random() < 0.5;
    this.add({
      k: 'ember', fire: 1, x, y, z, vz: falls ? vz * 1.3 : vz, vdrag: falls ? 0.3 : 0.5, buoy: falls ? 0 : 25, grav: falls ? rand(70, 140) : 0,
      vx: rand(-spread, spread), vy: rand(-spread, spread), life, size, color: '#ff8a2a', drag: 2, turb: 30,
    });
  }

  /** Gota de fogo que cai no chão e vira uma poça pequena de chama (~1 s). Quem chama decide a quantidade. */
  fireDrip(x, y, z, vx, vy, vz) {
    this.add({ k: 'ember', fire: 1, drip: 1, x, y, z, vx, vy, vz, vdrag: 0, grav: 650, life: 1.4, size: rand(4, 6), color: '#ff8a2a', drag: 0.5 });
  }

  /** Poça pequena de chama onde uma gota caiu: duas línguas baixas que duram ~1 s. */
  puddle(x, y) {
    this.tongue(x, y, rand(6, 9), rand(22, 40), rand(0.7, 1.1), 0.75);
    if (this.count(1)) this.tongue(x + rand(-5, 5), y + rand(-5, 5), rand(5, 7), rand(18, 30), rand(0.5, 0.8), 0.6);
  }

  /** Miolo de fogo da explosão roxa (Tank e torreta destruída): poucas bolas que sobem, línguas e brasas. Barato (~14 partículas). */
  fireBurst(x, y, k) {
    for (let i = this.count(5); i > 0; i--) {
      const a = rand(0, TAU), d = rand(0, 0.3) * 30 * k, s = rand(30, 110) * k;
      this.add({
        k: 'fire', x: x + Math.cos(a) * d, y: y + Math.sin(a) * d, vx: Math.cos(a) * s, vy: Math.sin(a) * s,
        z: rand(4, 14) * k, vz: rand(90, 170) * k, vdrag: 1.6, buoy: 80 * k,
        life: rand(0.35, 0.6), size: rand(10, 16) * k, grow: rand(70, 110) * k, gd: 2.6, drag: 3, color: '',
      });
    }
    for (let i = this.count(4); i > 0; i--) {
      const a = rand(0, TAU), d = rand(0, 0.4) * 26 * k;
      this.tongue(x + Math.cos(a) * d, y + Math.sin(a) * d, rand(9, 14) * k, rand(110, 190) * k, rand(0.45, 0.7));
    }
    for (let i = this.count(5); i > 0; i--) this.fireEmber(x + rand(-10, 10) * k, y + rand(-10, 10) * k, rand(6, 20) * k, rand(60, 150) * k, rand(0.7, 1.4), rand(4, 7), 40 * k);
    // o miolo laranja ilumina o chão por baixo do clarão roxo (e a poça de luz treme) e solta fagulhas de fogo em arco
    this.flash(x, y, 64 * k, 0.5, '#ff8a3a', 150 * k).flick = 1;
    for (let i = this.count(8); i > 0; i--) {
      const a = rand(0, TAU), s = rand(0.4, 1) * 380 * k;
      this.add({ k: 'spark', hot: 1, long: Math.random() < 0.3 ? 1 : 0, x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, z: rand(6, 18) * k, vz: rand(120, 320) * k, grav: 900, life: rand(0.4, 0.9), size: rand(1.3, 2.2), color: '#ffb35c', drag: 1.5 });
    }
    // raios curtos (arcos roxos do próprio Tank) saindo do centro
    for (let i = 0; i < 3; i++) {
      const a = rand(0, TAU), d = rand(30, 55) * k;
      this.bolt(x + Math.cos(a) * 6 * k, y + Math.sin(a) * 6 * k, x + Math.cos(a) * d, y + Math.sin(a) * d);
    }
  }

  /** Bolota de fumaça de explosão (respeita o limite; `delay` atrasa o nascimento). */
  plume(o) {
    if (this.plumes >= MAX_PLUMES || this.p.length >= MAX_PARTICLES) return;
    this.plumes++;
    o.k = 'plume';
    o.max = o.life;
    o.gd = 1.4;
    o.variant = (Math.random() * 4) | 0;
    o.rot = rand(0, TAU);
    o.spin = rand(-0.4, 0.4);
    o.wk = rand(0.7, 1.3);
    o.dens = o.dens ?? rand(0.88, 1);
    if (o.z === undefined) { o.z = 0; o.vz = 0; }
    this.p.push(o);
  }

  /** O fogo apagou: vira uma bolota de fuligem (fumaça escura) que continua subindo. */
  sootPuff(o) {
    const s = o.soot > 0 && o.soot < 1 ? o.soot : 1; // soot < 1: fiapo pequeno e curto (ponta de língua que apagou)
    this.plume({
      x: o.x, y: o.y, z: o.z, vx: o.vx * 0.4, vy: o.vy * 0.4, vz: o.vz * 0.8 + 40, vdrag: 0.9, buoy: 55,
      life: rand(3.4, 5) * (0.45 + 0.55 * s), size: Math.max(6, o.size * 0.9 * (0.55 + 0.45 * s)), grow: rand(18, 34) * (0.5 + 0.5 * s), drag: 1.8, delay: 0,
      dens: s < 1 ? 0.45 : undefined, dark: 1, color: '',
    });
  }

  /** Pedaços de terra e pedra jogados em arco (caem com sombra e deixam pontos no chão). */
  debris(x, y, n, R) {
    const cols = ['#3a2f26', '#4a3c2e', '#2b2622', '#5a4a38'];
    for (let i = this.count(n); i > 0; i--) {
      if (this.drops >= MAX_DROPS || this.p.length >= MAX_PARTICLES) return;
      const a = rand(0, TAU), s = rand(0.35, 1) * R * 2.1;
      this.drops++;
      this.p.push({
        k: 'drop', x: x + Math.cos(a) * 6, y: y + Math.sin(a) * 6, z: rand(4, 12), vz: rand(260, 520),
        vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 3, max: 3, size: rand(2.4, 5), color: cols[(Math.random() * cols.length) | 0], drag: 1.2,
      });
    }
  }

  /**
   * Explosão da granada, simulada na vertical: o fogo sobe, cresce e esfria (branco, amarelo, laranja, vermelho) e ao
   * apagar vira fuligem; a fumaça forma uma coluna que abre em cogumelo e se dissipa em ~8 s; faíscas com gravidade;
   * poeira que sobe; luz que treme e vai apagando; brasas e fiapos de fumaça ficam no chão por ~15 s.
   * (Terra voando, cratera e som: `Destruction.blastDirt`, `GameMap.crater`, `sfx.bigExplosion`.)
   */
  grenadeBlast(x, y, R = 150) {
    const k = R / 150;
    // abre espaço: se já há muita fumaça no ar, as mais antigas somem depressa
    if (this.plumes > MAX_PLUMES - 90) {
      for (const o of this.p) if (o.k === 'plume' && o.life / o.max < 0.6 && o.life > 0.5) o.life = 0.5;
    }
    // luz: estouro branco-quente, luz da bola de fogo (treme) e uma brasa que apaga devagar
    this.flash(x, y, R * 1.6, 0.4, '#fff0cf', R * 3.8);
    const fb = this.flash(x, y, R * 1.2, 1.1, '#ffa040', R * 3.1);
    fb.flick = 1;
    const gl = this.flash(x, y, R * 0.5, 9, '#6a3410', R * 2.3);
    gl.flick = 1;
    // bola de fogo em forma de cogumelo, em três partes (15 bolas no total, antes 13):
    // o pé rola pelo chão, a haste sobe estreita e a cabeça abre para os lados lá em cima
    const foot = Math.max(3, this.count(5));
    for (let i = 0; i < foot; i++) {
      const a = rand(0, TAU), d = rand(0, 0.35) * R, s = rand(120, 260) * k;
      this.add({
        k: 'fire', x: x + Math.cos(a) * d, y: y + Math.sin(a) * d, vx: Math.cos(a) * s, vy: Math.sin(a) * s,
        z: rand(4, 12) * k, vz: rand(30, 90) * k, vdrag: 1.6, buoy: 40 * k,
        life: rand(0.5, 0.8), size: rand(18, 28) * k, grow: rand(90, 150) * k, gd: 2.6, drag: 3.2, turb: 60, color: '',
      });
    }
    const fireStem = Math.max(3, this.count(5));
    for (let i = 0; i < fireStem; i++) {
      const a = rand(0, TAU), d = rand(0, 0.1) * R, s = rand(0, 25) * k;
      this.add({
        k: 'fire', x: x + Math.cos(a) * d, y: y + Math.sin(a) * d, vx: Math.cos(a) * s, vy: Math.sin(a) * s,
        z: rand(6, 16) * k, vz: rand(170, 260) * k, vdrag: 1.4, buoy: 150 * k,
        life: rand(0.55, 0.8), size: rand(18, 26) * k, grow: rand(60, 110) * k, gd: 2.6, drag: 3, delay: (i / fireStem) * 0.22,
        soot: 1, turb: 70, color: '',
      });
    }
    const fireCap = Math.max(3, this.count(5));
    for (let i = 0; i < fireCap; i++) {
      const a = (i / fireCap) * TAU + rand(-0.3, 0.3), s = rand(90, 170) * k;
      this.add({
        k: 'fire', x: x + Math.cos(a) * 8, y: y + Math.sin(a) * 8, vx: Math.cos(a) * s, vy: Math.sin(a) * s,
        z: rand(95, 125) * k, vz: rand(-10, 40) * k, vdrag: 1.5, buoy: 20 * k,
        life: rand(0.45, 0.7), size: rand(22, 32) * k, grow: rand(80, 130) * k, gd: 2.4, drag: 2.6, delay: rand(0.18, 0.34),
        soot: 1, turb: 50, color: '',
      });
    }
    this.add({ k: 'fire', x, y, vx: 0, vy: 0, z: 20 * k, vz: 60 * k, vdrag: 2, life: 0.24, size: 44 * k, grow: 280 * k, gd: 5, drag: 0, color: '' });
    // línguas que lambem a bola de fogo (a bola é redonda; as línguas dão a forma de chama)
    for (let i = this.count(7); i > 0; i--) {
      const a = rand(0, TAU), d = rand(0.1, 0.5) * R;
      this.tongue(x + Math.cos(a) * d, y + Math.sin(a) * d, rand(16, 26) * k, rand(120, 230) * k, rand(0.5, 0.95));
    }
    // faíscas: saem em todas as direções, sobem e caem com gravidade; as longas deixam rastro comprido
    for (let i = this.count(40); i > 0; i--) {
      const a = rand(0, TAU), s = rand(0.35, 1) * 600 * k;
      this.add({
        k: 'spark', hot: 1, long: Math.random() < 0.35 ? 1 : 0, x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, z: rand(8, 24), vz: rand(120, 480), grav: 900,
        life: rand(0.6, 1.4), size: rand(1.4, 2.6), color: '#ffb35c', drag: 1.3,
      });
    }
    // ondas de choque: anel de fogo, anel branco e uma frente fina que chega mais longe
    this.ring(x, y, 10, R, '#ffb35c', 0.45, 6);
    this.ring(x, y, 10, R * 0.7, '#ffffff', 0.25, 3);
    this.ring(x, y, 14, R * 1.35, '#ffe2b0', 0.3, 2);
    // poeira: sai em anel rente ao chão e sobe aos poucos
    const dust = Math.max(8, this.count(24));
    for (let i = 0; i < dust; i++) {
      const a = (i / dust) * TAU + rand(-0.15, 0.15), s = rand(260, 440) * k;
      this.add({
        k: 'dust', x: x + Math.cos(a) * 12, y: y + Math.sin(a) * 12, vx: Math.cos(a) * s, vy: Math.sin(a) * s,
        z: rand(2, 8), vz: rand(10, 40), buoy: 18, vdrag: 0.5,
        life: rand(0.8, 1.2), size: rand(10, 18) * k, grow: rand(40, 70) * k, gd: 2, drag: 3.2,
        variant: (Math.random() * 4) | 0, rot: rand(0, TAU), spin: rand(-0.6, 0.6), color: '',
      });
    }
    this.debris(x, y, 12, R);
    // nuvem rasteira empurrada para fora pelo choque
    for (let i = this.count(20); i > 0; i--) {
      const a = rand(0, TAU), d = rand(0, 0.25) * R, s = rand(90, 320) * k;
      this.plume({
        x: x + Math.cos(a) * d, y: y + Math.sin(a) * d, vx: Math.cos(a) * s, vy: Math.sin(a) * s, z: rand(4, 20), vz: rand(10, 50), vdrag: 1.5, buoy: 25,
        life: rand(4, 6.2), size: rand(26, 42) * k, grow: rand(28, 52) * k, drag: 2.4, delay: rand(0, 0.25), color: '',
      });
    }
    // coluna: bolotas que sobem uma depois da outra (o calor do fogo puxa a fumaça para cima)
    const stem = this.count(16);
    for (let i = 0; i < stem; i++) {
      const a = rand(0, TAU), d = rand(0, 0.12) * R, s = rand(5, 35) * k;
      this.plume({
        x: x + Math.cos(a) * d, y: y + Math.sin(a) * d, vx: Math.cos(a) * s, vy: Math.sin(a) * s, z: rand(4, 16), vz: rand(120, 210) * k, vdrag: 0.85, buoy: 70 * k,
        life: rand(5.5, 7.2), size: rand(30, 46) * k, grow: rand(20, 34) * k, drag: 2, delay: (i / stem) * 0.8 + rand(0, 0.1), dark: 1, color: '',
      });
    }
    // cabeça do cogumelo: a fumaça chega ao topo, perde a força e abre para os lados
    const cap = this.count(18);
    for (let i = 0; i < cap; i++) {
      const a = (i / cap) * TAU + rand(-0.2, 0.2), s = rand(30, 90) * k;
      this.plume({
        x: x + rand(-8, 8), y: y + rand(-8, 8), vx: Math.cos(a) * s, vy: Math.sin(a) * s, z: rand(120, 190) * k, vz: rand(-5, 25) * k, vdrag: 1.2, buoy: 20 * k,
        life: rand(6.5, 8.4), size: rand(34, 52) * k, grow: rand(26, 44) * k, drag: 1.4, delay: rand(0.7, 1.4), dark: 1, color: '',
      });
    }
    // brasas e fiapos de fumaça ficam no chão por um tempo
    if (this.emitters.length > 5) this.emitters.shift();
    this.emitters.push({ x, y, R, t: 0, dur: 15, accS: 0, accE: 0, accF: 0 });
  }

  /** Brasas e fumaça fininha que sobram depois de uma explosão (diminuem até apagar). */
  updateEmitters(dt) {
    const E = this.emitters;
    for (let i = E.length - 1; i >= 0; i--) {
      const e = E[i];
      e.t += dt;
      if (e.t >= e.dur) { E.splice(i, 1); continue; }
      const f = 1 - e.t / e.dur;
      e.accS += 2.6 * f * dt;
      e.accE += 5 * f * dt;
      while (e.accS >= 1) {
        e.accS -= 1;
        if (this.count(1) === 0) continue;
        const a = rand(0, TAU), d = rand(0, 0.45) * e.R;
        this.plume({
          x: e.x + Math.cos(a) * d, y: e.y + Math.sin(a) * d, vx: rand(-6, 6), vy: rand(-6, 6), z: rand(2, 8), vz: rand(25, 55), vdrag: 0.5, buoy: 14,
          life: rand(3.2, 4.6), size: rand(8, 14), grow: rand(8, 14), drag: 1.5, delay: 0, dens: 0.5, color: '',
        });
      }
      while (e.accE >= 1) {
        e.accE -= 1;
        if (this.count(1) === 0) continue;
        const a = rand(0, TAU), d = rand(0, 0.5) * e.R;
        this.fireEmber(e.x + Math.cos(a) * d, e.y + Math.sin(a) * d, rand(1, 5), rand(15, 50), rand(0.7, 1.6), rand(4, 8), 14);
      }
      // chamas pequenas no chão que ainda queima, só nos primeiros ~9 s
      e.accF += 4.2 * Math.max(0, f - 0.4) / 0.6 * dt;
      while (e.accF >= 1) {
        e.accF -= 1;
        if (this.count(1) === 0) continue;
        const a = rand(0, TAU), d = rand(0, 0.45) * e.R;
        this.tongue(e.x + Math.cos(a) * d, e.y + Math.sin(a) * d, rand(7, 11) * (e.R / 150), rand(45, 75), rand(0.4, 0.7), 0.85);
      }
    }
  }

  bolt(x0, y0, x1, y1, color = '#b9a8ff') {
    const pts = [[x0, y0]];
    const segs = 7, dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;
    for (let i = 1; i < segs; i++) {
      const t = i / segs, j = rand(-1, 1) * Math.min(18, len * 0.12);
      pts.push([x0 + dx * t + nx * j, y0 + dy * t + ny * j]);
    }
    pts.push([x1, y1]);
    this.bolts.push({ pts, life: 0.14, max: 0.14, color });
  }

  number(x, y, val, crit, color = null) {
    if (!settings.damageNumbers) return;
    if (this.numbers.length > 140) this.numbers.shift();
    this.numbers.push({ x: x + rand(-6, 6), y, vx: rand(-25, 25), vy: crit ? -95 : -75, life: 0.75, max: 0.75, text: crit ? `${val}!` : String(val), crit, color });
  }

  /** Jato de fogo da torreta: partículas aditivas dentro do cone. */
  flameJet(x, y, ang, n, half, range) {
    // Lança-chamas em três partes (~0,7 n partículas por quadro, antes 0,85 n, e 1 quadrado por partícula em vez de 2):
    // 1) fio de fogo líquido: fino, rápido e quente, de bolas duras que crescem pelo caminho
    for (let i = this.count(n * 0.3); i > 0; i--) {
      const a = ang + rand(-half, half) * 0.22;
      const s = rand(520, 700);
      this.add({
        k: 'flame', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s,
        z: rand(10, 13), vz: rand(-2, 6), buoy: rand(20, 50), vdrag: 0.5,
        life: (range / s) * rand(0.8, 1), size: rand(4, 6), grow: rand(40, 64), drag: 0, color: '',
      });
    }
    // 2) corpo: línguas recortadas que abrem em cone e sobem perto do fim
    for (let i = this.count(n * 0.3); i > 0; i--) {
      const a = ang + rand(-half, half) * rand(0.2, 1);
      const s = rand(380, 600);
      this.add({
        k: 'flame', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s,
        z: rand(9, 13), vz: rand(-4, 8), buoy: rand(40, 110), vdrag: 0.5, // sai rente ao bocal e vai subindo no fim do jato
        life: (range / s) * rand(0.7, 1), size: rand(5, 9), grow: rand(34, 62), drag: 0, tall: 1.6, sway: 0.8, turb: 80, color: '',
      });
    }
    // 3) leque: o fogo bate no fim do alcance e se espalha para os lados, mais lento e mais alto
    for (let i = this.count(n * 0.1); i > 0; i--) {
      const a = ang + rand(-half, half) * rand(0.5, 1.15), d = rand(0.6, 0.95) * range;
      const s = rand(60, 140);
      this.add({
        k: 'flame', x: x + Math.cos(ang) * d, y: y + Math.sin(ang) * d, vx: Math.cos(a) * s, vy: Math.sin(a) * s,
        z: rand(11, 18), vz: rand(10, 30), buoy: rand(90, 160), vdrag: 0.6,
        life: rand(0.3, 0.55), size: rand(8, 12), grow: rand(50, 90), drag: 2, tall: 1.8, sway: 1, turb: 110, color: '',
      });
    }
    // gotas de fogo líquido que caem em arco e viram poças de chama no chão (~6 por segundo, n/300 = dt)
    if (Math.random() < (n / 300) * 6 && this.count(1) > 0) {
      const d = rand(0.35, 0.95) * range, a = ang + rand(-half, half) * 0.8;
      this.fireDrip(x + Math.cos(a) * d, y + Math.sin(a) * d, rand(14, 24), Math.cos(ang) * rand(20, 70), Math.sin(ang) * rand(20, 70), rand(20, 110));
    }
    // brasas que sobem do meio do jato e um sopro de fumaça no fim do alcance
    if (Math.random() < 0.015 * n && this.count(1) > 0) {
      const d = rand(0.3, 0.95) * range, a = ang + rand(-half, half) * 0.7;
      this.fireEmber(x + Math.cos(a) * d, y + Math.sin(a) * d, rand(10, 22), rand(30, 80), rand(0.6, 1.2), rand(3.5, 6), 22);
    }
    if (Math.random() < 0.12) {
      const d = rand(0.6, 0.95) * range, a = ang + rand(-half, half) * 0.6;
      this.add({ k: 'smoke', x: x + Math.cos(a) * d, y: y + Math.sin(a) * d, vx: Math.cos(ang) * 40, vy: Math.sin(ang) * 40, life: rand(0.5, 0.9), size: rand(5, 9), color: '#2a2c33', drag: 2 });
    }
  }

  /**
   * Fagulha que sobe de um zumbi queimando. A chama presa ao corpo é desenhada direto do estado do zumbi
   * (`Fx3D.burningZombies`, sem partículas); aqui só saem brasas, e `r` (raio) dá a altura em que nascem.
   */
  flameBit(x, y, r = 15) {
    if (this.count(1) === 0) return;
    if (Math.random() < 0.35) { // fagulha que sai em arco e cai
      this.add({ k: 'spark', hot: 1, x, y, vx: rand(-45, 45), vy: rand(-45, 45), z: r * rand(1, 2.2), vz: rand(90, 210), grav: 700, life: rand(0.45, 0.85), size: rand(1.2, 2), color: '#ffb35c', drag: 1.2 });
      return;
    }
    this.fireEmber(x, y, r * rand(0.9, 2), rand(30, 70), rand(0.5, 1), rand(3, 5.5), 18);
  }

  text(x, y, text, color) {
    this.numbers.push({ x, y, vx: 0, vy: -60, life: 1.1, max: 1.1, text, crit: true, color });
  }

  update(dt) {
    const p = this.p;
    this.t += dt;
    updateMuzzle(dt); // clarões do cano e rastro das balas (js/muzzle.js)
    updateCardFx(dt); // traço do ricochete e ressurreição (js/cardfx.js)
    const gs = gust01(this.t); // rajada de vento do fogo (a mesma que inclina as chamas no Fx3D)
    for (let i = p.length - 1; i >= 0; i--) {
      const o = p[i];
      if (o.delay > 0) { o.delay -= dt; continue; } // ainda não nasceu
      o.life -= dt;
      if (o.k === 'drop') {
        o.vz -= GRAVITY * dt;
        o.z += o.vz * dt;
        if (o.z <= 0 && o.bounce && o.vz < -70 && o.life > 0) { // caco de sangue: quica no chão (cada quique perde força)
          o.z = 0.5; o.vz *= -o.bounce; o.bounce *= 0.55; o.vx *= 0.6; o.vy *= 0.6;
        } else if (o.z <= 0 || o.life <= 0) {
          if (this.ground) this.ground.drip(o.x, o.y, o.size, o.color);
          this.drops--;
          p[i] = p[p.length - 1];
          p.pop();
          continue;
        }
      }
      if (o.life <= 0) {
        if (o.k === 'plume') this.plumes--;
        else if (o.k === 'fire' && o.soot) this.sootPuff(o);
        else if (o.k === 'bray') this.rayStain(o);
        p[i] = p[p.length - 1];
        p.pop();
        continue;
      }
      if (o.drag) {
        const k = Math.exp(-o.drag * dt);
        o.vx *= k;
        o.vy *= k;
      }
      if (o.k === 'plume') {
        o.x += WIND.x * o.wk * dt;
        o.y += WIND.y * o.wk * dt;
        if (o.buoy) o.buoy *= Math.exp(-0.7 * dt); // a fumaça esfria e perde a subida
      }
      // movimento vertical (altura z): empuxo do calor, gravidade e arrasto
      if (o.vz !== undefined && o.k !== 'drop') {
        if (o.buoy) o.vz += o.buoy * dt;
        if (o.grav) o.vz -= o.grav * dt;
        if (o.vdrag) o.vz *= Math.exp(-o.vdrag * dt);
        o.z += o.vz * dt;
        if (o.z < 0) {
          o.z = 0; o.vz = 0;
          if (o.grav) { o.vx *= 0.5; o.vy *= 0.5; }
          if (o.drip) { o.drip = 0; o.life = 0.001; this.puddle(o.x, o.y); } // a gota de fogo caiu: vira poça de chama
        }
      }
      if (o.k === 'fire' || o.k === 'flame' || o.fire) {
        // vento e turbulência: o fogo é empurrado pela rajada (mais forte no alto) e balança de lado enquanto sobe
        const zf = Math.min(1.3, (o.z || 0) / FIRE_TUNE.windRef);
        o.x += gs * FIRE_TUNE.windPush * zf * dt;
        o.y -= gs * FIRE_TUNE.windPush * 0.42 * zf * dt;
        if (o.turb) {
          const ph = o.ph || 0;
          o.vx += (Math.sin(this.t * 9 + ph) + 0.6 * Math.sin(this.t * 23 + ph * 1.7)) * o.turb * dt;
          o.vy += (Math.cos(this.t * 7.3 + ph * 1.3) + 0.6 * Math.cos(this.t * 19 + ph)) * o.turb * dt;
        }
      }
      o.x += o.vx * dt;
      o.y += o.vy * dt;
      if (o.k === 'shell') o.rot += o.spin * dt;
      else if (o.k === 'smoke') o.size += dt * 16;
      else if (o.k === 'flame') o.size += o.grow * dt;
      else if (o.k === 'plume' || o.k === 'dust' || o.k === 'fire') {
        o.size += o.grow * dt;
        o.grow *= Math.exp(-o.gd * dt);
        if (o.spin) o.rot += o.spin * dt;
      }
    }
    this.updateEmitters(dt);
    for (let i = this.numbers.length - 1; i >= 0; i--) {
      const n = this.numbers[i];
      n.life -= dt;
      if (n.life <= 0) { this.numbers.splice(i, 1); continue; }
      n.x += n.vx * dt;
      n.y += n.vy * dt;
      n.vy = damp(n.vy, -8, 3, dt);
      n.vx = damp(n.vx, 0, 4, dt);
    }
    for (const list of [this.bolts, this.flashes]) {
      for (let i = list.length - 1; i >= 0; i--) {
        list[i].life -= dt;
        if (list[i].life <= 0) list.splice(i, 1);
      }
    }
  }

  drawNumbers(ctx) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    for (const n of this.numbers) {
      const t = 1 - n.life / n.max;
      const pop = t < 0.15 ? 1 + ((0.15 - t) / 0.15) * 0.7 : 1;
      ctx.globalAlpha = n.life < 0.25 ? n.life / 0.25 : 1;
      const size = (n.crit ? 21 : 15) * pop;
      ctx.font = `700 ${size}px ${FONT}`;
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(8,6,14,0.85)';
      ctx.strokeText(n.text, n.x, n.y);
      ctx.fillStyle = n.color || (n.crit ? '#ffd84e' : '#ffffff');
      ctx.fillText(n.text, n.x, n.y);
    }
    ctx.globalAlpha = 1;
  }
}
