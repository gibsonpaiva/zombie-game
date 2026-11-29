import * as THREE from '../vendor/three/three.module.js';
import { settings } from '../settings.js';
import { LAMP_I, HALO_I } from './lights3d.js';

/**
 * Chuva: riscos finos e diagonais (de cima-direita para baixo-esquerda na tela) que caem numa caixa em volta
 * da área visível, mais pontinhos de respingo no chão. Só aparência, nada disso entra na simulação.
 *
 * Custo: 2 desenhos (um LineSegments e um Points), no máximo 900 riscos e 300 respingos, nenhum Effects e nenhuma
 * atualização por risco: as posições saem do vertex shader a partir de buffers estáticos e de um relógio (uPhase).
 * Cada risco é uma linha de 1 px da cena (a cena é desenhada a 1/3 da tela e ampliada sem suavizar), então fica
 * em pixel duro. O brilho vem da lanterna, do halo do jogador e das luzes de ponto (iluminação feita no shader, sem
 * mexer nas 8 luzes). Perto de fogo e de luz vermelha o risco fica alaranjado ou avermelhado.
 *
 * O relógio é o `game.fog.t`, que para na pausa (a chuva congela junto com o jogo) e não reinicia entre partidas.
 */
export const RAIN = {
  streaks: 900,      // riscos alocados (o menu Partículas e o tamanho da tela escolhem quantos desenhar)
  splashes: 300,     // respingos alocados
  pxPerStreak: 370,  // px da cena por risco (640 x 360 -> ~620 riscos)
  minStreaks: 220,
  height: 230,       // altura da caixa de chuva (unidades do mundo)
  len: 46,           // comprimento médio do risco no mundo (a tela vê ~14 px na parte visível, a cauda some em degraus)
  slant: 0.3,        // deslocamento horizontal por unidade de queda, sem vento (~30 graus na tela)
  slantGust: 0.2,    // a mais na rajada (~42 graus na tela)
  fallGust: 0.35,    // a rajada acelera a queda em até 35%
  mul: { high: 1, medium: 0.6, low: 0.3 }, // por menu Partículas
  // O relógio do shader volta a zero a cada `wrapT` s (a fase em float perderia precisão depois de horas). Os ciclos por
  // segundo são múltiplos de 1/20, então `wrapT * ciclos` é inteiro; o shader soma `uWrap * ciclos * 20` à semente (k,
  // módulo 1024) e a chuva não dá salto na volta.
  wrapT: 20,
};

// cor base do risco, opacidade base e tom da lanterna por iluminação (mais forte à noite, mais fraca de dia)
const MOOD = {
  night: { base: '#9bb2e4', alpha: 0.52, lamp: '#dbe9ff' },
  dusk: { base: '#b9c4de', alpha: 0.4, lamp: '#e2e8f5' },
  day: { base: '#b9c8dc', alpha: 0.34, lamp: '#f2f5fa' },
};

const LIGHT_GLSL = `
uniform vec3 uLampPos;
uniform vec3 uLampDir;
uniform vec2 uLampCos;
uniform float uLampK;
uniform vec4 uHalo;
uniform vec4 uPL[8];
uniform vec3 uPC[8];
float rainHash(float n) {
  n = fract(n * 0.1031);
  n *= n + 33.33;
  n *= n + n;
  return fract(n);
}
vec4 rainLit(vec3 w) {
  vec3 lv = w - uLampPos;
  float ld = max(length(lv), 1.0);
  float cs = dot(lv / ld, uLampDir);
  float cone = smoothstep(uLampCos.x, uLampCos.y, cs) * (1.0 - smoothstep(420.0, 780.0, ld)) * uLampK;
  float halo = (1.0 - smoothstep(30.0, 250.0, distance(w, uHalo.xyz))) * uHalo.w;
  vec3 pc = vec3(0.0);
  for (int i = 0; i < 8; i++) {
    float f = clamp(1.0 - distance(w, uPL[i].xyz) / max(uPL[i].w, 1.0), 0.0, 1.0);
    pc += uPC[i] * (f * f);
  }
  return vec4(pc, clamp(cone + halo, 0.0, 1.5));
}`;

