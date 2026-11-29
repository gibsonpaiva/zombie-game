import * as THREE from '../vendor/three/three.module.js';
import { Voxel } from './voxel.js';
import { auraStats, TURRET, UPG } from '../config.js';
import { revive } from '../cardfx.js';
import { FIRE_STOPS, FIRE_SHAPE, FIRE_TUNE, FIRE_GLSL, flicker, gust01 } from '../fire.js';

/**
 * Efeitos em 3D: partículas (faíscas, brasas, sangue, fumaça, poeira, fogo, chamas), clarões, anéis no chão,
 * raios da aura, traçante do drone, gemas, kits médicos e os brilhos aditivos (balas, olhos, lanterna, sinalizador).
 * Lê as mesmas listas do Effects 2D (`effects.p`, `flashes`, `bolts`), então a simulação e os limites não mudam.
 */
const NORMAL_MAX = 2600;
const ADD_MAX = 6000;
const RING_MAX = 24;
const RING_RESERVE = 5; // vagas que as partículas `ring` deixam livres para a aura, a gaiola e o Frenesi (desenhados depois)
const BOLT_SEG = 360;

// Chamas presas ao corpo do zumbi queimando, em unidades do raio: [frente, lado, altura da base, largura, esticamento, ritmo].
// Cabeça, costas e os dois braços; os grandes (Tank, Rhino) ganham uma chama a mais no tronco.
const BODY_FLAMES = [
  [0.1, 0, 1.7, 0.95, 2.1, 9],
  [-0.55, 0, 0.75, 1.2, 2.0, 7.3],
  [0.5, 0.7, 0.85, 0.6, 1.8, 11.4],
  [0.5, -0.7, 0.85, 0.6, 1.8, 12.9],
];
const BODY_FLAMES_BIG = [...BODY_FLAMES, [0, 0, 1.25, 1.1, 2.0, 6.1]];

// aSoft: 0 = quadrado duro, 1 = redondo suave, 2 = língua de fogo, 3 = brilho achatado no chão, 4 = bola de fogo
const QUAD_VERT = `
attribute vec3 aPos;
attribute float aSize;
attribute vec4 aColor;
attribute float aSoft;
attribute vec4 aFx;       // x = esticamento vertical (1 = quadrado), y = balanco lateral do topo, z = fase, w = inclinacao do topo
uniform float uFocal;
uniform float uTime;
uniform float uGust;      // rajada de vento (0 a 1), igual para todo o fogo
varying vec2 vUv;
varying vec4 vColor;
varying float vSoft;
varying float vPh;
void main() {
  vec4 mv = viewMatrix * vec4(aPos, 1.0);
  float depth = -mv.z;
  float s = max(aSize, 1.6 * depth / uFocal);   // nunca menor que ~1,6 pixel da cena
  if (aSoft > 2.5 && aSoft < 3.5) {
    // brilho no chao: o quadrado deita no plano XZ do mundo (some em perspectiva como uma poca de luz)
    mv = viewMatrix * vec4(aPos + vec3(position.x * s, 0.0, -position.y * s), 1.0);   // -y: mantem o sentido dos vertices (sem culling)
  } else {
    float ty = position.y + 0.5;
    float k = ty * ty;
    float sway = aFx.y * k * (sin(uTime * 13.0 + aFx.z) + 0.5 * sin(uTime * 31.0 + aFx.z * 1.9));
    float lean = (aFx.w + (aFx.x > 1.01 ? uGust * s * ${FIRE_TUNE.gustLean.toFixed(2)} : 0.0)) * k;
    mv.x += position.x * s + sway + lean;
    mv.y += (position.y * aFx.x + 0.5 * (aFx.x - 1.0)) * s;   // esticado para cima, com a base no lugar
  }
  gl_Position = projectionMatrix * mv;
  vUv = position.xy;
  vColor = aColor;
  vSoft = aSoft;
  vPh = aFx.z;
}`;

