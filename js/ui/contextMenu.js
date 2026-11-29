import { sfx } from '../audio.js';

/**
 * Cascading pixel-style menu that opens at an arbitrary screen position.
 *
 * Item shape:
 *  { label, action?, submenu?: items | () => items, checked?: () => bool,
 *    value?: () => string, hint?: string, disabled?: bool, keepOpen?: bool }
 *  { type: 'sep' }
 */
export class ContextMenu {
  constructor(layer) {
    this.layer = layer;
    this.panels = [];
    this.focus = 0;
    this.isOpen = false;
    this.persistent = false;
    this.onClose = null;

    document.addEventListener('pointerdown', (e) => {
      if (!this.isOpen || e.button === 2) return;
      if (e.target.closest && e.target.closest('.cm-panel')) return;
      if (this.persistent) this.closeFrom(1);
      else this.close();
    }, true);
  }

  open(x, y, items, { persistent = false, onClose = null, activeFirst = false } = {}) {
    this.closeFrom(0);
    this.isOpen = true;
    this.persistent = persistent;
    this.onClose = onClose;
    this.focus = 0;
    this.openPanel(0, items, x, y, null);
    if (activeFirst) this.setActive(0, this.firstEnabled(0, 0, 1), false);
  }

  close() {
    if (!this.isOpen) return;
    this.closeFrom(0);
    this.isOpen = false;
    const cb = this.onClose;
    this.onClose = null;
    if (cb) cb();
  }

  closeFrom(level) {
    while (this.panels.length > level) {
      const p = this.panels.pop();
      p.el.remove();
    }
    if (this.focus >= this.panels.length) this.focus = Math.max(0, this.panels.length - 1);
  }

  openPanel(level, items, x, y, parentRect) {
    this.closeFrom(level);
    const el = document.createElement('div');
    el.className = 'cm-panel';
    const rows = [];
    items.forEach((it, i) => {
      if (it.type === 'sep') {
        const s = document.createElement('div');
        s.className = 'cm-sep';
        el.appendChild(s);
        rows.push(null);
        return;
      }
      const row = document.createElement('div');
      row.className = 'cm-item' + (it.disabled ? ' disabled' : '') + (it.info ? ' info' : '') + (it.submenu ? ' has-sub' : '');
      row.innerHTML = `<span class="cm-mark"></span><span class="cm-label"></span><span class="cm-value"></span><span class="cm-arrow">${it.submenu ? '▶' : ''}</span>`;
      row.querySelector('.cm-label').textContent = it.label;
      row.addEventListener('pointerenter', () => {
        this.focus = level;
        this.setActive(level, i, true);
      });
      row.addEventListener('click', (e) => {
        e.stopPropagation();
        this.activate(level, i);
      });
      el.appendChild(row);
      rows.push(row);
    });
    el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    this.layer.appendChild(el);
    const panel = { el, items, rows, active: -1 };
    this.panels[level] = panel;
    this.refreshPanel(panel);

    const w = el.offsetWidth, h = el.offsetHeight, m = 8;
    if (x + w > innerWidth - m) x = parentRect ? parentRect.left - w + 2 : innerWidth - w - m;
    if (y + h > innerHeight - m) y = innerHeight - h - m;
    el.style.left = `${Math.max(m, x)}px`;
    el.style.top = `${Math.max(m, y)}px`;
    return panel;
  }

  refreshPanel(p) {
    p.items.forEach((it, i) => {
      const row = p.rows[i];
      if (!row) return;
      const checked = it.checked ? it.checked() : false;
      row.classList.toggle('checked', checked);
      row.querySelector('.cm-mark').textContent = it.checked ? (checked ? '■' : '□') : '';
      const v = it.value ? it.value() : it.hint || '';
      row.querySelector('.cm-value').textContent = v;
    });
  }

  refreshAll() {
    for (const p of this.panels) this.refreshPanel(p);
  }

  firstEnabled(level, from, dir) {
    const p = this.panels[level];
    const n = p.items.length;
    for (let k = 0; k < n; k++) {
      const i = (((from + k * dir) % n) + n) % n;
      const it = p.items[i];
      if (it.type !== 'sep' && !it.disabled) return i;
    }
    return -1;
  }

  setActive(level, i, fromMouse) {
    const p = this.panels[level];
    if (!p || i < 0) return;
    if (p.active === i) {
      if (fromMouse) this.closeFrom(level + 1 + (p.items[i].submenu ? 1 : 0));
      return;
    }
    if (p.active >= 0 && p.rows[p.active]) p.rows[p.active].classList.remove('active');
    p.active = i;
    const it = p.items[i];
    const row = p.rows[i];
    if (it.disabled) {
      this.closeFrom(level + 1);
      return;
    }
    row.classList.add('active');
    sfx.uiHover();
    this.closeFrom(level + 1);
    if (it.submenu) this.openSub(level, i);
  }

  openSub(level, i) {
    const p = this.panels[level];
    const it = p.items[i];
    const rr = p.rows[i].getBoundingClientRect();
    const pr = p.el.getBoundingClientRect();
    const items = typeof it.submenu === 'function' ? it.submenu() : it.submenu;
    this.openPanel(level + 1, items, pr.right - 2, rr.top - 6, pr);
  }

  activate(level, i) {
    const p = this.panels[level];
    const it = p && p.items[i];
    if (!it || it.disabled || it.type === 'sep') return;
    if (it.submenu) {
      if (!this.panels[level + 1]) this.openSub(level, i);
      this.focus = level + 1;
      this.setActive(level + 1, this.firstEnabled(level + 1, 0, 1), false);
      return;
    }
    sfx.uiClick();
    if (it.keepOpen) {
      if (it.action) it.action();
      this.refreshAll();
      return;
    }
    this.close();
    if (it.action) it.action();
  }

  /** Keyboard navigation. Returns true when the event was consumed. */
  handleKey(e) {
    if (!this.isOpen) return false;
    const level = Math.min(this.focus, this.panels.length - 1);
    const p = this.panels[level];
    switch (e.code) {
      case 'ArrowDown':
      case 'KeyS':
        this.setActive(level, this.firstEnabled(level, p.active + 1, 1), false);
        return true;
      case 'ArrowUp':
      case 'KeyW':
        this.setActive(level, this.firstEnabled(level, p.active < 0 ? p.items.length - 1 : p.active - 1, -1), false);
        return true;
      case 'ArrowRight':
      case 'KeyD':
        if (p.active >= 0 && p.items[p.active].submenu) this.activate(level, p.active);
        return true;
      case 'ArrowLeft':
      case 'KeyA':
        if (level > 0) {
          this.closeFrom(level);
          this.focus = level - 1;
        }
        return true;
      case 'Enter':
      case 'Space':
        if (p.active >= 0) this.activate(level, p.active);
        return true;
      case 'Escape':
        if (level > 0) {
          this.closeFrom(level);
          this.focus = level - 1;
        } else if (!this.persistent) this.close();
        return true;
      default:
        return false;
    }
  }
}
