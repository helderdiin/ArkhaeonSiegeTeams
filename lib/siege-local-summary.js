import { validateSnapshot } from "./supabase-snapshot.js";

export const DEFAULT_PROJECT_URL = "https://arkhaeon-siege-teams.vercel.app";

const HOUR_MS = 60 * 60 * 1000;
const STATUS_RANK = new Map([["proven", 0], ["recommended", 1], ["needs_testing", 2]]);
const SAFETY_RANK = new Map([["very_safe", 0], ["safe", 1], ["situational", 2], ["experimental", 3]]);

export function snapshotStatus(snapshot, now = new Date()) {
  validateSnapshot(snapshot);
  const generatedAt = Date.parse(snapshot.generatedAt);
  const freshnessHours = Number(snapshot.freshnessHours) || 26;
  const ageHours = Math.max(0, (now.getTime() - generatedAt) / HOUR_MS);
  return { generatedAt: snapshot.generatedAt, freshnessHours, ageHours, fresh: ageHours <= freshnessHours };
}

export function buildLocalSiegeSummary(report, snapshot, options = {}) {
  const status = snapshotStatus(snapshot, options.now || new Date());
  if (!status.fresh) {
    throw new Error(`Snapshot local vencido: gerado em ${status.generatedAt} (${status.ageHours.toFixed(1)}h atrás).`);
  }
  const maxCounters = Number(options.maxCounters) || 3;
  const projectUrl = normalizeProjectUrl(options.projectUrl || DEFAULT_PROJECT_URL);
  const bases = (report.actionableBases || []).map((base) => summarizeBase(base, snapshot, maxCounters, projectUrl));
  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    matchId: report.matchId,
    projectUrl,
    snapshot: status,
    totals: {
      actionableBases: bases.length,
      uniqueDefenses: bases.reduce((total, base) => total + base.defenses.length, 0),
      defensesWithCounters: bases.reduce(
        (total, base) => total + base.defenses.filter((defense) => defense.counters.length > 0).length,
        0,
      ),
    },
    bases,
    whatsapp: bases.map(renderBase).join("\n\n"),
  };
}

function summarizeBase(base, snapshot, maxCounters, projectUrl) {
  return {
    baseNumber: base.displayBaseNumber ?? base.baseNumber,
    internalBaseNumber: base.baseNumber,
    restriction: base.restriction,
    enemySide: base.enemySide,
    deckCount: base.deckCount,
    uniqueDefenseCount: base.defenses.length,
    defenses: base.defenses.map((defense) => {
      const registeredDefenses = snapshot.defenses.filter((candidate) => matchesDefense(defense, candidate));
      const exactEntries = registeredDefenses.flatMap((candidate) => (
        activeCounters(candidate).map((counter) => ({ counter, sourceDefense: candidate, adapted: false }))
      ));
      const adaptedEntries = exactEntries.length ? [] : snapshot.defenses
        .map((candidate) => ({ candidate, sharedMonsters: sharedDefenseMonsters(defense, candidate) }))
        .filter(({ sharedMonsters, candidate }) => sharedMonsters === 2 && activeCounters(candidate).length)
        .flatMap(({ candidate, sharedMonsters }) => activeCounters(candidate).map((counter) => ({
          counter,
          sourceDefense: candidate,
          adapted: true,
          sharedMonsters,
        })));
      const selectedEntries = (exactEntries.length ? exactEntries : adaptedEntries)
        .sort(compareCounterEntries)
        .filter((entry, index, all) => (
          all.findIndex((candidate) => attackKey(candidate.counter) === attackKey(entry.counter)) === index
        ));
      const counters = selectedEntries
        .slice(0, maxCounters)
        .map((entry) => compactCounter(entry.counter, entry, projectUrl));
      return {
        slots: defense.slots,
        occurrences: defense.occurrences,
        display: defense.display,
        registeredDefenseIds: registeredDefenses.map((candidate) => candidate.id),
        adaptedDefenseIds: selectedEntries
          .filter((entry) => entry.adapted)
          .map((entry) => entry.sourceDefense.id)
          .filter((id, index, all) => all.indexOf(id) === index),
        counters,
      };
    }),
  };
}

function normalizeProjectUrl(value) {
  const url = new URL(value);
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error(`URL do projeto inválida: ${value}`);
  }
  return url.origin;
}

function matchesDefense(captured, registered) {
  return sharedDefenseMonsters(captured, registered) === 3;
}

