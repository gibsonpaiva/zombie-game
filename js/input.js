const BLOCK_DEFAULT = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

export class Input {
  constructor() {
    this.keys = new Set();
    this.mouse = { x: innerWidth / 2, y: innerHeight / 2 };
    this.handlers = {};
    this.pad = null; // definido pelo jogo: o analógico esquerdo soma ao movimento
    this._mv = { x: 0, y: 0 };

    window.addEventListener('keydown', (e) => {
      if (BLOCK_DEFAULT.has(e.code)) e.preventDefault();
      this.keys.add(e.code);
      if (!e.repeat) this.emit('keydown', e);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.emit('blur');
    });
    window.addEventListener('mousemove', (e) => {
      // movimento de verdade (não tremor): avisa o jogo, que troca para teclado e mouse
      if (Math.abs(e.clientX - this.mouse.x) + Math.abs(e.clientY - this.mouse.y) >= 3) this.emit('mousemove', e);
      this.mouse.x = e.clientX;
      this.mouse.y = e.clientY;
    });
    window.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      this.mouse.x = e.clientX;
      this.mouse.y = e.clientY;
      this.emit('contextmenu', e);
    });
    window.addEventListener('pointerdown', (e) => this.emit('pointerdown', e));
  }

  on(evt, fn) {
    (this.handlers[evt] ||= []).push(fn);
  }

  emit(evt, e) {
    for (const fn of this.handlers[evt] || []) fn(e);
  }

  moveVector() {
    const k = this.keys;
    let x = 0, y = 0;
    if (k.has('KeyW') || k.has('ArrowUp')) y -= 1;
    if (k.has('KeyS') || k.has('ArrowDown')) y += 1;
    if (k.has('KeyA') || k.has('ArrowLeft')) x -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) x += 1;
    const l = Math.hypot(x, y);
    x = l ? x / l : 0;
    y = l ? y / l : 0;
    // analógico esquerdo: mantém a intensidade (inclinar pouco anda devagar) e soma ao teclado
    const pad = this.pad;
    if (pad && pad.connected && pad.ls.mag > 0) {
      x += pad.ls.x;
      y += pad.ls.y;
      const m = Math.hypot(x, y);
      if (m > 1) { x /= m; y /= m; }
    }
    this._mv.x = x;
    this._mv.y = y;
    return this._mv;
  }
}
