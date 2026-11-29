import { TOWN } from './config.js';
import { mulberry32, clamp } from './utils.js';

const TEX = 256;          // textura de ruído que repete sem emenda
const DENS = 128;         // mapa de densidade do mundo (128 × 128 → 32 unidades por pixel)
const COLOR = [168, 186, 214];

/** Ruído de valor periódico (fBm) num canvas TEX × TEX: alfa = densidade local da névoa. */
function makeNoiseTexture(seed) {
  const rng = mulberry32(seed);
  const octaves = [[4, 0.5], [8, 0.27], [16, 0.15], [32, 0.08]];
  const grids = octaves.map(([n]) => Float32Array.from({ length: n * n }, () => rng()));
  const c = document.createElement('canvas');
  c.width = c.height = TEX;
  const g = c.getContext('2d');
  const img = g.createImageData(TEX, TEX);
  const d = img.data;
  const smooth = (t) => t * t * (3 - 2 * t);
  for (let y = 0; y < TEX; y++) {
    for (let x = 0; x < TEX; x++) {
      let v = 0;
      octaves.forEach(([n, amp], k) => {
        const fx = (x / TEX) * n, fy = (y / TEX) * n;
        const ix = Math.floor(fx), iy = Math.floor(fy);
        const u = smooth(fx - ix), w = smooth(fy - iy);
        const G = grids[k];
        const at = (a, b) => G[((b % n) + n) % n * n + (((a % n) + n) % n)];
        const top = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * u;
        const bot = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * u;
        v += amp * (top + (bot - top) * w);
      });
      // contraste: fiapos com buracos entre eles
      const a = clamp((v - 0.3) / 0.5, 0, 1);
      const i = (y * TEX + x) * 4;
      d[i] = COLOR[0]; d[i + 1] = COLOR[1]; d[i + 2] = COLOR[2];
      d[i + 3] = Math.round(a * a * 255);
    }
  }
  g.putImageData(img, 0, 0);
  return c;
}

/** Densidade por região: forte na floresta e perto do rio, fraca na cidade. Alfa = densidade. */
function makeDensityMap(map) {
  const raw = document.createElement('canvas');
  raw.width = raw.height = DENS;
  const g = raw.getContext('2d');
  const img = g.createImageData(DENS, DENS);
  const d = img.data;
  const cs = map.W / DENS;
  for (let y = 0; y < DENS; y++) {
    for (let x = 0; x < DENS; x++) {
      const wx = (x + 0.5) * cs, wy = (y + 0.5) * cs;
      let dens = 0.3;
      if (map.forestAt(wx, wy)) dens = 1;
      const dy = Math.abs(wy - map.riverY(wx));
      dens = Math.max(dens, 0.95 * clamp(1 - (dy - map.riverHalf) / 280, 0, 1));
      const town = Math.hypot(wx - TOWN.x, wy - TOWN.y);
      if (town < 700) dens *= 0.35 + 0.65 * clamp((town - 260) / 440, 0, 1);
      const i = (y * DENS + x) * 4;
      d[i] = d[i + 1] = d[i + 2] = 255;
      d[i + 3] = Math.round(dens * 255);
    }
  }
  g.putImageData(img, 0, 0);
  // suaviza as bordas entre regiões
  const out = document.createElement('canvas');
  out.width = out.height = DENS;
  const o = out.getContext('2d');
  o.filter = 'blur(3px)';
  o.drawImage(raw, 0, 0);
  o.filter = 'none';
  return { canvas: out, raw };
}

/**
 * Neblina baixa que se move. Desenhada em ¼ da resolução:
 *  - duas camadas da textura de ruído andando em direções diferentes;
 *  - multiplicadas pelo mapa de densidade (floresta e rio);
 *  - uma parte escura/azulada por cima da cena e uma parte quente somada onde a máscara de
 *    luz está acesa (lanterna, tiros, explosões, fogo), que dá o efeito de feixe na névoa.
 */
export class Fog {
  constructor(map) {
    this.map = map;
    this.noise = makeNoiseTexture(4242);
    const dm = makeDensityMap(map);
    this.density = dm.canvas;
    this.densityRaw = dm.raw;
    this.t = 0;
  }

  update(dt) {
    this.t += dt;
  }

  /** Densidade (0..1) num ponto do mundo, lida do mapa pré-calculado (para testes e ajustes). */
  densityAt(wx, wy) {
    const g = this.densityRaw.getContext('2d');
    const x = clamp(Math.floor((wx / this.map.W) * DENS), 0, DENS - 1);
    const y = clamp(Math.floor((wy / this.map.H) * DENS), 0, DENS - 1);
    return g.getImageData(x, y, 1, 1).data[3] / 255;
  }

}