function sharedDefenseMonsters(captured, registered) {
  const capturedIds = (captured.monsters || []).map((monster) => monster.id);
  const slots = registered.team?.slots || [];
  if (capturedIds.length !== 3 || slots.length !== 3 || capturedIds.some((id) => !id)) return 0;
  if (!slotAccepts(slots[0], capturedIds[0])) return 0;
  const straight = Number(slotAccepts(slots[1], capturedIds[1])) + Number(slotAccepts(slots[2], capturedIds[2]));
  const swapped = Number(slotAccepts(slots[1], capturedIds[2])) + Number(slotAccepts(slots[2], capturedIds[1]));
  return 1 + Math.max(straight, swapped);
}

function slotAccepts(slot, monsterId) {
  if (slot.primary?.id === "*") return true;
  const allowed = new Set([
    slot.primary?.id,
    slot.primary?.sourceId,
    ...(slot.alternatives || []).flatMap((alternative) => [alternative.id, alternative.sourceId]),
  ].filter(Boolean));
  return allowed.has(monsterId);
}

function activeCounters(defense) {
  return (defense.counters || []).filter((counter) => counter.isActive !== false);
}

function compareCounterEntries(left, right) {
  return compareCounters(left.counter, right.counter)
    || timestamp(right.sourceDefense.updatedAt) - timestamp(left.sourceDefense.updatedAt)
    || String(left.sourceDefense.id).localeCompare(String(right.sourceDefense.id));
}

function compareCounters(left, right) {
  return rank(STATUS_RANK, left.status) - rank(STATUS_RANK, right.status)
    || rank(SAFETY_RANK, left.safety) - rank(SAFETY_RANK, right.safety)
    || positiveReactions(right) - positiveReactions(left)
    || timestamp(right.updatedAt) - timestamp(left.updatedAt)
    || String(left.id).localeCompare(String(right.id));
}

function rank(ranks, value) { return ranks.get(value) ?? ranks.size; }
function positiveReactions(counter) { return (counter.comments || []).filter((comment) => comment.reaction === 1).length; }
function timestamp(value) { const parsed = Date.parse(value || ""); return Number.isFinite(parsed) ? parsed : 0; }
function attackKey(counter) {
  return JSON.stringify((counter.attack?.slots || []).map((slot) => [
    slot.primary?.id,
    ...(slot.alternatives || []).map((alternative) => alternative.id).sort(),
  ]));
}

function compactCounter(counter, entry = {}, projectUrl) {
  const needsTesting = counter.status === "needs_testing" || counter.safety === "experimental";
  const adapted = Boolean(entry.adapted);
  const baseMarker = needsTesting ? "🟢 Guilda 🧪" : "🟢 Guilda";
  const counterUrl = counter.shortId
    ? new URL(`/counter/${encodeURIComponent(counter.shortId)}`, projectUrl).toString()
    : null;
  const defenseUrl = entry.sourceDefense?.shortId
    ? new URL(`/defense/${encodeURIComponent(entry.sourceDefense.shortId)}`, projectUrl).toString()
    : null;
  return {
    id: counter.id,
    shortId: counter.shortId,
    attack: counter.attack?.label || "Counter sem composição",
    status: counter.status,
    safety: counter.safety,
    needsTesting,
    adapted,
    adaptedFrom: adapted ? entry.sourceDefense?.team?.label || null : null,
    sharedMonsters: adapted ? entry.sharedMonsters : null,
    marker: adapted ? `${baseMarker} ⚠️ Adaptado` : baseMarker,
    url: counterUrl || defenseUrl,
    urlLabel: counterUrl ? "Mais detalhes do counter" : defenseUrl ? "Ver defesa e counters" : null,
    counterUrl,
    defenseUrl,
    builds: compactBuilds(counter),
    updatedAt: counter.updatedAt,
  };
}

function compactBuilds(counter) {
  const monsterNames = new Map();
  for (const slot of counter.attack?.slots || []) {
    for (const monster of [slot.primary, ...(slot.alternatives || [])]) {
      if (monster?.id) monsterNames.set(monster.id, monster.name || monster.id);
    }
  }
  return (counter.sections?.builds || []).map((build) => ({
    monsterId: build.monsterId,
    name: monsterNames.get(build.monsterId) || build.monsterId,
    isAlternative: Boolean(build.isAlternative),
    runes: textOrNull(build.runes),
    mainSlots: compactMainSlots(build),
    stats: compactStats(build),
    speedTune: textOrNull(build.speedTune),
    artifacts: textOrNull(build.artifacts),
  })).filter((build) => (
    build.runes || build.mainSlots || build.stats.length || build.speedTune || build.artifacts
  ));
}

