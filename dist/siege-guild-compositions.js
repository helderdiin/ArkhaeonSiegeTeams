import { inspectRuneLoadout, statLabels } from "./rune-assessment.js?v=guild";

const towers = new Set(["4-star", "open"]);
const statLabelsForChecks = { ...statLabels, hp: "HP", def: "DEF" };
const elementFamily = (monster) => `${monster.familyId}:${monster.element}`;
const fullyLeveled = (unit) => unit.unit_level === 40 && unit.class === 6;

export function prepareGuildCompositions(data, catalog) {
  if (data?.version !== 1) throw new Error("Versão desconhecida da base de Siege");
  const byId = new Map(catalog.monsters.map((monster) => [monster.id, monster]));
  const formsByFamily = Map.groupBy([...catalog.monsters, ...(catalog.lookupForms ?? [])], elementFamily);
  const ids = new Set();

  function prepare(entries) {
    return entries.filter((entry) => entry.active !== false).map((entry) => {
      if (!entry.id || ids.has(entry.id) || !towers.has(entry.tower) || entry.slots?.length !== 3) {
        throw new Error(`Registro de Siege inválido: ${entry.id}`);
      }
      ids.add(entry.id);
      const slots = entry.slots.map((slot) => {
        const monster = byId.get(slot.monsterId);
        if (!monster || ![1, 2].includes(slot.awakenLevel)) throw new Error(`Monstro inválido: ${slot.monsterId}`);
        const variants = (monster.equivalence?.variantIds ?? [monster.id]).map((id) => byId.get(id));
        const forms = new Map(variants.flatMap((variant) => (formsByFamily.get(elementFamily(variant)) ?? [variant])
          .map((form) => [form.externalIds.com2us, form.gameData.awakenLevel])));
        return { ...slot, portrait: { ...monster, visualVariants: variants }, forms };
      });
      if (new Set(slots.map(({ portrait }) => portrait.equivalence?.key ?? elementFamily(portrait))).size !== 3) {
        throw new Error(`Identidade repetida: ${entry.id}`);
      }
      const collaborative = entry.collaborative?.lineup?.length === slots.length &&
        slots.every(({ monsterId }, index) => monsterId === entry.collaborative.lineup[index])
        ? (entry.collaborative.references ?? []).filter((reference) => reference.active !== false)
        : [];
      return { ...entry, slots, collaborative };
    });
  }

  return { ...data, defenses: prepare(data.defenses), attacks: prepare(data.attacks) };
}

function matches(unit, slot) {
  return unit && (slot.forms.get(unit.masterId) ?? -1) >= slot.awakenLevel;
}

function compareChecks(checks, cards) {
  return (checks ?? []).map((check) => {
    let state = "unknown";
    let detail = "ficha incompleta";
    const gear = cards[check.slot]?.gear;
    if (check.type === "set" && gear?.stats) {
      const options = Array.isArray(check.set) ? check.set : [check.set];
      const found = gear.sets.some((set) => options.includes(set));
      state = found ? "met" : gear.uncertainSet ? "unknown" : "missed";
      detail = gear.sets.join(" + ") || "sem set fechado";
    }
    if (check.type === "minimumBonus" && gear?.stats?.[check.stat] && !gear.uncertainSet) {
      const value = gear.stats[check.stat].bonus;
      state = value >= check.minimum ? "met" : "missed";
      detail = `+${value.toLocaleString("pt-BR")} ${statLabelsForChecks[check.stat]} de runas`;
    }
    if (check.type === "speedOrder") {
      const speed = check.slots.map((slot) => cards[slot]?.gear?.uncertainSet ? undefined : cards[slot]?.gear?.stats?.spd.total);
      if (speed.every(Number.isFinite)) {
        const ordered = speed.slice(1).every((value, index) => speed[index] > value);
        state = ordered ? "met" : "missed";
        detail = `${speed.join(" → ")} SPD de ficha`;
      }
    }
    return { label: check.label, state, detail };
  });
}

