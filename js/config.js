/** Direção única de todas as sombras ("lua" no alto à esquerda): deslocamento por unidade de altura. */
export const SHADOW = { dx: 0.54, dy: 0.84 };

export const WORLD = { W: 4096, H: 4096, PIX: 4 };
export const TOWN = { x: 2048, y: 2300 };
export const PLAYER_SPAWN = { x: 2048, y: 2400 };
export const FONT = '"PixelFont", ui-monospace, "SF Mono", Menlo, Consolas, monospace';

export const PLAYER_BASE = {
  maxHp: 100,
  moveSpeed: 235,
  accel: 14,
  decel: 10,
  damage: 14,
  fireRate: 3.4,
  projectiles: 1,
  projSpeed: 860,
  pierce: 0,
  critChance: 0.05,
  critMult: 1.75,
  range: 560,
  magnet: 110,
  auraLevel: 0,
  regen: 0,
  radius: 14,
};

/** Chance de um zumbi soltar kit médico ao morrer. */
export const MEDKIT_CHANCE = { normal: 0.03, tank: 0.25, rhino: 0.35 };

/** Destruição de prédios e árvores (js/destruction.js). */
export const DESTRUCT = {
  block: 4,              // lado do bloco, em unidades do mundo (os prédios são múltiplos de 4)
  bulletChip: 0.3,       // chance de uma bala que bate na parede soltar um bloco
  bulletMaxLoss: 0.35,   // só com tiro, o prédio nunca passa dessa fração de blocos perdidos
  collapseLoss: 0.6,     // perdeu essa fração dos blocos: o prédio desaba
  blast: { house: 46, barn: 46, concrete: 34 },     // raio da esfera de blocos que a granada arranca
  resist: { house: 1, barn: 0.8, concrete: 0.4 },   // dano de desabamento de uma granada em cheio (1 = derruba)
  maxPieces: 1500,       // blocos soltos (voando ou no chão) ao mesmo tempo
  pieceLife: 25,         // segundos que o bloco fica parado no chão
  treeBlast: 100,        // granada a menos dessa distância deixa só o toco da árvore
  treeMinLeaf: 0.75,     // tamanho mínimo da copa só com tiros
};
export const GRENADE = {
  charges: 2,       // arremessos seguidos antes da recarga
  cooldown: 6,      // recarga (só começa ao gastar todas as cargas; devolve todas)
  radius: 150,      // raio da explosão
  damage: 90,       // dano no centro (cai até 50% na borda)
  range: 520,       // alcance máximo do arremesso
  minRange: 60,
  knockback: 460,
};

export const TURRET = {
  hp: 150,
  radius: 18,
  duration: 15,          // segundos de vida
  cooldown: 25,          // recarga contada a partir do posicionamento
  placeRange: 400,       // distância máxima do jogador ao fantasma
  minPlace: 50,
  range: 300,            // alcance do fogo
  cone: 1.22,            // abertura total do cone (~70°), em radianos
  turnRate: 7,           // suavização da rotação
  tickInterval: 0.12,    // intervalo entre acertos do fogo
  tickDamage: 3,         // dano direto por acerto
  burnDuration: 3,       // segundos de queimadura
  burnDps: 10,           // dano por segundo da queimadura
  burnTick: 0.25,
  aggro: 180,            // distância em que zumbis trocam o alvo para a torreta
  enemyDamageMul: 0.5,   // dano dos zumbis na torreta (fração do dano normal)
  enemyAttackInterval: 0.8,
};

export const BARRICADE = {
  w: 100,                // comprimento da parede
  h: 20,                 // espessura
  hp: 250,
  charges: 3,            // barricadas por leva
  cooldown: 20,          // recarga (começa ao colocar a última da leva; devolve todas)
  maxActive: 12,         // máximo no mapa; ao colocar a 13ª, a mais antiga some
  placeRange: 300,
  minPlace: 40,
  damage: { walker: 4, runner: 3, tank: 15, rhino: 40 }, // dano dos zumbis por golpe
  attackInterval: 0.8,
  gapSeekRange: 150,     // até onde o zumbi procura uma abertura ao longo da parede
  gapMargin: 6,          // folga além do diâmetro do corpo para caber na abertura
  slideMul: 0.7,         // velocidade ao deslizar até a abertura
};

export const DRONE = {
  duration: 20,     // segundos no ar
  cooldown: 30,     // recarga, contada a partir do momento em que ele vai embora
  damage: 5,        // dano por tiro (sem crítico)
  fireRate: 6,      // tiros por segundo
  range: 420,       // alcance do tiro
  follow: 2.9,      // suavização do seguimento: atraso ~ velocidade / follow (~80 em velocidade máxima)
  hover: 5,         // balanço lento sobre o jogador
  knockback: 40,
};

