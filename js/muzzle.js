import { settings, PARTICLE_MUL } from './settings.js';

/**
 * Clarão do cano (sprite sheet "SMG burst" do pixelfx.io, em assets/fx/) e rastro de brasa e fumaça das balas.
 * Só aparência: nada aqui muda dano, cadência, alcance ou regras.
 *
 * Desenho em 2D por cima da cena 3D (Game.render), no espaço de tela, sem shader:
 *  - sprite: `drawImage` de um quadro da grade, girado para a direção do tiro, sem suavização (pixels duros);
 *  - rastro: quadradinhos de brasa (amarelo, laranja, vermelho escuro) e de fumaça cinza clara, soltos pelas balas.
 * Tudo usa o tempo de jogo (`updateMuzzle(dt)` é chamado por `Effects.update`), então congela na pausa.
 *
 * Orientação do sprite (112 x 72 px por quadro): o jato aponta para a ESQUERDA e a fumaça sobe para a direita.
 * A saída do cano fica em (OX, OY) no quadro, perto da ponta de trás do jato (o brilho laranja fica à frente dela).
 */

const SHEET_URL = 'assets/fx/muzzle-smg.png';
const META_URL = 'assets/fx/muzzle-smg.json';
const OX = 72, OY = 40;            // ponto do quadro onde o cano fica (pixels do sprite)
const JET_WORLD = 64;              // comprimento alvo do clarão no mundo (unidades); o jato tem ~30 px no sprite
const JET_PX = 30;
const STRONG_COLS = [0, 3];        // colunas (módulo 5) dos quadros fortes: o padrão se repete a cada 5 quadros
const MAX_INST = 6;                // clarões vivos ao mesmo tempo
const FRAMES_BY_LEVEL = { high: 7, medium: 5, low: 4 };

// grade padrão, caso o JSON não carregue (a imagem ainda funciona)
let frames = null;                 // [{ x, y, w, h }]
let fps = 30;
let starts = [0, 3, 5, 8, 10, 13, 15, 18, 20, 23, 25, 28];
let sheet = null;                  // imagem do sprite sheet
let tinted = null;                 // cópia azulada (clarão do drone), ou null
let hotSheet = null;               // cópia mais quente, amarelo-alaranjada (Balas Incendiárias), ou null
let ready = false;

function defaultFrames() {
  const out = [];
  for (let i = 0; i < 30; i++) out.push({ x: (i % 5) * 112, y: Math.floor(i / 5) * 72, w: 112, h: 72 });
  return out;
}

/** Carrega o sprite e a grade. Nunca lança erro: se falhar, `muzzleReady()` fica falso e o clarão antigo continua. */
export async function loadMuzzle() {
  frames = defaultFrames();
  try {
    const r = await fetch(META_URL);
    if (r.ok) {
      const j = await r.json();
      if (Array.isArray(j.frames) && j.frames.length) {
        frames = j.frames.map((f) => ({ x: f.frame.x, y: f.frame.y, w: f.frame.w, h: f.frame.h }));
        const px = j.meta && j.meta.pixelfx;
        if (px && px.fps > 0) fps = px.fps;
        const cols = (px && px.columns) || 5;
        starts = [];
        for (let i = 0; i < frames.length; i++) if (STRONG_COLS.includes(i % cols)) starts.push(i);
      }
    }
  } catch { /* usa a grade padrão */ }
  try {
    const img = new Image();
    img.src = SHEET_URL;
    await img.decode();
    sheet = img;
    ready = true;
  } catch { ready = false; return false; }
  try { // cópia com vermelho e azul trocados: laranja vira azul-ciano (clarão do drone)
    const cv = document.createElement('canvas');
    cv.width = sheet.naturalWidth; cv.height = sheet.naturalHeight;
    const g = cv.getContext('2d');
    g.drawImage(sheet, 0, 0);
    const d = g.getImageData(0, 0, cv.width, cv.height), p = d.data;
    for (let i = 0; i < p.length; i += 4) { const r = p[i]; p[i] = p[i + 2]; p[i + 2] = r; }
    g.putImageData(d, 0, 0);
    tinted = cv;
  } catch { tinted = null; }
  try { // cópia mais quente: mais verde e menos azul, o laranja vira amarelo-alaranjado (tiro incendiário)
    const cv = document.createElement('canvas');
    cv.width = sheet.naturalWidth; cv.height = sheet.naturalHeight;
    const g = cv.getContext('2d');
    g.drawImage(sheet, 0, 0);
    const d = g.getImageData(0, 0, cv.width, cv.height), p = d.data;
    for (let i = 0; i < p.length; i += 4) { p[i + 1] = Math.min(255, p[i + 1] * 1.15 + 6); p[i + 2] = p[i + 2] * 0.55; }
    g.putImageData(d, 0, 0);
    hotSheet = cv;
  } catch { hotSheet = null; }
  return true;
}