const STREAK_VERT = `
uniform float uPhase;
uniform float uWrap;
uniform vec4 uBox;
uniform float uH;
uniform float uSlant;
uniform float uLen;
uniform float uAlpha;
uniform vec3 uBase;
uniform vec3 uLampCol;
${LIGHT_GLSL}
attribute vec4 aA;
varying vec4 vColor;
void main() {
  float cyc = aA.x + uPhase * aA.y;
  float k = mod(floor(cyc) + uWrap * floor(aA.y * 20.0 + 0.5), 1024.0);
  float u = fract(cyc);
  float fx = fract(position.x + rainHash(position.x * 91.7 + position.y * 13.3 + k * 0.731));
  float fz = fract(position.y + rainHash(position.y * 57.9 + position.x * 7.1 + k * 1.137 + 3.0));
  float wx = uBox.x + mod(fx * uBox.z - uBox.x, uBox.z) - uSlant * uH * u;
  float wz = uBox.y + mod(fz * uBox.w - uBox.y, uBox.w);
  float y = max(uH * (1.0 - u), 0.4);
  float len = uLen * aA.z * inversesqrt(1.0 + uSlant * uSlant);
  vec3 w = vec3(wx + position.z * uSlant * len, y + position.z * len, wz);
  vec4 L = rainLit(vec3(wx, y, wz));
  float lit = L.a;
  vec3 rgb = mix(uBase, uLampCol, clamp(lit, 0.0, 1.0) * 0.85) * (0.75 + 0.25 * aA.w) + L.rgb;
  float a = uAlpha * aA.w * (1.0 + 2.4 * lit) + 0.45 * dot(L.rgb, vec3(0.33));
  a *= smoothstep(0.0, 0.1, u);
  a *= (position.z > 0.5) ? 0.12 : 1.0;
  vColor = vec4(rgb, clamp(a, 0.0, 0.95));
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;

const SPLASH_VERT = `
uniform float uPhase;
uniform float uWrap;
uniform vec4 uBox;
uniform float uAlpha;
uniform vec3 uBase;
uniform vec3 uLampCol;
${LIGHT_GLSL}
attribute vec2 aB;
varying vec4 vColor;
void main() {
  float cyc = position.z + uPhase * aB.x;
  float k = mod(floor(cyc) + uWrap * floor(aB.x * 20.0 + 0.5), 1024.0);
  float u = fract(cyc);
  float fx = fract(position.x + rainHash(position.x * 71.3 + position.y * 19.7 + k * 0.913));
  float fz = fract(position.y + rainHash(position.y * 43.1 + position.x * 5.3 + k * 1.291 + 7.0));
  float wx = uBox.x + mod(fx * uBox.z - uBox.x, uBox.z);
  float wz = uBox.y + mod(fz * uBox.w - uBox.y, uBox.w);
  vec3 w = vec3(wx, 1.2, wz);
  vec4 L = rainLit(w);
  float life = 1.0 - smoothstep(0.0, 0.22, u);
  float lit = L.a + dot(L.rgb, vec3(0.33));
  float a = uAlpha * 1.5 * aB.y * (0.15 + 2.2 * lit) * life;
  vec3 rgb = mix(uBase, vec3(1.0), 0.5) + L.rgb;
  vColor = vec4(rgb, clamp(a, 0.0, 0.95));
  gl_PointSize = (u < 0.1) ? 2.0 : 1.0;
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;

const RAIN_FRAG = `
varying vec4 vColor;
void main() {
  float a = floor(vColor.a * 8.0 + 0.5) / 8.0;
  if (a <= 0.0) discard;
  gl_FragColor = vec4(vColor.rgb, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** Rajada de vento da chuva (0 a 1): períodos sem relação entre si, forte só de vez em quando (a cada ~15 a 25 s). */
export function rainGust(t) {
  const v = 0.5 + 0.25 * Math.sin(t * 0.31 + 1.3) + 0.15 * Math.sin(t * 0.53 + 2.1) + 0.1 * Math.sin(t * 0.97 + 5.2);
  const x = Math.min(1, Math.max(0, (v - 0.4) / 0.45));
  return x * x * (3 - 2 * x);
}

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Rain3D {
  constructor(scene) {
    this.scene = scene;
    this.phase = 0;
    this.lastT = null;
    this.gust = 0;
    this.moods = {};
    for (const k of Object.keys(MOOD)) {
      const m = MOOD[k];
      const b = new THREE.Color(m.base), l = new THREE.Color(m.lamp);
      this.moods[k] = { base: new THREE.Vector3(b.r, b.g, b.b), lamp: new THREE.Vector3(l.r, l.g, l.b), alpha: m.alpha };
    }
    const pl = [], pc = [];
    for (let i = 0; i < 8; i++) { pl.push(new THREE.Vector4(0, -999, 0, 0)); pc.push(new THREE.Vector3()); }
    this.U = {
      uPhase: { value: 0 },
      uWrap: { value: 0 },
      uBox: { value: new THREE.Vector4(0, 0, 1000, 1000) },
      uH: { value: RAIN.height },
      uSlant: { value: RAIN.slant },
      uLen: { value: RAIN.len },
      uAlpha: { value: 0.5 },
      uBase: { value: new THREE.Vector3(0.5, 0.6, 0.9) },
      uLampCol: { value: new THREE.Vector3(0.8, 0.9, 1) },
      uLampPos: { value: new THREE.Vector3() },
      uLampDir: { value: new THREE.Vector3(1, 0, 0) },
      uLampCos: { value: new THREE.Vector2(0.88, 0.97) },
      uLampK: { value: 0 },
      uHalo: { value: new THREE.Vector4() },
      uPL: { value: pl },
      uPC: { value: pc },
    };
    this._d = new THREE.Vector3();
    const rnd = rng(7351);

    // riscos: 2 vértices cada. position = (semente x, semente z, ponta: 0 cabeça / 1 cauda); aA = (fase, ciclos por s, comprimento, brilho)
    const N = RAIN.streaks;
    const pos = new Float32Array(N * 6), aA = new Float32Array(N * 8);
    for (let i = 0; i < N; i++) {
      const sx = rnd(), sz = rnd(), ph = rnd();
      const cps = Math.round((2.4 + 1.4 * rnd()) * 20) / 20; // queda de ~550 a ~870 por segundo (múltiplo de 1/20)
      const r = rnd();
      const len = r > 0.9 ? 1.7 + 0.5 * rnd() : 0.65 + 0.7 * rnd(); // alguns bem compridos
      const br = 0.3 + 0.7 * Math.pow(rnd(), 0.8);    // de apagado a brilhante
      for (let e = 0; e < 2; e++) {
        const o = (i * 2 + e);
        pos[o * 3] = sx; pos[o * 3 + 1] = sz; pos[o * 3 + 2] = e;
        aA[o * 4] = ph; aA[o * 4 + 1] = cps; aA[o * 4 + 2] = len; aA[o * 4 + 3] = br;
      }
    }
    const g1 = new THREE.BufferGeometry();
    g1.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g1.setAttribute('aA', new THREE.BufferAttribute(aA, 4));
    g1.setDrawRange(0, 0);
    this.mat1 = new THREE.ShaderMaterial({ uniforms: this.U, vertexShader: STREAK_VERT, fragmentShader: RAIN_FRAG, transparent: true, depthWrite: false });
    this.lines = new THREE.LineSegments(g1, this.mat1);
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 18;
    scene.add(this.lines);

    // respingos: position = (semente x, semente z, fase); aB = (ciclos por s, brilho)
    const M = RAIN.splashes;
    const sp = new Float32Array(M * 3), aB = new Float32Array(M * 2);
    for (let i = 0; i < M; i++) {
      sp[i * 3] = rnd(); sp[i * 3 + 1] = rnd(); sp[i * 3 + 2] = rnd();
      aB[i * 2] = Math.round((0.9 + 0.8 * rnd()) * 20) / 20; // múltiplo de 1/20 (ver RAIN.wrapT)
      aB[i * 2 + 1] = 0.4 + 0.6 * rnd();
    }
    const g2 = new THREE.BufferGeometry();
    g2.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    g2.setAttribute('aB', new THREE.BufferAttribute(aB, 2));
    g2.setDrawRange(0, 0);
    this.mat2 = new THREE.ShaderMaterial({ uniforms: this.U, vertexShader: SPLASH_VERT, fragmentShader: RAIN_FRAG, transparent: true, depthWrite: false });
    this.points = new THREE.Points(g2, this.mat2);
    this.points.frustumCulled = false;
    this.points.renderOrder = 18;
    scene.add(this.points);
  }

  /** `rw`, `rh`: tamanho da cena em px (já dividido por PX). */
  update(game, cam, lights, rw, rh) {
    const on = !!settings.rain;
    this.lines.visible = this.points.visible = on;
    if (!on) return;
    const t = game.fog.t;
    let dt = this.lastT === null ? 0 : t - this.lastT;
    if (!(dt > 0 && dt < 0.25)) dt = 0;
    this.lastT = t;
    const g = rainGust(t);
    this.gust = g;
    this.phase += dt * (1 + RAIN.fallGust * g);
    const U = this.U;
    U.uPhase.value = this.phase % RAIN.wrapT;
    U.uWrap.value = Math.floor(this.phase / RAIN.wrapT) % 1024;
    U.uSlant.value = RAIN.slant + RAIN.slantGust * g;
    U.uLen.value = RAIN.len * (1 + 0.3 * g);
    const mood = this.moods[settings.lighting] || this.moods.night;
    U.uAlpha.value = mood.alpha * (1 + 0.25 * g);
    U.uBase.value.copy(mood.base);
    U.uLampCol.value.copy(mood.lamp);

    // caixa de chuva: a área visível + folga; ao sul vai mais longe porque os riscos altos aparecem mais ao norte na tela
    const v = cam.view(110);
    U.uBox.value.set(v.x0, v.y0, v.x1 - v.x0, v.y1 - v.y0 + 260);

    // quantos riscos e respingos: pelo tamanho da tela, pelo menu Partículas e um pouco pela rajada
    const mul = RAIN.mul[settings.particles] ?? 1;
    const base = Math.min(RAIN.streaks, Math.max(RAIN.minStreaks, (rw * rh) / RAIN.pxPerStreak));
    const k = mul * (0.72 + 0.28 * g);
    this.lines.geometry.setDrawRange(0, Math.round(Math.min(RAIN.streaks, base * k)) * 2);
    this.points.geometry.setDrawRange(0, Math.round(Math.min(RAIN.splashes, base * 0.5 * mul)));

    // luzes: lanterna, halo e as 8 luzes de ponto (os mesmos objetos de Lights3D, sem criar luzes novas)
    const sp = lights.spot, hl = lights.halo;
    U.uLampPos.value.copy(sp.position);
    this._d.copy(sp.target.position).sub(sp.position).normalize();
    U.uLampDir.value.copy(this._d);
    U.uLampCos.value.set(Math.cos(sp.angle), Math.cos(sp.angle * (1 - sp.penumbra)));
    U.uLampK.value = Math.min(1, sp.intensity / LAMP_I);
    U.uHalo.value.set(hl.position.x, hl.position.y, hl.position.z, Math.min(1, hl.intensity / HALO_I) * 0.6);
    for (let i = 0; i < 8; i++) {
      const l = lights.dyn[i], P = U.uPL.value[i], C = U.uPC.value[i];
      if (!l || l.intensity <= 0.5) { P.set(0, -999, 0, 0); C.set(0, 0, 0); continue; }
      const s = Math.min(1.6, l.intensity / 200) * 0.9;
      P.set(l.position.x, l.position.y, l.position.z, l.distance);
      C.set(l.color.r * s, l.color.g * s, l.color.b * s);
    }
  }

  dispose() {
    this.scene.remove(this.lines, this.points);
    this.lines.geometry.dispose();
    this.points.geometry.dispose();
    this.mat1.dispose();
    this.mat2.dispose();
  }
}
