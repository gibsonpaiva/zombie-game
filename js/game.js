import { WORLD, TOWN, PLAYER_SPAWN, FONT, GRENADE, TURRET, BARRICADE, DRONE, JETPACK, BOT, MEDKIT_CHANCE, RUMBLE, RUMBLE_RANGE, UPG, xpForLevel, auraStats } from './config.js';
import { settings, saveSettings } from './settings.js';
import { SpatialHash, TAU, rand, clamp, damp, angleLerp, angleDiff, formatTime } from './utils.js';
import { sfx } from './audio.js';
import { Input } from './input.js';
import { Camera } from './camera.js';
import { GameMap } from './map.js';
import { FlowField } from './flowfield.js';
import { Fog } from './fog.js';
import { Pad, BTN } from './gamepad.js';
import { setHintMode, hintText, hintHTML } from './hints.js';
import { Effects } from './effects.js';
import { spawnMuzzle, trailBullets, drawMuzzle } from './muzzle.js';
import { jetLaunch, jetExhaust, jetArrive, trailPulse, trailLights } from './jetfx.js';
import { igniteBurst, ricochetFx, shieldBreakFx, shieldBackFx, secondChanceFx, jetBlastFx, drawCardFx } from './cardfx.js'; // visual das cartas
import { flicker, FIRE_LIGHT } from './fire.js';
import { Spawner } from './spawner.js';
import { Destruction } from './destruction.js';
import { Player } from './entities/player.js';
import { Turret } from './entities/turret.js';
import { Drone } from './entities/drone.js';
import { Bot } from './entities/bot.js';
import { Renderer3D } from './render3d/renderer3d.js';
import { GroundCtx } from './render3d/groundctx.js';
import { Barricade, obbOverlap } from './entities/barricade.js';
import { loadRecords, submitRecord, clearRecords, formatDate } from './records.js';
import { rollUpgrades, frenzyPerKill, jetBlastStats, shieldCooldown } from './upgrades.js';
import { ContextMenu } from './ui/contextMenu.js';
import { HUD } from './ui/hud.js';
import { LevelUpUI } from './ui/levelup.js';
import { Minimap } from './ui/minimap.js';

const TIER_MESSAGES = [
  null,
  ['AMEAÇA 2', 'RUNNERS DETECTADOS'],
  ['AMEAÇA 3', 'TANKS A CAMINHO'],
  ['AMEAÇA 4', 'RINOCERONTES SOLTOS'],
];

const near = [];
const nearR = []; // busca do ricochete (não pode reaproveitar `near`, que o laço das balas está percorrendo)
let _bp = new Float32Array(512); // pontos da cauda e da cabeça de cada bala na tela (reaproveitado a cada quadro)
const _s0 = { x: 0, y: 0, depth: 0 }, _s1 = { x: 0, y: 0, depth: 0 }; // saída de worldToScreen (cauda e cabeça), reaproveitada
// traçante: cauda longa que esfria para vermelho escuro (camadas por trecho, sem gradiente); aliado: mais fino e mais escuro
// [de, até, largura, opacidade, cor] (de/até = fração do comprimento, 0 = cauda, 1 = cabeça)
const TRACER_TAIL = 0.06; // segundos de voo (jogador e aliado); antes 0,026
const TRACER = [
  [0, 1, 3.4, 0.15, '#ff2a14'],
  [0, 1, 1.3, 0.5, '#8a140e'],
  [0.35, 1, 1.3, 0.85, '#ff4a1a'],
  [0.7, 1, 1.3, 1, '#ffb070'],
  [0.9, 1, 1.3, 1, '#fff0d8'],
];
// bala incendiária (carta Balas Incendiárias): laranja-fogo, cauda vermelho-escura e cabeça amarela
const TRACER_INC = [
  [0, 1, 3.8, 0.2, '#ff5a10'],
  [0, 1, 1.5, 0.55, '#a8260a'],
  [0.3, 1, 1.5, 0.9, '#ff7a1a'],
  [0.65, 1, 1.5, 1, '#ffc040'],
  [0.88, 1, 1.5, 1, '#fff2a0'],
];
const TRACER_BOT = [
  [0, 1, 2.2, 0.12, '#d02010'],
  [0, 1, 0.8, 0.45, '#701010'],
  [0.4, 1, 0.8, 0.8, '#d8461c'],
  [0.8, 1, 0.8, 0.95, '#f2a878'],
];
// sangue seco e granulado: vermelho escuro a quase preto, com poucos pontos vivos (a repetição de uma cor pesa a chance de sair)
const BLOOD_RED = ['#2a0609', '#3a0a10', '#3a0a10', '#5a0c18', '#5a0c18', '#861c1e', '#a01830'];
const BLOOD_TANK = ['#26381a', '#2f4a16', '#3e5a1a', '#3e5a1a', '#5d7a2a'];
const BLOOD_TANK_DEATH = ['#26381a', '#2f4a16', '#3e5a1a', '#3e5a1a', '#5d7a2a', '#9acd32'];
// poças pintadas no chão (rgba, escolhida célula a célula pelo Effects.pool)
const POOL_RED = ['rgba(26,4,8,0.82)', 'rgba(42,7,12,0.78)', 'rgba(58,10,16,0.74)', 'rgba(90,14,24,0.62)'];
const POOL_TANK = ['rgba(26,38,18,0.78)', 'rgba(40,58,22,0.72)', 'rgba(62,90,26,0.6)'];

export class Game {
  constructor() {
    this.canvas = document.getElementById('game');
    this.ctx = this.canvas.getContext('2d');
    this.input = new Input();
    this._rumbleAt = {};
    this.pad = new Pad();
    this.input.pad = this.pad;
    this.inputMode = 'kbm'; // 'kbm' (teclado e mouse) | 'pad' (controle): vale o último aparelho usado
    this.padAng = -Math.PI / 2; // direção do analógico direito (marca de destino dos itens)
    this.padTilt = 0.6;         // quão longe a marca fica (0..1 do alcance do item)
    this.camera = new Camera();
    this.r3d = null;      // desenho 3D (js/render3d)
    this.map = new GameMap(1337);
    this.flow = new FlowField(this.map, 32);
    this.fog = new Fog(this.map);
    this.effects = new Effects();
    this.effects.ground = this.map;
    this.destruction = new Destruction(this); // prédios e árvores que quebram (destruction.js)
    this.spawner = new Spawner(this);
    this.enemyHash = new SpatialHash(WORLD.W, WORLD.H, 64);
    this.menu = new ContextMenu(document.getElementById('menu-layer'));
    this.hud = new HUD();
    this.levelUI = new LevelUpUI(document.getElementById('levelup'));
    this.minimap = new Minimap(document.getElementById('minimap'), this.map);
    this.el = {
      title: document.getElementById('title'),
      gameover: document.getElementById('gameover'),
      banner: document.getElementById('banner'),
      toast: document.getElementById('zone-toast'),
      mute: document.getElementById('mute-btn'),
      rest: document.getElementById('rest-msg'),
      restTitle: document.getElementById('rest-title'),
    };

    this.state = 'title';
    this.player = new Player(PLAYER_SPAWN.x, PLAYER_SPAWN.y);
    this.enemies = [];
    this.bullets = [];
    this.gems = [];
    this.pickups = [];
    this.lights = [];
    this.slot = 1;
    this.grenade = { cd: 0, pop: 0, charges: GRENADE.charges, max: GRENADE.charges };
    this.grenades = [];
    this.turrets = [];    // torretas ativas (até 2 com a carta Torreta Gêmea); `this.turret` devolve a primeira
    this.turretItem = { cd: 0, pop: 0, deny: 0, charges: 1, max: 1 };
    this.frenzy = { stacks: 0, t: 0 };   // carta Frenesi: pilhas de cadência e segundos até todas expirarem
    this.secondChanceUsed = false;       // carta Segunda Chance: já reviveu nesta partida?
    this.barricades = [];
    this.barricadeItem = { charges: BARRICADE.charges, cd: 0, pop: 0, deny: 0 };
    this.prevSlot = 1;
    this.drone = null;
    this.bot = null;      // aliado (ver entities/bot.js)
    this.botHint = 0;     // segundos até o aviso de que há um aliado preso
    this.droneItem = { cd: 0, pop: 0, deny: 0, time: 0 };
    this.jetItem = { cd: 0, pop: 0, deny: 0 };  // jetpack (Shift / ○)
    this.jetTickT = 0;
    this.fireTrails = [];                       // rastros de fogo do jetpack: { x0, y0, x1, y1, life, max, w, growing }
    this.menuClosedAt = 0;
    this.time = 0;
    this.realTime = 0;
    this.timeScale = 1;
    this.camera.snap(TOWN.x, TOWN.y);

    this.resize();
    window.addEventListener('resize', () => this.resize());
    this.bindInput();
    this.updateMuteButton();
    this.toTitle();

    this.last = performance.now();
    this.fpsAcc = 0;
    this.fpsFrames = 0;
    this.frame = this.frame.bind(this);
    this.initRender3d();
    requestAnimationFrame(this.frame);
  }

  /* ---------------- setup ---------------- */

  /** Compatibilidade: a primeira torreta ativa (ou null). O código novo usa `turrets` (há duas com a carta Torreta Gêmea). */
  get turret() {
    return this.turrets.length ? this.turrets[0] : null;
  }

  /** Liga o desenho 3D (Three.js). Sem WebGL o jogo não tem como desenhar: mostra o motivo na tela de carregamento. */
  initRender3d() {
    try {
      this.r3d = new Renderer3D(this);
      this.r3d.resize(this.camera.vw, this.camera.vh);
    } catch (e) {
      console.error(e);
      throw new Error('não foi possível iniciar o WebGL (gráficos 3D). Use um navegador atualizado, com a aceleração de vídeo ligada.');
    }
  }
  resize() {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = window.innerWidth, h = window.innerHeight;
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.camera.resize(w, h);
    if (this.r3d) this.r3d.resize(w, h);
    this.minimap.resize();
    this.vignettes = { night: this.makeVignette(w, h, 0.84), dusk: this.makeVignette(w, h, 0.72), day: this.makeVignette(w, h, 0.55) };
    this.vignette = this.vignettes.night;
    if (this.state === 'paused' || this.state === 'levelup' || this.state === 'gameover') this.render();
  }