export function muzzleReady() { return ready; }

/* ---------------- clarões do cano ---------------- */

const inst = [];
for (let i = 0; i < MAX_INST; i++) inst.push({ on: false, t: 0, f0: 0, n: 7, owner: null, dx: 0, dy: 0, x: 0, y: 0, h: 19, cx: 1, cy: 0, scale: 1, tint: false });
let skip = 0; // alterna os tiros em Partículas: Baixa
const _s = { x: 0, y: 0, depth: 0 };

/**
 * Toca um clarão no cano. `x, y` = ponto de saída no mundo, `ang` = direção do tiro, `scale` = tamanho relativo,
 * `tint` = true para o azul-ciano ou 2 para o tom quente (bala incendiária), `owner` = quem segura a arma (o clarão acompanha ele), `h` = altura do cano.
 * Devolve false se o sprite não está disponível (quem chamou usa o clarão antigo).
 */
export function spawnMuzzle(x, y, ang, scale = 1, tint = false, owner = null, h = 19) {
  if (!ready) return false;
  const lv = settings.particles;
  if (lv === 'low' && (skip ^= 1)) return true; // Baixa: um tiro em cada dois (a luz do cano continua)
  let o = null;
  for (const q of inst) if (!q.on) { o = q; break; }
  if (!o) { o = inst[0]; for (const q of inst) if (q.t > o.t) o = q; } // lotado: reaproveita a mais velha
  o.on = true; o.t = 0;
  o.f0 = starts[(Math.random() * starts.length) | 0];
  o.n = FRAMES_BY_LEVEL[lv] || 7;
  o.owner = owner;
  if (owner) { o.dx = x - owner.x; o.dy = y - owner.y; }
  o.x = x; o.y = y; o.h = h;
  o.cx = Math.cos(ang); o.cy = Math.sin(ang);
  o.scale = scale; o.tint = tint === 2 ? (hotSheet ? 2 : 0) : (tint && tinted ? 1 : 0);
  return true;
}

/* ---------------- rastro de brasa e fumaça das balas ---------------- */

const MAX_BITS = 192;
const TRAIL_STEP = 36;     // distância entre dois pontos do rastro (unidades)
const TRAIL_FROM = 26;     // não solta nada colado no cano (o clarão cobre)
const TRAIL_LEN = 330;     // o rastro só vale nos primeiros 330 de voo
const bx = new Float32Array(MAX_BITS), by = new Float32Array(MAX_BITS), bh = new Float32Array(MAX_BITS);
const bvx = new Float32Array(MAX_BITS), bvy = new Float32Array(MAX_BITS), bvh = new Float32Array(MAX_BITS);
const bl = new Float32Array(MAX_BITS), bm = new Float32Array(MAX_BITS), bs = new Float32Array(MAX_BITS);
const bk = new Uint8Array(MAX_BITS); // 0 = brasa, 1 = fumaça
let nb = 0;