/** Jetpack (Shift / ○): uma investida curta que deixa um rastro de fogo. A queimadura é a da torreta (TURRET.burnDps, burnTick). */
export const JETPACK = {
  distance: 260,         // alcance da investida (para antes se bater num prédio ou na borda)
  duration: 0.25,        // duração da investida (velocidade = distance / duration ≈ 1040/s)
  cooldown: 8,           // recarga, contada a partir do uso
  step: 8,               // passo máximo de movimento por colisão (para não atravessar paredes)
  trailLife: 4,          // segundos que o rastro dura depois que a investida termina
  trailWidth: 34,        // largura do rastro; acende quem estiver a menos de width/2 + raio do zumbi
  tickInterval: 0.12,    // intervalo entre ignições (como a torreta)
  burnDuration: TURRET.burnDuration, // segundos de queimadura depois de sair do fogo (renova dentro do rastro)
  maxTrails: 4,          // rastros vivos ao mesmo tempo (o mais antigo some)
  igniteMinLife: 0.15,   // fração de vida do rastro (life/max) abaixo da qual ele para de incendiar (as chamas já sumiram)
  blockedRatio: 0.5,     // o passo só conta como bloqueado se o avanço real na direção da investida for menor que isso do previsto
  refundDist: 40,        // se a investida bloqueada andou menos que isso no total, a recarga é devolvida
  kick: 5,               // tranco da câmera ao disparar
  trauma: 0.1,           // tremor da câmera ao disparar
};

export const ENEMY_TYPES = {
  walker: {
    name: 'Walker', hp: 30, speed: 66, radius: 15, damage: 10, xp: 1, mass: 1,
    eye: '#ff3b3b', headOffset: 0.18,
    skins: ['#6f8a5a', '#7a9160', '#5f7d55', '#86966a'],
    clothes: ['#3d4a5c', '#5c4a3d', '#4a3d5c', '#2f3d33', '#6a5a45', '#5a3434'],
  },
  runner: {
    name: 'Runner', hp: 16, speed: 112, dashSpeed: 440, radius: 12, damage: 5, xp: 1, mass: 0.7,
    eye: '#ffb020', headOffset: 0.35,
    skins: ['#9aa08a', '#a3a58f', '#8e9a80'],
    clothes: ['#5a2a2a', '#2a2a2a', '#40302a'],
  },
  tank: {
    name: 'Tank', hp: 300, speed: 40, radius: 28, damage: 24, xp: 10, mass: 5,
    eye: '#c34bff', headOffset: 0.45,
    skins: ['#6b7a4a', '#5e6e48', '#727a52'],
    clothes: ['#3b3f46', '#2f343b'],
  },
  // rinoceronte: muito lento, muita vida; para, avisa no chão por `windup` s e dá uma investida em linha reta que
  // destrói barricada, torreta, árvore e zumbi no caminho (prédio não quebra: ele bate, fica tonto e para)
  rhino: {
    name: 'Rhino', hp: 450, speed: 28, radius: 34, damage: 45, touchDamage: 20, xp: 15, mass: 12,
    windup: 1.5,          // tempo do aviso no chão
    lockAt: 0.4,          // nos últimos segundos do aviso a direção trava
    chargeSpeed: 420,
    chargeLen: 620,       // alcance da investida
    minRange: 200, maxRange: 720, // distância ao alvo em que ele começa a investida
    tired: 2.5,           // cansado depois de uma investida (parado e sem proteção)
    crashTired: 3.2,      // tonto ao bater num prédio
    cooldown: [3, 5],     // andando devagar entre uma investida e outra
    eye: '#ff7a1a', headOffset: 0.45,
    skins: ['#7b8591', '#6e7884', '#868f9a'],
    clothes: ['#4a4f58', '#3c4048'],
  },
};

export const SPAWN = {
  tierSeconds: 30,     // duração do combate de cada ameaça
  restSeconds: 20,     // pausa de preparação depois de cada ameaça (sem zumbis novos)
  baseRate: 1.4,
  ratePerTier: 0.6,
  ratePerSec: 0.006,
  baseCap: 110,
  capPerTier: 45,
  maxCap: 480,
  rhinoTier: 3,        // ameaça (0-based) em que o rinoceronte começa a aparecer (AMEAÇA 4)
  rhinoMax: 2,         // no máximo tantos vivos ao mesmo tempo
  // pressão por ficar parado: depois de `stillDelay` s quase sem andar, em `stillRamp` s o ritmo sobe até ×stillMul
  // e os zumbis passam a nascer mais perto da borda da tela, repartidos pelos 4 lados
  stillSpeed: 40,      // abaixo dessa velocidade (unidades/s) conta como parado
  stillDelay: 3,
  stillRamp: 3,
  stillMul: 2,
  stillNear: 0.7,      // fração que a folga do anel de nascimento encolhe com a pressão máxima
};

/** Multiplicador do XP necessário por nível (1 = curva original; maior = sobe de nível mais devagar). */
export const XP_SLOWDOWN = 1.5;