function compactMainSlots(build) {
  if (textOrNull(build.slots246)) return textOrNull(build.slots246);
  const nested = build.mainStats || build.runeMainStats || {};
  const values = [2, 4, 6].map((slot) => (
    textOrNull(build[`slot${slot}`])
    || textOrNull(nested[`slot${slot}`])
    || textOrNull(nested[slot])
  ));
  return values.some(Boolean) ? values.map((value) => value || "—").join("/") : null;
}

function compactStats(build) {
  const definitions = [
    ["hp", "HP", "bonus"], ["atk", "ATK", "bonus"], ["def", "DEF", "bonus"],
    ["spd", "SPD", "bonus"], ["cr", "CR", "percent"], ["cd", "CD", "percent"],
    ["res", "RES", "percent"], ["acc", "ACC", "percent"],
  ];
  return definitions.flatMap(([key, label, kind]) => {
    const value = Number(build[key]);
    if (!Number.isFinite(value)) return [];
    return [`${label} ${kind === "bonus" ? "+" : ""}${formatNumber(value)}${kind === "percent" ? "%" : ""}`];
  });
}

function textOrNull(value) {
  const text = String(value || "").trim();
  return text || null;
}

function formatNumber(value) {
  if (Math.abs(value) >= 1000) {
    const compact = Number((value / 1000).toFixed(value % 1000 === 0 ? 0 : 1));
    return `${compact.toLocaleString("pt-BR")}k`;
  }
  return value.toLocaleString("pt-BR");
}

function renderBase(base) {
  const restriction = { open: "ABERTA", nat4: "NAT4", unknown: "RESTRIÇÃO DESCONHECIDA" }[base.restriction]
    || String(base.restriction).toUpperCase();
  const side = { red: "INIMIGA VERMELHA", yellow: "INIMIGA AMARELA", unknown: "INIMIGA" }[base.enemySide]
    || "INIMIGA";
  const defenseLabel = base.deckCount === 1 ? "defesa" : "defesas";
  const compositionLabel = base.uniqueDefenseCount === 1 ? "composição única" : "composições únicas";
  const lines = [
    `🏰 BASE ${base.baseNumber} — ${restriction} — ${side}`,
    `${base.deckCount} ${defenseLabel} | ${base.uniqueDefenseCount} ${compositionLabel}`,
    "",
  ];
  let usedTestingMarker = false;
  let usedAdaptedMarker = false;
  for (const defense of base.defenses) {
    const suffix = defense.occurrences > 1 ? ` — ${defense.occurrences}x` : "";
    lines.push(`${formatSlots(defense.slots)} ${defense.display}${suffix}`);
    if (!defense.counters.length) lines.push("• Nenhum counter registrado localmente.");
    else {
      for (const counter of defense.counters) {
        usedTestingMarker ||= counter.needsTesting;
        usedAdaptedMarker ||= counter.adapted;
        lines.push(`• ${counter.attack} ${counter.marker}`);
        if (counter.adapted) {
          lines.push(`  ↳ Defesa de origem: ${counter.adaptedFrom} · ${counter.sharedMonsters}/3 monstros em comum`);
        }
        for (const build of counter.builds) lines.push(renderBuild(build));
        if (counter.url) lines.push(`  ↳ 🔗 ${counter.urlLabel}: ${counter.url}`);
      }
    }
    lines.push("");
  }
  lines.push("⚠️ Confirmar disponibilidade e qualidade das runas antes do ataque.");
  const legend = ["🟢 Guilda = counter registrado internamente"];
  if (usedTestingMarker) legend.push("🧪 = ainda precisa de teste");
  if (usedAdaptedMarker) legend.push("⚠️ Adaptado = counter de defesa parecida; use por sua conta e risco");
  lines.push(`Legenda: ${legend.join(" | ")}`);
  return lines.join("\n");
}

function renderBuild(build) {
  const name = `${build.name}${build.isAlternative ? " (alternativa)" : ""}`;
  const details = [
    build.runes,
    build.mainSlots ? `2/4/6 ${build.mainSlots}` : null,
    build.stats.join(" · ") || null,
    build.speedTune ? `Tune: ${build.speedTune}` : null,
    build.artifacts ? `Art.: ${build.artifacts}` : null,
  ].filter(Boolean);
  return `  ↳ ${name}: ${details.join(" | ")}`;
}

function formatSlots(slots) { return (slots || []).map((slot) => keycap(slot)).join(" + ") || "•"; }
function keycap(value) { return String(value).split("").map((digit) => `${digit}\uFE0F\u20E3`).join(""); }