function mul() { return PARTICLE_MUL[settings.particles] ?? 1; }

function addBit(k, x, y, h, vx, vy, vh, life, size) {
  if (nb >= MAX_BITS) return;
  bk[nb] = k; bx[nb] = x; by[nb] = y; bh[nb] = h; bvx[nb] = vx; bvy[nb] = vy; bvh[nb] = vh; bl[nb] = bm[nb] = life; bs[nb] = size;
  nb++;
}

/**
 * Solta brasas e fiapos de fumaça atrás das balas (chamar uma vez por quadro, com o dt de jogo, ANTES de mover as balas
 * ou depois, tanto faz). Cada bala guarda em `b.tr` a distância andada desde o último ponto do rastro.
 * Por tiro (Alta): ~8 brasas e ~2 fiapos de fumaça; o aliado solta ~60% disso. Média ~55%, Baixa ~25% e sem fumaça.
 */
export function trailBullets(dt, bullets) {
  if (!ready) return;
  const m = mul();
  for (let i = 0; i < bullets.length; i++) {
    const b = bullets[i];
    if (b.sx === undefined || b.tr === undefined) continue;
    const d = Math.hypot(b.x - b.sx, b.y - b.sy);
    if (d > TRAIL_LEN) continue;
    const sp = Math.hypot(b.vx, b.vy) || 1;
    b.tr += sp * dt;
    if (d < TRAIL_FROM) { b.tr = 0; continue; }
    const ux = b.vx / sp, uy = b.vy / sp;
    while (b.tr >= TRAIL_STEP) {
      b.tr -= TRAIL_STEP;
      const k = b.bot ? 0.6 : 1;
      const px = b.x - ux * b.tr, py = b.y - uy * b.tr;
      if (Math.random() < m * k * (b.inc ? 1.5 : 1)) { // brasa: amarelo que esfria, cai um pouco e se apaga (incendiária: mais laranja e mais brasas)
        addBit(b.inc ? 2 : 0, px + (Math.random() - 0.5) * 3, py + (Math.random() - 0.5) * 3, 19 + (Math.random() - 0.5) * 3,
          -ux * 30 + (Math.random() - 0.5) * 70, -uy * 30 + (Math.random() - 0.5) * 70, 15 + Math.random() * 20,
          0.16 + Math.random() * 0.16, 2);
      }
      if (m > 0.4 && Math.random() < 0.3 * k) { // fiapo de fumaça: curto, sobe e cresce
        addBit(1, px, py, 19, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, 26 + Math.random() * 10,
          0.32 + Math.random() * 0.18, 3);
      }
    }
  }
}

/* ---------------- tempo e limpeza ---------------- */

/** Avança clarões e rastro (tempo de jogo). Chamado por `Effects.update`. */
export function updateMuzzle(dt) {
  for (const o of inst) {
    if (!o.on) continue;
    o.t += dt;
    if (o.t >= o.n / fps) o.on = false;
  }
  const kd = Math.exp(-3 * dt);
  for (let i = nb - 1; i >= 0; i--) {
    bl[i] -= dt;
    if (bl[i] <= 0) { // remove trocando pelo último
      nb--;
      if (i !== nb) {
        bk[i] = bk[nb]; bx[i] = bx[nb]; by[i] = by[nb]; bh[i] = bh[nb]; bvx[i] = bvx[nb]; bvy[i] = bvy[nb]; bvh[i] = bvh[nb];
        bl[i] = bl[nb]; bm[i] = bm[nb]; bs[i] = bs[nb];
      }
      continue;
    }
    bx[i] += bvx[i] * dt; by[i] += bvy[i] * dt; bh[i] += bvh[i] * dt;
    bvx[i] *= kd; bvy[i] *= kd;
    if (bk[i] !== 1) { bvh[i] -= 130 * dt; if (bh[i] < 1) { bh[i] = 1; bvh[i] = 0; } } // brasas (0 e 2) caem
  }
}

