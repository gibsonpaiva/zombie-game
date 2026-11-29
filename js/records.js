/** Placar dos melhores resultados (salvo no navegador). Ordem: tempo sobrevivido, depois abates. */
const KEY = 'deadlight.records.v1';
export const MAX_RECORDS = 3;

const isNum = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const valid = (r) => !!r && isNum(r.time) && isNum(r.kills) && isNum(r.level) && isNum(r.threat) && isNum(r.date);
const byRank = (a, b) => b.time - a.time || b.kills - a.kills;

export function loadRecords() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '[]');
    if (!Array.isArray(raw)) return [];
    return raw.filter(valid).sort(byRank).slice(0, MAX_RECORDS);
  } catch {
    return [];
  }
}

function save(list) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* sem armazenamento: o placar vale só até fechar a página */
  }
}

/**
 * Registra uma partida terminada.
 * @returns {number} posição alcançada (1 a 3), ou 0 se não entrou no placar.
 */
export function submitRecord(rec) {
  const clean = {
    time: Math.max(0, rec.time), kills: Math.max(0, rec.kills | 0), level: Math.max(0, rec.level | 0),
    threat: Math.max(0, rec.threat | 0), date: rec.date,
  };
  if (!valid(clean)) return 0;
  const all = loadRecords();
  all.push(clean); // empate exato: a partida mais antiga fica na frente (ordenação estável)
  all.sort(byRank);
  const idx = all.indexOf(clean);
  save(all.slice(0, MAX_RECORDS));
  return idx >= 0 && idx < MAX_RECORDS ? idx + 1 : 0;
}

export function clearRecords() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignora */
  }
}

export function formatDate(ms) {
  const d = new Date(ms);
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
}
