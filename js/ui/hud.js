import { formatTime, damp } from '../utils.js';
import { GRENADE, TURRET, BARRICADE, DRONE, JETPACK, UPG } from '../config.js';
import { settings } from '../settings.js';
import { hintHTML } from '../hints.js';

export class HUD {
  constructor() {
    const $ = (id) => document.getElementById(id);
    this.root = $('hud');
    this.hpFill = $('hp-fill');
    this.hpGhost = $('hp-ghost');
    this.hpText = $('hp-text');
    this.xpFill = $('xp-fill');
    this.level = $('hud-level');
    this.time = $('hud-time');
    this.kills = $('hud-kills');
    this.threat = $('hud-threat');
    this.aim = $('aim-chip');
    this.fps = $('fps');
    this.slot1 = $('slot-1');
    this.slot2 = $('slot-2');
    this.cdBar = $('slot-2-cd');
    this.cdText = $('slot-2-time');
    this.pipsBox = $('slot-2-pips');
    this.pips = [...this.pipsBox.children];
    this.pips3Box = $('slot-3-pips'); // cargas da torreta (só aparecem com a carta Torreta Gêmea)
    this.pips3 = [...this.pips3Box.children];
    this.slot3 = $('slot-3');
    this.cd3Bar = $('slot-3-cd');
    this.cd3Text = $('slot-3-time');
    this.slotQ = $('slot-q');
    this.qPips = [...$('slot-q-pips').children];
    this.cdQBar = $('slot-q-cd');
    this.cdQText = $('slot-q-time');
    this.slotE = $('slot-e');
    this.cdEBar = $('slot-e-cd');
    this.cdEText = $('slot-e-time');
    this.slotJ = $('slot-j');
    this.cdJBar = $('slot-j-cd');
    this.cdJText = $('slot-j-time');
    // indicador da carta Frenesi: uma barrinha por pilha possível e a barra do tempo até as pilhas expirarem
    this.fz = $('frenzy');
    this.fzN = $('fz-n');
    this.fzFill = $('fz-fill');
    this.fzPips = $('fz-pips');
    this.fzPips.innerHTML = '<i></i>'.repeat(UPG.frenzy.maxStacks);
    this.fzPipEls = [...this.fzPips.children];
    this.ghost = 1;
    this.cache = {};
  }

  show(v) {
    this.root.classList.toggle('show', v);
  }

  set(key, el, val, prop = 'textContent') {
    if (this.cache[key] === val) return;
    this.cache[key] = val;
    if (prop === 'width') el.style.width = val;
    else if (prop === 'height') el.style.height = val;
    else el[prop] = val;
  }

  update(game, dt) {
    const p = game.player;
    const hp = Math.max(0, p.hp / p.stats.maxHp);
    this.ghost = this.ghost < hp ? hp : damp(this.ghost, hp, 3, dt);
    this.set('hp', this.hpFill, `${(hp * 100).toFixed(1)}%`, 'width');
    this.set('ghost', this.hpGhost, `${(this.ghost * 100).toFixed(1)}%`, 'width');
    this.set('hpt', this.hpText, `${Math.ceil(p.hp)} / ${Math.round(p.stats.maxHp)}`);
    this.set('xp', this.xpFill, `${Math.min(100, (game.xp / game.xpNext) * 100).toFixed(1)}%`, 'width');
    this.set('lvl', this.level, String(game.level));
    this.set('time', this.time, formatTime(game.time));
    this.set('kills', this.kills, String(game.kills));
    this.set('threat', this.threat, String(game.spawner.tier + 1));
    let chip;
    if (game.slot === 2) chip = `● GRANADA · ${hintHTML('throw')}`;
    else if (game.slot === 3) chip = `▲ TORRETA · ${hintHTML('place')}`;
    else if (game.slot === 4) chip = `▭ BARRICADAS · ${hintHTML('place')} · ${hintHTML('cancelBuild')}`;
    else if (game.inputMode === 'pad') chip = settings.padAim === 'auto' ? `◎ MIRA AUTO · ${hintHTML('toggleAim')}` : `✛ MIRA ANALÓGICA · ${hintHTML('toggleAim')}`;
    else chip = settings.aimMode === 'auto' ? `◎ MIRA AUTO · ${hintHTML('toggleAim')}` : `✛ MIRA MANUAL · ${hintHTML('toggleAim')}`;
    this.set('aim', this.aim, chip, 'innerHTML');
    this.root.classList.toggle('low-hp', hp < 0.3);
    this.updateItems(game);
  }