export function compareGuildCompositions(profile, knowledge) {
  const roster = Object.entries(profile.monstersById).map(([id, unit]) => ({ ...unit, id: Number(id) }));
  const byId = new Map(roster.map((unit) => [unit.id, unit]));
  const byMaster = Map.groupBy(roster, (unit) => unit.masterId);
  const decks = profile.siegeDefenses ?? [];
  const deckNumbers = new Map(decks.map((deck, index) => [deck, index + 1]));
  const deckByUnit = new Map(decks.flatMap((deck) => deck.unitIds.filter(Boolean).map((id) => [id, deck])));
  const gearFor = (unit, deck) => {
    const equipment = deck?.equipment.find(({ unitId }) => unitId === unit.id);
    const runeIds = equipment?.runeIds ?? unit.runeIds ?? [];
    const artifactIds = equipment?.artifactIds ?? unit.artifactIds ?? [];
    const knownArtifactIds = artifactIds.filter((id) => profile.artifactsById[id]);
    return { ...inspectRuneLoadout(unit, runeIds, profile.runesById), artifacts: knownArtifactIds.length, artifactIds: knownArtifactIds,
      fromDeck: equipment ? deckNumbers.get(deck) : null };
  };

  function evaluate(team, defense) {
    const exact = defense ? decks.find((deck) => deck.unitIds.filter(Boolean).length === 3
      && team.slots.every((slot) => deck.unitIds.some((id) => matches(byId.get(id), slot)))) : undefined;
    const cards = team.slots.map((slot) => {
      const available = [...slot.forms.keys()].flatMap((id) => byMaster.get(id) ?? []);
      const eligible = available.filter((unit) => matches(unit, slot));
      const maxed = eligible.filter(fullyLeveled);
      const candidates = eligible.map((unit) => ({ unit, gear: gearFor(unit, defense ? deckByUnit.get(unit.id) : null) }));
      const selected = candidates.find(({ unit }) => exact?.unitIds.includes(unit.id)) ?? candidates.sort((a, b) =>
        Number(fullyLeveled(b.unit)) - Number(fullyLeveled(a.unit))
        || (defense ? Number(deckByUnit.has(a.unit.id)) - Number(deckByUnit.has(b.unit.id)) : 0)
        || b.gear.equipped - a.gear.equipped || b.unit.unit_level - a.unit.unit_level)[0];
      const otherDeck = selected && defense ? deckByUnit.get(selected.unit.id) : undefined;
      return { name: slot.name, portrait: slot.portrait, available: available.length, eligible: eligible.length, maxed: maxed.length,
        level: selected?.unit.unit_level, stars: selected?.unit.class, gear: selected?.gear,
        conflictingDeck: otherDeck && otherDeck !== exact ? deckNumbers.get(otherDeck) : null,
        fitUnits: defense ? maxed.filter((unit) => exact ? exact.unitIds.includes(unit.id) : !deckByUnit.has(unit.id)) : maxed };
    });
    const owned = cards.filter((slot) => slot.eligible).length;
    const built = cards.filter((slot) => slot.level === 40 && slot.stars === 6).length;
    const conflicts = cards.filter((slot) => slot.conflictingDeck).length;
    const checks = compareChecks(team.checks, cards);
    return { ...team, cards, owned, built, conflicts, checks, savedDeck: deckNumbers.get(exact) ?? null };
  }

  function evidence(entry) {
    const { g1, g2, g3, tournament } = entry.retention ?? {};
    return g2?.holdRate ?? g1?.holdRate ?? g3?.holdRate ?? tournament?.holdRate ?? 0;
  }

  return {
    defenses: knowledge.defenses.map((entry) => evaluate(entry, true)).sort((a, b) =>
      Number(Boolean(b.savedDeck)) - Number(Boolean(a.savedDeck)) || b.owned - a.owned || b.built - a.built
      || a.conflicts - b.conflicts || Number(b.tier === "main") - Number(a.tier === "main") || evidence(b) - evidence(a)),
    attacks: knowledge.attacks.map((entry) => evaluate(entry, false)).sort((a, b) =>
      b.owned - a.owned || b.built - a.built || Number(Boolean(a.trialFirst)) - Number(Boolean(b.trialFirst))
      || Number(b.tier === "main") - Number(a.tier === "main")),
  };
}