/** Zera clarões e rastro (nova partida, título). */
export function clearMuzzle() {
  for (const o of inst) { o.on = false; o.owner = null; }
  nb = 0;
}

/* ---------------- desenho ---------------- */

const EMBER = ['#b8421a', '#ff9a24', '#ffe08a']; // vermelho escuro, laranja, amarelo-claro (frio -> quente)
const EMBER_HOT = ['#c8260a', '#ff6414', '#ffb02a']; // brasas das balas incendiárias: mais laranja

/** Desenha rastro e clarões por cima da cena, no espaço de tela (ctx já com a escala do dispositivo). */
export function drawMuzzle(ctx, cam) {
  if (!ready) return;
  const vw = cam.vw, vh = cam.vh;
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  // rastro das balas: fumaça por baixo, brasas por cima
  for (let pass = 0; pass < 2 && nb > 0; pass++) {
    if (pass === 0) ctx.fillStyle = '#c4c8d2';
    for (let i = 0; i < nb; i++) {
      if ((bk[i] === 1) !== (pass === 0)) continue; // passada 0 = fumaça (bk 1), passada 1 = brasas (bk 0 normal, 2 incendiária)
      const a = bl[i] / bm[i];
      const p = cam.worldToScreen(bx[i], by[i], bh[i], _s);
      if (p.x < -10 || p.y < -10 || p.x > vw + 10 || p.y > vh + 10) continue;
      let sz;
      if (pass === 1) {
        const pal = bk[i] === 2 ? EMBER_HOT : EMBER;
        ctx.fillStyle = a > 0.66 ? pal[2] : a > 0.33 ? pal[1] : pal[0];
        ctx.globalAlpha = Math.min(1, a * 2);
        sz = 2;
      } else {
        ctx.globalAlpha = a * 0.34;
        sz = Math.round(bs[i] + (1 - a) * 3);
      }
      ctx.fillRect(Math.round(p.x - sz / 2), Math.round(p.y - sz / 2), sz, sz);
    }
  }
  // clarões do cano
  for (const o of inst) {
    if (!o.on) continue;
    const dur = o.n / fps, k = o.t / dur;
    const fi = (o.f0 + Math.min(o.n - 1, Math.floor(o.t * fps))) % frames.length, f = frames[fi];
    let wx = o.x, wy = o.y;
    if (o.owner) { wx = o.owner.x + o.dx; wy = o.owner.y + o.dy; }
    const p = cam.worldToScreen(wx, wy, o.h, _s);
    if (p.x < -200 || p.y < -200 || p.x > vw + 200 || p.y > vh + 200) continue;
    // ângulo do tiro na tela (o chão é achatado pela inclinação da câmera)
    const a = Math.atan2(o.cy * cam.sinT, o.cx);
    // tamanho: pixels do sprite com número inteiro de pixels de tela (3 = um pixel da cena)
    const s = Math.max(o.scale < 1 ? 1 : 2, Math.min(4, Math.round((JET_WORLD / JET_PX) * cam.zoom * o.scale)));
    ctx.globalAlpha = k < 0.55 ? 1 : Math.max(0, (1 - k) / 0.45); // some com fade no fim
    ctx.save();
    ctx.translate(Math.round(p.x), Math.round(p.y));
    // o jato do sprite aponta para a esquerda e a fumaça sobe: à direita espelha, à esquerda só gira; a fumaça fica sempre em cima
    if (Math.cos(a) >= 0) { ctx.rotate(a); ctx.scale(-s, s); } else { ctx.rotate(a - Math.PI); ctx.scale(s, s); }
    ctx.drawImage(o.tint === 2 ? hotSheet : o.tint === 1 ? tinted : sheet, f.x, f.y, f.w, f.h, -OX, -OY, f.w, f.h);
    ctx.restore();
  }
  ctx.restore();
}