  updateItems(game) {
    const g = game.grenade;
    const cooling = g.charges <= 0 && g.cd > 0;
    if (g.max && this.pips.length !== g.max) { // carta Munição de Granada: um indicador por carga máxima
      this.pipsBox.innerHTML = '<i></i>'.repeat(g.max);
      this.pipsBox.dataset.n = String(g.max); // o CSS ajusta o tamanho e a grade (2×2 com 4 cargas)
      this.pips = [...this.pipsBox.children];
    }
    const pips = this.pips;
    for (let i = 0; i < pips.length; i++) pips[i].classList.toggle('on', i < g.charges);
    const pct = cooling ? (g.cd / GRENADE.cooldown) * 100 : 0;
    this.slot1.classList.toggle('active', game.slot === 1);
    this.slot2.classList.toggle('active', game.slot === 2);
    this.slot2.classList.toggle('cooling', cooling);
    this.slot2.classList.toggle('pop', g.pop > 0);
    this.slot2.classList.toggle('deny', g.deny > 0);
    this.set('cdh', this.cdBar, `${pct.toFixed(1)}%`, 'height');
    this.set('cdt', this.cdText, cooling ? g.cd.toFixed(1) : '');

    const t = game.turretItem;
    const tCool = t.cd > 0;
    const twin = t.max > 1;
    if (this._twin !== twin) {
      this._twin = twin;
      this.pips3Box.style.display = twin ? 'flex' : 'none';
    }
    for (let i = 0; i < this.pips3.length; i++) this.pips3[i].classList.toggle('on', i < t.charges);
    this.slot3.classList.toggle('active', game.slot === 3);
    this.slot3.classList.toggle('cooling', tCool);
    this.slot3.classList.toggle('pop', t.pop > 0);
    this.slot3.classList.toggle('deny', t.deny > 0);
    this.set('tcdh', this.cd3Bar, `${(tCool ? (t.cd / TURRET.cooldown) * 100 : 0).toFixed(1)}%`, 'height');
    this.set('tcdt', this.cd3Text, tCool ? Math.ceil(t.cd).toString() : '');

    const b = game.barricadeItem;
    const bCool = b.charges <= 0 && b.cd > 0;
    for (let i = 0; i < this.qPips.length; i++) this.qPips[i].classList.toggle('on', i < b.charges);
    this.slotQ.classList.toggle('active', game.slot === 4);
    this.slotQ.classList.toggle('cooling', bCool);
    this.slotQ.classList.toggle('pop', b.pop > 0);
    this.slotQ.classList.toggle('deny', b.deny > 0);
    this.set('qcdh', this.cdQBar, `${(bCool ? (b.cd / BARRICADE.cooldown) * 100 : 0).toFixed(1)}%`, 'height');
    this.set('qcdt', this.cdQText, bCool ? Math.ceil(b.cd).toString() : '');

    const dr = game.droneItem;
    const air = !!game.drone && !game.drone.leaving;
    const dCool = !game.drone && dr.cd > 0;
    this.slotE.classList.toggle('air', air);
    this.slotE.classList.toggle('cooling', dCool);
    this.slotE.classList.toggle('pop', dr.pop > 0);
    this.slotE.classList.toggle('deny', dr.deny > 0);
    const dPct = air ? (dr.time / DRONE.duration) * 100 : dCool ? (dr.cd / DRONE.cooldown) * 100 : 0;
    this.set('edh', this.cdEBar, `${dPct.toFixed(1)}%`, 'height');
    this.set('edt', this.cdEText, air ? Math.ceil(dr.time).toString() : dCool ? Math.ceil(dr.cd).toString() : '');

    const j = game.jetItem;
    const jCool = j.cd > 0;
    this.slotJ.classList.toggle('dash', !!game.player.dash);
    this.slotJ.classList.toggle('cooling', jCool);
    this.slotJ.classList.toggle('pop', j.pop > 0);
    this.slotJ.classList.toggle('deny', j.deny > 0);
    this.set('jdh', this.cdJBar, `${(jCool ? (j.cd / JETPACK.cooldown) * 100 : 0).toFixed(1)}%`, 'height');
    this.set('jdt', this.cdJText, jCool ? Math.ceil(j.cd).toString() : '');

    // Frenesi: só aparece com a carta e pilhas > 0 (contador, barrinhas por pilha e tempo restante)
    const fz = game.frenzy, stacks = game.player.levels.frenzy && fz ? fz.stacks : 0;
    if (this.fzOn !== stacks > 0) {
      this.fzOn = stacks > 0;
      this.fz.classList.toggle('show', this.fzOn);
    }
    if (stacks > 0) {
      const max = UPG.frenzy.maxStacks;
      this.set('fzn', this.fzN, `x${stacks}`);
      if (this.fzStacks !== stacks) {
        this.fzStacks = stacks;
        for (let i = 0; i < this.fzPipEls.length; i++) this.fzPipEls[i].classList.toggle('on', i < stacks);
        this.fz.classList.toggle('max', stacks >= max);
      }
      const left = Math.max(0, Math.min(1, fz.t / UPG.frenzy.duration));
      this.set('fzf', this.fzFill, `${(left * 100).toFixed(0)}%`, 'width');
      this.fz.classList.toggle('warn', fz.t < 1);
    }
  }

  updateFps(fps) {
    this.fps.classList.toggle('show', settings.showFps);
    if (settings.showFps) this.set('fps', this.fps, `${fps | 0} FPS`);
  }
}