  /** Vinheta azul-marinho escura; `edge` é a opacidade na borda (antes: preto, 0,65, começando em 30% do lado menor). */
  makeVignette(w, h, edge = 0.65) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, w >> 1);
    c.height = Math.max(1, h >> 1);
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(c.width / 2, c.height / 2, Math.min(c.width, c.height) * 0.24, c.width / 2, c.height / 2, Math.hypot(c.width, c.height) / 2);
    gr.addColorStop(0, 'rgba(2,5,14,0)');
    gr.addColorStop(0.55, `rgba(2,5,14,${(edge * 0.4).toFixed(3)})`);
    gr.addColorStop(1, `rgba(2,5,14,${edge})`);
    g.fillStyle = gr;
    g.fillRect(0, 0, c.width, c.height);
    return c;
  }

  bindInput() {
    const unlock = () => sfx.init();
    this.input.on('pointerdown', unlock);
    this.input.on('keydown', unlock);
    this.input.on('keydown', () => this.setInputMode('kbm'));
    this.input.on('mousemove', () => this.setInputMode('kbm'));
    this.input.on('pointerdown', () => this.setInputMode('kbm'));
    this.pad.onConnect = () => {
      this.toastZone('CONTROLE CONECTADO');
      this.menu.refreshAll();
    };
    this.pad.onDisconnect = () => {
      this.toastZone('CONTROLE DESCONECTADO');
      this.menu.refreshAll();
      // se estava jogando com o controle, pausa para o jogador não ser pego de surpresa
      if (this.inputMode === 'pad' && this.state === 'playing') {
        const c = this.menuCenter();
        this.pause(c.x, c.y);
      }
      this.setInputMode('kbm');
    };
    this.input.on('pointerdown', (e) => {
      // só clique esquerdo direto no canvas; ignora o clique que acabou de fechar o menu
      if (e.button !== 0 || e.target !== this.canvas) return;
      if (this.state !== 'playing' || this.slot < 2) return;
      if (performance.now() - this.menuClosedAt < 200) return;
      if (this.slot === 2) this.throwGrenade();
      else if (this.slot === 3) this.placeTurret();
      else if (this.slot === 4) this.placeBarricade();
    });

    this.input.on('contextmenu', (e) => {
      sfx.init();
      if (this.state === 'playing' || this.state === 'paused') this.pause(e.clientX, e.clientY);
      else if (this.state === 'title') this.openTitleMenu(e.clientX, e.clientY);
    });

    this.input.on('keydown', (e) => {
      if (this.menu.isOpen && this.menu.handleKey(e)) return;
      if (this.state === 'levelup') { this.levelUI.handleKey(e); return; }
      if (e.code === 'KeyM' && this.state === 'playing') this.minimap.toggleBig();
      if (this.state !== 'playing') return;
      if (e.code === 'Digit1' || e.code === 'Numpad1') this.setSlot(1);
      else if (e.code === 'Digit2' || e.code === 'Numpad2') this.setSlot(2);
      else if (e.code === 'Digit3' || e.code === 'Numpad3') this.setSlot(3);
      else if (e.code === 'KeyQ') this.toggleBuild();
      else if (e.code === 'KeyE') this.callDrone();
      else if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') this.useJetpack();
      else if (e.code === 'Escape' || e.code === 'KeyP') this.pause(this.input.mouse.x, this.input.mouse.y);
      else if (e.code === 'Space') this.setAim(settings.aimMode === 'auto' ? 'manual' : 'auto');
    });

    this.input.on('blur', () => {
      if (this.state === 'playing') this.pause(innerWidth / 2 - 120, innerHeight / 2 - 120);
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.state === 'playing') this.pause(innerWidth / 2 - 120, innerHeight / 2 - 120);
    });

    this.el.mute.addEventListener('click', (e) => {
      e.stopPropagation();
      sfx.init();
      this.toggleMute();
    });
  }

  /* ---------------- controle (DualSense) ---------------- */

  /** Posição do menu quando não há mouse para indicar: centro da tela. */
  menuCenter() {
    return { x: innerWidth / 2 - 120, y: innerHeight / 2 - 210 };
  }

  setInputMode(mode) {
    if (mode === 'pad' && !this.pad.connected) return;
    if (this.inputMode === mode) return;
    this.inputMode = mode;
    document.body.classList.toggle('padmode', mode === 'pad');
    if (mode === 'pad') {
      this.padAng = this.player.aim;
      this.padTilt = 0.6;
    }
    this.applyHints();
    this.menu.refreshAll();
  }

  /** Troca as dicas na tela entre teclas e ícones do controle (HUD, título, cartas, menus). */
  applyHints() {
    setHintMode(this.inputMode);
    const keys = { 'slot-1': 'slot1', 'slot-2': 'slot2', 'slot-3': 'slot3', 'slot-q': 'slotQ', 'slot-e': 'slotE', 'slot-j': 'slotJ' };
    for (const [id, hint] of Object.entries(keys)) {
      const el = document.querySelector(`#${id} .slot-key`);
      if (el) el.innerHTML = hintHTML(hint);
    }
    const foot = document.querySelector('.title-foot');
    if (foot) foot.innerHTML = hintHTML('titleFoot');
    const sub = document.querySelector('#levelup .lu-sub');
    if (sub) sub.innerHTML = hintHTML('pickCard');
    this.hud.cache = {}; // força o HUD a reescrever os textos
  }
  /**
   * Vibração do controle. Só vibra quando o jogador está usando o controle; cada tipo tem um
   * intervalo mínimo para não "metralhar" o atuador.
   */
  rumble(kind, scale = 1) {
    if (this.inputMode !== 'pad' || !this.pad.connected) return;
    const R = RUMBLE[kind];
    if (!R) return;
    const now = performance.now();
    if (now - (this._rumbleAt[kind] || 0) < R.gap) return;
    if (this.pad.rumble(Math.min(1, R.strong * scale), Math.min(1, R.weak * scale), R.ms)) this._rumbleAt[kind] = now;
  }
  /** Explosão: a força cai com a distância até o jogador (sem efeito além de 900 px). */
  rumbleBlast(x, y, power = 1) {
    const k = clamp(1 - Math.hypot(x - this.player.x, y - this.player.y) / RUMBLE_RANGE, 0, 1);
    if (k < 0.05) return;
    this.rumble('boom', power * (0.35 + 0.65 * k));
  }

  /**
   * Ponto do mundo para onde o jogador "aponta" (marca de destino dos itens): o mouse, ou no controle
   * a direção do analógico direito, a uma distância proporcional à inclinação (até `range`).
   */
  aimWorld(range) {
    const p = this.player;
    if (this.inputMode === 'pad') {
      const d = this.padTilt * range;
      return { x: p.x + Math.cos(this.padAng) * d, y: p.y + Math.sin(this.padAng) * d };
    }
    return this.camera.screenToWorld(this.input.mouse.x, this.input.mouse.y);
  }

  /** Mira manual (o jogador decide a direção) em vez da mira automática do rifle? */
  manualAimActive() {
    if (this.slot !== 1) return true;
    return this.inputMode === 'pad' ? settings.padAim === 'stick' : settings.aimMode === 'manual';
  }

  /** O rifle está "apertado" para atirar? (controle: analógico direito inclinado; mouse: sempre na mira manual) */
  rifleHeld() {
    if (this.inputMode === 'pad') return settings.padAim === 'stick' ? this.pad.rs.mag > 0.15 : !!this.target;
    return settings.aimMode === 'manual' || !!this.target;
  }

  /** R2: usa o item equipado (arremessar, posicionar). */
  usePadItem() {
    if (this.slot === 2) this.throwGrenade();
    else if (this.slot === 3) this.placeTurret();
    else if (this.slot === 4) this.placeBarricade();
  }

  /** L1 / R1: passa entre rifle, granada e torreta (sai do modo de construção). */
  cycleSlot(dir) {
    const order = [1, 2, 3];
    const cur = this.slot === 4 ? this.prevSlot : this.slot;
    const i = Math.max(0, order.indexOf(cur));
    this.setSlot(order[(i + dir + order.length) % order.length]);
  }

  /** Lê o controle (todo quadro, inclusive em pausa/level up) e age conforme o estado do jogo. */
  updatePad(dt) {
    const pad = this.pad;
    pad.rumbleEnabled = settings.padRumble;
    pad.poll(dt);
    if (pad.activity) this.setInputMode('pad');
    if (this.padDebug) this.updatePadDebug();
    if (!pad.connected) return;

    // analógico direito: direção e distância da marca de destino (fica onde estava ao soltar)
    if (pad.rs.mag > 0.15) {
      this.padAng = pad.rs.ang;
      this.padTilt = Math.max(0.35, pad.rs.mag);
    }

    if (this.menu.isOpen) { this.padMenu(); return; }
    if (this.state === 'levelup') { this.padCards(); return; }
    if (this.state === 'playing') { this.padPlayButtons(); return; }
    // título ou game over com o menu fechado: reabre
    if ((this.state === 'title' || this.state === 'gameover') && (pad.pressed(BTN.CROSS) || pad.pressed(BTN.OPTIONS))) {
      const c = this.menuCenter();
      if (this.state === 'title') this.openTitleMenu(c.x, c.y);
    }
  }

  /** Leitura ao vivo do controle (menu DualSense › Mostrar leitura): ajuda a achar problemas de mapeamento. */
  updatePadDebug() {
    let el = this._padDebugEl;
    if (!el) {
      el = this._padDebugEl = document.createElement('pre');
      el.id = 'pad-debug';
      document.body.appendChild(el);
    }
    const pad = this.pad, f = (v) => (v >= 0 ? '+' : '') + v.toFixed(2);
    const mv = this.input.moveVector();
    el.textContent = pad.connected
      ? `${pad.id}\nmapa: ${pad.mapping || '(nenhum)'} · controles listados: ${pad.count}\nesq: ${f(pad.raw.lx)} ${f(pad.raw.ly)}   dir: ${f(pad.raw.rx)} ${f(pad.raw.ry)}\nmovimento: ${f(mv.x)} ${f(mv.y)}   velocidade: ${Math.round(this.player.vx)} ${Math.round(this.player.vy)}`
      : 'nenhum controle detectado (aperte um botão)';
  }
  setPadDebug(on) {
    this.padDebug = on;
    if (!on && this._padDebugEl) {
      this._padDebugEl.remove();
      this._padDebugEl = null;
    }
  }
  /** Menu aberto: o controle gera as teclas de navegação do menu em cascata. */
  padMenu() {
    const pad = this.pad;
    const dirs = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' };
    for (const [d, code] of Object.entries(dirs)) if (pad.navPressed(d)) this.menu.handleKey({ code });
    if (pad.pressed(BTN.CROSS)) this.menu.handleKey({ code: 'Enter' });
    if (pad.pressed(BTN.CIRCLE)) this.menu.handleKey({ code: 'Escape' });
    // Options fecha o menu de pausa (retoma o jogo)
    if (pad.pressed(BTN.OPTIONS) && this.state === 'paused') this.menu.close();
  }

  /** Cartas de level up: ← → movem o foco e ✕ escolhe. */
  padCards() {
    const pad = this.pad;
    if (pad.navPressed('left')) this.levelUI.moveFocus(-1);
    if (pad.navPressed('right')) this.levelUI.moveFocus(1);
    if (pad.pressed(BTN.CROSS)) this.levelUI.confirm();
  }

  /** Botões do controle durante a partida. */
  padPlayButtons() {
    const pad = this.pad;
    if (pad.pressed(BTN.R2)) this.usePadItem();
    if (pad.pressed(BTN.L1)) this.cycleSlot(-1);
    if (pad.pressed(BTN.R1)) this.cycleSlot(1);
    if (pad.pressed(BTN.LEFT)) this.setSlot(1);
    if (pad.pressed(BTN.UP)) this.setSlot(2);
    if (pad.pressed(BTN.RIGHT)) this.setSlot(3);
    if (pad.pressed(BTN.SQUARE)) this.toggleBuild();
    if (pad.pressed(BTN.TRIANGLE)) this.callDrone();
    if (pad.pressed(BTN.CIRCLE)) this.useJetpack(); // ○ só era usado nos menus (voltar)
    if (pad.pressed(BTN.L3)) this.setPadAim(settings.padAim === 'stick' ? 'auto' : 'stick');
    if (pad.pressed(BTN.TOUCHPAD)) this.minimap.toggleBig();
    if (pad.pressed(BTN.OPTIONS)) {
      const c = this.menuCenter();
      this.pause(c.x, c.y);
    }
  }

  setPadAim(mode) {
    settings.padAim = mode;
    saveSettings();
    this.target = null;
  }

  /* ---------------- items ---------------- */

  setSlot(n) {
    if (this.slot === n) return;
    this.slot = n;
    sfx.uiHover();
    this.target = null;
  }

  /** Esconde o cursor do sistema quando há mira própria (mira manual ou granada). */
  updateCursor() {
    const hide = this.state === 'playing' && (settings.aimMode === 'manual' || this.slot >= 2);
    if (hide !== this._cursorHidden) {
      this._cursorHidden = hide;
      this.canvas.classList.toggle('manual', hide);
    }
  }

  grenadeTarget() {
    const p = this.player;
    const m = this.aimWorld(GRENADE.range);
    let dx = m.x - p.x, dy = m.y - p.y;
    const d = Math.hypot(dx, dy) || 1;
    const k = Math.min(GRENADE.range, Math.max(GRENADE.minRange, d)) / d;
    dx *= k;
    dy *= k;
    return { x: p.x + dx, y: p.y + dy, dist: d * k, mouseX: m.x, mouseY: m.y };
  }

  throwGrenade() {
    const p = this.player;
    if (p.dead) return;
    if (this.grenade.charges <= 0) {
      sfx.deny();
      this.grenade.deny = 0.3;
      return;
    }
    const t = this.grenadeTarget();
    const dur = 0.4 + t.dist / 1000;
    this.grenades.push({
      sx: p.x, sy: p.y, tx: t.x, ty: t.y, x: p.x, y: p.y, h: 0,
      t: 0, dur, arc: 46 + t.dist * 0.16, rot: 0, spin: 14,
    });
    this.grenade.charges--;
    if (this.grenade.charges === 0) this.grenade.cd = GRENADE.cooldown; // recarga só ao gastar todas
    p.aim = Math.atan2(t.y - p.y, t.x - p.x);
    p.recoil = 3;
    sfx.throwGrenade();
    this.rumble('place');
  }

  updateGrenades(dt) {
    const g = this.grenade;
    // carta Munição de Granada: cargas máximas = base + por nível. Ao subir o máximo fora da recarga, ganha as cargas na hora
    const gmax = GRENADE.charges + UPG.grenadeAmmo.perLevel * (this.player.levels.grenadeammo || 0);
    if (g.max !== gmax) {
      if (g.cd <= 0) g.charges += gmax - g.max;
      g.max = gmax;
    }
    if (g.cd > 0) {
      g.cd -= dt;
      if (g.cd <= 0) {
        g.cd = 0;
        g.charges = g.max;
        g.pop = 0.7;
        sfx.grenadeReady();
        this.effects.ring(this.player.x, this.player.y, 8, 50, '#ffb35c', 0.35, 3);
      }
    }
    if (g.pop > 0) g.pop -= dt;
    if (g.deny > 0) g.deny -= dt;

    const list = this.grenades;
    for (let i = list.length - 1; i >= 0; i--) {
      const o = list[i];
      o.t += dt;
      const k = Math.min(1, o.t / o.dur);
      o.x = o.sx + (o.tx - o.sx) * k;
      o.y = o.sy + (o.ty - o.sy) * k;
      o.h = Math.sin(k * Math.PI) * o.arc;
      o.rot += o.spin * dt;
      if (k >= 1) {
        list.splice(i, 1);
        this.explodeGrenade(o.tx, o.ty);
      }
    }
  }

  explodeGrenade(x, y) {
    const R = GRENADE.radius;
    const fx = this.effects;
    const dp = Math.hypot(x - this.player.x, y - this.player.y);
    fx.grenadeBlast(x, y, R);
    sfx.bigExplosion(clamp(1 - dp / 900, 0, 1)); // perto: mais alto, com zumbido e som abafado
    this.rumbleBlast(x, y, 1);
    this.camera.addTrauma(dp < 700 ? 0.45 : 0.2);
    this.destruction.blast(x, y);        // arranca blocos de prédios e árvores
    this.destruction.blastDirt(x, y, R); // torrões de terra e pedra
    this.map.crater(x, y, R);            // cratera e chamuscado no chão
    this.enemyHash.query(x, y, R + 40, near);
    const victims = near.slice();
    for (const e of victims) {
      if (e.dead) continue;
      const dx = e.x - x, dy = e.y - y;
      const d = Math.hypot(dx, dy);
      if (d > R + e.radius) continue;
      const fall = 1 - 0.5 * clamp(d / R, 0, 1);
      const ux = d > 1e-3 ? dx / d : 1, uy = d > 1e-3 ? dy / d : 0;
      this.damageEnemy(e, GRENADE.damage * fall, ux, uy, { crit: false, kb: GRENADE.knockback, quiet: true });
      if (e.dead) this.destruction.corpseBurst(e, ux, uy); // só visual: blocos do zumbi voam e fica a marca chamuscada
    }
  }

  /* ---------------- drone (tecla E) ---------------- */

  callDrone() {
    const p = this.player, it = this.droneItem;
    if (p.dead) return;
    if (this.drone || it.cd > 0) {
      sfx.deny();
      it.deny = 0.3;
      return;
    }
    this.drone = new Drone(p.x, p.y);
    this.drone.angle = p.aim;
    it.time = DRONE.duration;
    sfx.droneCall();
    this.rumble('place');
    this.effects.ring(p.x, p.y, 8, 70, '#4ef2ff', 0.4, 3);
  }

  updateDrone(dt) {
    const it = this.droneItem;
    if (it.cd > 0) {
      it.cd -= dt;
      if (it.cd <= 0) {
        it.cd = 0;
        it.pop = 0.7;
        sfx.grenadeReady();
      }
    }
    if (it.pop > 0) it.pop -= dt;
    if (it.deny > 0) it.deny -= dt;

    const d = this.drone;
    if (!d) return;
    const p = this.player;
    d.update(dt);

    // segue o jogador com atraso (suavização exponencial) e balança devagar no ar
    const k = 1 - Math.exp(-DRONE.follow * dt);
    const tx = p.x + Math.sin(d.t * 0.9) * DRONE.hover, ty = p.y + Math.cos(d.t * 1.2) * DRONE.hover * 0.8;
    const nx = d.x + (tx - d.x) * k, ny = d.y + (ty - d.y) * k;
    d.vx = damp(d.vx, (nx - d.x) / dt, 8, dt);
    d.vy = damp(d.vy, (ny - d.y) / dt, 8, dt);
    d.x = nx;
    d.y = ny;

    if (!d.leaving) {
      it.time -= dt;
      if (it.time <= 0) {
        d.leaving = true;
        sfx.droneLeave();
      }
    }
    if (d.leaving && d.fade <= 0) {
      this.drone = null;
      it.cd = DRONE.cooldown; // a recarga só começa quando ele vai embora
      it.time = 0;
      return;
    }

    // alvo: zumbi vivo mais próximo dentro do alcance
    let target = null;
    if (!d.leaving && d.fade > 0.7) {
      let bd = DRONE.range * DRONE.range;
      for (const e of this.enemies) {
        if (e.dead) continue;
        const dd = (e.x - d.x) ** 2 + (e.y - d.y) ** 2;
        if (dd < bd) { bd = dd; target = e; }
      }
    }
    const want = target ? Math.atan2(target.y - (d.y - d.lift), target.x - d.x) : p.aim;
    d.angle = angleLerp(d.angle, want, 1 - Math.exp(-10 * dt));
    d.fireCd -= dt;
    if (target && d.fireCd <= 0) {
      d.fireCd = Math.max(d.fireCd + 1 / DRONE.fireRate, -0.02);
      this.droneShoot(target);
    } else if (!target) {
      d.fireCd = Math.max(d.fireCd, 0);
    }
  }

  /** Metralhadora do drone: acerto imediato (o tiro passa por cima de prédios e barricadas). */
  droneShoot(e) {
    const d = this.drone;
    const dx = e.x - d.x, dy = e.y - d.y, l = Math.hypot(dx, dy) || 1;
    this.damageEnemy(e, DRONE.damage, dx / l, dy / l, { crit: false, kb: DRONE.knockback, quiet: true });
    d.tracer = { x: e.x, y: e.y };
    d.flash = 1;
    if ((this._droneShotN = (this._droneShotN | 0) + 1) % 2 === 0) { // clarão ciano pequeno em metade dos tiros (6 por segundo)
      const c = Math.cos(d.angle), s = Math.sin(d.angle);
      spawnMuzzle(d.x + c * 23, d.y + s * 23, Math.atan2(dy, dx), 0.5, true, d, d.h - 2);
    }
    sfx.droneShot();
  }

  /* ---------------- jetpack (Shift / ○) ---------------- */

  /** Investida curta na direção em que anda (ou na da mira, se parado) que deixa um rastro de fogo. Não troca o item equipado. */
  useJetpack() {
    const p = this.player, it = this.jetItem;
    if (p.dead || this.state !== 'playing') return;
    if (it.cd > 0 || p.dash) {
      sfx.deny();
      it.deny = 0.3;
      return;
    }
    const mv = this.input.moveVector();
    const ml = Math.hypot(mv.x, mv.y);
    const dx = ml > 0.01 ? mv.x / ml : Math.cos(p.aim);
    const dy = ml > 0.01 ? mv.y / ml : Math.sin(p.aim);
    const trail = { x0: p.x, y0: p.y, x1: p.x, y1: p.y, life: JETPACK.trailLife, max: JETPACK.trailLife, w: JETPACK.trailWidth, growing: true };
    this.fireTrails.push(trail);
    while (this.fireTrails.length > JETPACK.maxTrails) this.fireTrails.shift();
    p.dash = { t: 0, dur: JETPACK.duration, k: 0, dx, dy, speed: JETPACK.distance / JETPACK.duration, trail, moved: 0 };
    it.cd = JETPACK.cooldown; // a recarga começa ao usar
    this.jetTickT = 0;        // ignita já no primeiro quadro
    sfx.jetpack();
    this.rumble('jet');
    this.camera.kick(-dx * JETPACK.kick, -dy * JETPACK.kick);
    this.camera.addTrauma(JETPACK.trauma);
    jetLaunch(this.effects, p.x, p.y, dx, dy); // estouro da saída (js/jetfx.js)
  }

  /** A investida parou contra um obstáculo: se andou menos que JETPACK.refundDist, devolve a recarga e avisa com o som de negado. */
  jetBlocked(moved) {
    if (moved >= JETPACK.refundDist) return false;
    this.jetItem.cd = 0;
    sfx.deny();
    return true; // recarga devolvida (a Explosão do Jetpack não dispara)
  }

  /**
   * Carta Explosão do Jetpack: na chegada da investida, empurra e fere os zumbis em volta (não fere jogador nem aliado).
   * Não muda a recarga nem o rastro de fogo. Sem a carta, não faz nada.
   */
  jetBlast(x, y) {
    const lvl = this.player.levels.jetblast | 0;
    if (!lvl || this.player.dead) return;
    const s = jetBlastStats(lvl);
    jetBlastFx(this.effects, x, y, s.radius); // onda de choque no raio real, poeira, línguas baixas, faíscas e luz curta (só visual)
    sfx.explosion();
    this.rumble('jet');
    this.camera.addTrauma(0.25);
    this.enemyHash.query(x, y, s.radius + 40, near);
    const victims = near.slice();
    for (const e of victims) {
      if (e.dead) continue;
      const dx = e.x - x, dy = e.y - y, d = Math.hypot(dx, dy);
      if (d > s.radius + e.radius) continue;
      const ux = d > 1e-3 ? dx / d : Math.cos(this.player.aim), uy = d > 1e-3 ? dy / d : Math.sin(this.player.aim);
      this.damageEnemy(e, s.damage, ux, uy, { crit: false, kb: s.knockback, quiet: true });
    }
  }

  updateJetpack(dt) {
    const it = this.jetItem;
    if (it.cd > 0) {
      it.cd -= dt;
      if (it.cd <= 0) {
        it.cd = 0;
        it.pop = 0.7;
        sfx.grenadeReady();
      }
    }
    if (it.pop > 0) it.pop -= dt;
    if (it.deny > 0) it.deny -= dt;

    const p = this.player, list = this.fireTrails;
    // jato nas costas, linhas de velocidade, poeira e semente do fogo durante a investida (só visual)
    if (p.dash) jetExhaust(this.effects, p, dt);
    for (let i = list.length - 1; i >= 0; i--) {
      const t = list[i];
      if (!t.growing && !t.fxDone) { // a investida acabou: nuvem na chegada e faixa chamuscada no chão (só visual)
        t.fxDone = true;
        const ex = t.x1 - t.x0, ey = t.y1 - t.y0, el = Math.hypot(ex, ey);
        jetArrive(this.effects, t.x1, t.y1, el > 1e-6 ? ex / el : 1, el > 1e-6 ? ey / el : 0);
        this.map.scorchLine(t.x0, t.y0, t.x1, t.y1, t.w);
      }
      if (!t.growing) t.life -= dt; // enquanto a investida dura, o rastro não envelhece
      if (t.life <= 0) list.splice(i, 1);
    }
    if (!list.length) return;
    this.jetTickT -= dt;
    if (this.jetTickT > 0) return;
    this.jetTickT = JETPACK.tickInterval;
    for (const t of list) this.fireTrailTick(t);
  }

  /** Um pulso de cada rastro: incendeia todo zumbi dentro dele (sem linha de visão) e solta labaredas ao longo do segmento. */
  fireTrailTick(t) {
    const sx = t.x1 - t.x0, sy = t.y1 - t.y0, l2 = sx * sx + sy * sy, len = Math.sqrt(l2);
    // a ignição acompanha o fogo visível: a largura encolhe com a vida do rastro e para perto do fim (chamas somem)
    const frac = t.life / t.max;
    const ignite = t.growing || frac >= JETPACK.igniteMinLife;
    const hw = (t.w / 2) * (t.growing ? 1 : Math.max(0.4, frac));
    if (ignite) {
      this.enemyHash.query(t.x0 + sx / 2, t.y0 + sy / 2, len / 2 + hw + 40, near);
      const victims = near.slice();
      for (const e of victims) {
        if (e.dead) continue;
        const u = l2 > 1e-6 ? clamp(((e.x - t.x0) * sx + (e.y - t.y0) * sy) / l2, 0, 1) : 0;
        if (Math.hypot(e.x - (t.x0 + sx * u), e.y - (t.y0 + sy * u)) > hw + e.radius) continue;
        if (e.burnT <= 0) e.burnTick = TURRET.burnTick;
        e.burnT = JETPACK.burnDuration; // dentro do rastro renova o tempo; o dano não soma (updateBurn)
      }
    }
    trailPulse(this.effects, t); // chamas, brasas, faíscas, fumaça e brilho ao longo do segmento (js/jetfx.js)
  }

  /* ---------------- bot aliado ---------------- */

  /** Sorteia onde o aliado fica preso: a BOT.jailMin..jailMax do início, em chão livre e alcançável. */
  findBotSpot() {
    const m = this.map;
    for (let i = 0; i < 80; i++) {
      const a = rand(0, TAU), d = rand(BOT.jailMin, BOT.jailMax);
      const x = PLAYER_SPAWN.x + Math.cos(a) * d, y = PLAYER_SPAWN.y + Math.sin(a) * d;
      if (x < 80 || y < 80 || x > m.W - 80 || y > m.H - 80) continue;
      if (m.isBlocked(x, y, 60) || m.isWater(x, y)) continue;
      if (m.trees.some((t) => Math.hypot(t.x - x, t.y - y) < 46 + t.r)) continue; // numa clareira: a gaiola não fica escondida pela copa
      if (this.flow.dist[this.flow.cellIndex(x, y)] < 0) continue;
      return { x, y };
    }
    return { x: PLAYER_SPAWN.x + BOT.jailMin, y: PLAYER_SPAWN.y };
  }
  /** Há linha livre (sem prédios) entre dois pontos? */
  lineClear(x0, y0, x1, y1) {
    const dx = x1 - x0, dy = y1 - y0, d = Math.hypot(dx, dy);
    const n = Math.ceil(d / 20);
    for (let i = 1; i < n; i++) {
      const t = i / n;
      if (this.map.pointBlocked(x0 + dx * t, y0 + dy * t)) return false;
    }
    return true;
  }
  updateBot(dt) {
    const b = this.bot;
    if (!b) return;
    if (this.botHint > 0) {
      this.botHint -= dt;
      if (this.botHint <= 0 && b.state === 'jailed') this.toastZone('ALIADO PRESO PERTO · SIGA A SETA');
    }
    b.update(dt, this);
  }
  /** Zumbi mais perto do aliado, dentro do alcance e com linha livre. */
  botPickTarget(b) {
    const R2 = BOT.range * BOT.range;
    const cand = [];
    for (const e of this.enemies) {
      if (e.dead) continue;
      const d2 = (e.x - b.x) ** 2 + (e.y - b.y) ** 2;
      if (d2 < R2) cand.push([d2, e]);
    }
    if (!cand.length) return null;
    cand.sort((a, c) => a[0] - c[0]);
    for (let i = 0; i < Math.min(4, cand.length); i++) {
      const e = cand[i][1];
      if (this.lineClear(b.x, b.y, e.x, e.y)) return e;
    }
    return null;
  }
  botShoot(b) {
    const c = Math.cos(b.aim), si = Math.sin(b.aim);
    const mx = b.x + c * 27 - si * 3.5, my = b.y + si * 27 + c * 3.5;
    const a = b.aim + rand(-0.05, 0.05);
    const sp = BOT.projSpeed * rand(0.96, 1.04);
    this.bullets.push({
      x: mx, y: my, sx: mx, sy: my, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
      life: BOT.range / sp + 0.1, dmg: BOT.damage, pierce: 0, hits: [], bot: true, tr: 0,
    });
    this.effects.muzzle(mx, my, b.aim, b, true);
    this.effects.sparks(mx, my, b.aim, 3, '#ffb060', 420, 0.3);
    this.effects.shell(b.x + c * 8, b.y + si * 8, b.aim);
    sfx.botShot();
    b.recoil = 3;
  }
  damageBot(amount, from) {
    const b = this.bot;
    if (!b || b.state !== 'active' || b.iframes > 0) return;
    b.hp -= amount;
    b.hurt = 0.22;
    b.hpShow = 2.5;
    sfx.botHit();
    const a = from ? Math.atan2(b.y - from.y, b.x - from.x) : 0;
    this.effects.blood(b.x, b.y, a, 4, ['#a01830', '#d02040']);
    if (b.hp <= 0) {
      b.hp = 0;
      b.state = 'down';
      b.downT = 0;
      b.target = null;
      sfx.botDown(false);
      this.effects.text(b.x, b.y - 30, 'ALIADO CAIU', '#ff8a8a');
      this.effects.ring(b.x, b.y, 8, 70, '#ff6b6b', 0.4, 3);
    }
  }
  freeBot() {
    const b = this.bot;
    if (!b || b.state !== 'jailed') return;
    b.state = 'active';
    b.hp = b.maxHp;
    b.following = false;
    b.aim = Math.atan2(this.player.y - b.y, this.player.x - b.x);
    sfx.botFree();
    this.banner('ALIADO LIBERTADO', 'ELE VAI COM VOCÊ');
    this.effects.ring(b.x, b.y, 10, 140, '#ffb347', 0.5, 5);
    this.effects.ring(b.x, b.y, 10, 90, '#6dff8f', 0.4, 3);
    this.effects.sparks(b.x, b.y, 0, 22, '#ffd27a', 380, Math.PI);
    this.effects.smoke(b.x, b.y, 5, 10);
    this.effects.flash(b.x, b.y, 110, 0.35, '#ffe2a8', 220);
  }
  reviveBot() {
    const b = this.bot;
    if (!b || b.state !== 'down') return;
    b.state = 'active';
    b.hp = Math.round(b.maxHp * BOT.reviveHp);
    b.iframes = BOT.reviveIframes;
    b.hpShow = 2.5;
    sfx.botDown(true);
    this.effects.text(b.x, b.y - 30, 'ALIADO DE PÉ', '#6dff8f');
    this.effects.ring(b.x, b.y, 8, 80, '#6dff8f', 0.4, 3);
  }
  /** Aliado perdido (longe ou sem caminho): reaparece num ponto livre perto do jogador. */
  teleportBotNear() {
    const b = this.bot, p = this.player;
    if (!b) return;
    for (let i = 0; i < 40; i++) {
      const a = rand(0, TAU), d = rand(260, 420);
      const x = p.x + Math.cos(a) * d, y = p.y + Math.sin(a) * d;
      if (this.map.isBlocked(x, y, b.radius + 6) || this.map.isWater(x, y)) continue;
      if (this.flow.dist[this.flow.cellIndex(x, y)] < 0) continue;
      this.effects.smoke(b.x, b.y, 4, 10);
      b.x = x; b.y = y; b.vx = b.vy = 0;
      this.effects.smoke(x, y, 4, 10);
      this.effects.ring(x, y, 8, 60, '#6dff8f', 0.3, 2);
      return;
    }
  }

  /* ---------------- barricadas (tecla Q) ---------------- */

  /** Q liga o modo de construção (slot 4) e guarda o item anterior; Q de novo cancela. */
  toggleBuild() {
    if (this.slot === 4) {
      this.setSlot(this.prevSlot);
    } else {
      this.prevSlot = this.slot;
      this.setSlot(4);
    }
  }

  /** Prévia: segue o mouse (limitada ao alcance), parede virada de frente para o jogador. */
  barricadeTarget() {
    const p = this.player;
    const m = this.aimWorld(BARRICADE.placeRange);
    const dx = m.x - p.x, dy = m.y - p.y;
    const d = Math.hypot(dx, dy) || 1;
    const k = clamp(d, BARRICADE.minPlace, BARRICADE.placeRange) / d;
    const x = p.x + dx * k, y = p.y + dy * k;
    const probe = new Barricade(x, y, Math.atan2(dy, dx) + Math.PI / 2);
    let reason = '';
    // com o limite cheio, a mais antiga (a primeira da lista) sai quando a nova é colocada
    const replaces = this.barricades.length >= BARRICADE.maxActive ? this.barricades[0] : null;
    for (const t of [-1, -0.5, 0, 0.5, 1]) {
      const w = probe.world(t * probe.hw, 0);
      if (this.map.isBlocked(w.x, w.y, 10) || this.map.isWater(w.x, w.y)) { reason = 'LOCAL INVÁLIDO'; break; }
    }
    if (!reason) {
      for (const o of this.barricades) {
        if (o === replaces) continue; // a que vai sair não conta
        if (obbOverlap(probe, o, 4)) { reason = 'SOBREPOSTA'; break; }
      }
    }
    if (!reason) {
      for (const tu of this.turrets) {
        if (probe.distTo(tu.x, tu.y) < tu.radius + 4) { reason = 'SOBRE A TORRETA'; break; }
      }
    }
    return { x, y, probe, valid: !reason, reason, replaces, mouseX: m.x, mouseY: m.y };
  }

  placeBarricade() {
    const p = this.player, it = this.barricadeItem;
    if (p.dead) return;
    const t = this.barricadeTarget();
    if (it.charges <= 0 || !t.valid) {
      sfx.deny();
      it.deny = 0.3;
      return;
    }
    if (t.replaces) this.removeBarricade(this.barricades.shift());
    const b = t.probe;
    this.barricades.push(b);
    it.charges--;
    p.aim = Math.atan2(t.y - p.y, t.x - p.x);
    sfx.placeBarricade();
    this.rumble('place');
    this.effects.smoke(t.x, t.y, 4, 8);
    this.effects.sparks(t.x, t.y, 0, 5, '#d8c690', 160, Math.PI);
    this.camera.addTrauma(0.05);
    if (it.charges === 0) {
      it.cd = BARRICADE.cooldown; // a recarga só começa ao gastar a leva inteira
      this.setSlot(this.prevSlot === 4 ? 1 : this.prevSlot);
    }
  }

  /** A barricada mais antiga some quando o limite é ultrapassado (sem dano, só poeira). */
  removeBarricade(b) {
    b.dead = true;
    this.effects.smoke(b.x, b.y, 5, 10);
    this.effects.sparks(b.x, b.y, 0, 8, '#cdb785', 200, Math.PI);
    this.effects.ring(b.x, b.y, 8, 55, '#d8c690', 0.25, 2);
    sfx.barricadeGone();
  }

  updateBarricades(dt) {
    const it = this.barricadeItem;
    if (it.charges === 0 && it.cd > 0) {
      it.cd -= dt;
      if (it.cd <= 0) {
        it.cd = 0;
        it.charges = BARRICADE.charges;
        it.pop = 0.7;
        sfx.grenadeReady();
      }
    }
    if (it.pop > 0) it.pop -= dt;
    if (it.deny > 0) it.deny -= dt;
    for (const b of this.barricades) b.update(dt);
    if (this.barricades.some((b) => b.dead)) this.barricades = this.barricades.filter((b) => !b.dead);
  }

  /** Fantasma da barricada: verde = pode colocar; vermelho = inválido; cinza = em recarga. */
  drawBarricadeGhost(ctx) {
    if (this.slot !== 4 || this.state !== 'playing') return;
    const p = this.player, it = this.barricadeItem;
    const t = this.barricadeTarget();
    const cooling = it.charges <= 0;
    const ok = t.valid && !cooling;
    const col = ok ? '93,255,143' : cooling ? '150,155,175' : '255,90,90';
    const now = performance.now() / 1000;
    const b = t.probe;

    ctx.save();
    ctx.strokeStyle = `rgba(${col},0.45)`;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 8]);
    ctx.lineDashOffset = -now * 30;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(t.x, t.y);
    ctx.stroke();
    ctx.setLineDash([]);

    if (t.replaces && !cooling) {
      // a mais antiga pisca em vermelho: é ela que sai quando a nova for colocada
      const o = t.replaces, pulse = 0.5 + 0.5 * Math.sin(now * 8);
      ctx.save();
      ctx.translate(o.x, o.y);
      ctx.rotate(o.angle);
      ctx.fillStyle = `rgba(255,70,70,${0.22 + pulse * 0.25})`;
      ctx.fillRect(-o.hw - 2, -o.hh - 2, o.hw * 2 + 4, o.hh * 2 + 4);
      ctx.strokeStyle = `rgba(255,90,90,${0.6 + pulse * 0.4})`;
      ctx.lineWidth = 2.5;
      ctx.strokeRect(-o.hw - 2, -o.hh - 2, o.hw * 2 + 4, o.hh * 2 + 4);
      ctx.restore();
    }

    ctx.translate(t.x, t.y);
    ctx.rotate(b.angle);
    ctx.fillStyle = `rgba(${col},0.28)`;
    ctx.fillRect(-b.hw, -b.hh, b.hw * 2, b.hh * 2);
    ctx.strokeStyle = `rgba(${col},0.95)`;
    ctx.lineWidth = 2.5;
    ctx.strokeRect(-b.hw, -b.hh, b.hw * 2, b.hh * 2);
    ctx.restore();

    ctx.save();
    ctx.font = `700 13px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(8,6,14,0.85)';
    const label = cooling
      ? `RECARGA ${it.cd.toFixed(1)}s`
      : !t.valid ? t.reason
        : t.replaces ? `A MAIS ANTIGA SAI · ${BARRICADE.charges - it.charges + 1}/${BARRICADE.charges}`
          : `BARRICADAS ${BARRICADE.charges - it.charges + 1}/${BARRICADE.charges}`;
    ctx.strokeText(label, t.x, t.y - 30);
    ctx.fillStyle = ok ? '#c8ffd9' : '#c9cde0';
    ctx.fillText(label, t.x, t.y - 30);
    ctx.restore();
  }

  /* ---------------- torreta de fogo ---------------- */

  /** Posição do fantasma: segue o mouse, limitada ao alcance de colocação. */
  turretTarget() {
    const p = this.player;
    const m = this.aimWorld(TURRET.placeRange);
    let dx = m.x - p.x, dy = m.y - p.y;
    const d = Math.hypot(dx, dy) || 1;
    const k = Math.min(TURRET.placeRange, Math.max(TURRET.minPlace, d)) / d;
    dx *= k;
    dy *= k;
    const x = p.x + dx, y = p.y + dy;
    let valid = !this.map.isBlocked(x, y, TURRET.radius + 6) && !this.map.isWater(x, y);
    if (valid) { // não nasce em cima de outra torreta (só acontece com a carta Torreta Gêmea)
      for (const o of this.turrets) {
        if (Math.hypot(o.x - x, o.y - y) < o.radius + TURRET.radius + UPG.twinTurret.minGap) { valid = false; break; }
      }
    }
    return { x, y, valid, mouseX: m.x, mouseY: m.y };
  }

  /** Torretas permitidas ao mesmo tempo (e cargas do item): 1, ou 2 com a carta Torreta Gêmea. */
  turretMax() {
    return this.player.levels.twinturret ? UPG.twinTurret.charges : 1;
  }

  placeTurret() {
    const p = this.player, it = this.turretItem;
    if (p.dead) return;
    const t = this.turretTarget();
    if (this.turrets.length >= this.turretMax() || it.charges <= 0 || !t.valid) {
      sfx.deny();
      it.deny = 0.3;
      return;
    }
    this.turrets.push(new Turret(t.x, t.y));
    it.charges--;
    if (it.charges <= 0) it.cd = TURRET.cooldown; // a recarga só começa ao gastar todas as cargas (a segunda, com a carta)
    p.aim = Math.atan2(t.y - p.y, t.x - p.x);
    sfx.placeTurret();
    this.rumble('place');
    this.effects.ring(t.x, t.y, 6, 60, '#ffb35c', 0.4, 4);
    this.effects.smoke(t.x, t.y, 6, 10);
    this.effects.sparks(t.x, t.y, 0, 10, '#ffd27a', 260, Math.PI);
    this.camera.addTrauma(0.1);
  }

  updateTurret(dt) {
    const it = this.turretItem;
    // carta Torreta Gêmea: cargas máximas 1 → 2. Ao subir o máximo fora da recarga, ganha a carga na hora
    const tmax = this.turretMax();
    if (it.max !== tmax) {
      if (it.cd <= 0) it.charges += tmax - it.max;
      it.max = tmax;
    }
    if (it.cd > 0) {
      it.cd -= dt;
      if (it.cd <= 0) {
        it.cd = 0;
        it.charges = it.max;
        it.pop = 0.7;
        sfx.grenadeReady();
      }
    }
    if (it.pop > 0) it.pop -= dt;
    if (it.deny > 0) it.deny -= dt;

    const ts = this.turrets;
    for (let i = ts.length - 1; i >= 0; i--) {
      const t = ts[i];
      t.update(dt, this);
      if (t.alive) continue;
      ts.splice(i, 1);
      sfx.turretGone(t.dead);
      if (t.dead) {
        this.effects.explosion(t.x, t.y, 0.9);
        this.camera.addTrauma(0.25);
      } else {
        this.effects.smoke(t.x, t.y, 8, 12);
        this.effects.sparks(t.x, t.y, 0, 8, '#ffb35c', 200, Math.PI);
      }
    }
  }

  /** Há alguma barricada a menos de `r` unidades da borda, perto de (x, y)? */
  nearBarricade(x, y, r) {
    const bs = this.barricades;
    for (let i = 0; i < bs.length; i++) {
      const b = bs[i];
      const dx = x - b.x, dy = y - b.y, reach = b.hw + b.hh + r;
      if (dx * dx + dy * dy < reach * reach) return true;
    }
    return false;
  }

  /** Um zumbi acertou uma barricada. */
  damageBarricade(b, amount, from) {
    if (b.dead) return;
    b.hp -= amount;
    b.hit = 0.12;
    sfx.barricadeHit();
    // faíscas no ponto da parede mais próximo do zumbi
    const l = b.local(from.x, from.y);
    const c = b.world(clamp(l.x, -b.hw, b.hw), clamp(l.y, -b.hh, b.hh));
    this.effects.sparks(c.x, c.y, Math.atan2(from.y - b.y, from.x - b.x), 3, '#d8c690', 170, 0.9);
    if (b.hp <= 0) {
      b.hp = 0;
      b.dead = true;
      sfx.barricadeBreak();
      this.camera.addTrauma(0.1);
      this.effects.sparks(b.x, b.y, 0, 16, '#cdb785', 300, Math.PI);
      this.effects.smoke(b.x, b.y, 7, 12);
      this.effects.ring(b.x, b.y, 8, 70, '#d8c690', 0.3, 3);
      this.map.stain(b.x, b.y, 14, 'rgba(60,48,28,0.5)');
    }
  }

  /** Um zumbi acertou a torreta `t`. */
  damageTurret(t, amount, from) {
    if (!t || !t.alive) return;
    t.hp -= amount;
    t.hit = 0.15;
    sfx.turretHit();
    this.effects.sparks(t.x, t.y, Math.atan2(from.y - t.y, from.x - t.x), 4, '#ffd27a', 220, 0.8);
    if (t.hp <= 0) {
      t.hp = 0;
      t.dead = true;
    }
  }

  /** Um pulso do fogo: dano direto + ignição de todo zumbi dentro do cone. */
  turretFlameTick(t) {
    const R = TURRET.range, half = TURRET.cone / 2;
    this.enemyHash.query(t.x, t.y, R + 40, near);
    const victims = near.slice();
    for (const e of victims) {
      if (e.dead) continue;
      const dx = e.x - t.x, dy = e.y - t.y, d = Math.hypot(dx, dy);
      if (d > R + e.radius) continue;
      const slack = d > 1 ? Math.asin(Math.min(1, e.radius / d)) : Math.PI;
      const a = Math.atan2(dy, dx);
      if (Math.abs(angleDiff(t.aim, a)) > half + slack) continue;
      if (e.burnT <= 0) e.burnTick = TURRET.burnTick;
      e.burnT = TURRET.burnDuration; // reacender renova o tempo, não soma o dano
      this.fireDamage(e, TURRET.tickDamage, a);
    }
  }

  /** Queimadura contínua: chamada pelo próprio zumbi enquanto burnT > 0. */
  updateBurn(e, dt) {
    e.burnT -= dt;
    e.burnTick -= dt;
    // só brasas e fagulhas: a chama no corpo é desenhada pelo Fx3D (burningZombies).
    // Perto do jogador (até 520) 5 por segundo; mais longe, 1,5 por segundo (com muitos queimando, as 1800 vagas não enchem).
    const bdx = e.x - this.player.x, bdy = e.y - this.player.y;
    if (Math.random() < dt * (bdx * bdx + bdy * bdy < 520 * 520 ? 5 : 1.5)) {
      const k = e.radius * 0.6;
      this.effects.flameBit(e.x + rand(-k, k), e.y + rand(-k, k), e.radius);
    }
    if (e.burnTick <= 0) {
      e.burnTick += TURRET.burnTick;
      this.fireDamage(e, TURRET.burnDps * TURRET.burnTick, rand(0, TAU));
    }
    if (e.burnT < 0) e.burnT = 0;
  }

  /** Dano de fogo: sem flash branco, sem sangue e com um número laranja agrupado a cada 0,5 s. */
  fireDamage(e, base, ang) {
    if (e.dead) return;
    const dmg = Math.max(1, Math.round(base * rand(0.9, 1.1)));
    e.hp -= dmg;
    this.damageDealt += dmg;
    e.fireAcc += dmg;
    if (this.time - e.fireNumAt >= 0.5) {
      this.effects.number(e.x, e.y - e.radius, e.fireAcc, false, '#ff9a3c');
      e.fireAcc = 0;
      e.fireNumAt = this.time;
    }
    if (e.hp <= 0) this.killEnemy(e, ang);
  }

  /* ---------------- settings actions ---------------- */

  setAim(mode) {
    settings.aimMode = mode;
    saveSettings();
  }

  toggleMute() {
    settings.muted = !settings.muted;
    saveSettings();
    sfx.applyVolume();
    this.updateMuteButton();
    this.menu.refreshAll();
  }

  updateMuteButton() {
    this.el.mute.classList.toggle('muted', settings.muted);
    this.el.mute.title = settings.muted ? 'Ativar som' : 'Silenciar';
  }

  /* ---------------- menus ---------------- */

  radio(label, key, value, after) {
    return {
      label,
      checked: () => settings[key] === value,
      keepOpen: true,
      action: () => {
        settings[key] = value;
        saveSettings();
        if (after) after();
      },
    };
  }

  toggle(label, key, after) {
    return {
      label,
      value: () => (settings[key] ? 'ON' : 'OFF'),
      keepOpen: true,
      action: () => {
        settings[key] = !settings[key];
        saveSettings();
        if (after) after();
      },
    };
  }

  settingsItems() {
    const aimLabel = () => (settings.aimMode === 'auto' ? 'Auto' : 'Manual');
    return [
      {
        label: 'Mira', value: aimLabel, submenu: () => [
          { label: 'Automática', checked: () => settings.aimMode === 'auto', keepOpen: true, action: () => this.setAim('auto') },
          { label: 'Manual (mouse)', checked: () => settings.aimMode === 'manual', keepOpen: true, action: () => this.setAim('manual') },
        ],
      },
      {
        label: 'Áudio', value: () => (settings.muted ? 'Mudo' : `${Math.round(settings.volume * 100)}%`), submenu: () => [
          { label: 'Som', value: () => (settings.muted ? 'OFF' : 'ON'), keepOpen: true, action: () => this.toggleMute() },
          {
            label: 'Volume', submenu: () => [100, 75, 50, 25, 10].map((v) => ({
              label: `${v}%`,
              checked: () => Math.round(settings.volume * 100) === v,
              keepOpen: true,
              action: () => {
                settings.volume = v / 100;
                saveSettings();
                sfx.applyVolume();
              },
            })),
          },
        ],
      },
      {
        label: 'Vídeo', submenu: () => [
          {
            label: 'Tremor de tela', submenu: () => [
              this.radio('Forte', 'shake', 1.5),
              this.radio('Normal', 'shake', 1),
              this.radio('Suave', 'shake', 0.5),
              this.radio('Desligado', 'shake', 0),
            ],
          },
          {
            label: 'Partículas', submenu: () => [
              this.radio('Alta', 'particles', 'high'),
              this.radio('Média', 'particles', 'medium'),
              this.radio('Baixa', 'particles', 'low'),
            ],
          },
          {
            label: 'Sombras', submenu: () => [
              this.radio('Alta (sol/lua + lanterna)', 'shadows', 'high', () => this.render()),
              this.radio('Baixa (só sol/lua)', 'shadows', 'low', () => this.render()),
              this.radio('Desligadas', 'shadows', 'off', () => this.render()),
            ],
          },
          {
            label: 'Iluminação', submenu: () => [
              this.radio('Noite', 'lighting', 'night', () => this.render()),
              this.radio('Crepúsculo', 'lighting', 'dusk', () => this.render()),
              this.radio('Dia', 'lighting', 'day', () => this.render()),
            ],
          },
          this.toggle('Neblina', 'fog', () => this.render()),
          this.toggle('Chuva', 'rain', () => this.render()),
          this.toggle('Números de dano', 'damageNumbers'),
          this.toggle('Minimapa', 'minimap', () => this.minimap.draw(this)),
          this.toggle('Mostrar FPS', 'showFps', () => this.hud.updateFps(0)),
        ],
      },
      {
        label: 'Controles', submenu: [
          { label: 'Mover', value: () => hintText('cMove'), disabled: true },
          { label: 'Rifle / Granada / Torreta', value: () => hintText('cSlots'), disabled: true },
          { label: 'Arremessar / Posicionar', value: () => hintText('cUse'), disabled: true },
          { label: 'Construir barricadas', value: () => hintText('cBuild'), disabled: true },
          { label: 'Chamar drone', value: () => hintText('cDrone'), disabled: true },
          { label: 'Jetpack (investida)', value: () => hintText('cJet'), disabled: true },
          { label: 'Alternar mira', value: () => hintText('cAim'), disabled: true },
          { label: 'Menu', value: () => hintText('cMenu'), disabled: true },
          { label: 'Mapa grande', value: () => hintText('cMap'), disabled: true },
          { label: 'Escolher carta', value: () => hintText('cCard'), disabled: true },
        ],
      },
      {
        label: 'DualSense', value: () => (this.pad.connected ? 'Conectado' : 'Desconectado'), submenu: () => [
          { label: 'Status', value: () => (this.pad.connected ? (this.pad.id.split('(')[0].trim() || 'Conectado') : 'Nenhum controle'), disabled: true },
          { type: 'sep' },
          {
            label: 'Mira no controle', value: () => (settings.padAim === 'auto' ? 'Automática' : 'Analógico'), submenu: () => [
              { label: 'Analógico (direito)', checked: () => settings.padAim === 'stick', keepOpen: true, action: () => this.setPadAim('stick') },
              { label: 'Automática', checked: () => settings.padAim === 'auto', keepOpen: true, action: () => this.setPadAim('auto') },
            ],
          },
          {
            label: 'Vibração',
            value: () => (this.pad.connected && !this.pad.rumbleSupported ? 'indisponível' : settings.padRumble ? 'ON' : 'OFF'),
            keepOpen: true,
            action: () => {
              settings.padRumble = !settings.padRumble;
              saveSettings();
              this.pad.rumbleEnabled = settings.padRumble;
              if (settings.padRumble) this.pad.rumble(0.6, 0.6, 220); // sente o teste
            },
          },
          { label: 'Mostrar leitura', value: () => (this.padDebug ? 'ON' : 'OFF'), keepOpen: true, action: () => this.setPadDebug(!this.padDebug) },
          { type: 'sep' },
          {
            label: 'Botões', submenu: () => [
              ['Mover', 'Analógico esq.'],
              ['Mirar / marcar destino', 'Analógico dir.'],
              ['Usar item', 'R2'],
              ['Item anterior / próximo', 'L1  R1'],
              ['Rifle / Granada / Torreta', '←  ↑  →'],
              ['Barricadas', '□'],
              ['Drone', '△'],
              ['Jetpack (investida)', '○'],
              ['Alternar mira', 'L3'],
              ['Mapa grande', 'Touchpad'],
              ['Pausa', 'OPTIONS'],
              ['Menus: confirmar / voltar', '✕  ○'],
            ].map(([label, hint]) => ({ label, hint, disabled: true })),
          },
        ],
      },
    ];
  }

  statsItems() {
    const s = this.player.stats, L = this.player.levels;
    const info = (label, hint) => ({ label, hint, disabled: true });
    return [
      info('Dano', `${s.damage.toFixed(1)}`),
      info('Cadência', `${s.fireRate.toFixed(2)}/s${this.frenzy.stacks > 0 && L.frenzy ? ` (+${Math.round((this.frenzyMul() - 1) * 100)}% Frenesi)` : ''}`),
      info('Projéteis', `${s.projectiles}`),
      info('Perfuração', `${s.pierce}`),
      info('Crítico', `${Math.round(s.critChance * 100)}% x${s.critMult.toFixed(2)}`),
      info('Velocidade', `${Math.round(s.moveSpeed)}`),
      info('Ímã', `${Math.round(s.magnet)}`),
      info('Aura', s.auraLevel ? `NV ${s.auraLevel}` : '—'),
      info('Regeneração', `${s.regen.toFixed(1)}/s`),
      // cartas novas: só aparecem depois de pegas
      ...(L.incendiary ? [info('Bala incendiária', `${Math.round(UPG.incendiary.chancePerLevel * L.incendiary * 100)}%`)] : []),
      ...(L.ricochet ? [info('Ricochete', `${UPG.ricochet.jumpsPerLevel * L.ricochet} saltos`)] : []),
      ...(L.frenzy ? [info('Frenesi', `+${Math.round((this.frenzyMul() - 1) * 100)}% (${this.frenzy.stacks}/${UPG.frenzy.maxStacks})`)] : []),
      ...(L.shield ? [info('Escudo', this.player.shieldReady ? 'pronto' : `${Math.ceil(this.player.shieldT)} s`)] : []),
      ...(L.secondchance ? [info('Segunda Chance', this.secondChanceUsed ? 'usada' : 'pronta')] : []),
    ];
  }

  pause(x, y) {
    if (this.state === 'playing') {
      this.state = 'paused';
      this.canvas.classList.add('dim');
    }
    this.menu.open(x, y, [
      { label: 'Continuar', value: () => hintText('menuResume'), action: () => {} },
      { type: 'sep' },
      ...this.settingsItems(),
      { label: 'Status', submenu: () => this.statsItems() },
      { type: 'sep' },
      { label: 'Reiniciar partida', submenu: [{ label: 'Sim, reiniciar', action: () => this.startRun() }, { label: 'Cancelar', action: () => {} }] },
      { label: 'Sair para o título', submenu: [{ label: 'Confirmar', action: () => this.toTitle() }, { label: 'Cancelar', action: () => {} }] },
    ], { onClose: () => this.resume(), activeFirst: this.inputMode === 'pad' });
  }

  resume() {
    if (this.state !== 'paused') return;
    this.state = 'playing';
    this.menuClosedAt = performance.now();
    this.canvas.classList.remove('dim');
    this.last = performance.now();
  }

  titleItems() {
    return [
      { label: 'Iniciar sobrevivência', value: () => hintText('menuConfirm'), action: () => this.startRun() },
      { label: 'Recordes', submenu: () => this.recordsItems() },
      { type: 'sep' },
      ...this.settingsItems(),
      { type: 'sep' },
      {
        label: 'Sobre', submenu: [
          { label: 'DEADLIGHT v0.1', disabled: true },
          { label: 'Canvas + Web Audio', disabled: true },
          { label: 'Sem engine, sem assets de som', disabled: true },
        ],
      },
    ];
  }

  /** Submenu com os melhores resultados (lido do navegador a cada abertura). */
  recordsItems() {
    const list = loadRecords();
    if (!list.length) return [{ label: 'Nenhum recorde ainda', disabled: true, info: true }];
    const items = list.map((r, i) => ({
      label: `${i + 1}º  ${formatTime(r.time)}`,
      hint: `${r.kills} abates · NV ${r.level} · Ameaça ${r.threat} · ${formatDate(r.date)}`,
      disabled: true,
      info: true,
    }));
    items.push({ type: 'sep' });
    items.push({
      label: 'Limpar recordes',
      submenu: [{ label: 'Confirmar', action: () => clearRecords() }, { label: 'Cancelar', action: () => {} }],
    });
    return items;
  }

  openTitleMenu(x, y) {
    this.menu.open(x, y, this.titleItems(), { persistent: true, activeFirst: true });
  }

  toTitle() {
    this.state = 'title';
    this.enemies.length = 0;
    this.bullets.length = 0;
    this.gems.length = 0;
    this.pickups.length = 0;
    this.grenades.length = 0;
    this.turrets.length = 0;
    this.barricades.length = 0;
    this.drone = null;
    this.jetItem = { cd: 0, pop: 0, deny: 0 };
    this.fireTrails.length = 0;
    this.player.dash = null;
    this.player.resetCardState();          // escudo
    this.frenzy = { stacks: 0, t: 0 };     // Frenesi
    this.secondChanceUsed = false;         // Segunda Chance
    this.bot = null;
    this.slot = 1;
    this.effects.clear();
    this.destruction.reset();
    this.map.resetDecals();
    this.hideRest();
    this.hud.show(false);
    this.levelUI.hide();
    this.canvas.classList.remove('blur', 'dim');
    this.el.gameover.classList.remove('show');
    this.el.title.classList.add('show');
    this.el.mute.classList.add('show');
    this.titleT = 0;
    this.clearBanners();
    setTimeout(() => {
      if (this.state !== 'title') return; // o jogador já pode ter iniciado outra partida
      const anchor = this.el.title.querySelector('.title-menu-anchor').getBoundingClientRect();
      this.openTitleMenu(anchor.left, anchor.top);
    });
  }

  /* ---------------- run lifecycle ---------------- */

  startRun() {
    this.menu.close();
    this.destruction.reset();
    this.map.resetDecals();
    this.player = new Player(PLAYER_SPAWN.x, PLAYER_SPAWN.y);
    this.player.aim = -Math.PI / 2;
    this.enemies.length = 0;
    this.bullets.length = 0;
    this.gems.length = 0;
    this.pickups.length = 0;
    this.effects.clear();
    this.spawner.reset();
    this.time = 0;
    this.kills = 0;
    this.level = 1;
    this.xp = 0;
    this.xpNext = xpForLevel(1);
    this.pendingLevels = 0;
    this.damageDealt = 0;
    this.target = null;
    this.zone = null;
    this.zoneTimer = 0;
    this.flowTimer = 0;
    this.relocateTimer = 1;
    this.timeScale = 1;
    this.camera.snap(this.player.x, this.player.y);
    this.flow.update(this.player.x, this.player.y, true);
    for (let i = 0; i < 6; i++) this.spawner.spawn('walker', (i / 6) * TAU);
    this.state = 'playing';
    this.el.title.classList.remove('show');
    this.el.gameover.classList.remove('show');
    this.levelUI.hide();
    this.canvas.classList.remove('blur', 'dim');
    this.slot = 1;
    this.grenade = { cd: 0, pop: 0, charges: GRENADE.charges, max: GRENADE.charges };
    this.grenades.length = 0;
    this.turrets.length = 0;
    this.turretItem = { cd: 0, pop: 0, deny: 0, charges: 1, max: 1 };
    this.frenzy = { stacks: 0, t: 0 };
    this.secondChanceUsed = false;
    this.barricades.length = 0;
    this.barricadeItem = { charges: BARRICADE.charges, cd: 0, pop: 0, deny: 0 };
    this.prevSlot = 1;
    this.drone = null;
    this.droneItem = { cd: 0, pop: 0, deny: 0, time: 0 };
    this.jetItem = { cd: 0, pop: 0, deny: 0 };
    this.fireTrails.length = 0;
    const spot = this.findBotSpot();
    this.bot = new Bot(spot.x, spot.y);
    this.botHint = 3.4;
    this.hideRest();
    this.hud.show(true);
    this.hud.ghost = 1;
    this.banner('SOBREVIVA', 'A HORDA ESTÁ CHEGANDO');
    this.last = performance.now();
  }

  clearBanners() {
    this.el.banner.classList.remove('show');
    this.el.toast.classList.remove('show');
  }

  banner(title, sub) {
    const b = this.el.banner;
    b.querySelector('.b-title').textContent = title;
    b.querySelector('.b-sub').textContent = sub;
    b.classList.remove('show');
    void b.offsetWidth;
    b.classList.add('show');
  }

  toastZone(name) {
    const t = this.el.toast;
    t.textContent = `◆ ${name}`;
    t.classList.remove('show');
    void t.offsetWidth;
    t.classList.add('show');
  }

  /** Acabou o combate da ameaça `tier` (0-based): começa a pausa de preparação. */
  onRestStart(tier) {
    this.el.restTitle.textContent = `AMEAÇA ${tier + 1} SUPERADA`;
    this.el.rest.classList.add('show');
    sfx.restStart();
  }

  hideRest() {
    this.el.rest.classList.remove('show');
  }

  onTier(tier) {
    this.hideRest();
    const msg = TIER_MESSAGES[tier] || [`AMEAÇA ${tier + 1}`, 'A HORDA CRESCE'];
    this.banner(msg[0], msg[1]);
    sfx.alarm();
  }

  /** Rinoceronte começou a mirar: bufo e aviso no chão. */
  onRhinoWindup(e) {
    const d = Math.hypot(e.x - this.player.x, e.y - this.player.y);
    if (d < 900) sfx.rhinoSnort();
    if (d < 700) this.rumble('hurt');
  }
  onRhinoCharge(e) {
    const d = Math.hypot(e.x - this.player.x, e.y - this.player.y);
    if (d < 900) { sfx.rhinoCharge(); this.camera.addTrauma(0.2); }
  }
  /** Rinoceronte bateu num prédio: pedras, poeira e tremor. */
  onRhinoCrash(e) {
    const fx = this.effects, a = Math.atan2(e.dashY, e.dashX);
    const x = e.x + Math.cos(a) * e.radius, y = e.y + Math.sin(a) * e.radius;
    fx.sparks(x, y, a + Math.PI, 18, '#d8c690', 360, 1.2);
    fx.smoke(x, y, 8, 16);
    fx.ring(x, y, 10, 110, '#d8c690', 0.35, 4);
    fx.debris(x, y, 8, 80);
    sfx.rhinoCrash();
    const d = Math.hypot(e.x - this.player.x, e.y - this.player.y);
    this.camera.addTrauma(d < 700 ? 0.5 : 0.2);
  }
  onRunnerWindup(e) {
    const d = Math.hypot(e.x - this.player.x, e.y - this.player.y);
    if (d < 700) sfx.screech();
  }

  /** O Escudo Regenerativo absorveu um golpe: sem dano, sem sangue; o empurrão continua. Visual: js/cardfx.js (estilhaços) e Actors3D (a bolha estoura). */
  onShieldBreak(e, a, rhino) {
    const p = this.player;
    sfx.zap();
    this.rumble('place');
    this.camera.addTrauma(rhino ? 0.4 : 0.2);
    shieldBreakFx(this.effects, p.x, p.y);
    p.vx += Math.cos(a) * (rhino ? 640 : 260);
    p.vy += Math.sin(a) * (rhino ? 640 : 260);
  }

  /** O escudo terminou de recarregar (a bolha reaparece em Actors3D). */
  onShieldBack() {
    const p = this.player;
    sfx.grenadeReady();
    shieldBackFx(this.effects, p.x, p.y);
  }

  onPlayerHit(e) {
    const rhino = e.type === 'rhino' && e.state === 'charge';
    if (this.player.shieldBroke) {
      this.player.shieldBroke = false;
      this.onShieldBreak(e, rhino ? Math.atan2(e.dashY, e.dashX) : Math.atan2(this.player.y - e.y, this.player.x - e.x), rhino);
      return;
    }
    sfx.hurt();
    this.rumble('hurt');
    this.camera.addTrauma(rhino ? 0.8 : 0.45);
    const a = rhino ? Math.atan2(e.dashY, e.dashX) : Math.atan2(this.player.y - e.y, this.player.x - e.x);
    this.effects.blood(this.player.x, this.player.y, a, rhino ? 14 : 8, ['#a01830', '#d02040']);
    this.player.vx += Math.cos(a) * (rhino ? 640 : 260);
    this.player.vy += Math.sin(a) * (rhino ? 640 : 260);
    if (this.player.dead) this.beginDeath();
  }

  /**
   * Carta Segunda Chance: na primeira morte da partida, revive com parte da vida, invencível por um tempo, e uma
   * explosão afasta os zumbis. Não passa por `dying`/`gameover`, então não grava recorde. Devolve true se reviveu.
   */
  trySecondChance() {
    const p = this.player, U = UPG.secondChance;
    if (!p.levels.secondchance || this.secondChanceUsed) return false;
    this.secondChanceUsed = true;
    p.dead = false;
    p.hp = Math.max(1, Math.round(p.stats.maxHp * U.hpFrac));
    p.iframes = U.iframes;
    p.hurt = 0;
    p.recoil = 0;
    // a investida do jetpack é cortada e os rastros existentes param de crescer (como na morte)
    p.dash = null;
    for (const t of this.fireTrails) t.growing = false;
    this.enemyHash.query(p.x, p.y, U.radius + 40, near);
    const victims = near.slice();
    for (const e of victims) {
      if (e.dead) continue;
      const dx = e.x - p.x, dy = e.y - p.y, d = Math.hypot(dx, dy);
      if (d > U.radius + e.radius) continue;
      const ux = d > 1e-3 ? dx / d : 1, uy = d > 1e-3 ? dy / d : 0;
      this.damageEnemy(e, U.damage, ux, uy, { crit: false, kb: U.knockback, quiet: true });
    }
    secondChanceFx(this.effects, p.x, p.y, U.radius); // ondas douradas, poeira, faíscas, luz; coluna de luz e corpo levantando: Fx3D e Actors3D
    sfx.explosion();
    sfx.heal();
    this.rumble('boom');
    this.camera.addTrauma(U.trauma);
    this.banner('SEGUNDA CHANCE', 'DE PÉ DE NOVO');
    return true;
  }

  beginDeath() {
    if (this.trySecondChance()) return;
    this.state = 'dying';
    this.deathT = 0;
    this.drone = null;
    this.player.dash = null;
    for (const t of this.fireTrails) t.growing = false;
    this.hideRest();
    sfx.gameOver();
    this.rumble('death');
    this.camera.addTrauma(0.8);
    this.effects.blood(this.player.x, this.player.y, 0, 40, ['#a01830', '#d02040', '#5a0c18']);
    this.effects.ring(this.player.x, this.player.y, 10, 260, '#ff2a4a', 0.8, 6);
  }

  showGameOver() {
    this.state = 'gameover';
    this.hud.show(false);
    const go = this.el.gameover;
    go.querySelector('#go-time').textContent = formatTime(this.time);
    go.querySelector('#go-kills').textContent = String(this.kills);
    go.querySelector('#go-level').textContent = String(this.level);
    go.querySelector('#go-damage').textContent = Math.round(this.damageDealt).toLocaleString('pt-BR');
    const rank = submitRecord({ time: this.time, kills: this.kills, level: this.level, threat: this.spawner.tier + 1, date: Date.now() });
    const rec = go.querySelector('#go-record');
    rec.textContent = rank ? `NOVO RECORDE · ${rank}º LUGAR` : '';
    rec.classList.toggle('show', rank > 0);
    go.classList.add('show');
    this.clearBanners();
    this.canvas.classList.add('blur');
    this.render();
    setTimeout(() => {
      if (this.state !== 'gameover') return;
      const a = go.querySelector('.go-menu-anchor').getBoundingClientRect();
      this.menu.open(a.left, a.top, [
        { label: 'Tentar novamente', value: () => hintText('menuConfirm'), action: () => this.startRun() },
        { label: 'Voltar ao título', action: () => this.toTitle() },
      ], { persistent: true, activeFirst: true });
    });
  }

  /* ---------------- level up ---------------- */

  gainXp(v) {
    this.xp += v;
    while (this.xp >= this.xpNext) {
      this.xp -= this.xpNext;
      this.level++;
      this.xpNext = xpForLevel(this.level);
      this.pendingLevels++;
    }
  }

  openLevelUp() {
    this.state = 'levelup';
    this.clearBanners();
    sfx.levelUp();
    this.effects.ring(this.player.x, this.player.y, 10, 220, '#8f86e0', 0.5, 5);
    this.render();
    this.canvas.classList.add('blur');
    this.hud.update(this, 0);
    const p = this.player;
    const onPick = (u) => {
      u.apply(p);
      p.levels[u.id] = (p.levels[u.id] || 0) + 1;
      this.pendingLevels--;
      if (this.pendingLevels > 0) {
        sfx.levelUp();
        this.levelUI.show(rollUpgrades(p), this.level - this.pendingLevels + 1, p.levels, onPick);
      } else {
        this.closeLevelUp();
      }
    };
    this.levelUI.show(rollUpgrades(p), this.level - this.pendingLevels + 1, p.levels, onPick);
  }

  closeLevelUp() {
    this.levelUI.hide();
    this.canvas.classList.remove('blur');
    this.state = 'playing';
    this.last = performance.now();
    // shockwave pushes nearby zombies away to give breathing room
    const p = this.player;
    for (const e of this.enemies) {
      const dx = e.x - p.x, dy = e.y - p.y, d = Math.hypot(dx, dy) || 1;
      if (d < 260) {
        e.kbx += (dx / d) * 520 / e.T.mass;
        e.kby += (dy / d) * 520 / e.T.mass;
      }
    }
    this.effects.ring(p.x, p.y, 20, 260, '#4ef2ff', 0.45, 5);
    this.camera.addTrauma(0.2);
  }

  /* ---------------- main loop ---------------- */

  frame(now) {
    requestAnimationFrame(this.frame);
    const raw = clamp((now - this.last) / 1000, 0, 0.05);
    this.last = now;
    this.updatePad(raw);
    this.fpsAcc += raw;
    this.fpsFrames++;
    if (this.fpsAcc > 0.5) {
      this.hud.updateFps(this.fpsFrames / this.fpsAcc);
      this.fpsAcc = 0;
      this.fpsFrames = 0;
    }
    this.updateCursor();
    let flameOn = false;
    if (this.state === 'playing') for (const tu of this.turrets) if (tu.firing) { flameOn = true; break; }
    if (flameOn !== this._flameOn) {
      this._flameOn = flameOn;
      sfx.flame(flameOn);
    }
    const droneOn = this.state === 'playing' && !!this.drone && this.drone.fade > 0.2;
    if (droneOn !== this._droneOn) {
      this._droneOn = droneOn;
      sfx.droneHum(droneOn);
    }
    if (this.state === 'paused' || this.state === 'levelup' || this.state === 'gameover') return;

    this.fog.update(this.state === 'dying' ? raw * this.timeScale : raw);
    if (this.state === 'title') {
      this.updateTitle(raw);
    } else if (this.state === 'playing') {
      this.update(raw);
      if (this.pendingLevels > 0 && this.state === 'playing') this.openLevelUp();
    } else if (this.state === 'dying') {
      this.deathT += raw;
      this.timeScale = damp(this.timeScale, 0.15, 4, raw);
      const dt = raw * this.timeScale;
      for (const e of this.enemies) e.update(dt, this);
      this.effects.update(dt);
      this.camera.update(raw);
      if (this.deathT > 1.6) this.showGameOver();
    }
    if (this.state !== 'gameover' && this.state !== 'levelup') this.render();
    this.minimap.draw(this);
  }

  updateTitle(dt) {
    this.titleT = (this.titleT || 0) + dt;
    const t = this.titleT * 0.05;
    this.camera.follow(TOWN.x + Math.cos(t) * 700, TOWN.y - 200 + Math.sin(t * 1.3) * 500, dt, 1.5);
    this.camera.clampTo(this.map.W, this.map.H);
    this.camera.update(dt);
  }

  update(dt) {
    const p = this.player;
    this.time += dt;
    p.update(dt, this);

    this.flowTimer -= dt;
    if (this.flowTimer <= 0) {
      this.flow.update(p.x, p.y);
      this.flowTimer = 0.25;
    }

    this.enemyHash.clear();
    for (const e of this.enemies) this.enemyHash.insert(e);

    this.updateAim(dt);
    const fz = this.frenzy; // carta Frenesi: as pilhas expiram juntas, `duration` s depois do último abate (tempo de jogo)
    if (fz.t > 0) {
      fz.t -= dt;
      if (fz.t <= 0) { fz.t = 0; fz.stacks = 0; }
    }
    this.updateFiring(dt);

    for (const e of this.enemies) if (!e.dead) e.update(dt, this);
    if (p.dead) return;

    this.updateBullets(dt);
    this.updateGrenades(dt);
    this.updateTurret(dt);
    this.updateBarricades(dt);
    this.updateDrone(dt);
    this.updateJetpack(dt);
    this.updateBot(dt);
    this.updateAura(dt);
    this.updateGems(dt);
    this.updatePickups(dt);

    for (let i = this.enemies.length - 1; i >= 0; i--) {
      if (this.enemies[i].dead) {
        this.enemies[i] = this.enemies[this.enemies.length - 1];
        this.enemies.pop();
      }
    }

    this.spawner.update(dt);
    this.relocateTimer -= dt;
    if (this.relocateTimer <= 0) {
      this.relocateTimer = 1;
      const far = this.camera.reach * 2.2;
      for (const e of this.enemies) {
        if (Math.hypot(e.x - p.x, e.y - p.y) > far) this.spawner.relocate(e);
      }
    }

    this.effects.update(dt);
    this.destruction.update(dt);

    // o sangue no chão desbota devagar (meia-vida ~35 s): uma das 8 faixas do mapa a cada 0,6 s,
    // ou seja, cada faixa recebe 9 % a cada ~5 s (passadas fracas demais travam no arredondamento)
    this.decalFadeT = (this.decalFadeT || 0) + dt;
    if (this.decalFadeT >= 0.6) {
      this.decalFadeT = 0;
      this.map.fadeDecals(0.09);
    }

    const look = 0.18;
    this.camera.follow(p.x + p.vx * look + Math.cos(p.aim) * 30, p.y + p.vy * look + Math.sin(p.aim) * 30, dt, 5);
    this.camera.clampTo(this.map.W, this.map.H);
    this.camera.update(dt);

    this.zoneTimer -= dt;
    if (this.zoneTimer <= 0) {
      this.zoneTimer = 0.5;
      const z = this.map.zoneAt(p.x, p.y);
      if (z && z !== this.zone) this.toastZone(z.name);
      this.zone = z;
    }

    this.hud.update(this, dt);
  }

  updateAim(dt) {
    const p = this.player;
    let targetAngle = null;
    if (this.manualAimActive()) {
      if (this.inputMode === 'pad') {
        // controle: analógico direito (rifle) ou a marca de destino do item equipado
        targetAngle = this.slot === 1 ? (this.pad.rs.mag > 0.15 ? this.pad.rs.ang : null) : this.padAng;
      } else {
        const m = this.camera.screenToWorld(this.input.mouse.x, this.input.mouse.y);
        targetAngle = Math.atan2(m.y - p.y, m.x - p.x);
      }
      this.target = null;
    } else {
      const range2 = p.stats.range * p.stats.range;
      let best = null, bd = Infinity;
      for (const e of this.enemies) {
        if (e.dead) continue;
        const d = (e.x - p.x) ** 2 + (e.y - p.y) ** 2;
        if (d < bd) { bd = d; best = e; }
      }
      // keep the current target unless another one is clearly closer
      const cur = this.target;
      if (cur && !cur.dead) {
        const cd = (cur.x - p.x) ** 2 + (cur.y - p.y) ** 2;
        if (cd < range2 && cd < bd * 1.4) { best = cur; bd = cd; }
      }
      this.target = best && bd < range2 ? best : null;
      if (this.target) {
        targetAngle = Math.atan2(this.target.y - p.y, this.target.x - p.x);
      } else if (p.moving) {
        targetAngle = Math.atan2(p.vy, p.vx);
      }
    }
    if (targetAngle !== null) p.aim = angleLerp(p.aim, targetAngle, 1 - Math.exp(-22 * dt));
  }

  updateFiring(dt) {
    const p = this.player;
    p.fireCd -= dt;
    // com a granada equipada, a arma principal fica parada (fire() não é alterado)
    const canFire = this.slot === 1 && this.rifleHeld();
    if (!canFire) {
      p.fireCd = Math.max(p.fireCd, 0);
      return;
    }
    const rate = p.stats.fireRate * this.frenzyMul(); // Frenesi: só a cadência do rifle do jogador (sem a carta, ×1)
    while (p.fireCd <= 0) {
      this.fire();
      p.fireCd += 1 / rate;
    }
  }

  /** Multiplicador de cadência do Frenesi: 1 + pilhas × bônus por abate do nível. */
  frenzyMul() {
    const lvl = this.player.levels.frenzy | 0;
    return lvl ? 1 + this.frenzy.stacks * frenzyPerKill(lvl) : 1;
  }

  fire() {
    const p = this.player, s = p.stats;
    const n = s.projectiles;
    const fan = Math.min(1.0, 0.13 * (n - 1));
    const c = Math.cos(p.aim), si = Math.sin(p.aim);
    const mx = p.x + c * 28 - si * 3.5, my = p.y + si * 28 + c * 3.5;
    // cartas: chance de bala incendiária (sorteada por bala, também nas extras do leque) e saltos do ricochete
    const incChance = UPG.incendiary.chancePerLevel * (p.levels.incendiary | 0);
    const jumps = UPG.ricochet.jumpsPerLevel * (p.levels.ricochet | 0);
    let anyInc = false; // alguma bala do tiro é incendiária: clarão do cano mais quente
    for (let i = 0; i < n; i++) {
      const a = p.aim + (n > 1 ? -fan / 2 + (fan * i) / (n - 1) : 0) + rand(-0.035, 0.035);
      const sp = s.projSpeed * rand(0.96, 1.04);
      const inc = incChance > 0 && Math.random() < incChance;
      if (inc) anyInc = true;
      this.bullets.push({
        x: mx, y: my, sx: mx, sy: my, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: s.range / sp + 0.1, dmg: s.damage, pierce: s.pierce, hits: [], tr: 0,
        inc,                                             // incendeia quem acertar (visual: tingir a bala)
        rico: jumps, fc: false,                          // saltos que restam; o último acerto foi crítico (herdado pelo salto)
      });
    }
    this.effects.muzzle(mx, my, p.aim, p, false, anyInc);
    this.effects.shell(p.x + c * 8, p.y + si * 8, p.aim);
    sfx.shoot();
    this.rumble('shot');
    this.camera.kick(-c * 2.6, -si * 2.6);
    p.recoil = 4;
  }

  updateBullets(dt) {
    const b = this.bullets;
    trailBullets(dt, b); // brasas e fumaça atrás das balas (só aparência, js/muzzle.js)
    for (let i = b.length - 1; i >= 0; i--) {
      const o = b[i];
      o.x += o.vx * dt;
      o.y += o.vy * dt;
      o.life -= dt;
      let dead = o.life <= 0;
      if (!dead && this.map.pointBlocked(o.x, o.y)) {
        dead = true;
        this.destruction.bulletHit(o, dt);
        this.effects.sparks(o.x, o.y, Math.atan2(-o.vy, -o.vx), 5, '#ffb060', 220);
        this.effects.impact(o.x, o.y);
      }
      if (!dead) {
        this.destruction.bulletTree(o);
        this.enemyHash.query(o.x, o.y, 40, near);
        const sp = Math.hypot(o.vx, o.vy);
        for (const e of near) {
          if (e.dead || o.hits.includes(e.id)) continue;
          const rr = e.radius + 4;
          if ((e.x - o.x) ** 2 + (e.y - o.y) ** 2 > rr * rr) continue;
          o.hits.push(e.id);
          this.effects.impact(o.x, o.y);
          const wasCrit = this.damageEnemy(e, o.dmg, o.vx / sp, o.vy / sp, o.bot ? { crit: false, kb: 90, quiet: true } : { crit: true, kb: 150, forceCrit: o.fc });
          if (o.inc && !e.dead) this.igniteEnemy(e); // Balas Incendiárias (só balas do jogador têm `inc`)
          if (o.pierce-- <= 0) {
            // a perfuração acabou: com Ricochete, a bala salta para outro zumbi em vez de morrer
            if (o.rico > 0 && this.ricochet(o, wasCrit)) break;
            dead = true;
            break;
          }
        }
      }
      if (dead) {
        b[i] = b[b.length - 1];
        b.pop();
      }
    }
  }

  /** Ateia fogo no zumbi com a queimadura da torreta (renova o tempo, o dano não soma). */
  igniteEnemy(e) {
    if (e.dead) return;
    if (e.burnT <= 0) {
      e.burnTick = TURRET.burnTick;
      igniteBurst(this.effects, e); // só visual: línguas e brasas no instante em que ele pega fogo
    }
    e.burnT = TURRET.burnDuration;
  }

  /**
   * Carta Ricochete: a bala `o` (que acabou de acertar e não pode mais perfurar) salta para o zumbi vivo mais próximo
   * (até UPG.ricochet.radius) que ela ainda não acertou e que está com linha livre (sem prédio no caminho).
   * Fica com `damageMul` do dano, herda o crítico do acerto anterior e perde um salto. Devolve false se não achou alvo.
   */
  ricochet(o, crit) {
    const R = UPG.ricochet.radius;
    this.enemyHash.query(o.x, o.y, R, nearR);
    let best = null, bd = R * R;
    for (let k = 0; k < nearR.length; k++) {
      const t = nearR[k];
      if (t.dead || o.hits.includes(t.id)) continue;
      const d2 = (t.x - o.x) ** 2 + (t.y - o.y) ** 2;
      if (d2 >= bd || !this.lineClear(o.x, o.y, t.x, t.y)) continue; // a checagem de linha só roda para quem melhora o melhor
      bd = d2;
      best = t;
    }
    if (!best) return false;
    const d = Math.sqrt(bd) || 1, sp = Math.hypot(o.vx, o.vy) || 1;
    const ux = (best.x - o.x) / d, uy = (best.y - o.y) / d;
    o.vx = ux * sp;
    o.vy = uy * sp;
    o.dmg *= UPG.ricochet.damageMul;
    o.rico--;
    o.fc = crit;
    o.sx = o.x; // o traçante e o rastro de brasas recomeçam do ponto do salto
    o.sy = o.y;
    o.tr = 0;
    o.life = Math.max(o.life, d / sp + 0.15);
    ricochetFx(this.effects, o.x, o.y, best.x, best.y); // traço laranja-branco até o próximo alvo, estrela e faíscas (só visual)
    return true;
  }

  damageEnemy(e, base, dx, dy, { crit = false, kb = 120, quiet = false, forceCrit = false } = {}) {
    const s = this.player.stats;
    let dmg = base * rand(0.9, 1.1);
    let isCrit = false;
    if (forceCrit || (crit && Math.random() < s.critChance)) {
      dmg *= s.critMult;
      isCrit = true;
    }
    dmg = Math.max(1, Math.round(dmg));
    const k = kb * (isCrit ? 1.6 : 1);
    const died = e.hit(dmg, dx * k, dy * k);
    this.damageDealt += dmg;
    this.effects.number(e.x, e.y - e.radius, dmg, isCrit);
    const a = Math.atan2(dy, dx);
    this.effects.blood(e.x, e.y, a, isCrit ? 9 : 5, e.type === 'tank' ? BLOOD_TANK : BLOOD_RED, isCrit ? 1.35 : 1, e.type === 'tank' ? { core: '#9acd32' } : null);
    if (isCrit) this.effects.sparks(e.x, e.y, a, 6, '#ffe066', 300);
    if (!quiet) sfx.hit(isCrit);
    if (died) this.killEnemy(e, a);
    return isCrit;
  }

  killEnemy(e, a) {
    if (e.dead) return;
    e.dead = true;
    this.kills++;
    if (this.player.levels.frenzy) { // Frenesi: cada abate (qualquer fonte) soma uma pilha e renova o tempo de todas
      const f = this.frenzy;
      f.stacks = Math.min(UPG.frenzy.maxStacks, f.stacks + 1);
      f.t = UPG.frenzy.duration;
    }
    const tank = e.type === 'tank', rhino = e.type === 'rhino', big = tank || rhino;
    if (big) {
      this.gems.push(this.makeGem(e.x, e.y, e.T.xp, true));
      for (let i = 0; i < 3; i++) this.gems.push(this.makeGem(e.x, e.y, 1, false));
    } else {
      this.gems.push(this.makeGem(e.x, e.y, e.T.xp, false));
    }
    if (Math.random() < (tank ? MEDKIT_CHANCE.tank : rhino ? MEDKIT_CHANCE.rhino : MEDKIT_CHANCE.normal)) this.pickups.push({ x: e.x, y: e.y, t: 0, kind: 'medkit' });
    if (this.gems.length > 500) this.mergeGems();

    this.effects.blood(e.x, e.y, a, big ? 26 : 12, tank ? BLOOD_TANK_DEATH : BLOOD_RED, 1.2, { death: true, big, core: tank ? '#9acd32' : '' });
    this.effects.pool(e.x, e.y, e.radius * (big ? 1.25 : 1.15), tank ? POOL_TANK : POOL_RED);
    if (tank) {
      this.effects.explosion(e.x, e.y, 1);
      this.camera.addTrauma(0.32);
      sfx.explosion();
      this.rumbleBlast(e.x, e.y, 0.7);
      // explosion damages nearby zombies
      this.enemyHash.query(e.x, e.y, 140, near);
      const list = near.slice();
      for (const o of list) {
        if (o === e || o.dead) continue;
        const d = Math.hypot(o.x - e.x, o.y - e.y) || 1;
        if (d < 130) this.damageEnemy(o, 40, (o.x - e.x) / d, (o.y - e.y) / d, { kb: 300, quiet: true });
      }
    } else {
      sfx.death();
      if (rhino) { this.camera.addTrauma(0.25); this.effects.ring(e.x, e.y, 10, 120, '#ff9a4a', 0.4, 4); }
    }
  }

  makeGem(x, y, value, big) {
    const a = rand(0, TAU), s = rand(60, 150);
    return { x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, value, big, mag: false, speed: 0, t: rand(0, 10), px: x, py: y };
  }

  mergeGems() {
    const p = this.player;
    this.gems.sort((a, b) => ((b.x - p.x) ** 2 + (b.y - p.y) ** 2) - ((a.x - p.x) ** 2 + (a.y - p.y) ** 2));
    const extra = this.gems.splice(0, 100);
    const sum = extra.reduce((s, g) => s + g.value, 0);
    const far = extra[0];
    this.gems.push({ ...this.makeGem(far.x, far.y, sum, true), vx: 0, vy: 0 });
  }

  updateGems(dt) {
    const p = this.player;
    const g = this.gems;
    for (let i = g.length - 1; i >= 0; i--) {
      const o = g[i];
      o.t += dt;
      o.px = o.x;
      o.py = o.y;
      const dx = p.x - o.x, dy = p.y - o.y, d = Math.hypot(dx, dy) || 1;
      if (!o.mag && d < p.stats.magnet) o.mag = true;
      if (o.mag) {
        o.speed = Math.min(1500, o.speed + 1700 * dt);
        o.vx = damp(o.vx, (dx / d) * o.speed, 9, dt);
        o.vy = damp(o.vy, (dy / d) * o.speed, 9, dt);
      } else {
        o.vx = damp(o.vx, 0, 5, dt);
        o.vy = damp(o.vy, 0, 5, dt);
      }
      o.x += o.vx * dt;
      o.y += o.vy * dt;
      if (d < p.radius + 8) {
        this.gainXp(o.value);
        sfx.xp();
        this.effects.sparks(p.x, p.y, Math.atan2(-dy, -dx), 2, o.big ? '#e07bff' : '#4ef2ff', 140, 0.6);
        g[i] = g[g.length - 1];
        g.pop();
      }
    }
  }

  updatePickups(dt) {
    const p = this.player;
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const k = this.pickups[i];
      k.t += dt;
      if (Math.hypot(k.x - p.x, k.y - p.y) < p.radius + 14) {
        const heal = 25;
        p.hp = Math.min(p.stats.maxHp, p.hp + heal);
        sfx.heal();
        this.effects.text(p.x, p.y - 26, `+${heal} HP`, '#5dff8f');
        this.effects.ring(p.x, p.y, 10, 70, '#5dff8f', 0.4, 3);
        this.pickups.splice(i, 1);
      } else if (k.t > 40) {
        this.pickups.splice(i, 1);
      }
    }
  }

  updateAura(dt) {
    const p = this.player;
    if (!p.stats.auraLevel) return;
    const a = auraStats(p.stats.auraLevel);
    p.auraT -= dt;
    if (p.auraT > 0) return;
    p.auraT = a.interval;
    this.enemyHash.query(p.x, p.y, a.radius + 30, near);
    const list = near.slice();
    let hits = 0;
    for (const e of list) {
      if (e.dead) continue;
      const d = Math.hypot(e.x - p.x, e.y - p.y) || 1;
      if (d > a.radius + e.radius) continue;
      if (hits < 6) this.effects.bolt(p.x, p.y, e.x, e.y);
      hits++;
      this.damageEnemy(e, a.damage, (e.x - p.x) / d, (e.y - p.y) / d, { kb: 60, quiet: true });
    }
    if (hits) sfx.zap();
  }

  /* ---------------- rendering ---------------- */

  /** Desenho 3D: a cena do WebGL é ampliada sem suavizar (pixels grandes) e os overlays 2D vêm por cima. */
  render() {
    const { ctx, dpr, camera: cam } = this;
    const playing = this.state !== 'title';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    this.r3d.render(this);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.r3d.canvas, 0, 0, cam.vw, cam.vh);
    ctx.imageSmoothingEnabled = true;
    if (playing) {
      this.drawBars3d(ctx);
      this.drawBullets3d(ctx);
      drawMuzzle(ctx, cam); // clarão do cano (sprite) e rastro de brasa/fumaça: por cima da cena e das balas
      drawCardFx(ctx, cam); // traço do ricochete (js/cardfx.js)
      // mira, fantasmas e números de dano: as mesmas funções do 2D, desenhadas no chão por um adaptador que projeta cada ponto
      const gc = this.gctx || (this.gctx = new GroundCtx(ctx, cam));
      gc.c = ctx;
      gc.begin(0.8);
      this.drawTargetMarker(gc);
      this.drawPadAim(gc);
      this.drawGrenadeAim(gc);
      this.drawTurretGhost(gc);
      this.drawBarricadeGhost(gc);
      this.drawRhinoWarnings(gc);
      gc.begin(36);
      this.effects.drawNumbers(gc);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalAlpha = 1;
      this.drawZoneLabels3d(ctx);
    }
    ctx.drawImage((this.vignettes && this.vignettes[settings.lighting]) || this.vignette, 0, 0, cam.vw, cam.vh);
    if (playing) this.drawScreenFx(ctx);
  }
  /**
   * Aviso da investida do rinoceronte: uma faixa no chão da frente dele até onde a corrida acaba (antes de um
   * prédio, se houver). Pisca devagar enquanto ele mira e rápido e mais forte quando a direção trava.
   */
  drawRhinoWarnings(ctx) {
    const now = performance.now() / 1000;
    for (const e of this.enemies) {
      if (e.dead || e.type !== 'rhino' || e.state !== 'windup') continue;
      const T = e.T, ang = Math.atan2(e.dashY, e.dashX), ca = Math.cos(ang), sa = Math.sin(ang);
      let len = T.chargeLen;
      for (let s = e.radius; s <= T.chargeLen; s += 16) {
        if (this.map.pointBlocked(e.x + ca * s, e.y + sa * s)) { len = s; break; }
      }
      const k = 1 - e.stateT / T.windup, locked = e.stateT <= T.lockAt;
      const pulse = 0.5 + 0.5 * Math.sin(now * (locked ? 30 : 11));
      const w = e.radius * 2;
      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.rotate(ang);
      ctx.fillStyle = `rgba(255,${locked ? 50 : 120},40,${0.1 + 0.16 * k + (locked ? 0.14 * pulse : 0.05 * pulse)})`;
      ctx.fillRect(0, -w / 2, len, w);
      // setas que correm no sentido da investida
      ctx.strokeStyle = `rgba(255,${locked ? 90 : 170},70,${0.45 + 0.3 * pulse})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      const off = (now * (locked ? 260 : 120)) % 56;
      for (let s = off; s < len - 10; s += 56) {
        ctx.moveTo(s, -w * 0.32); ctx.lineTo(s + 18, 0); ctx.lineTo(s, w * 0.32);
      }
      ctx.stroke();
      // bordas
      ctx.strokeStyle = `rgba(255,${locked ? 60 : 130},50,${locked ? 0.95 : 0.7})`;
      ctx.lineWidth = locked ? 3.5 : 2;
      ctx.beginPath();
      ctx.moveTo(0, -w / 2); ctx.lineTo(len, -w / 2);
      ctx.moveTo(0, w / 2); ctx.lineTo(len, w / 2);
      ctx.moveTo(len, -w / 2); ctx.lineTo(len, w / 2);
      ctx.stroke();
      ctx.restore();
    }
  }
  /**
   * Balas: traçante vermelho-alaranjado fino em resolução cheia (1,3 px o do jogador, 0,8 px o do aliado), com cauda de
   * `TRACER_TAIL` s que esfria para vermelho escuro, cabeça clara e um halo vermelho bem fraco (camadas em `TRACER`).
   * Ficam por cima da cena (o cenário em pixels grandes deixaria a linha grossa demais).
   */
  drawBullets3d(ctx) {
    const bs = this.bullets;
    if (!bs.length) return;
    const cam = this.camera;
    ctx.save();
    ctx.lineCap = 'butt';
    if (_bp.length < bs.length * 4) _bp = new Float32Array(bs.length * 8);
    // projeta cada bala uma vez (cauda e cabeça); as camadas só interpolam entre os dois pontos na tela
    for (let i = 0; i < bs.length; i++) {
      const b = bs[i];
      // a cauda começa no cano: nos primeiros quadros ela é mais curta que TRACER_TAIL (sx, sy = onde a bala nasceu)
      let tail = TRACER_TAIL;
      if (b.sx !== undefined) {
        const sp = Math.hypot(b.vx, b.vy) || 1, d = Math.hypot(b.x - b.sx, b.y - b.sy);
        if (d < sp * TRACER_TAIL) tail = d / sp;
      }
      const p1 = cam.worldToScreen(b.x, b.y, 19, _s1), p0 = cam.worldToScreen(b.x - b.vx * tail, b.y - b.vy * tail, 19, _s0);
      _bp[i * 4] = p0.x; _bp[i * 4 + 1] = p0.y; _bp[i * 4 + 2] = p1.x; _bp[i * 4 + 3] = p1.y;
    }
    // grupos de traçante: 0 = jogador, 1 = aliado, 2 = bala incendiária do jogador
    for (let grp = 0; grp < 3; grp++) {
      let any = false;
      for (const b of bs) if ((b.bot ? 1 : b.inc ? 2 : 0) === grp) { any = true; break; }
      if (!any) continue;
      for (const [f0, f1, w, a, col] of grp === 1 ? TRACER_BOT : grp === 2 ? TRACER_INC : TRACER) {
        ctx.strokeStyle = col;
        ctx.globalAlpha = a;
        ctx.lineWidth = w;
        ctx.beginPath();
        for (let i = 0; i < bs.length; i++) {
          if ((bs[i].bot ? 1 : bs[i].inc ? 2 : 0) !== grp) continue;
          const k = i * 4, x0 = _bp[k], y0 = _bp[k + 1], dx = _bp[k + 2] - x0, dy = _bp[k + 3] - y0;
          ctx.moveTo(x0 + dx * f0, y0 + dy * f0);
          ctx.lineTo(x0 + dx * f1, y0 + dy * f1);
        }
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  /** Nomes das regiões: placas que ficam em pé na tela, no ponto projetado. */
  drawZoneLabels3d(ctx) {
    const cam = this.camera, v = cam.view(200);
    ctx.save();
    ctx.font = `600 13px ${FONT}`;
    ctx.textBaseline = 'middle';
    for (const z of this.map.zones) {
      if (z.x < v.x0 || z.x > v.x1 || z.ly < v.y0 || z.ly > v.y1) continue;
      const s = cam.worldToScreen(z.x, z.ly, 60), f = (cam.zoom * cam.d3) / s.depth;
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.scale(f, f);
      const tw = ctx.measureText(z.name).width;
      const w = tw + 32, h = 22, x = -w / 2, y = -h / 2;
      ctx.fillStyle = 'rgba(14,14,28,0.86)';
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = 'rgba(180,170,255,0.4)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
      ctx.fillStyle = '#a78bfa';
      ctx.fillRect(x + 9, -3.5, 7, 7);
      ctx.fillStyle = '#ecebff';
      ctx.fillText(z.name, x + 22, 1);
      ctx.restore();
    }
    ctx.restore();
  }
  /** Barras de vida e anéis (zumbi Tank, barricadas, torreta, aliado) por cima da cena 3D, na posição projetada. */
  drawBars3d(ctx) {
    const cam = this.camera, dpr = this.dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const proj = (x, y, h) => { const s = cam.worldToScreen(x, y, h); s.f = (cam.zoom * cam.d3) / s.depth; return s; };
    const bar = (s, w, pct, col, dy = 0) => {
      const W = w * s.f, x = s.x - W / 2, y = s.y + dy;
      ctx.fillStyle = 'rgba(0,0,0,0.65)';
      ctx.fillRect(x - 1, y - 1, W + 2, 7);
      ctx.fillStyle = col;
      ctx.fillRect(x, y, W * pct, 5);
    };
    const hpCol = (p) => (p > 0.5 ? '#5dff8f' : p > 0.25 ? '#ffd24e' : '#ff4a5a');
    for (const e of this.enemies) {
      if (e.dead || (e.type !== 'tank' && e.type !== 'rhino') || e.hp >= e.maxHp) continue;
      bar(proj(e.x, e.y, e.radius * (e.type === 'rhino' ? 2 : 2.6) + 4), e.radius * 2, Math.max(0, e.hp / e.maxHp), e.type === 'rhino' ? '#ff7a1a' : '#c34bff', -10);
    }
    for (const b of this.barricades) {
      if (b.dead || b.hp >= b.maxHp * 0.999) continue;
      const p = Math.max(0, b.hp / b.maxHp);
      bar(proj(b.x, b.y, 30), 40, p, hpCol(p), -8);
    }
    for (const t of this.turrets) {
      if (t.dead) continue;
      const g0 = proj(t.x, t.y, 0), r = (t.radius + 8) * g0.f;
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,0.45)';
      ctx.beginPath(); ctx.ellipse(g0.x, g0.y, r, r * 0.82, 0, 0, TAU); ctx.stroke();
      ctx.strokeStyle = t.life < 3 ? '#ff5a4a' : t.vid === 1 ? '#c4f04a' : '#ffb35c'; // a 2ª torreta (Torreta Gêmea) tem o anel amarelo-esverdeado
      ctx.beginPath(); ctx.ellipse(g0.x, g0.y, r, r * 0.82, 0, -Math.PI / 2, -Math.PI / 2 + TAU * (t.life / t.maxLife)); ctx.stroke();
      const p = clamp(t.hp / t.maxHp, 0, 1);
      bar(proj(t.x, t.y, 34), t.radius * 2.4, p, hpCol(p), -12);
    }
    const pl = this.player;
    if (pl && !pl.dead && this.state === 'playing' && pl.levels.shield && !pl.shieldReady) {
      // Escudo Regenerativo recarregando: arco ciano discreto embaixo dos pés, enche em sentido horário (no arco de baixo, da direita para a esquerda)
      const g0 = proj(pl.x, pl.y, 0), r = (pl.radius + 12) * g0.f;
      const prog = clamp(1 - pl.shieldT / shieldCooldown(pl.levels.shield), 0, 1);
      const a0 = Math.PI / 2 - 0.95, span = 1.9;
      ctx.lineCap = 'butt';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(0,0,0,0.45)';
      ctx.beginPath(); ctx.ellipse(g0.x, g0.y, r, r * 0.82, 0, a0, a0 + span); ctx.stroke();
      if (prog > 0.01) {
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = 'rgba(78,242,255,0.8)';
        ctx.beginPath(); ctx.ellipse(g0.x, g0.y, r, r * 0.82, 0, a0, a0 + span * prog); ctx.stroke();
      }
    }
    const bt = this.bot;
    if (bt) {
      // o overlay do aliado foi escrito em unidades do mundo: leva a origem do mundo para o ponto projetado
      const s = proj(bt.x, bt.y, bt.state === 'jailed' ? 32 : 30), f = s.f;
      ctx.save();
      ctx.setTransform(dpr * f, 0, 0, dpr * f, dpr * (s.x - bt.x * f), dpr * (s.y - bt.y * f));
      bt.drawOverlay(ctx, this);
      ctx.restore();
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  collectLights(v) {
    const L = this.lights;
    L.length = 0;
    const inView = (x, y) => x > v.x0 && x < v.x1 && y > v.y0 && y < v.y1;
    for (const b of this.bullets) {
      if (L.length > 90) break;
      if (inView(b.x, b.y)) L.push({ x: b.x, y: b.y, r: 72, a: 0.55 });
    }
    for (const f of this.effects.flashes) L.push({ x: f.x, y: f.y, r: f.lr || f.r * 1.4, a: (f.life / f.max) * 0.9 * (f.flick ? flicker(f.life, f.x) : 1), sel: (f.life / f.max) * 0.9 * (f.lr || f.r * 1.4) });
    for (const g of this.gems) {
      if (L.length > 160) break;
      if (inView(g.x, g.y)) L.push({ x: g.x, y: g.y, r: g.big ? 60 : 26, a: g.big ? 0.6 : 0.3 });
    }
    for (const k of this.pickups) if (inView(k.x, k.y)) L.push({ x: k.x, y: k.y, r: 60, a: 0.5 });
    for (const o of this.grenades) L.push({ x: o.x, y: o.y - o.h, r: 70, a: 0.55 });
    if (this.bot) {
      const b = this.bot;
      if (b.state === 'jailed') L.push({ x: b.x, y: b.y, r: 170 + 25 * Math.sin(b.t * 3), a: 0.75 });
      else if (b.state === 'active') L.push({ x: b.x, y: b.y, r: 90, a: 0.4 });
    }
    if (this.drone) L.push({ x: this.drone.x, y: this.drone.y, r: 80, a: 0.25 * this.drone.fade });
    const now = performance.now() / 1000;
    for (const t of this.turrets) {
      L.push({ x: t.x, y: t.y, r: t.firing ? 230 : 110, a: t.firing ? 0.85 * flicker(now, 0.7) : 0.5, sel: (t.firing ? 0.85 : 0.5) * (t.firing ? 230 : 110), color: t.firing ? FIRE_LIGHT.mid : undefined });
      if (t.firing) {
        for (const k of [0.4, 0.75]) {
          L.push({ x: t.x + Math.cos(t.aim) * TURRET.range * k, y: t.y + Math.sin(t.aim) * TURRET.range * k, r: 150, a: 0.7 * flicker(now, k * 9), sel: 0.7 * 150, color: FIRE_LIGHT.mid, h: 22 });
        }
      }
    }
    for (const e of this.enemies) {
      if (L.length > 200) break;
      if (e.burnT > 0 && inView(e.x, e.y)) { // luz que treme e muda de tom com a chama (sobe para amarelo nos picos)
        const fl = flicker(now, e.id * 1.7);
        L.push({ x: e.x, y: e.y, r: 70 + 14 * (fl - 0.68) / 0.32, a: 0.58 * fl, sel: 0.58 * 77, color: fl > 0.9 ? FIRE_LIGHT.hot : FIRE_LIGHT.zombie, h: 24 });
      }
    }
    if (this.state !== 'title') trailLights(L, this.fireTrails, this.player); // jetpack: até 2 luzes por rastro + 1 do jato
    const p = this.player;
    if (this.state !== 'title' && p.stats.auraLevel) {
      L.push({ x: p.x, y: p.y, r: auraStats(p.stats.auraLevel).radius * 1.3, a: 0.35 });
    }
  }

  /** Marca de destino da granada: anel do raio da explosão + linha pontilhada. */
  drawGrenadeAim(ctx) {
    if (this.slot !== 2 || this.state !== 'playing') return;
    const p = this.player;
    const t = this.grenadeTarget();
    const ready = this.grenade.charges > 0;
    const col = ready ? '255,179,92' : '150,155,175';
    const now = performance.now() / 1000;
    const R = GRENADE.radius;

    ctx.save();
    // linha do arremesso
    ctx.strokeStyle = `rgba(${col},0.55)`;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 8]);
    ctx.lineDashOffset = -now * 30;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(t.x, t.y);
    ctx.stroke();
    ctx.setLineDash([]);

    // zona de explosão
    ctx.fillStyle = `rgba(${col},${ready ? 0.1 : 0.05})`;
    ctx.beginPath(); ctx.arc(t.x, t.y, R, 0, TAU); ctx.fill();
    ctx.strokeStyle = `rgba(${col},0.9)`;
    ctx.lineWidth = 2.5;
    ctx.setLineDash([14, 9]);
    ctx.lineDashOffset = now * 24;
    ctx.beginPath(); ctx.arc(t.x, t.y, R, 0, TAU); ctx.stroke();
    ctx.setLineDash([]);

    // mira central
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(t.x, t.y, 9, 0, TAU);
    ctx.moveTo(t.x - 18, t.y); ctx.lineTo(t.x - 11, t.y);
    ctx.moveTo(t.x + 11, t.y); ctx.lineTo(t.x + 18, t.y);
    ctx.moveTo(t.x, t.y - 18); ctx.lineTo(t.x, t.y - 11);
    ctx.moveTo(t.x, t.y + 11); ctx.lineTo(t.x, t.y + 18);
    ctx.stroke();

    // quando o mouse passa do alcance, mostra onde ele está de fato
    if (Math.hypot(t.mouseX - t.x, t.mouseY - t.y) > 6) {
      ctx.fillStyle = `rgba(${col},0.7)`;
      ctx.fillRect(t.mouseX - 2, t.mouseY - 2, 4, 4);
    }

    if (!ready) {
      ctx.font = `700 13px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(8,6,14,0.85)';
      const label = `RECARGA ${this.grenade.cd.toFixed(1)}s`;
      ctx.strokeText(label, t.x, t.y - 28);
      ctx.fillStyle = '#c9cde0';
      ctx.fillText(label, t.x, t.y - 28);
    }
    ctx.restore();
  }

  /** Fantasma de posicionamento: base, alcance do fogo e validade do local. */
  drawTurretGhost(ctx) {
    if (this.slot !== 3 || this.state !== 'playing') return;
    const p = this.player, it = this.turretItem;
    const t = this.turretTarget();
    const full = this.turrets.length >= this.turretMax();
    const busy = full || it.charges <= 0;
    const ok = t.valid && !busy;
    const col = ok ? '93,255,143' : busy ? '150,155,175' : '255,90,90';
    const now = performance.now() / 1000;

    ctx.save();
    ctx.strokeStyle = `rgba(${col},0.5)`;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 8]);
    ctx.lineDashOffset = -now * 30;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(t.x, t.y);
    ctx.stroke();
    ctx.setLineDash([]);

    // alcance do fogo
    ctx.fillStyle = `rgba(${col},0.06)`;
    ctx.beginPath(); ctx.arc(t.x, t.y, TURRET.range, 0, TAU); ctx.fill();
    ctx.strokeStyle = `rgba(${col},0.55)`;
    ctx.setLineDash([14, 10]);
    ctx.lineDashOffset = now * 20;
    ctx.beginPath(); ctx.arc(t.x, t.y, TURRET.range, 0, TAU); ctx.stroke();
    ctx.setLineDash([]);

    // corpo fantasma
    const r = TURRET.radius;
    ctx.fillStyle = `rgba(${col},0.28)`;
    ctx.strokeStyle = `rgba(${col},0.95)`;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU + Math.PI / 8;
      const x = t.x + Math.cos(a) * r, y = t.y + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.font = `700 13px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(8,6,14,0.85)';
    const twin = this.turretMax() > 1;
    const label = full ? 'TORRETA ATIVA' : it.charges <= 0 ? `RECARGA ${it.cd.toFixed(1)}s` : t.valid ? (twin ? `${hintText('place')} · ${this.turrets.length + 1}/${this.turretMax()}` : hintText('place')) : 'LOCAL INVÁLIDO';
    ctx.strokeText(label, t.x, t.y - r - 16);
    ctx.fillStyle = ok ? '#c8ffd9' : '#c9cde0';
    ctx.fillText(label, t.x, t.y - r - 16);
    ctx.restore();
  }

  /** Controle (mira no analógico): marca na frente do jogador mostrando para onde ele aponta. */
  drawPadAim(ctx) {
    if (this.inputMode !== 'pad' || this.slot !== 1 || settings.padAim !== 'stick' || this.state !== 'playing') return;
    const p = this.player, held = this.pad.rs.mag > 0.15;
    const a = p.aim, d = 96;
    const x = p.x + Math.cos(a) * d, y = p.y + Math.sin(a) * d;
    ctx.save();
    ctx.globalAlpha = held ? 0.95 : 0.45;
    ctx.strokeStyle = held ? '#ffd27a' : '#4ef2ff';
    ctx.lineWidth = 2;
    ctx.translate(x, y);
    ctx.rotate(a);
    ctx.beginPath();
    ctx.moveTo(-7, -9); ctx.lineTo(3, 0); ctx.lineTo(-7, 9);
    ctx.moveTo(-14, -9); ctx.lineTo(-4, 0); ctx.lineTo(-14, 9);
    ctx.stroke();
    ctx.restore();
  }

  drawTargetMarker(ctx) {
    const e = this.target;
    if (!e || e.dead || this.manualAimActive() || this.state === 'dying') return;
    const t = performance.now() / 1000;
    const r = e.radius + 8 + Math.sin(t * 8) * 1.5;
    ctx.save();
    ctx.translate(e.x, e.y);
    ctx.rotate(t * 1.5);
    ctx.strokeStyle = 'rgba(78,242,255,0.85)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 4; i++) {
      ctx.rotate(Math.PI / 2);
      ctx.beginPath();
      ctx.moveTo(r, -r * 0.45);
      ctx.lineTo(r, -r);
      ctx.lineTo(r * 0.55, -r);
      ctx.stroke();
    }
    ctx.restore();
  }

  /** Seta na borda da tela apontando para a prisão do aliado quando ela está fora da tela. */
  drawBotArrow(ctx) {
    const b = this.bot, c = this.camera;
    if (!b || b.state !== 'jailed' || this.state !== 'playing') return;
    const { vw, vh } = c;
    const sp = c.worldToScreen(b.x, b.y, 0), sx = sp.x, sy = sp.y;
    if (sp.depth > 0 && sx > 0 && sx < vw && sy > 0 && sy < vh) return;
    const cx = vw / 2, cy = vh / 2, dx = sx - cx, dy = sy - cy;
    const L = 60, R = vw - 60, T = 112, B = vh - 180;
    let t = Infinity;
    if (dx > 0) t = Math.min(t, (R - cx) / dx); else if (dx < 0) t = Math.min(t, (L - cx) / dx);
    if (dy > 0) t = Math.min(t, (B - cy) / dy); else if (dy < 0) t = Math.min(t, (T - cy) / dy);
    let ax = cx + dx * t, ay = cy + dy * t;
    if (ax > vw - 210 && ay > vh - 240) ay = vh - 240; // não cobre o minimapa
    const ang = Math.atan2(dy, dx);
    const dist = Math.hypot(b.x - this.player.x, b.y - this.player.y);
    const pulse = 0.75 + 0.25 * Math.sin(performance.now() / 220);
    ctx.save();
    ctx.translate(ax, ay);
    ctx.globalAlpha = pulse;
    ctx.save();
    ctx.rotate(ang);
    ctx.fillStyle = '#ffb347';
    ctx.strokeStyle = 'rgba(8,6,14,0.85)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(16, 0); ctx.lineTo(-9, -11); ctx.lineTo(-4, 0); ctx.lineTo(-9, 11);
    ctx.closePath();
    ctx.stroke();
    ctx.fill();
    ctx.restore();
    ctx.font = `700 12px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const ty = ay > cy ? -24 : 24, label = `ALIADO · ${Math.round(dist / 20)} m`;
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(8,6,14,0.85)';
    ctx.strokeText(label, 0, ty);
    ctx.fillStyle = '#ffd9a0';
    ctx.fillText(label, 0, ty);
    ctx.restore();
  }
  drawScreenFx(ctx) {
    this.drawBotArrow(ctx);
    const p = this.player, { vw, vh } = this.camera;
    const ratio = p.hp / p.stats.maxHp;
    let red = 0;
    if (ratio < 0.35) red = ((0.35 - ratio) / 0.35) * (0.55 + 0.45 * Math.sin(performance.now() / 160)) * 0.45;
    if (p.hurt > 0) red = Math.max(red, p.hurt * 1.1);
    if (this.state === 'dying') red = Math.max(red, Math.min(0.6, this.deathT * 0.5));
    if (red > 0.01) {
      const g = ctx.createRadialGradient(vw / 2, vh / 2, Math.min(vw, vh) * 0.25, vw / 2, vh / 2, Math.hypot(vw, vh) / 2);
      g.addColorStop(0, 'rgba(255,20,50,0)');
      g.addColorStop(1, `rgba(255,20,50,${clamp(red, 0, 0.7)})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, vw, vh);
    }
    if (settings.aimMode === 'manual' && this.slot === 1 && this.state === 'playing' && this.inputMode === 'kbm') {
      const { x, y } = this.input.mouse;
      ctx.strokeStyle = '#4ef2ff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, 10, 0, TAU);
      ctx.moveTo(x - 18, y); ctx.lineTo(x - 13, y);
      ctx.moveTo(x + 13, y); ctx.lineTo(x + 18, y);
      ctx.moveTo(x, y - 18); ctx.lineTo(x, y - 13);
      ctx.moveTo(x, y + 13); ctx.lineTo(x, y + 18);
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x - 1, y - 1, 2, 2);
    }
    ctx.font = `12px ${FONT}`;
  }
}
