/**
 * Receita visual do fogo (só aparência; nenhuma regra do jogo mora aqui).
 * Todo fogo do jogo (torreta, zumbi queimando, jetpack, granada, explosões) usa a mesma paleta, o mesmo
 * tremor de luz, o mesmo vento e o mesmo recorte em degraus de cor (`FIRE_GLSL`), e só varia o contexto
 * (jato, chama presa ao corpo, rastro, bola).
 *
 * Calor `h` de 0 a 1: 1 = branco-amarelo (núcleo), ~0,6 = laranja, ~0,35 = vermelho, 0 = brasa escura.
 * As partículas 'fire' e 'flame' calculam `h` pela idade (`life / max`, vezes `cool`) e o Fx3D sorteia a cor aqui.
 *
 * Camadas de uma chama (shader, `FIRE_GLSL`): borda vermelha escura, corpo (cor do calor), núcleo quente (quase
 * branco) e fagulhas soltas acima do topo. Cada camada tem borda dura (nada de gradiente liso), o contorno é
 * recortado por ruído que sobe e o topo se divide em "dedos" de alturas diferentes, que mudam em ritmos diferentes.
 */

/** Paleta por calor (do mais quente ao mais frio). O Fx3D transforma em uma tabela de 32 cores. */
export const FIRE_STOPS = [
  [1.0, '#fff6d0'],
  [0.78, '#ffd45a'],
  [0.58, '#ff9a24'],
  [0.38, '#e8501a'],
  [0.2, '#9a2410'],
  [0.0, '#2c0c08'],
];

/** Cores de luz de fogo (luzes de ponto e brilhos): quente, média e rasteira. */
export const FIRE_LIGHT = { hot: '#ffb060', mid: '#ff9a40', low: '#ff6a22', zombie: '#ff8a3a' };

/** Formato de língua (partículas com `tall` > 1): esticamento vertical e balanço lateral do topo, em fração do tamanho. */
export const FIRE_SHAPE = { tall: 2.3, sway: 0.4 };

/**
 * Ajustes visuais novos (todos só aparência).
 *  - `ground`: altura (y) do brilho achatado no chão, acima do terreno para não brigar com ele na profundidade.
 *  - `leanVel`: quanto a chama se inclina por unidade de velocidade da fonte (unidades da cena por unidade/s).
 *  - `gustLean`: inclinação do topo das chamas altas pela rajada, em fração do tamanho.
 *  - `windPush`: empurrão do vento (unidades/s) nas partículas de fogo na altura `windRef`.
 */
export const FIRE_TUNE = { ground: 1.6, leanVel: 0.06, gustLean: 0.4, windPush: 26, windRef: 45 };

/**
 * Tremor da chama: 0,68 a 1,0, com duas frequências (lento + rápido) para parecer fogo e não uma onda.
 * `t` em segundos (ou a vida restante de um clarão), `ph` separa uma chama da outra.
 */
export function flicker(t, ph = 0) {
  return 0.84 + 0.1 * Math.sin(t * 47 + ph) + 0.06 * Math.sin(t * 113 + ph * 1.7);
}

/** O mesmo tremor normalizado de 0 a 1 (para misturar cor e intensidade). */
export function flicker01(t, ph = 0) {
  return (flicker(t, ph) - 0.68) / 0.32;
}

/**
 * Rajada de vento: 0 (calmaria) a 1 (rajada forte), irregular (três senos de períodos sem relação).
 * Vale para todo o fogo ao mesmo tempo: as chamas altas se inclinam juntas e as partículas são empurradas.
 */
export function gust01(t) {
  const g = 0.5 * Math.sin(t * 0.8) + 0.3 * Math.sin(t * 2.1 + 1.3) + 0.2 * Math.sin(t * 5.3 + 0.4);
  return Math.max(0, Math.min(1, g * 1.4 + 0.15));
}

/**
 * Código GLSL do fogo (só ASCII, sem acento), incluído no fragment shader dos quadrados do Fx3D.
 * Usa `fHash`/`fNoise` (ruído de valor sem seno, estável em tempos longos) e devolve níveis de cor:
 * -1 = fora, 0 = borda (vermelho escuro), 1 = corpo, 2 = núcleo quente, 3 = fagulha solta.
 *  - `flameLevel(uv, ph, t)`: língua recortada (uv de -0,5 a 0,5, `ph` fase da chama, `t` tempo).
 *  - `ballLevel(uv, ph, t)`: bola de fogo com contorno irregular e 3 camadas.
 *  - `groundGlow(uv, ph, t)`: poça de luz no chão, 0..1, com borda que treme.
 *  - `fireColor(level, rgb, ty)`: cor de cada camada a partir da cor de calor `rgb`.
 */
export const FIRE_GLSL = `
float fHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float fNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = fHash(i);
  float b = fHash(i + vec2(1.0, 0.0));
  float c = fHash(i + vec2(0.0, 1.0));
  float d = fHash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float flameLevel(vec2 uv, float ph, float t) {
  float ty = uv.y + 0.5;
  float u = uv.x * 2.0;
  float au = abs(u);
  float col = floor(u * 2.5 + 0.5);
  float cap = (0.55 + 0.43 * fNoise(vec2(col * 1.37 + ph * 1.3, t * 2.1 + ph))) * (1.0 - 0.13 * abs(col));
  float n = fNoise(vec2(u * 1.7 + ph, ty * 3.0 - t * 3.6 + ph * 0.37));
  float w = ty < 0.28 ? sqrt(max(0.0, 1.0 - pow(max(0.0, 0.28 - ty) / 0.28, 2.0)))
                      : pow(max(0.0, 1.0 - (ty - 0.28) / 0.72), 0.7);
  float tp = clamp(ty / cap, 0.0, 1.0);
  w *= (0.6 + 0.6 * n) * (1.0 - 0.7 * tp * tp);
  if (au < w && ty < cap) {
    float d = 1.0 - au / max(w, 0.001);
    float m = d * (1.15 - ty * 0.7);
    return m < 0.26 ? 0.0 : (m < 0.66 ? 1.0 : 2.0);
  }
  if (ty >= cap && ty < 0.97 && au < 0.75) {
    vec2 g = vec2(floor(u * 4.0), floor(ty * 7.0 - t * 2.2));
    if (fHash(g + vec2(ph, ph * 0.5)) > 0.945) return 3.0;
  }
  return -1.0;
}
float ballLevel(vec2 uv, float ph, float t) {
  float d = length(uv) * 2.0;
  float n = fNoise(uv * 5.0 + vec2(ph, ph * 0.6 - t * 2.4));
  float r = d + (n - 0.5) * 0.6;
  if (r > 0.98) return -1.0;
  return r < 0.34 ? 2.0 : (r < 0.68 ? 1.0 : 0.0);
}
float groundGlow(vec2 uv, float ph, float t) {
  float d = length(uv) * 2.0 + (fNoise(uv * 4.0 + vec2(ph, t * 1.6)) - 0.5) * 0.4;
  return clamp(1.0 - d, 0.0, 1.0);
}
vec3 fireColor(float lv, vec3 rgb, float ty) {
  if (lv < 0.5) return rgb * vec3(1.0, 0.45, 0.25);
  if (lv < 1.5) return rgb * mix(vec3(1.0), vec3(1.0, 0.62, 0.4), smoothstep(0.55, 1.0, ty));
  if (lv < 2.5) return mix(rgb, vec3(1.0, 0.95, 0.72), 0.7 * clamp((rgb.g - 0.25) * 2.0, 0.0, 1.0));
  return mix(rgb, vec3(1.0, 0.6, 0.2), 0.5);
}
`;
