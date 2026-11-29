import { TAU } from '../utils.js';
import { settings } from '../settings.js';

export class Minimap {
  constructor(canvas, map) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.map = map;
    this.big = false;
    this.resize();
  }

  toggleBig() {
    this.big = !this.big;
    this.canvas.classList.toggle('big', this.big);
    this.resize();
  }

  resize() {
    const css = this.big ? Math.min(520, innerHeight - 140, innerWidth - 40) : 170;
    const dpr = Math.min(2, devicePixelRatio || 1);
    this.size = css;
    this.canvas.style.width = this.canvas.style.height = `${css}px`;
    this.canvas.width = this.canvas.height = Math.round(css * dpr);
    this.dpr = dpr;
  }

  draw(game) {
    const show = settings.minimap && (game.state === 'playing' || game.state === 'paused' || game.state === 'levelup');
    this.canvas.classList.toggle('show', show);
    if (!show) return;
    const { ctx, map, size } = this;
    const p = game.player;
    const R = this.big ? map.W / 2 : 1100;
    const cx = this.big ? map.W / 2 : p.x, cy = this.big ? map.H / 2 : p.y;
    const k = size / (R * 2);
    const P = map.PIX;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size / 2 - 1, 0, TAU);
    ctx.clip();
    ctx.fillStyle = '#05070d';
    ctx.fillRect(0, 0, size, size);
    ctx.imageSmoothingEnabled = false;
    const sx = (cx - R) / P, sy = (cy - R) / P;
    ctx.drawImage(map.canvas, sx, sy, (R * 2) / P, (R * 2) / P, 0, 0, size, size);
    ctx.fillStyle = 'rgba(8,14,30,0.35)';
    ctx.fillRect(0, 0, size, size);

    const toX = (x) => (x - cx) * k + size / 2, toY = (y) => (y - cy) * k + size / 2;
    // spotlight circle like the reference map
    ctx.fillStyle = 'rgba(70,150,230,0.14)';
    ctx.beginPath();
    ctx.arc(toX(p.x), toY(p.y), Math.max(8, 700 * k), 0, TAU);
    ctx.fill();
    ctx.strokeStyle = 'rgba(110,190,255,0.8)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const dot = this.big ? 3 : 2.4;
    for (const e of game.enemies) {
      const x = toX(e.x), y = toY(e.y);
      if (x < -4 || y < -4 || x > size + 4 || y > size + 4) continue;
      ctx.fillStyle = e.type === 'tank' ? '#c34bff' : e.type === 'rhino' ? '#ff7a1a' : e.type === 'runner' ? '#ffb020' : '#ff5a4a';
      ctx.fillRect(x - dot / 2, y - dot / 2, dot, dot);
    }

    if (this.big) {
      ctx.font = '600 10px "PixelFont", monospace';
      ctx.textAlign = 'center';
      for (const z of map.zones) {
        ctx.fillStyle = 'rgba(10,10,24,0.8)';
        const w = ctx.measureText(z.name).width + 10;
        ctx.fillRect(toX(z.x) - w / 2, toY(z.ly) - 8, w, 15);
        ctx.fillStyle = '#ecebff';
        ctx.fillText(z.name, toX(z.x), toY(z.ly) + 3);
      }
    }

    // aliado: prisão (âmbar, pulsando, presa à borda quando está fora), vivo (verde) ou caído (cinza)
    const bot = game.bot;
    if (bot) {
      let bx = toX(bot.x), by = toY(bot.y);
      const half = size / 2, off = Math.hypot(bx - half, by - half), lim = half - 7;
      if (off > lim) { bx = half + ((bx - half) / off) * lim; by = half + ((by - half) / off) * lim; }
      if (bot.state === 'jailed') {
        const ph = (performance.now() / 700) % 1;
        ctx.strokeStyle = `rgba(255,179,71,${1 - ph})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(bx, by, 3 + ph * 8, 0, TAU); ctx.stroke();
        ctx.fillStyle = '#ffb347';
        ctx.beginPath(); ctx.arc(bx, by, 3.6, 0, TAU); ctx.fill();
      } else {
        ctx.fillStyle = bot.state === 'down' ? '#8a8f99' : '#6dff8f';
        ctx.beginPath(); ctx.arc(bx, by, this.big ? 4 : 3.4, 0, TAU); ctx.fill();
        ctx.strokeStyle = 'rgba(5,7,13,0.9)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }
    // player arrow
    ctx.save();
    ctx.translate(toX(p.x), toY(p.y));
    ctx.rotate(p.aim);
    ctx.fillStyle = '#4ef2ff';
    ctx.beginPath();
    ctx.moveTo(7, 0); ctx.lineTo(-5, -4.5); ctx.lineTo(-2.5, 0); ctx.lineTo(-5, 4.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    ctx.restore();
  }
}
