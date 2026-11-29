import { clamp } from '../utils.js';

const ARM = 19;     // distância do centro ao centro de cada rotor
const BASE_H = 46;  // altura do corpo acima do chão (a sombra fica no chão)

/**
 * Drone preto visto de cima. A posição (x, y) é a do chão: o corpo é desenhado `h` acima dela
 * e a sombra cai deslocada no chão, para dar a impressão de que ele sobrevoa a cena.
 *
 * Braços em cruz (+), como na referência. Eixo local: +x é a frente (onde fica o cano da metralhadora).
 */
export class Drone {
  constructor(x, y) {
    this.x = x;
    this.y = y;
    this.vx = 0;          // velocidade, só para inclinar o desenho
    this.vy = 0;
    this.angle = -Math.PI / 2;
    this.t = Math.random() * 10;
    this.rot = 0;         // giro das hélices
    this.flash = 0;       // clarão do cano (0..1)
    this.tracer = null;   // { x, y } ponto atingido, para desenhar o traçante
    this.fade = 0;        // 0..1: entra subindo do alto (0 -> 1) e sai (1 -> 0)
    this.leaving = false;
    this.fireCd = 0;
  }

  update(dt) {
    this.t += dt;
    this.rot += dt * 52;
    if (this.flash > 0) this.flash = Math.max(0, this.flash - dt * 9);
    this.fade = this.leaving ? Math.max(0, this.fade - dt / 0.8) : Math.min(1, this.fade + dt / 0.7);
  }

  /** Altura atual (balanço suave no ar). */
  get h() {
    return BASE_H + Math.sin(this.t * 2.1) * 3 + Math.sin(this.t * 1.3 + 1) * 1.5 + (1 - this.fade) * 40;
  }

  /** Quanto o corpo aparece acima do ponto do chão, na tela (menor que a altura real: visto de cima). */
  get lift() {
    return this.h * 0.38;
  }

  /** Posição dos 4 rotores no eixo local. */
  rotors() {
    return [[ARM, 0], [0, ARM], [-ARM, 0], [0, -ARM]];
  }

  /** Inclinação visual (de -1 a 1 em cada eixo local) conforme a velocidade. */
  tilt() {
    const c = Math.cos(this.angle), s = Math.sin(this.angle);
    // velocidade no eixo local
    const lx = this.vx * c + this.vy * s, ly = -this.vx * s + this.vy * c;
    return [clamp(lx / 220, -1, 1), clamp(ly / 220, -1, 1)];
  }

}