export function xpForLevel(lvl) {
  return Math.round((5 + (lvl - 1) * 3 + Math.pow(lvl - 1, 1.45)) * XP_SLOWDOWN);
}

export function auraStats(level) {
  return {
    radius: 80 + level * 18,
    damage: 5 + level * 4,
    interval: Math.max(0.3, 0.55 - level * 0.04),
  };
}

/** Vibração do DualSense: força do motor grave (strong) e agudo (weak) de 0 a 1, duração e intervalo mínimo (ms). */
export const RUMBLE = {
  shot: { strong: 0, weak: 0.18, ms: 40, gap: 60 },
  hurt: { strong: 0.5, weak: 0.5, ms: 120, gap: 90 },
  place: { strong: 0, weak: 0.3, ms: 60, gap: 80 },
  jet: { strong: 0.35, weak: 0.45, ms: 220, gap: 200 },
  boom: { strong: 1, weak: 0.7, ms: 260, gap: 120 },
  death: { strong: 1, weak: 1, ms: 600, gap: 0 },
};
export const RUMBLE_RANGE = 900;

/** Bot aliado: começa preso perto do início, é libertado ao encostar e depois acompanha e atira. */
export const BOT = {
  hp: 80,
  radius: 14,
  speed: 250,            // um pouco mais rápido que o jogador (235), para acompanhar
  jailMin: 600,          // distância da prisão até o início da partida
  jailMax: 1000,
  freeRadius: 46,        // distância (centro a centro) para libertar
  followFar: 220,        // acima disso ele vem até o jogador
  followNear: 150,       // ele para de andar ao chegar a essa distância
  tooClose: 90,          // abaixo disso ele se afasta
  damage: 7,             // metade do rifle básico (14)
  fireRate: 1.7,         // metade do rifle básico (3.4)
  projSpeed: 860,
  range: 520,
  aggro: 180,            // zumbi a menos disso do bot prefere atacar o bot (deve ficar < 190, ver Enemy.steer)
  enemyDamageMul: 0.5,   // fração do golpe do zumbi que o bot recebe
  enemyAttackInterval: 0.8,
  reviveTime: 15,        // segundos caído até levantar sozinho
  reviveNear: 120,       // com o jogador a menos disso, levanta 3× mais rápido
  reviveBoost: 3,
  reviveHp: 0.6,         // fração da vida ao levantar
  reviveIframes: 1.5,
  teleportFar: 700,      // longe disso por tempo demais: reaparece perto do jogador
  teleportAfter: 4,
};

/**
 * Cartas de level up que mudam o jeito de jogar (js/upgrades.js; regras em game.js e entities/player.js).
 * "perLevel" = valor somado a cada nível da carta; o nível 1 usa o valor base.
 */
export const UPG = {
  // Balas Incendiárias: cada bala do rifle sorteia ao nascer; se for incendiária, ateia fogo em quem acertar
  // (mesma queimadura da torreta: TURRET.burnDuration / burnDps, renova e não soma)
  incendiary: { max: 4, chancePerLevel: 0.15 },
  // Ricochete: depois de gastar a perfuração, a bala salta para o zumbi mais próximo que ela ainda não acertou
  ricochet: { max: 3, radius: 260, damageMul: 0.6, jumpsPerLevel: 1 },
  // Frenesi: cada abate dá uma pilha de cadência; todas as pilhas expiram juntas `duration` s depois do último abate
  frenzy: { max: 4, duration: 3, maxStacks: 10, base: 0.02, perLevel: 0.01 },
  // Escudo Regenerativo: absorve um golpe de zumbi; volta depois da recarga (começa carregado).
  // `cooldownMin` é só um piso de segurança: com max 5 a recarga mais curta é 13 s e ele nunca é atingido.
  shield: { max: 5, cooldown: 25, cooldownPerLevel: 3, cooldownMin: 10, breakIframes: 0.3 },
  // Segunda Chance: revive uma vez por partida; a explosão afasta os zumbis (não fere jogador nem aliado)
  secondChance: { max: 1, weight: 0.5, hpFrac: 0.4, iframes: 2, radius: 220, knockback: 1400, damage: 30, trauma: 0.7 },
  // Munição de Granada: cargas a mais por nível (GRENADE.charges é a base)
  grenadeAmmo: { max: 2, perLevel: 1 },
  // Torreta Gêmea: cargas de torreta (e torretas ao mesmo tempo) com a carta; sem ela vale 1
  twinTurret: { max: 1, charges: 2, minGap: 6 },
  // Explosão do Jetpack: ao fim da investida (menos se a recarga foi devolvida); `radius`, `knockback` valem no nível 1
  jetBlast: { max: 3, radius: 90, radiusPerLevel: 20, knockback: 380, knockbackPerLevel: 60, damagePerLevel: 20 },
};
