import * as THREE from '../vendor/three/three.module.js';
import { SHADOW } from '../config.js';
import { settings, DARKNESS } from '../settings.js';

/**
 * Luz da cena 3D: céu/ambiente, "lua" ou sol (com sombras), lanterna do jogador (holofote com sombra),
 * um halo em volta do jogador e até MAX_DYN luzes de ponto para tiros, explosões, torreta etc.
 * O número de luzes é fixo (as que sobram ficam com intensidade 0), então os shaders nunca são recompilados.
 *
 * Intensidades no padrão físico do Three: cor final = cor × (soma das luzes) / π.
 */
export const MAX_DYN = 8;

// Predefinições por iluminação. `dark` é a "escuridão" do 2D (night 0.8, dusk 0.5, day 0) para casar com o jogo.
// Clima sombrio e frio. Noite: ambiente ~0,4x e lua ~0,55x, o chão iluminado cai para ~55% do que era (de ~16% para ~9%),
// com sombras mais fundas. Crepúsculo e Dia: nublados, menos saturados, ~0,7x do brilho anterior.
const PRESETS = {
  // antes: sky #3c4f94 ground #141a24 hemi 0.42 sun #8fa6e6 sunI 0.62 bg #04060c
  night: { sky: '#2a3d78', ground: '#0a0e1a', hemi: 0.34, sun: '#7f98d8', sunI: 0.45, bg: '#03050a' },
  // antes: sky #8a7fb0 ground #3a3438 hemi 1.0 sun #ffb98a sunI 1.15 bg #161524
  dusk: { sky: '#6a7090', ground: '#2a2e38', hemi: 0.8, sun: '#d4b8a4', sunI: 1.0, bg: '#10131f' },
  // antes: sky #e6f0ff ground #b9c3a2 hemi 1.5 sun #fff3d6 sunI 1.95 bg #9fb7c9
  day: { sky: '#c6d0de', ground: '#a0a898', hemi: 1.6, sun: '#e8e6e0', sunI: 1.25, bg: '#7f8fa0' },
};

// Intensidade cheia da lanterna e do halo (a chuva usa estes valores para saber o quanto a lanterna está acesa).
export const LAMP_I = 3800; // antes 3300
export const HALO_I = 150;

const SUN_ELEV = (52 * Math.PI) / 180;
const SHADOW_HALF = 950; // metade do lado da área que recebe sombra do sol/lua, em volta do foco da câmera
const SHADOW_RES = 2048;
const _c = new THREE.Color();