const QUAD_FRAG = `
uniform vec3 uTint;
uniform float uTime;
varying vec2 vUv;
varying vec4 vColor;
varying float vSoft;
varying float vPh;
${FIRE_GLSL}
void main() {
  float a = vColor.a;
  vec3 rgb = vColor.rgb;
  if (vSoft > 3.5) {
    // bola de fogo: contorno irregular e 3 camadas de cor com borda dura
    float lv = ballLevel(vUv, vPh, uTime);
    if (lv < -0.5) discard;
    a = floor(a * 6.0 + 0.5) / 6.0;
    if (a <= 0.0) discard;
    rgb = fireColor(lv, rgb, 0.0);
  } else if (vSoft > 2.5) {
    // poca de luz no chao (aditiva), em poucos degraus de brilho
    float g = groundGlow(vUv, vPh, uTime);
    a *= pow(g, 1.4);
    a = floor(a * 6.0 + 0.5) / 6.0;
    if (a <= 0.0) discard;
  } else if (vSoft > 1.5) {
    // lingua de fogo recortada: borda, corpo e nucleo com bordas duras; fagulhas soltas acima do topo
    float lv = flameLevel(vUv, vPh, uTime);
    if (lv < -0.5) discard;
    a = floor(a * 6.0 + 0.5) / 6.0;
    if (a <= 0.0) discard;
    rgb = fireColor(lv, rgb, vUv.y + 0.5);
  } else if (vSoft > 0.5) {
    float d = length(vUv) * 2.0;
    a *= clamp(1.0 - d, 0.0, 1.0);
    a = floor(a * 6.0 + 0.5) / 6.0;   // poucos niveis de transparencia: visual de pixel
    if (a <= 0.0) discard;
  }
  gl_FragColor = vec4(rgb * uTint, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** Lote de quadrados que olham para a câmera (um desenho só), com tamanho em unidades do mundo. */
class QuadBatch {
  constructor(scene, max, additive, order) {
    this.max = max;
    this.n = 0;
    const geo = new THREE.InstancedBufferGeometry();
    const base = new THREE.PlaneGeometry(1, 1);
    geo.index = base.index;
    geo.setAttribute('position', base.getAttribute('position'));
    this.pos = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.col = new Float32Array(max * 4);
    this.soft = new Float32Array(max);
    this.fxs = new Float32Array(max * 4);
    const mk = (arr, n) => { const a = new THREE.InstancedBufferAttribute(arr, n); a.setUsage(THREE.DynamicDrawUsage); return a; };
    this.aPos = mk(this.pos, 3); this.aSize = mk(this.size, 1); this.aCol = mk(this.col, 4); this.aSoft = mk(this.soft, 1); this.aFx = mk(this.fxs, 4);
    geo.setAttribute('aPos', this.aPos);
    geo.setAttribute('aSize', this.aSize);
    geo.setAttribute('aColor', this.aCol);
    geo.setAttribute('aSoft', this.aSoft);
    geo.setAttribute('aFx', this.aFx);
    geo.instanceCount = 0;
    this.uniforms = { uFocal: { value: 560 }, uTime: { value: 0 }, uGust: { value: 0 }, uTint: { value: new THREE.Vector3(1, 1, 1) } };
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms, vertexShader: QUAD_VERT, fragmentShader: QUAD_FRAG, transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
    this.geo = geo;
    scene.add(this.mesh);
  }

  reset() { this.n = 0; }

  /**
   * `soft`: 0 = quadrado duro, 1 = redondo, 2 = língua de fogo, 3 = brilho achatado no chão, 4 = bola de fogo.
   * `tall`/`sway`/`ph`/`lean`: esticamento, balanço do topo, fase (estável por chama) e inclinação do topo (só línguas).
   */
  push(x, y, z, size, r, g, b, a, soft = 1, tall = 1, sway = 0, ph = 0, lean = 0) {
    if (this.n >= this.max || a <= 0.004) return;
    const i = this.n++;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.size[i] = size;
    this.col[i * 4] = r; this.col[i * 4 + 1] = g; this.col[i * 4 + 2] = b; this.col[i * 4 + 3] = a;
    this.soft[i] = soft;
    this.fxs[i * 4] = tall; this.fxs[i * 4 + 1] = sway; this.fxs[i * 4 + 2] = ph; this.fxs[i * 4 + 3] = lean;
  }

  flush() {
    this.geo.instanceCount = this.n;
    this.aPos.needsUpdate = this.aSize.needsUpdate = this.aCol.needsUpdate = this.aSoft.needsUpdate = this.aFx.needsUpdate = true;
  }
}

const RING_FRAG = `
varying vec2 vUv;
uniform vec4 uColor;
uniform float uThick;
void main() {
  float d = length(vUv);
  if (d > 1.0 || d < 1.0 - uThick) discard;
  gl_FragColor = vec4(uColor.rgb, uColor.a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
const RING_VERT = `
varying vec2 vUv;
void main() {
  vUv = position.xz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

/** Número pseudoaleatório estável (0 a 1) a partir de dois valores: os pixels de sangue e faíscas não mudam a cada quadro. */
const hash01 = (a, b) => { const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return s - Math.floor(s); };

const _c = new THREE.Color();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();

export class Fx3D {
  constructor(scene, game) {
    this.scene = scene;
    this.game = game;
    this.gust = 0; // rajada de vento do quadro (0 a 1), ver `gust01` em js/fire.js
    this.colors = new Map();
    this.normal = new QuadBatch(scene, NORMAL_MAX, false, 20);
    this.add = new QuadBatch(scene, ADD_MAX, true, 21);
    this.buildRings();
    this.buildBolts();
    this.buildTracer();
    this.buildGems();
    this.buildMedkits();
    this.puff = { warm: this.rgb('#8c7056'), gray: this.rgb('#68686f'), dust: this.rgb('#b8a888'), smoke: this.rgb('#2a2c33') };
    this.buildFireLut();
    this.time = 0;
  }

  /** Tabela de 32 cores do fogo (calor 0..1), interpolada a partir de `FIRE_STOPS` (receita em js/fire.js). */
  buildFireLut() {
    const N = 32;
    this.fireLut = new Float32Array(N * 3);
    const stops = FIRE_STOPS.map(([h, hex]) => [h, this.rgb(hex)]); // do mais quente (1) ao mais frio (0)
    for (let i = 0; i < N; i++) {
      const h = i / (N - 1);
      let k = 0;
      while (k < stops.length - 2 && h < stops[k + 1][0]) k++;
      const [h0, c0] = stops[k], [h1, c1] = stops[k + 1];
      const u = Math.min(1, Math.max(0, (h0 - h) / (h0 - h1)));
      for (let c = 0; c < 3; c++) this.fireLut[i * 3 + c] = c0[c] + (c1[c] - c0[c]) * u;
    }
  }

  /** Índice (já multiplicado por 3) da cor do fogo para o calor `h`. */
  heat(h) {
    return (Math.round(Math.min(1, Math.max(0, h)) * 31)) * 3;
  }

  rgb(hex) {
    let c = this.colors.get(hex);
    if (!c) { _c.set(hex); c = [_c.r, _c.g, _c.b]; this.colors.set(hex, c); }
    return c;
  }

  /* ---------------- peças fixas ---------------- */

  buildRings() {
    const geo = new THREE.PlaneGeometry(2, 2);
    geo.rotateX(-Math.PI / 2);
    this.rings = [];
    for (let i = 0; i < RING_MAX; i++) {
      const mat = new THREE.ShaderMaterial({
        uniforms: { uColor: { value: new THREE.Vector4(1, 1, 1, 1) }, uThick: { value: 0.1 } },
        vertexShader: RING_VERT, fragmentShader: RING_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      });
      const m = new THREE.Mesh(geo, mat);
      m.visible = false;
      m.frustumCulled = false;
      m.renderOrder = 19;
      this.scene.add(m);
      this.rings.push(m);
    }
    this.ringN = 0;
  }

  ring(x, z, radius, thick, hex, alpha, y = 1.4) {
    if (this.ringN >= RING_MAX || alpha <= 0.01 || radius < 1) return;
    const m = this.rings[this.ringN++];
    m.visible = true;
    m.position.set(x, y, z);
    m.scale.set(radius, 1, radius);
    const [r, g, b] = this.rgb(hex);
    m.material.uniforms.uColor.value.set(r, g, b, alpha);
    m.material.uniforms.uThick.value = Math.min(0.6, Math.max(2.6, thick) / radius);
  }

  buildBolts() {
    this.boltPos = new Float32Array(BOLT_SEG * 6);
    const geo = new THREE.BufferGeometry();
    this.boltAttr = new THREE.BufferAttribute(this.boltPos, 3);
    this.boltAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.boltAttr);
    geo.setDrawRange(0, 0);
    this.bolts = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0xd8d0ff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.bolts.frustumCulled = false;
    this.bolts.renderOrder = 21;
    this.scene.add(this.bolts);
  }

  buildTracer() {
    this.tracer = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0x9ff6ff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.tracer.visible = false;
    this.tracer.frustumCulled = false;
    this.tracer.renderOrder = 21;
    this.scene.add(this.tracer);
  }

  buildGems() {
    const geo = new THREE.OctahedronGeometry(1, 0);
    this.gems = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: 0xffffff }), 540);
    this.gems.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.gems.count = 0;
    this.gems.frustumCulled = false;
    this.scene.add(this.gems);
  }

  buildMedkits() {
    const v = new Voxel();
    v.box(-10, 0, -7.5, 10, 12, 7.5, '#e8ecef', 1, 'bottom');
    v.box(-6.5, 12, -2.2, 6.5, 12.7, 2.2, '#e0283c', 1, 'bottom');
    v.box(-2.2, 12, -6.5, 2.2, 12.7, 6.5, '#e0283c', 1, 'bottom');
    this.medkits = new THREE.InstancedMesh(v.build(), new THREE.MeshLambertMaterial({ vertexColors: true }), 24);
    this.medkits.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.medkits.count = 0;
    this.medkits.frustumCulled = false;
    this.medkits.castShadow = true;
    this.scene.add(this.medkits);
  }

  /* ---------------- por quadro ---------------- */

  /** `tint`: quanto da luz ambiente chega à fumaça e à poeira (elas não são iluminadas pelas luzes da cena). */
  update(game, cam, tint, focal) {
    const N = this.normal, A = this.add;
    N.uniforms.uFocal.value = A.uniforms.uFocal.value = focal;
    this.time = (performance.now() / 1000) % 3600;
    N.uniforms.uTime.value = A.uniforms.uTime.value = this.time;
    this.gust = gust01(game.effects.t); // mesmo relogio do Effects (inclinacao e empurrao coincidem); rajada de vento: inclina as chamas altas e guia a fumaça do fogo
    N.uniforms.uGust.value = A.uniforms.uGust.value = this.gust;
    N.uniforms.uTint.value.set(tint[0], tint[1], tint[2]);
    A.uniforms.uTint.value.set(1, 1, 1);
    N.reset(); A.reset();
    for (const r of this.rings) r.visible = false;
    this.ringN = 0;
    const playing = game.state !== 'title';
    if (!playing) { if (this.lamps) this.lamps.glow(this); N.flush(); A.flush(); this.bolts.geometry.setDrawRange(0, 0); this.tracer.visible = false; this.gems.count = 0; this.medkits.count = 0; return; }
    this.particles(game);
    this.flashes(game);
    this.world(game, cam);
    if (this.lamps) this.lamps.glow(this); // postes de luz (js/render3d/lamps3d.js)
    this.boltsUpdate(game);
    this.gemsUpdate(game);
    this.medkitsUpdate(game);
    N.flush(); A.flush();
  }

  particles(game) {
    const fx = game.effects, N = this.normal, A = this.add;
    const P = this.puff;
    for (const o of fx.p) {
      if (o.delay > 0) continue;
      const a = o.life / o.max;
      switch (o.k) {
        case 'spark': {
          let r, g, b;
          if (o.hot) { // fagulha de fogo: esfria de amarelo a vermelho escuro enquanto voa
            const h = this.heat(0.3 + 0.62 * a);
            r = this.fireLut[h]; g = this.fireLut[h + 1]; b = this.fireLut[h + 2];
          } else [r, g, b] = this.rgb(o.color);
          const zs = o.z ?? 16, vzs = o.vz || 0;
          const tl = o.long ? 2.4 : 1; // fagulhas longas deixam um rastro mais comprido
          A.push(o.x, zs, o.y, 2.2 + o.size * 0.5, r, g, b, Math.min(1, a * 1.4), 0);
          A.push(o.x - o.vx * 0.014 * tl, zs - vzs * 0.014 * tl, o.y - o.vy * 0.014 * tl, 1.8, r, g, b, a * 0.7, 0);
          A.push(o.x - o.vx * 0.03 * tl, zs - vzs * 0.03 * tl, o.y - o.vy * 0.03 * tl, 1.4, r, g, b, a * 0.4, 0);
          if (o.long) A.push(o.x - o.vx * 0.048 * tl, zs - vzs * 0.048 * tl, o.y - o.vy * 0.048 * tl, 1.1, r, g, b, a * 0.22, 0);
          break;
        }
        case 'ember': {
          if (o.fire) { this.fireEmber(o, a); break; }
          const [r, g, b] = this.rgb(o.color);
          const s = o.size * (0.5 + a) * 2.2;
          A.push(o.x, o.z ?? 16, o.y, s, r, g, b, a * 0.8, 1);
          break;
        }
        case 'drop': {
          const [r, g, b] = this.rgb(o.color);
          N.push(o.x, Math.max(1.2, o.z), o.y, o.size * 1.3, r, g, b, 1, 0);
          break;
        }
        case 'shell': {
          const [r, g, b] = this.rgb(o.color);
          N.push(o.x, 8 + a * 6, o.y, 2.8, r, g, b, Math.min(1, a * 2), 0);
          A.push(o.x, 8 + a * 6, o.y, 6, 1, 0.8, 0.4, Math.min(1, a * 2) * 0.4, 1);
          break;
        }
        case 'smoke': {
          const [r, g, b] = P.smoke;
          N.push(o.x, 8 + (1 - a) * 14, o.y, o.size * 2.4, r * 2.2, g * 2.2, b * 2.2, a * 0.45, 1);
          break;
        }
        case 'plume': {
          const u = 1 - a;
          const fadeOut = u < 0.4 ? 1 : 1 - Math.pow((u - 0.4) / 0.6, 1.3);
          const al = Math.min(1, u / 0.04) * fadeOut * o.dens;
          if (al <= 0.01) break;
          const w = Math.max(0, Math.min(1, 1 - u * 1.8));
          const wc = P.warm, gc = P.gray;
          const r = gc[0] + (wc[0] - gc[0]) * w, g = gc[1] + (wc[1] - gc[1]) * w, b = gc[2] + (wc[2] - gc[2]) * w;
          const z = o.z + o.size * 0.45;
          const dk = o.dark ? 0.82 : 1; // fuligem e coluna: mais escuras que a poeira
          N.push(o.x, z, o.y, o.size * 2.5, r * dk, g * dk, b * dk, al * 0.92, 1);
          if (u < 0.25) A.push(o.x, z, o.y, o.size * 2.1, 1.0, 0.36, 0.06, (1 - u / 0.25) * 0.2 * Math.min(1, u / 0.04), 1);
          break;
        }
        case 'dust': {
          const [r, g, b] = P.dust;
          N.push(o.x, (o.z ?? 5) + o.size * 0.3, o.y, o.size * 2.4, r, g, b, a * a * 0.6, 1);
          break;
        }
        case 'star': this.hitStar(o, a); break;
        case 'bray': this.bloodRay(o, a); break;
        case 'bcore': this.bloodCore(o, a); break;
        case 'fire': this.fireBlob(o, a, false); break;
        case 'flame': this.fireBlob(o, a, true); break;
        case 'ring': {
          const t = 1 - a;
          const rad = o.r0 + (o.r1 - o.r0) * (1 - (1 - t) * (1 - t));
          if (this.ringN < RING_MAX - RING_RESERVE) this.ring(o.x, o.y, rad, o.width * a + 0.5, o.color, a * 0.9);
          break;
        }
        default: break;
      }
    }
  }

  /**
   * Partícula de fogo ('fire' = bola, língua, rastro; 'flame' = jato da torreta). Calor pela idade (× `cool`), cor da
   * tabela do fogo, núcleo quente por cima nos primeiros instantes. Com `tall` > 1 vira língua (esticada, com ponta
   * vermelha e balanço lateral); sem `tall` continua uma bolota redonda.
   */
  fireBlob(o, a, jet) {
    const A = this.add, L = this.fireLut;
    const tall = o.tall || 1;
    const size = Math.max(0.5, o.size);
    const h = o.cool ? a * o.cool : a; // `cool` < 1: chama mais fria (jetpack: o rastro vai de laranja a vermelho escuro)
    const ph = o.ph !== undefined ? o.ph : o.x * 0.071 + o.y * 0.053 + o.max * 9; // fase estável: o contorno não pisca a cada quadro
    const i = this.heat(h);
    const z = jet ? (o.z ?? 12 + (1 - a) * 6) : (o.z ?? 12);
    if (tall > 1.01) {
      // língua recortada (shader modo 2): o corpo se inclina contra o movimento e com a rajada, e o topo balança
      const w = size * (jet ? 2.4 : 2.6);
      const alpha = jet ? Math.min(1, a * 2.2) * 0.62 : Math.min(1, a * 1.8) * 0.82;
      const sw = w * FIRE_SHAPE.sway * 0.35 * (o.sway ?? 1);
      const lean = Math.max(-w * 0.5, Math.min(w * 0.5, -(o.vx || 0) * FIRE_TUNE.leanVel));
      A.push(o.x, z + w * 0.45, o.y, w, L[i], L[i + 1], L[i + 2], alpha, 2, tall, sw, ph, lean);
    } else {
      // bola de fogo de contorno irregular e 3 camadas (shader modo 4); o núcleo quente é um segundo disco menor
      const w = size * (jet ? 2.0 : 2.1);
      const alpha = jet ? Math.min(1, a * 2.2) * 0.58 : Math.min(1, a * 1.8) * 0.66;
      const y = z + size * 0.4;
      A.push(o.x, y, o.y, w, L[i], L[i + 1], L[i + 2], alpha, 4, 1, 0, ph);
      if (h > 0.62) {
        const c = this.heat(Math.min(1, h + 0.3));
        A.push(o.x, y, o.y, w * 0.5, L[c], L[c + 1], L[c + 2], alpha * 0.5, 4, 1, 0, ph + 2.1);
      }
    }
  }

  /**
   * Estrela de faíscas do acerto da bala: 7 raios curtos e retos de 3 pixels duros (branco e laranja, em direções
   * irregulares), miolo quase branco e um brilho laranja atrás. Cresce rápido e apaga em ~0,12 s (23 quadrados aditivos).
   */
  hitStar(o, a) {
    const A = this.add, u = 1 - a, ph = o.ph;
    const L = o.size * (0.4 + 0.6 * Math.min(1, u * 3.5));
    const fade = Math.min(1, a * 2.2);
    A.push(o.x, o.z, o.y, o.size * 1.3, 1, 0.5, 0.15, fade * 0.35, 1);
    A.push(o.x, o.z, o.y, 6 + 4 * a, 1, 0.96, 0.82, fade, 0);
    for (let i = 0; i < 7; i++) {
      const ang = (i / 7) * 6.2832 + hash01(ph, i) * 0.7;
      const len = L * (0.45 + 0.55 * hash01(ph, i + 10));
      const ey = (hash01(ph, i + 20) - 0.35) * 0.8;
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const white = i % 2 === 0;
      for (let k = 1; k <= 3; k++) {
        const d = (len * k) / 3;
        A.push(o.x + ca * d, o.z + d * ey, o.y + sa * d, 4.2, 1, white ? 0.95 : 0.55, white ? 0.8 : 0.16, fade * (1.1 - k * 0.25), 0);
      }
    }
  }

  /**
   * Raio fino de pixels do sangue: 6 quadrados duros em fila que correm do centro até `len`, na cor da gota. Normal
   * (não aditivo) para parecer sangue seco; o respingo no chão é pintado quando ele acaba (`Effects.rayStain`).
   */
  bloodRay(o, a) {
    const N = this.normal, [r, g, b] = this.rgb(o.color);
    const u = 1 - a, e = 1 - (1 - Math.min(1, u * 2.2)) * (1 - Math.min(1, u * 2.2));
    const D = o.len * e, z = 2 + o.z * (1 - u);
    const al = a < 0.35 ? a / 0.35 : 1;
    for (let j = 1; j <= 6; j++) {
      const t = j / 6;
      N.push(o.x + o.dx * D * t, z, o.y + o.dy * D * t, o.size, r, g, b, al * (0.55 + 0.45 * t), 0);
    }
  }

  /**
   * Miolo do sangue na morte: 12 pixels duros aditivos em volta do ponto, que crescem e esfriam de laranja a vermelho
   * escuro em ~0,25 s (`o.tone`: cor própria, como o verde do Tank; vazio = tabela do fogo). Um pixel central mais forte.
   */
  bloodCore(o, a) {
    const A = this.add, L = this.fireLut, u = 1 - a, ph = o.ph;
    const R = o.size * (0.35 + 0.65 * Math.min(1, u * 3));
    const tone = o.tone ? this.rgb(o.tone) : null;
    const fade = Math.min(1, a * 1.8);
    for (let i = 0; i < 12; i++) {
      const ang = hash01(ph, i) * 6.2832, d = i === 0 ? 0 : Math.sqrt(hash01(ph, i + 30)) * R;
      const px = o.x + Math.cos(ang) * d, py = o.y + Math.sin(ang) * d, pz = o.z + (hash01(ph, i + 50) - 0.3) * R * 0.5;
      const s = i === 0 ? 9 : 4.5 + hash01(ph, i + 70) * 4;
      let r, g, b;
      if (tone) { const k = 0.3 + 0.7 * a; r = tone[0] * k; g = tone[1] * k; b = tone[2] * k; } else {
        const c = this.heat(Math.max(0, a * 0.55 + 0.08 + (i === 0 ? 0.2 : 0) - hash01(ph, i + 90) * 0.12));
        r = L[c]; g = L[c + 1]; b = L[c + 2];
      }
      A.push(px, pz, py, s, r, g, b, fade * (0.7 + 0.3 * hash01(ph, i + 110)), 0);
    }
  }

  /** Brilho achatado no chão (poça de luz que treme): `h` = calor da cor, `ph` separa uma poça da outra. */
  groundPool(x, z, size, h, alpha, ph) {
    const L = this.fireLut, i = this.heat(h);
    this.add.push(x, FIRE_TUNE.ground, z, size, L[i], L[i + 1], L[i + 2], alpha, 3, 1, 0, ph);
  }

  /** Brasa de fogo: quadrado duro que esfria de laranja a vermelho escuro, pisca e deriva de lado enquanto sobe. */
  fireEmber(o, a) {
    const A = this.add, L = this.fireLut, t = this.time;
    const i = this.heat(0.22 + 0.5 * a);
    const ph = o.max * 37 + (o.ph !== undefined ? o.ph : 0); // fase estavel por brasa (o.x muda todo quadro e faria piscar)
    const tw = 0.6 + 0.4 * Math.sin(t * 38 + ph);
    const x = o.x + Math.sin(t * 6 + ph) * 2.2 * (1 - a * 0.5);
    const z = Math.max(1.4, o.z ?? 16); // brasa que caiu fica pousada no chão, sem afundar nele
    const al = Math.min(1, a * 2.5);
    A.push(x, z, o.y, o.size * 0.8 * (0.6 + 0.4 * a), L[i], L[i + 1], L[i + 2], al * tw, 0);
    A.push(x, z, o.y, o.size * 2.6, L[i], L[i + 1], L[i + 2], al * tw * 0.14, 1);
  }

  /**
   * Fogo preso ao corpo dos zumbis que queimam: 3 línguas (4 nos grandes) com núcleo, altura que pulsa e topo que
   * balança. Desenhado direto do estado do zumbi (sem partículas), então é barato e acompanha o corpo sem atraso.
   * Encolhe nos últimos 0,7 s da queimadura.
   */
  burningZombies(game) {
    const A = this.add, N = this.normal, L = this.fireLut, t = this.time, gs = this.gust, sm = this.puff.smoke;
    let drawn = 0;
    for (const e of game.enemies) {
      if (e.dead || !(e.burnT > 0)) continue;
      if (++drawn > 80) break;
      const r = e.radius, k = Math.min(1, e.burnT / 0.7);
      const eid = (e.id | 0) % 64; // fase limitada: ids grandes perdem precisao em float32 no shader
      const run = Math.min(1, Math.hypot(e.vx, e.vy) / 120); // 0 = parado, 1 = correndo: as chamas esticam e se inclinam para trás
      const fc = Math.cos(e.facing), fs = Math.sin(e.facing);
      const F = r > 24 ? BODY_FLAMES_BIG : BODY_FLAMES;
      for (let i = 0; i < F.length; i++) {
        const [fo, lo, hy, wk, tl, rt] = F[i];
        const ph = eid * 1.93 + i * 2.4;
        const f1 = 0.5 + 0.5 * Math.sin(t * (rt + run * 5) + ph);     // altura: cada língua pulsa no seu ritmo
        const f2 = 0.5 + 0.5 * Math.sin(t * (23 + i * 3.1) + ph * 1.3);
        const w = r * wk * (0.78 + 0.3 * f1) * k * (1 + 0.12 * run);
        const x = e.x + (fc * fo - fs * lo) * r, z = e.y + (fs * fo + fc * lo) * r;
        const lean = Math.max(-w * 0.9, Math.min(w * 0.9, -e.vx * 0.11));
        const c = this.heat(0.52 + 0.14 * f2);
        A.push(x, r * hy + w * 0.45, z, w, L[c], L[c + 1], L[c + 2], 0.66 * k, 2, tl + 0.5 * f1 + 0.9 * run, w * 0.22, ph, lean);
      }
      // fiapos de fumaça escura que saem do topo da cabeça, empurrados pelo vento e pela corrida
      for (let s = 0; s < 2; s++) {
        const u = (t * 0.5 + eid * 0.37 + s * 0.5) % 1;
        const sz = r * (0.55 + 0.9 * u);
        const x = e.x + gs * u * r * 1.8 + Math.sin(t * 3 + eid + s) * r * 0.25 * u - e.vx * 0.15 * u;
        const y = r * 2.1 + u * r * 3;
        N.push(x, y, e.y, sz * 2.2, sm[0] * 1.5, sm[1] * 1.5, sm[2] * 1.5, 0.36 * Math.min(1, u * 5) * (1 - u) * k, 1);
        if (u < 0.3) A.push(x, y, e.y, sz * 2, 1.0, 0.36, 0.06, (1 - u / 0.3) * 0.12 * k, 1); // o fogo ilumina a base da fumaça
      }
      // poça de luz no chão, que treme
      this.groundPool(e.x, e.y, r * 5.4, 0.55, 0.32 * k * flicker(t, eid * 1.7), eid);
    }
  }

  flashes(game) {
    const A = this.add;
    for (const f of game.effects.flashes) {
      const a = f.life / f.max;
      const [r, g, b] = this.rgb(f.color);
      const fl = f.flick ? flicker(f.life, f.x) : 1;
      A.push(f.x, 22, f.y, f.r * 2.1, r, g, b, a * 0.7 * fl, 1);
      // clarões de fogo (os que tremem) também deixam uma poça de luz achatada no chão
      if (f.flick) A.push(f.x, FIRE_TUNE.ground, f.y, f.r * 2.6, r, g, b, Math.min(1, a * 1.1) * 0.55 * fl, 3, 1, 0, f.x * 0.13);
    }
  }

  /** Brilhos aditivos do mundo: balas, gemas, olhos, jogador, aliado, torreta, drone, granada, aura, prisão. */
  world(game, cam) {
    const A = this.add;
    const t = performance.now() / 1000;
    for (const gm of game.gems) {
      const s = gm.big ? 9 : 5;
      const [r, g, b] = this.rgb(gm.big ? '#d16bff' : '#4ef2ff');
      A.push(gm.x, 10 + Math.sin(gm.t * 4) * 1.5, gm.y, s * 6, r, g, b, 0.55, 1);
    }
    // kits médicos: brilho vermelho suave (o modelo recebe luz e, no clima sombrio, sumia no escuro)
    for (const k of game.pickups) {
      if (k.kind !== 'medkit') continue;
      if (k.t > 32 && Math.floor(k.t * 8) % 2 === 0) continue;
      A.push(k.x, 9, k.y, 34, 1, 0.3, 0.38, 0.2 + 0.08 * Math.sin(k.t * 4), 1);
    }
    // olhos, fogo nos zumbis (calculados junto com os modelos)
    const ac = game.r3d.actors;
    for (let i = 0; i < ac.glowN; i++) {
      const k = i * 8, B = ac.glowBuf;
      A.push(B[k], B[k + 1], B[k + 2], B[k + 3], B[k + 4], B[k + 5], B[k + 6], B[k + 7], 1);
    }
    const p = game.player;
    const humans = [];
    if (game.state !== 'dying' && p) humans.push([p, '#4ef2ff']);
    if (game.bot && game.bot.state === 'active') humans.push([game.bot, '#6dff8f']);
    for (const [h, acc] of humans) {
      const c = Math.cos(h.aim), s = Math.sin(h.aim);
      const [r, g, b] = this.rgb('#fff4d0');
      A.push(h.x + c * (27 - (h.recoil || 0)) - s * 3.5, 21, h.y + s * (27 - (h.recoil || 0)) + c * 3.5, 15, r, g, b, 0.75, 1);
      const [r2, g2, b2] = this.rgb(acc);
      A.push(h.x + c * 5, 31, h.y + s * 5, 15, r2, g2, b2, 0.4, 1);
    }
    for (const o of game.grenades) {
      const blink = 0.5 + 0.5 * Math.sin(performance.now() / 45);
      A.push(o.x, o.h + 6, o.y, 30, 1, 0.29, 0.23, 0.2 + 0.4 * blink, 1);
    }
    this.burningZombies(game);
    for (const tr of game.turrets) { // brilhos de cada torreta (até 2 com a carta Torreta Gêmea)
      if (tr.dead) continue;
      const c = Math.cos(tr.aim), s = Math.sin(tr.aim);
      const [r, g, b] = this.rgb('#ff8a3a');
      const vid = tr.vid | 0; // 0 = 1ª torreta (laranja), 1 = 2ª (Torreta Gêmea, amarelo-esverdeada); fase própria do tremor
      const fl = flicker(t, 0.7 + vid * 2.3);
      const mx = tr.x + c * 34, mz = tr.y + s * 34;
      A.push(mx, 11, mz, (tr.firing ? 54 : 26) * (0.88 + 0.12 * fl), r, g, b, 0.7 * fl, 1);
      A.push(tr.x, 14, tr.y, 44, r, g, b, 0.28 * fl, 1);
      if (vid === 1) { // luz da faixa e da luzinha do topo da 2ª torreta
        const [lr, lg, lb] = this.rgb('#c4f04a');
        A.push(tr.x, 18, tr.y, 22, lr, lg, lb, 0.5, 1);
        A.push(tr.x, 17, tr.y, 46, lr, lg, lb, 0.12, 1);
      }
      const L = this.fireLut, o = this.heat(0.6), k = this.heat(0.95);
      if (tr.firing) {
        // bocal incandescente: bola de núcleo quente com borda vermelha, mais um disco branco-amarelo no centro
        const pu = 0.85 + 0.3 * fl;
        A.push(mx, 11, mz, 26 * pu, L[o], L[o + 1], L[o + 2], 0.85, 4, 1, 0, 0.7);
        A.push(mx, 11, mz, 13 * pu, L[k], L[k + 1], L[k + 2], 0.8, 4, 1, 0, 1.9);
        // poças de luz no chão ao longo do jato (nas mesmas posições das luzes de ponto)
        for (const q of [0.3, 0.55, 0.8]) {
          const gx = tr.x + c * TURRET.range * q, gz = tr.y + s * TURRET.range * q;
          this.groundPool(gx, gz, 150 + 60 * q, 0.6, 0.38 * flicker(t, q * 9), q * 17);
        }
      } else { // chama-piloto: uma língua pequena no bico
        const f1 = 0.5 + 0.5 * Math.sin(t * 17);
        A.push(mx, 15, mz, 5 + 1.5 * f1, L[o], L[o + 1], L[o + 2], 0.85, 2, 1.9 + 0.5 * f1, 1.2, 0.5, this.gust * 1.5);
      }
    }
    const d = game.drone;
    if (d && d.fade > 0) this.droneFx(d);
    else this.tracer.visible = false;
    if (p && p.stats.auraLevel && game.state !== 'dying') {
      const R = auraStats(p.stats.auraLevel).radius;
      const pulse = 0.5 + 0.5 * Math.sin(t * 5);
      const [r, g, b] = this.rgb('#7d6bff');
      A.push(p.x, 6, p.y, R * 2.6, r, g, b, 0.1 + 0.1 * pulse, 1);
      this.ring(p.x, p.y, R, 3, '#a99bff', 0.45);
    }
    if (p && !p.dead && game.state !== 'dying') this.cardAuras(game, p);
    const bt = game.bot;
    if (bt && bt.state === 'jailed') {
      const pulse = 0.5 + 0.5 * Math.sin(bt.t * 3);
      const [r, g, b] = this.rgb('#ffb347');
      A.push(bt.x, 24, bt.y, 240, r, g, b, 0.4 + 0.22 * pulse, 1);
      A.push(bt.x, 30, bt.y, 44, 1, 1, 1, 0.45, 1);
      for (let k = 0; k < 2; k++) {
        const ph = (bt.t * 0.55 + k * 0.5) % 1;
        this.ring(bt.x, bt.y, 34 + ph * 110, 3 * (1 - ph) + 1, '#ffb347', (1 - ph) * 0.8);
      }
    }
    void cam;
  }

  /**
   * Sinais das cartas no chão em volta do jogador (só aparência; tempo de `effects.t`, que congela na pausa):
   * aura do Frenesi (anel laranja que cresce com as pilhas, poça de luz e, a partir de metade das pilhas, 3 línguas
   * baixas girando), brilho ciano do Escudo carregado e a coluna de luz dourada da Segunda Chance (`revive`).
   * Custo: até ~12 quadrados e 2 anéis.
   */
  cardAuras(game, p) {
    const A = this.add, t = game.effects.t;
    const fz = game.frenzy;
    if (fz && fz.stacks > 0 && p.levels.frenzy) {
      const k = Math.min(1, fz.stacks / UPG.frenzy.maxStacks);
      const fade = Math.min(1, fz.t / 0.8); // apaga nos últimos 0,8 s antes de as pilhas expirarem
      const fl = flicker(t, 3.1);
      const R = (18 + 20 * k) * (1 + 0.04 * Math.sin(t * 9));
      this.ring(p.x, p.y, R, 2.2 + 1.6 * k, '#ff8a2a', (0.2 + 0.3 * k) * fade * fl, 1.6);
      if (k >= 0.5) this.ring(p.x, p.y, R * 0.66, 2, '#ffd27a', 0.3 * fade * fl, 1.7);
      this.groundPool(p.x, p.y, 70 + 70 * k, 0.6, (0.14 + 0.22 * k) * fade * fl, 5.3);
      if (k >= 0.5) {
        const L = this.fireLut, c = this.heat(0.6), w = 7 + 6 * k;
        for (let i = 0; i < 3; i++) {
          const a = t * 2 + i * 2.094;
          A.push(p.x + Math.cos(a) * R * 0.9, 1.5 + w * 0.45, p.y + Math.sin(a) * R * 0.9, w, L[c], L[c + 1], L[c + 2], 0.6 * fade, 2, 1.9 + 0.4 * Math.sin(t * 11 + i), w * 0.2, 7 + i * 2.3, this.gust * 1.5);
        }
      }
    }
    if (p.levels.shield && p.shieldReady) {
      const [r, g, b] = this.rgb('#4ef2ff');
      A.push(p.x, FIRE_TUNE.ground, p.y, 64, r, g, b, 0.13 + 0.04 * Math.sin(t * 5), 3, 1, 0, 1.7);
    }
    if (revive.t < revive.dur) {
      // coluna de luz dourada: sobe em ~0,18 s, fica e apaga; três camadas (ampla, miolo e feixe fino de pixels duros)
      const ts = revive.t, env = Math.min(1, ts / 0.08) * (1 - Math.pow(Math.max(0, (ts - 0.25) / (revive.dur - 0.25)), 2));
      const hk = 0.15 + 0.85 * Math.min(1, ts / 0.18), w = 1 + 0.12 * Math.sin(ts * 40);
      const [gr, gg, gb] = this.rgb('#ffd27a'), [wr, wg, wb] = this.rgb('#fff4d0');
      // `lean` cancela a inclinação da rajada que o shader soma a todo quad com tall > 1,01 (a coluna fica vertical)
      const gl = this.gust * FIRE_TUNE.gustLean, t1 = Math.max(1, 4.5 * hk), t2 = Math.max(1, 7 * hk), t3 = Math.max(1, 25 * hk);
      A.push(p.x, 24, p.y, 46 * w, gr, gg, gb, 0.5 * env, 1, t1, 0, 0, t1 > 1.01 ? -gl * 46 * w : 0);
      A.push(p.x, 14, p.y, 26, wr, wg, wb, 0.7 * env, 1, t2, 0, 0, t2 > 1.01 ? -gl * 26 : 0);
      A.push(p.x, 4, p.y, 8, 1, 1, 1, 0.9 * env, 0, t3, 0, 0, t3 > 1.01 ? -gl * 8 : 0);
      // brilho dourado no chão: cresce junto com a onda de choque
      const e2 = 1 - Math.pow(1 - Math.min(1, ts / 0.45), 2);
      A.push(p.x, FIRE_TUNE.ground, p.y, UPG.secondChance.radius * 2 * (0.3 + 0.7 * e2), gr, gg, gb, 0.5 * env, 3, 1, 0, 3.1);
    }
  }

  droneFx(d) {
    const A = this.add;
    const c = Math.cos(d.angle), s = Math.sin(d.angle);
    const pt = (lx, lz) => [d.x + c * lx - s * lz, d.y + s * lx + c * lz];
    const h = d.h;
    const nav = [[19, 0, '#4ef2ff'], [0, 19, '#5dff8f'], [-19, 0, '#ffffff'], [0, -19, '#ff3b3b']];
    nav.forEach(([lx, lz, col], i) => {
      const strobe = i === 2 ? (Math.floor(performance.now() / 120) % 6 === 0 ? 1 : 0.1) : 0.9;
      const [x, z] = pt(lx, lz);
      const [r, g, b] = this.rgb(col);
      A.push(x, h + 3, z, 7, r, g, b, strobe * d.fade, 1);
    });
    const [r0, g0, b0] = this.rgb('#4ef2ff');
    A.push(d.x, 6, d.y, 92, r0, g0, b0, 0.3 * d.fade, 1);
    A.push(d.x, h + 5, d.y, 20, r0, g0, b0, 0.4 * d.fade, 1);
    if (d.flash > 0 && d.tracer) {
      const [mx, mz] = pt(23, 0);
      const x1 = d.tracer.x, z1 = d.tracer.y;
      const len = Math.hypot(x1 - mx, z1 - mz, (h - 2) - 18);
      _p.set((mx + x1) / 2, (h - 2 + 18) / 2, (mz + z1) / 2);
      this.tracer.position.copy(_p);
      this.tracer.lookAt(x1, 18, z1);
      this.tracer.scale.set(2.6 * d.flash, 2.6 * d.flash, len);
      this.tracer.visible = true;
      A.push(x1, 18, z1, 26, r0, g0, b0, 0.7 * d.flash, 1);
      A.push(mx, h - 2, mz, 22, r0, g0, b0, 0.7 * d.flash, 1);
    } else this.tracer.visible = false;
  }

  boltsUpdate(game) {
    const bs = game.effects.bolts;
    let n = 0;
    for (const b of bs) {
      for (let i = 0; i < b.pts.length - 1 && n < BOLT_SEG; i++) {
        const [x0, y0] = b.pts[i], [x1, y1] = b.pts[i + 1];
        const k = n * 6;
        this.boltPos[k] = x0; this.boltPos[k + 1] = 18; this.boltPos[k + 2] = y0;
        this.boltPos[k + 3] = x1; this.boltPos[k + 4] = 18; this.boltPos[k + 5] = y1;
        n++;
      }
    }
    this.boltAttr.needsUpdate = true;
    this.bolts.geometry.setDrawRange(0, n * 2);
  }

  gemsUpdate(game) {
    let n = 0;
    const now = performance.now() / 1000;
    for (const gm of game.gems) {
      if (n >= 540) break;
      const s = gm.big ? 9 : 5;
      const stretch = gm.mag ? 1.3 : 1;
      _p.set(gm.x, 10 + Math.sin(gm.t * 4) * 1.5, gm.y);
      _e.set(0, now * 2 + gm.t, 0);
      _q.setFromEuler(_e);
      _m.compose(_p, _q, _s.set(s * 0.8, s * 1.15 * stretch, s * 0.8));
      this.gems.setMatrixAt(n, _m);
      _c.set(gm.big ? '#e8a6ff' : '#9ff8ff');
      this.gems.setColorAt(n, _c);
      n++;
    }
    this.gems.count = n;
    this.gems.instanceMatrix.needsUpdate = true;
    if (this.gems.instanceColor) this.gems.instanceColor.needsUpdate = true;
  }

  medkitsUpdate(game) {
    let n = 0;
    for (const k of game.pickups) {
      if (n >= 24) break;
      if (k.kind !== 'medkit') continue;
      if (k.t > 32 && Math.floor(k.t * 8) % 2 === 0) continue; // pisca perto de sumir
      _p.set(k.x, 3 + Math.sin(k.t * 3) * 2, k.y);
      _e.set(0, k.t * 0.8, 0);
      _q.setFromEuler(_e);
      _m.compose(_p, _q, _s.set(1, 1, 1));
      this.medkits.setMatrixAt(n++, _m);
    }
    this.medkits.count = n;
    this.medkits.instanceMatrix.needsUpdate = true;
  }
}
