export const artifactSlots = { 1: "Elemento", 2: "Tipo" };
export const artifactElements = { 1: "Água", 2: "Fogo", 3: "Vento", 4: "Luz", 5: "Trevas", 98: "Universal" };
export const artifactTypes = { 1: "Ataque", 2: "Defesa", 3: "HP", 4: "Suporte", 98: "Universal" };

const mainStats = { 100: "HP", 101: "ATK", 102: "DEF" };
const rarities = { 1: "Normal", 2: "Mágico", 3: "Raro", 4: "Heroico", 5: "Lendário" };

// Valores de referência por roll, antes de conversões.
const effects = {
  200: ["ATK por HP perdido", 14], 201: ["DEF por HP perdido", 14], 202: ["SPD por HP perdido", 14],
  203: ["SPD sob incapacidade", 6], 204: ["Efeito do buff de ATK", 5], 205: ["Efeito do buff de DEF", 4],
  206: ["Efeito do buff de SPD", 6], 207: ["Efeito do buff de Taxa Crítica", 6],
  208: ["Dano de contra-ataque", 4], 209: ["Dano de ataque conjunto", 4], 210: ["Dano de bomba", 4],
  211: ["Dano refletido", 3], 212: ["Dano de acerto esmagador", 4],
  213: ["Dano recebido sob incapacidade", 3, true], 214: ["Dano crítico recebido", 4, true],
  215: ["Dreno de vida", 8], 216: ["HP ao reviver", 6], 217: ["Barra ao reviver", 6],
  218: ["Dano adicional por HP", 0.3], 219: ["Dano adicional por ATK", 4],
  220: ["Dano adicional por DEF", 4], 221: ["Dano adicional por SPD", 40],
  222: ["Dano crítico com HP alto do alvo", 6], 223: ["Dano crítico com HP baixo do alvo", 12],
  224: ["Dano crítico de alvo único no próprio turno", 4],
  225: ["Dano de contra-ataque e ataque conjunto", 4], 226: ["Efeito do buff de ATK/DEF", 5],
  400: ["S1 · Dano crítico", 6], 401: ["S2 · Dano crítico", 6], 402: ["S3 · Dano crítico", 6],
  403: ["S4 · Dano crítico", 6], 404: ["S1 · Cura", 6], 405: ["S2 · Cura", 6], 406: ["S3 · Cura", 6],
  407: ["S1 · Precisão", 6], 408: ["S2 · Precisão", 6], 409: ["S3 · Precisão", 6],
  410: ["S3/S4 · Dano crítico", 6], 411: ["Dano crítico no primeiro golpe", 6],
};

["Fogo", "Água", "Vento", "Luz", "Trevas"].forEach((element, index) => {
  effects[300 + index] = [`Dano causado contra ${element}`, 5];
  effects[305 + index] = [`Dano recebido de ${element}`, 6, true];
});

export function describeArtifactEffect(code, value) {
  const [label, maxRoll, reduction] = effects[code] ?? [`Efeito #${code}`];
  return { code, label, value: Math.abs(value), maxRoll, reduction };
}

export function describeArtifact(item) {
  if (!item) return null;
  const restriction = item.type === 1 ? item.attribute : item.unit_style;
  const [main, value] = item.main ?? [];
  return {
    type: item.type, restriction, level: item.level, rarity: rarities[item.natural_rank] ?? rarities[item.rank],
    slot: artifactSlots[item.type] ?? "Slot desconhecido",
    restrictionLabel: (item.type === 1 ? artifactElements : artifactTypes)[restriction] ?? "Restrição desconhecida",
    main: mainStats[main] && Number.isFinite(value) ? { label: mainStats[main], value } : null,
    lines: (item.substats ?? []).filter(([code, amount]) => code > 0 && Number.isFinite(amount))
      .map(([code, amount]) => describeArtifactEffect(code, amount)),
  };
}

export function artifactBand(score, policy) {
  if (score == null) return { id: "unrated", label: "Sem nota" };
  if (score >= policy.bands.strong) return { id: "strong", label: "Forte" };
  if (score >= policy.bands.developing) return { id: "developing", label: "Em desenvolvimento" };
  return { id: "below", label: "Abaixo da meta" };
}

export function scoreArtifact(piece, policy, roleId, overrides = {}) {
  const role = policy.roles[roleId];
  const weights = { ...role?.weights, ...overrides.weights };
  const rollUnits = (line) => line.value / line.maxRoll;
  const known = piece.lines.filter(({ maxRoll }) => maxRoll);
  const rolls = known.length && known.length === piece.lines.length && piece.level >= policy.minimumLevel
    ? Math.min(5, 5 * known.reduce((sum, line) => sum + rollUnits(line), 0) / policy.rollBudget)
    : null;
  const weighted = known.reduce((sum, line) => sum + rollUnits(line) * (weights[line.code] ?? 0), 0);
  const mainBonus = overrides.main?.[piece.main?.label] ?? role?.main?.[piece.main?.label] ?? 0;
  const fit = role && known.length && piece.level >= policy.minimumLevel
    ? Math.min(5, 5 * (weighted + mainBonus) / policy.fitTarget) : null;
  return { rolls, fit, weighted: weighted + mainBonus, incomplete: known.length !== piece.lines.length };
}

function restrictionFor(unit, type, inventory, monsterTypes) {
  if (type === 1) return unit.attribute;
  const knownType = monsterTypes[unit.masterId];
  if (knownType) return knownType;
  return (unit.artifactIds ?? []).map((id) => inventory[id]).find((item) =>
    item?.type === 2 && Object.hasOwn(artifactTypes, item.unit_style) && item.unit_style !== 98)?.unit_style;
}

