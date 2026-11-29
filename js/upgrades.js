import { shuffle } from './utils.js';
import { UPG, TURRET, GRENADE } from './config.js';

const pct = (v) => Math.round(v * 100);
/** Recarga do escudo no nível `lvl` (1 a max). */
export const shieldCooldown = (lvl) => Math.max(UPG.shield.cooldownMin, UPG.shield.cooldown - UPG.shield.cooldownPerLevel * (lvl - 1));
/** Bônus de cadência por abate do Frenesi no nível `lvl` (fração: 0,02 = 2%). */
export const frenzyPerKill = (lvl) => UPG.frenzy.base + UPG.frenzy.perLevel * (lvl - 1);
/** Valores da explosão do jetpack no nível `lvl` (1 a max). */
export const jetBlastStats = (lvl) => ({
  radius: UPG.jetBlast.radius + UPG.jetBlast.radiusPerLevel * (lvl - 1),
  knockback: UPG.jetBlast.knockback + UPG.jetBlast.knockbackPerLevel * (lvl - 1),
  damage: UPG.jetBlast.damagePerLevel * lvl,
});

const svg = (p) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;

export const CATS = {
  offense: { label: 'OFENSIVA', color: '#ff8a4e' },
  defense: { label: 'DEFESA', color: '#5dff8f' },
  utility: { label: 'UTILIDADE', color: '#4ef2ff' },
  ability: { label: 'HABILIDADE', color: '#b07bff' },
};

