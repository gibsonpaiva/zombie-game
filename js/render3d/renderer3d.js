import * as THREE from '../vendor/three/three.module.js';
import { WORLD } from '../config.js';
import { World3D } from './world3d.js';
import { Lights3D } from './lights3d.js';
import { Actors3D } from './actors3d.js';
import { occ } from './occlusion.js';
import { Fx3D } from './fx3d.js';
import { Fog3D } from './fog3d.js';
import { Blocks3D } from './blocks3d.js';
import { Rain3D } from './rain3d.js';
import { Lamps3D } from './lamps3d.js';

/**
 * Desenho 3D do jogo (Three.js). A simulação continua toda em x/y no plano do mapa; aqui
 * x do mundo vira X, y do mundo vira Z e a altura vira Y. A cena é desenhada numa fração da
 * tela (1/PX) e ampliada sem suavizar pelo Game, o que dá o visual de pixels grandes.
 */
export const PX = 3; // tamanho do "pixel" em px de tela


export class Renderer3D {
  constructor(game) {
    this.game = game;
    this.canvas = document.createElement('canvas');
    this.gl = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false, alpha: false, stencil: true, powerPreference: 'high-performance' });
    this.gl.setPixelRatio(1);
    this.gl.setClearColor(0x06070c, 1);
    this.gl.shadowMap.type = THREE.PCFShadowMap;
    this.gl.shadowMap.enabled = true;
    this.scene = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera(30, 1.6, 20, 7000);
    this.rw = 1;
    this.rh = 1;
    this.groundAt = 0;
    this.occlusionOn = true;
    this.colors = new Map();
    this.lights = new Lights3D(this.scene, this.gl);
    this.buildGround(game.map);
    this.world = new World3D(this.scene, game.map);
    this.blocks = new Blocks3D(this.scene, this.world);
    this.lamps = new Lamps3D(this.scene, game.map); // postes de luz da cidade (depois do World3D: usa a grade de árvores)
    this.fog = new Fog3D(this.scene, game.fog);
    this.rain = new Rain3D(this.scene);
    this.buildActors();
    this.fx = new Fx3D(this.scene, game);
    this.fx.lamps = this.lamps; // o Fx3D desenha os brilhos dos postes no lote aditivo
  }

  buildGround(map) {
    const tex = new THREE.CanvasTexture(map.buildGround3d()); // o chão sem prédios nem árvores (viram modelos)
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    this.groundTex = tex;
    const geo = new THREE.PlaneGeometry(WORLD.W, WORLD.H);
    geo.rotateX(-Math.PI / 2); // o topo da textura (v = 1) fica no norte (y = 0 do mundo)
    const ground = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: tex }));
    ground.receiveShadow = true;
    ground.position.set(WORLD.W / 2, 0, WORLD.H / 2);
    this.ground = ground;
    this.scene.add(ground);
  }

  buildActors() {
    this.actors = new Actors3D(this.scene);
  }

  /** Tamanho da tela em px de CSS; a cena é desenhada em 1/PX disso. */
  resize(w, h) {
    this.rw = Math.max(1, Math.round(w / PX));
    this.rh = Math.max(1, Math.round(h / PX));
    this.gl.setSize(this.rw, this.rh, false);
    this.cam.aspect = w / h; // a imagem é esticada para a tela inteira, então a proporção é a da tela
    this.cam.updateProjectionMatrix();
  }

  color(hex) {
    let c = this.colors.get(hex);
    if (!c) { c = new THREE.Color(hex); this.colors.set(hex, c); }
    return c;
  }

  /** Desenha um quadro: prepara a cena (câmera, modelos, luzes, efeitos) e manda para a placa de vídeo. */
  render(game) {
    const t0 = performance.now();
    this.prepare(game);
    const t1 = performance.now();
    this.gl.render(this.scene, this.cam);
    this.prepareMs = t1 - t0;
    this.submitMs = performance.now() - t1;
  }

  /** Tudo o que o quadro precisa antes do desenho (só CPU). */
  prepare(game) {
    const cam = game.camera;
    // câmera
    this.cam.position.set(cam.x, cam.py, cam.y + cam.pz);
    this.cam.up.set(0, 1, 0);
    this.cam.lookAt(cam.x, 0, cam.y);
    // o tremor desloca a imagem em px de tela (em px do alvo: ÷PX)
    this.cam.setViewOffset(this.rw, this.rh, -cam.ox / PX, -cam.oy / PX, this.rw, this.rh);
    // chão: as manchas de sangue e o queimado são pintados em map.canvas; reenvia no máximo ~8x por segundo
    const now = performance.now();
    if (game.map.dirty && now - this.groundAt > 120) {
      game.map.dirty = false;
      this.groundAt = now;
      this.groundTex.needsUpdate = true;
    }
    this.syncActors(game);
    if (game.destruction) this.blocks.sync(game.destruction);
    // luzes e sombras
    const view = cam.view(60);
    game.collectLights(view);
    this.lamps.update(game, view, cam, game.lights); // postes: brilho do quadro e as luzes de ponto dos mais próximos
    this.lights.update(game, cam, game.lights);
    this.syncOcclusion(game);
    this.fog.update(cam);
    this.rain.update(game, cam, this.lights, this.rw, this.rh);
    this.fx.update(game, cam, this.lights.tint(game), this.rh / (2 * cam.tanV));
  }

  /** Buracos pontilhados nos prédios e árvores que ficam na frente do jogador (e do aliado). */
  syncOcclusion(game) {
    const cam = game.camera;
    let n = 0;
    const add = (e, h) => {
      const s = cam.worldToScreen(e.x, e.y, h);
      occ.holes.value[n].set(s.x / PX, this.rh - s.y / PX, 30, s.depth);
      n++;
    };
    if (this.occlusionOn && game.state !== 'title') {
      if (game.player && game.state !== 'dying') add(game.player, 16);
      if (game.bot && game.bot.state !== 'jailed') add(game.bot, 16);
    }
    occ.count.value = n;
  }

  syncActors(game) {
    this.actors.sync(game);
  }
}