export class Lights3D {
  constructor(scene, gl) {
    this.scene = scene;
    this.gl = gl;
    this.mode = null; // 'night' | 'dusk' | 'day' aplicado
    this.shadowMode = null;
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x222222, 1);
    scene.add(this.hemi);
    // sol / lua: vem do lado oposto ao da sombra desenhada no 2D (SHADOW aponta para onde a sombra cai)
    this.sun = new THREE.DirectionalLight(0xffffff, 1);
    this.sun.castShadow = true;
    const s = this.sun.shadow;
    s.mapSize.set(SHADOW_RES, SHADOW_RES);
    s.camera.left = -SHADOW_HALF; s.camera.right = SHADOW_HALF;
    s.camera.top = SHADOW_HALF; s.camera.bottom = -SHADOW_HALF;
    s.camera.near = 50; s.camera.far = 3000;
    s.bias = -0.0008;
    s.normalBias = 0.6;
    scene.add(this.sun, this.sun.target);
    // lanterna
    this.spot = new THREE.SpotLight(0xcfe2ff, 0, 780, 0.5, 0.5, 1); // cone azul-prateado (antes 0xfff1d0, penumbra 0.65)
    this.spot.castShadow = true;
    this.spot.shadow.mapSize.set(1024, 1024);
    this.spot.shadow.camera.near = 20;
    this.spot.shadow.camera.far = 800;
    this.spot.shadow.bias = -0.0006;
    this.spot.shadow.normalBias = 0.5;
    scene.add(this.spot, this.spot.target);
    // halo em volta do jogador (o "blob" de luz do 2D)
    this.halo = new THREE.PointLight(0xc6d6f2, 0, 280, 1); // frio (antes 0xfff1d6)
    scene.add(this.halo);
    // luzes dinâmicas
    this.dyn = [];
    for (let i = 0; i < MAX_DYN; i++) {
      const l = new THREE.PointLight(0xffc27a, 0, 200, 1);
      scene.add(l);
      this.dyn.push(l);
    }
    this.snapTo = (2 * SHADOW_HALF) / SHADOW_RES;
    this.applyShadowMode();
  }

  /** Aplica as opções de sombra do menu: 'high' = sol/lua + lanterna, 'low' = só sol/lua, 'off' = nenhuma. */
  applyShadowMode() {
    const m = settings.shadows;
    if (m === this.shadowMode) return;
    this.shadowMode = m;
    this.gl.shadowMap.enabled = m !== 'off';
    this.sun.castShadow = m !== 'off';
    this.spot.castShadow = m === 'high';
    // trocar castShadow muda o número de sombras nos shaders
    this.scene.traverse((o) => { if (o.material) { const mats = Array.isArray(o.material) ? o.material : [o.material]; for (const mt of mats) mt.needsUpdate = true; } });
  }

  /** Preset da iluminação do jogo. No título a escuridão é no máximo 0,6 (como no 2D). */
  preset(game) {
    const name = DARKNESS[settings.lighting] === undefined ? 'night' : settings.lighting;
    return { name, p: PRESETS[name], title: game.state === 'title' };
  }

  update(game, cam, lightList) {
    this.applyShadowMode();
    const { name, p, title } = this.preset(game);
    // no título a noite fica menos escura
    const lift = title && name === 'night' ? 0.55 : 0;
    this.hemi.color.set(p.sky);
    this.hemi.groundColor.set(p.ground);
    this.hemi.intensity = p.hemi + lift * 0.9;
    this.sun.color.set(p.sun);
    this.sun.intensity = p.sunI + lift * 0.8;
    this.scene.background = _c.set(p.bg);

    // sol/lua seguem o foco da câmera (posição "encaixada" na grade da sombra, para as sombras não tremerem)
    const fx = Math.round(cam.x / this.snapTo) * this.snapTo, fz = Math.round(cam.y / this.snapTo) * this.snapTo;
    const H = 1600, horiz = H / Math.tan(SUN_ELEV);
    const hl = Math.hypot(SHADOW.dx, SHADOW.dy) || 1;
    this.sun.target.position.set(fx, 0, fz);
    this.sun.position.set(fx - (SHADOW.dx / hl) * horiz, H, fz - (SHADOW.dy / hl) * horiz);
    this.sun.target.updateMatrixWorld();

    // lanterna e halo
    const p0 = game.player;
    const playing = game.state !== 'title' && game.state !== 'dying' && p0;
    let ax = cam.x, az = cam.y, aim = (game.titleT || 0) * 0.3, on = false;
    if (playing) { ax = p0.x; az = p0.y; aim = p0.aim; on = true; }
    else if (game.state === 'title') on = true; // no título, um feixe gira em volta do centro da tela
    const dark = 1 - (name === 'day' ? 1 : name === 'dusk' ? 0.55 : 0.2) ;
    // quanto mais claro o ambiente, menos a lanterna importa (de dia, quase some)
    const k = name === 'day' ? 0.08 : name === 'dusk' ? 0.6 : 1;
    const c = Math.cos(aim), s = Math.sin(aim);
    this.spot.position.set(ax - c * 8, 128, az - s * 8);
    this.spot.target.position.set(ax + c * 340, 0, az + s * 340);
    this.spot.target.updateMatrixWorld();
    this.spot.intensity = on ? LAMP_I * k : 0;
    this.halo.position.set(ax, 72, az);
    this.halo.intensity = playing ? HALO_I * k : 0;
    void dark;

    // luzes de ponto: as mais fortes entre as que a lista do jogo trouxe
    const picks = [];
    if (lightList) {
      for (const l of lightList) {
        const score = l.sel !== undefined ? l.sel : l.a * l.r; // `sel`: valor sem o tremor, para o conjunto das 8 não mudar a cada quadro
        if (score < 20) continue;
        picks.push([score, l]);
      }
      picks.sort((u, v) => v[0] - u[0]);
    }
    for (let i = 0; i < MAX_DYN; i++) {
      const pl = this.dyn[i];
      const e = picks[i];
      if (!e) { pl.intensity = 0; continue; }
      const l = e[1];
      pl.position.set(l.x, l.h !== undefined ? l.h : 48, l.y);
      pl.distance = l.r * 1.3;
      pl.intensity = l.a * (80 + l.r * 0.5) * (name === 'day' ? 0.35 : 1);
      pl.color.set(l.color || '#ffc27a');
    }
    this.litCount = picks.length;
  }

  /** Quanto da luz ambiente chega à fumaça e à poeira, que não recebem as luzes da cena (RGB, 0..1). */
  tint(game) {
    const { name, title } = this.preset(game);
    // antes: dia [1, 1, 1], crepúsculo [0.66, 0.62, 0.7], noite [0.3, 0.33, 0.5], título à noite [0.5, 0.52, 0.66]
    const t = name === 'day' ? [0.82, 0.85, 0.9] : name === 'dusk' ? [0.5, 0.5, 0.58] : [0.22, 0.25, 0.42];
    if (title && name === 'night') return [0.4, 0.43, 0.6];
    return t;
  }

  /** Quantas luzes de ponto estão acesas (para os testes). */
  get activeDynamic() {
    return this.dyn.filter((l) => l.intensity > 0).length;
  }
}