export const UPGRADES = [
  {
    id: 'firerate', name: 'Cadência de Tiro', cat: 'offense', max: 8,
    icon: svg('<path d="M5 20V9l2-3 2 3v11M11 20V9l2-3 2 3v11M17 20V9l2-3 2 3v11"/>'),
    desc: () => '+18% disparos por segundo',
    apply: (p) => { p.stats.fireRate *= 1.18; },
  },
  {
    id: 'damage', name: 'Calibre Pesado', cat: 'offense', max: 8,
    icon: svg('<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>'),
    desc: () => '+20% de dano por projétil',
    apply: (p) => { p.stats.damage *= 1.2; },
  },
  {
    id: 'crit', name: 'Dano Crítico', cat: 'offense', max: 6,
    icon: svg('<path d="M12 2l2.4 6.6L21 9l-5 4.6L17.5 21 12 17.3 6.5 21 8 13.6 3 9l6.6-.4z"/>'),
    desc: () => '+8% chance de crítico e +35% de dano crítico',
    apply: (p) => {
      p.stats.critChance = Math.min(0.75, p.stats.critChance + 0.08);
      p.stats.critMult += 0.35;
    },
  },
  {
    id: 'multishot', name: 'Projéteis Múltiplos', cat: 'offense', max: 6,
    icon: svg('<path d="M4 20L12 4M4 20L20 8M4 20l16 0"/><circle cx="4" cy="20" r="1.5"/>'),
    desc: () => '+1 projétil em leque (estilo shotgun)',
    apply: (p) => { p.stats.projectiles += 1; },
  },
  {
    id: 'pierce', name: 'Perfuração', cat: 'offense', max: 4,
    icon: svg('<path d="M3 12h15M14 7l5 5-5 5"/><rect x="8" y="5" width="3" height="14" rx="1"/>'),
    desc: () => 'Projéteis atravessam +1 inimigo',
    apply: (p) => { p.stats.pierce += 1; },
  },
  {
    id: 'aura', name: 'Aura de Choque', cat: 'ability', max: 6, weight: 1.4,
    icon: svg('<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>'),
    desc: (lvl) => (lvl === 0 ? 'Campo elétrico que eletrocuta zumbis ao seu redor' : '+raio, +dano e pulsos mais rápidos'),
    apply: (p) => { p.stats.auraLevel += 1; },
  },
  {
    id: 'speed', name: 'Velocidade', cat: 'utility', max: 6,
    icon: svg('<path d="M3 12h8M5 7h6M5 17h6"/><path d="M14 5l6 7-6 7"/>'),
    desc: () => '+10% velocidade de movimento',
    apply: (p) => { p.stats.moveSpeed *= 1.1; },
  },
  {
    id: 'magnet', name: 'Ímã de XP', cat: 'utility', max: 6,
    icon: svg('<path d="M6 3v8a6 6 0 0 0 12 0V3"/><path d="M6 7h4M14 7h4"/>'),
    desc: () => '+40% raio de coleta de gemas',
    apply: (p) => { p.stats.magnet *= 1.4; },
  },
  {
    id: 'vitality', name: 'Vitalidade', cat: 'defense', max: 6,
    icon: svg('<path d="M12 20s-7-4.5-9-9a4.5 4.5 0 0 1 9-3 4.5 4.5 0 0 1 9 3c-2 4.5-9 9-9 9z"/>'),
    desc: () => '+20 de vida máxima e cura 20',
    apply: (p) => {
      p.stats.maxHp += 20;
      p.hp = Math.min(p.stats.maxHp, p.hp + 20);
    },
  },
  {
    id: 'regen', name: 'Nanorregeneração', cat: 'defense', max: 5,
    icon: svg('<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>'),
    desc: () => '+0.6 de vida por segundo',
    apply: (p) => { p.stats.regen += 0.6; },
  },
  // ---- cartas que mudam o jeito de jogar (números em config.js › UPG; regras em game.js e entities/player.js) ----
  {
    id: 'incendiary', name: 'Balas Incendiárias', cat: 'offense', max: UPG.incendiary.max,
    icon: svg('<path d="M12 3c1 4 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-6 1-9z"/><path d="M12 17a2 2 0 0 1-2-2c0-1.2 1.2-1.8 2-3.2.8 1.4 2 2 2 3.2a2 2 0 0 1-2 2z"/>'),
    desc: (lvl) => `${pct(UPG.incendiary.chancePerLevel * (lvl + 1))}% de chance de a bala incendiar o zumbi (${TURRET.burnDps} de dano/s por ${TURRET.burnDuration} s)`,
    apply: () => {},
  },
  {
    id: 'ricochet', name: 'Ricochete', cat: 'offense', max: UPG.ricochet.max,
    icon: svg('<path d="M3 4l6 16 10-13"/><path d="M14 6.5l5 .5-.5 5"/><path d="M3 21.5h8"/>'),
    desc: (lvl) => (lvl === 0
      ? `A bala salta para outro zumbi perto (${pct(UPG.ricochet.damageMul)}% do dano por salto)`
      : `+${UPG.ricochet.jumpsPerLevel} salto (${UPG.ricochet.jumpsPerLevel * (lvl + 1)} no total, ${pct(UPG.ricochet.damageMul)}% do dano por salto)`),
    apply: () => {},
  },
  {
    id: 'frenzy', name: 'Frenesi', cat: 'offense', max: UPG.frenzy.max,
    icon: svg('<path d="M10 2 4 13h5l-1 9 7-12h-5z"/><path d="M19 3l-3 5h3l-1 5 4-6h-3z"/>'),
    desc: (lvl) => `Cada abate dá +${pct(frenzyPerKill(lvl + 1))}% de cadência por ${UPG.frenzy.duration} s (até ${UPG.frenzy.maxStacks} pilhas: +${pct(frenzyPerKill(lvl + 1) * UPG.frenzy.maxStacks)}%)`,
    apply: () => {},
  },
  {
    id: 'shield', name: 'Escudo Regenerativo', cat: 'defense', max: UPG.shield.max,
    icon: svg('<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M12 8l3 1.7v3.6L12 15l-3-1.7V9.7z"/>'),
    desc: (lvl) => (lvl === 0
      ? `Absorve o próximo golpe de zumbi e volta depois de ${shieldCooldown(1)} s`
      : `Recarga do escudo cai para ${shieldCooldown(lvl + 1)} s`),
    apply: (p) => { p.onShieldCard(); },
  },
  {
    id: 'secondchance', name: 'Segunda Chance', cat: 'defense', max: UPG.secondChance.max, weight: UPG.secondChance.weight,
    icon: svg('<path d="M4 12a8 8 0 1 0 2.6-5.9"/><path d="M4 4v4.5h4.5"/><path d="M12 16s-3.6-2.2-3.6-4.7a2 2 0 0 1 3.6-1.1 2 2 0 0 1 3.6 1.1C15.6 13.8 12 16 12 16z"/>'),
    desc: () => `Ao morrer, revive uma vez com ${pct(UPG.secondChance.hpFrac)}% da vida e uma explosão que afasta os zumbis`,
    apply: () => {},
  },
  {
    id: 'grenadeammo', name: 'Munição de Granada', cat: 'ability', max: UPG.grenadeAmmo.max,
    icon: svg('<ellipse cx="10" cy="15" rx="6" ry="6.5"/><path d="M8 8.5V5h4v3.5M12 5.5l3.5-2.5M4.5 14h11M4.5 17h11"/><path d="M19 2.5v5M16.5 5h5"/><path d="M19.5 13.5 21 12v7M19.5 19h3"/>'),
    desc: (lvl) => `+${UPG.grenadeAmmo.perLevel} carga de granada (${GRENADE.charges + UPG.grenadeAmmo.perLevel * (lvl + 1)} no total)`,
    apply: () => {},
  },
  {
    id: 'twinturret', name: 'Torreta Gêmea', cat: 'ability', max: UPG.twinTurret.max,
    icon: svg('<path d="M2.5 21.5h8M4 21.5V18h5v3.5"/><circle cx="6.5" cy="14" r="2.5"/><path d="M6.5 11.5V4M5 4h3"/><path d="M13.5 21.5h8M15 21.5V18h5v3.5"/><circle cx="17.5" cy="14" r="2.5"/><path d="M17.5 11.5V4M16 4h3"/>'),
    desc: () => `Duas torretas ao mesmo tempo (a recarga de ${TURRET.cooldown} s só começa ao colocar a segunda)`,
    apply: () => {},
  },
  {
    id: 'jetblast', name: 'Explosão do Jetpack', cat: 'ability', max: UPG.jetBlast.max,
    icon: svg('<path d="M12 2l2 5 5-2-2 5 5 2-5 2 2 5-5-2-2 5-2-5-5 2 2-5-5-2 5-2-2-5 5 2z"/><path d="M9.5 13l2.5-3 2.5 3"/>'),
    desc: (lvl) => {
      const s = jetBlastStats(lvl + 1);
      return `Ao fim da investida, uma explosão (raio ${s.radius}) empurra os zumbis e causa ${s.damage} de dano`;
    },
    apply: () => {},
  },
];

export const FALLBACK = {
  id: 'medkit', name: 'Kit Médico', cat: 'defense', max: Infinity,
  icon: svg('<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V4h6v3M12 10v7M8.5 13.5h7"/>'),
  desc: () => 'Recupera 40 de vida',
  apply: (p) => { p.hp = Math.min(p.stats.maxHp, p.hp + 40); },
};

/** Weighted draw of n distinct upgrades that are not maxed yet. */
export function rollUpgrades(player, n = 3) {
  const pool = UPGRADES.filter((u) => (player.levels[u.id] || 0) < u.max);
  const out = [];
  const bag = shuffle(pool.slice());
  while (out.length < n && bag.length) {
    const total = bag.reduce((s, u) => s + (u.weight || 1), 0);
    let r = Math.random() * total;
    let idx = 0;
    for (; idx < bag.length; idx++) {
      r -= bag[idx].weight || 1;
      if (r <= 0) break;
    }
    out.push(bag.splice(Math.min(idx, bag.length - 1), 1)[0]);
  }
  if (out.length < n) out.push(FALLBACK);
  return out;
}
