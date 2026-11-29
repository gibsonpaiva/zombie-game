import { CATS } from '../upgrades.js';
import { sfx } from '../audio.js';

export class LevelUpUI {
  constructor(root) {
    this.root = root;
    this.cards = root.querySelector('.cards');
    this.title = root.querySelector('.lu-level');
    this.options = [];
    this.onPick = null;
    this.locked = true;
    this.focus = 0;
  }

  get visible() {
    return this.root.classList.contains('show');
  }

  show(options, level, levels, onPick) {
    this.options = options;
    this.onPick = onPick;
    this.title.textContent = `NÍVEL ${level}`;
    this.cards.innerHTML = '';
    options.forEach((u, i) => {
      const cat = CATS[u.cat];
      const lvl = levels[u.id] || 0;
      const pips = Number.isFinite(u.max)
        ? Array.from({ length: u.max }, (_, k) => `<span class="pip${k < lvl ? ' on' : k === lvl ? ' next' : ''}"></span>`).join('')
        : '';
      const card = document.createElement('button');
      card.className = 'card';
      card.style.setProperty('--c', cat.color);
      card.style.setProperty('--d', `${i * 70}ms`);
      card.innerHTML = `
        <div class="card-key">${i + 1}</div>
        <div class="card-icon">${u.icon}</div>
        <div class="card-tag">${cat.label}</div>
        <div class="card-name">${u.name}</div>
        <div class="card-pips">${pips}</div>
        <div class="card-desc">${u.desc(lvl)}</div>
        <div class="card-lvl">${Number.isFinite(u.max) ? (lvl === 0 ? 'NOVO' : `NV ${lvl} → ${lvl + 1}`) : 'CONSUMÍVEL'}</div>`;
      card.addEventListener('pointerenter', () => { this.setFocus(i, false); sfx.uiHover(); });
      card.addEventListener('click', () => this.pick(i));
      this.cards.appendChild(card);
    });
    this.root.classList.add('show');
    this.setFocus(0, false);
    this.locked = true;
    setTimeout(() => { this.locked = false; }, 380);
  }

  /** Carta em foco (controle): ← → mudam, ✕ escolhe. */
  setFocus(i, sound = true) {
    const cards = [...this.cards.children];
    if (!cards.length) return;
    const n = Math.max(0, Math.min(cards.length - 1, i));
    if (sound && n !== this.focus) sfx.uiHover();
    this.focus = n;
    cards.forEach((c, k) => c.classList.toggle('focus', k === n));
  }

  moveFocus(d) {
    const n = this.cards.children.length;
    if (!n) return;
    this.setFocus((this.focus + d + n) % n);
  }

  confirm() {
    this.pick(this.focus);
  }

  hide() {
    this.root.classList.remove('show');
  }

  pick(i) {
    if (this.locked || !this.options[i]) return;
    this.locked = true;
    sfx.uiClick();
    const cb = this.onPick;
    this.onPick = null;
    if (cb) cb(this.options[i]);
  }

  handleKey(e) {
    const m = /^(?:Digit|Numpad)([1-3])$/.exec(e.code);
    if (m) this.pick(Number(m[1]) - 1);
  }
}
