/**
 * Dicas de comandos na tela: teclado/mouse x DualSense.
 * Cada dica tem o texto do teclado e o do controle. Nos textos do controle, {X} {O} {SQ} {TR}
 * viram os botões coloridos do PlayStation e {L1} {R1} {R2} {L3} {OPT} {PAD} {LEFT} {UP} {RIGHT}
 * viram "pílulas". O modo atual (kbm|pad) fica neste módulo; o jogo muda com `setHintMode`.
 */

let mode = 'kbm';

const FACE = {
  X: ['✕', 'x'],
  O: ['○', 'o'],
  SQ: ['□', 'sq'],
  TR: ['△', 'tr'],
};
const PILL = {
  L1: 'L1', R1: 'R1', R2: 'R2', L3: 'L3', OPT: 'OPTIONS', PAD: 'PAD',
  LEFT: '←', UP: '↑', RIGHT: '→',
};

/** id -> [teclado, controle] */
export const HINTS = {
  slot1: ['1', '{LEFT}'],
  slot2: ['2', '{UP}'],
  slot3: ['3', '{RIGHT}'],
  slotQ: ['Q', '{SQ}'],
  slotE: ['E', '{TR}'],
  slotJ: ['SHIFT', '{O}'],
  throw: ['CLIQUE PARA ARREMESSAR', '{R2} PARA ARREMESSAR'],
  place: ['CLIQUE PARA POSICIONAR', '{R2} PARA POSICIONAR'],
  cancelBuild: ['Q CANCELA', '{SQ} CANCELA'],
  toggleAim: ['ESPAÇO', '{L3}'],
  titleFoot: ['Clique com o botão direito em qualquer lugar para abrir o menu', '{X} abre o menu · {OPT} pausa durante a partida'],
  pickCard: ['ESCOLHA UM UPGRADE · TECLAS 1 2 3', 'ESCOLHA UM UPGRADE · {LEFT} {RIGHT} E {X}'],
  menuResume: ['Esc', 'OPTIONS'],
  menuConfirm: ['Enter', '✕'],
  // lista "Controles" do menu
  cMove: ['WASD / Setas', 'Analógico esq.'],
  cSlots: ['1  2  3', '← ↑ →  ou  L1 R1'],
  cUse: ['Clique esq.', 'R2'],
  cBuild: ['Q', '□'],
  cDrone: ['E', '△'],
  cJet: ['Shift', '○'],
  cAim: ['Espaço', 'L3'],
  cMenu: ['Botão dir. / Esc', 'OPTIONS'],
  cMap: ['M', 'Touchpad'],
  cCard: ['1  2  3', '← →  e  ✕'],
};

export function setHintMode(m) {
  mode = m === 'pad' ? 'pad' : 'kbm';
}

export function getHintMode() {
  return mode;
}

const raw = (id) => {
  const h = HINTS[id];
  return h ? h[mode === 'pad' ? 1 : 0] : '';
};

/** Texto simples (menus e canvas): botões viram os símbolos / nomes. */
export function hintText(id) {
  return raw(id).replace(/\{(\w+)\}/g, (_, k) => (FACE[k] ? FACE[k][0] : PILL[k] || k));
}

/** HTML com os botões desenhados (HUD, título, cartas). */
export function hintHTML(id) {
  return raw(id).replace(/\{(\w+)\}/g, (_, k) => {
    if (FACE[k]) return `<span class="psb ${FACE[k][1]}">${FACE[k][0]}</span>`;
    return `<span class="psb pill">${PILL[k] || k}</span>`;
  });
}