// Each slot needs only its top N candidates, where N is the number of slots.
// At most N - 1 other builds can claim a candidate first.
function assignPieces(choices) {
  let best = { count: -1, preferred: 0, score: -Infinity };
  const used = new Set();
  const picked = [];
  function visit(slot, count, preferred, score) {
    if (slot === choices.length) {
      if (count > best.count || (count === best.count
          && (preferred > best.preferred || (preferred === best.preferred && score > best.score)))) {
        best = { count, preferred, score, picked: [...picked] };
      }
      return;
    }
    for (const piece of [...choices[slot], null]) {
      if (piece && used.has(piece.id)) continue;
      picked[slot] = piece;
      if (piece) used.add(piece.id);
      visit(slot + 1, count + Number(Boolean(piece)), preferred + Number(Boolean(piece?.preferred)), score + (piece?.priority ?? 0));
      if (piece) used.delete(piece.id);
    }
  }
  visit(0, 0, 0, 0);
  return best.picked;
}

export function addArtifactRecommendations(picks, entries, inventory, decks, policy, monsterTypes, kind, { independent = false } = {}) {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const isDefense = kind === "defenses";
  const allocated = new Set();
  const reserved = isDefense ? decks.map(({ equipment }) =>
    (equipment ?? []).flatMap(({ artifactIds }) => (artifactIds ?? []).filter(Boolean).map(String))) : [];
  const preferredIds = new Set(picks.flatMap(({ fit }) =>
    fit.builds.flatMap(({ preferredArtifactIds }) => (preferredArtifactIds ?? []).filter(Boolean).map(String))));
  const pool = Object.entries(inventory).flatMap(([id, artifact]) => {
    const piece = describeArtifact(artifact);
    return (piece.level >= policy.minimumLevel || preferredIds.has(id))
      && piece.main && Object.hasOwn(artifactSlots, piece.type) ? [{ id, ...piece }] : [];
  });
  const byPiece = new Map(pool.map((piece) => [piece.id, piece]));

  for (const { id, fit } of picks) {
    const entry = byId.get(id);
    const context = policy.plans?.[id]?.[fit.planId];
    const ruledContext = context?.active === false ? undefined : context;
    const blocked = new Set([...allocated, ...reserved.flatMap((ids, index) => entry.savedDeck === index + 1 ? [] : ids)]);
    const slots = fit.builds.map((build, index) => {
      const unit = entry.cards[index].fitUnits.find(({ id }) => id === build.unitId);
      const override = ruledContext?.slots?.[index] ?? {};
      const role = override.role ?? policy.runeRoles[build.artifactRole] ?? policy.defaultRole;
      const targets = { ...ruledContext?.targets, ...override.targets };
      return {
        unit, role, override, targets, pieces: [],
        preferredIds: new Set((build.preferredArtifactIds ?? []).filter(Boolean).map(String)),
      };
    });

    for (const type of [1, 2]) {
      const choices = slots.map(({ unit, role, override, targets, pieces, preferredIds }) => {
        if (unit?.class !== 6) return [];
        const restriction = restrictionFor(unit, type, inventory, monsterTypes);
        const weights = { ...override.weights };
        const existingLines = pieces.filter(Boolean).flatMap(({ id }) => byPiece.get(id).lines);
        const outstandingTargets = Object.entries(targets).map(([code, target]) => {
          weights[code] ??= policy.targetWeight;
          const value = existingLines.find((line) => line.code === Number(code))?.value ?? 0;
          return { code: Number(code), target, left: Math.max(0, target - value) };
        });
        return pool.filter((piece) => piece.type === type && (piece.restriction === 98 || piece.restriction === restriction)
          && (piece.level >= policy.minimumLevel || preferredIds.has(piece.id))
          && !blocked.has(piece.id)).map((piece) => {
          const scores = scoreArtifact(piece, policy, role, { ...override, weights });
          const outstanding = outstandingTargets.reduce((sum, { code, target, left }) => {
            const value = piece.lines.find((line) => line.code === code)?.value ?? 0;
            return sum + Math.min(value, left) / target;
          }, 0);
          const priority = scores.weighted + (scores.rolls ?? 0) * 0.1 + outstanding * policy.targetBonus;
          return { id: piece.id, scores, priority, preferred: preferredIds.has(piece.id) };
        }).sort((a, b) => Number(b.preferred) - Number(a.preferred)
          || b.priority - a.priority || a.id.localeCompare(b.id)).slice(0, slots.length);
      });
      assignPieces(choices).forEach((piece, index) => {
        slots[index].pieces.push(piece ? { id: piece.id, ...piece.scores } : null);
        if (piece && isDefense && !independent) allocated.add(piece.id);
      });
    }

    fit.artifactThreat = ruledContext?.threat;
    fit.builds.forEach((build, index) => {
      const { role, override, targets, pieces } = slots[index];
      const lines = pieces.filter(Boolean).flatMap(({ id }) => byPiece.get(id).lines);
      build.artifacts = {
        role, pieces,
        focus: [...new Set([...Object.keys(targets), ...Object.keys(override.weights ?? {}).filter((code) => override.weights[code] >= 1)])].map(Number),
        targets: Object.entries(targets).map(([code, target]) => describeArtifactEffect(Number(code),
          lines.filter((line) => line.code === Number(code)).reduce((sum, line) => sum + line.value, 0)))
          .map((effect) => ({ ...effect, target: targets[effect.code] })),
      };
    });
  }
  return picks;
}

export async function fetchArtifactPolicy() {
  const response = await fetch(new URL("./data/siege-artifact-assessment.json", import.meta.url), { cache: "no-cache" });
  if (!response.ok) throw new Error(`Régua de artefatos: HTTP ${response.status}`);
  return response.json();
}
