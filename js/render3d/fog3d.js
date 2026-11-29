import * as THREE from '../vendor/three/three.module.js';
import { settings } from '../settings.js';

/**
 * Neblina baixa em 3 camadas de planos translúcidos rente ao chão, andando em direções diferentes.
 * Usa a mesma textura de ruído e o mesmo mapa de densidade do 2D (forte na floresta e no rio, fraca na cidade).
 * Os planos são iluminados pelas luzes da cena, então o feixe da lanterna e as explosões "acendem" a névoa.
 */
const WORLD = 4096;
const SIZE = 2900;

// altura, tamanho do ladrilho do ruído, velocidade (x, y), deslocamento inicial, opacidade
// (antes: alturas 5, 14, 28 e opacidades 0.2, 0.17, 0.11; agora mais baixa e mais densa)
const LAYERS = [
  { h: 4, tile: 900, vx: 14, vy: 6, ox: 0, oy: 0, a: 0.3 },
  { h: 10, tile: 620, vx: -9, vy: 11, ox: 300, oy: 170, a: 0.24 },
  { h: 19, tile: 1300, vx: 5, vy: -4, ox: 90, oy: 400, a: 0.13 },
];

// cor do plano (a luz da cena multiplica) e multiplicador da opacidade por iluminação: azul-marinho à noite, cinza frio de dia
const MOOD = {
  night: { color: new THREE.Color('#7f98c8'), k: 1 },
  dusk: { color: new THREE.Color('#9aa6c0'), k: 0.9 },
  day: { color: new THREE.Color('#b4c0d2'), k: 0.7 },
};

export class Fog3D {
  constructor(scene, fog) {
    this.fog = fog;
    const noise = new THREE.CanvasTexture(fog.noise);
    noise.wrapS = noise.wrapT = THREE.RepeatWrapping;
    noise.colorSpace = THREE.SRGBColorSpace;
    const dens = new THREE.CanvasTexture(fog.density);
    dens.wrapS = dens.wrapT = THREE.ClampToEdgeWrapping;
    this.layers = LAYERS.map((L) => {
      const mat = new THREE.MeshLambertMaterial({ color: 0xa8bad6, transparent: true, depthWrite: false });
      const uni = { uNoise: { value: noise }, uDens: { value: dens }, uOff: { value: new THREE.Vector2() }, uTile: { value: L.tile }, uStrength: { value: L.a }, uWorld: { value: WORLD } };
      mat.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, uni);
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec2 vFogXZ;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFogXZ = (modelMatrix * vec4(position, 1.0)).xz;');
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying vec2 vFogXZ;\nuniform sampler2D uNoise;\nuniform sampler2D uDens;\nuniform vec2 uOff;\nuniform float uTile;\nuniform float uStrength;\nuniform float uWorld;')
          .replace('#include <color_fragment>', `#include <color_fragment>
  float fogNoise = texture2D(uNoise, (vFogXZ + uOff) / uTile).a;
  float fogDens = texture2D(uDens, vFogXZ / uWorld).a;
  diffuseColor.a *= fogNoise * fogDens * uStrength;`);
      };
      mat.customProgramCacheKey = () => 'fog3d';
      const geo = new THREE.PlaneGeometry(SIZE, SIZE);
      geo.rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(geo, mat);
      m.position.y = L.h;
      m.renderOrder = 15;
      m.frustumCulled = false;
      scene.add(m);
      return { L, mesh: m, uni };
    });
  }

  update(cam) {
    const on = settings.fog;
    const t = this.fog.t;
    const mood = MOOD[settings.lighting] || MOOD.night;
    for (const { L, mesh, uni } of this.layers) {
      mesh.visible = on;
      mesh.position.x = cam.x;
      mesh.position.z = cam.y;
      uni.uOff.value.set(-L.vx * t + L.ox, -L.vy * t + L.oy);
      uni.uStrength.value = L.a * mood.k;
      mesh.material.color.copy(mood.color);
    }
  }
}
