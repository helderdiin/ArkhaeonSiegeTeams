import { addArtifactRecommendations } from "./artifact-assessment.js?v=labyrinth-presets";
import { createTeamRuneSearch, describeSavedRuneBuild, effectLabels, isRuneCombination, statLabels } from "./rune-assessment.js?v=labyrinth-presets";

function compileRuneProfile(key, { sets, main, goals }) {
  const targets = Object.entries(goals);
  if (!sets.length || !sets.every(isRuneCombination) || !targets.length
      || targets.some(([stat, target]) => !Object.hasOwn(statLabels, stat) || !Number.isFinite(target) || target <= 0)
      || [2, 4, 6].some((slot) => !main[slot]?.length || main[slot].some((id) => !effectLabels[id]))) {
    throw new Error(`Perfil de runas inválido: ${key}`);
  }
  return {
    key, combinations: sets, mainStats: main,
    goals: targets.map(([stat, target]) => ({ stat, target, weight: 1 / targets.length })),
  };
}

export function prepareTartarusBuilds(knowledge, builds) {
  const runeProfiles = Object.fromEntries(Object.entries(builds.runeProfiles).map(([key, spec]) => [key, compileRuneProfile(key, spec)]));
  return knowledge.bosses.map((boss) => ({
    ...boss,
    teams: boss.teams.map((team) => {
      const { profiles, evidence } = builds.teams[team.id];
      function prepareMonster(id) {
        const spec = builds.monsters[id];
        const runes = runeProfiles[profiles?.[id] ?? spec.runes];
        const alternative = runeProfiles[spec.alternative] ?? null;
        const ref = evidence?.[id];
        const references = ref ? [
          { ...knowledge.sources[ref.source], text: ref.text },
          ...(ref.additionalSource ? [{ ...knowledge.sources[ref.additionalSource], text: ref.additionalText }] : []),
        ] : [];
        return [id, { ...spec, runes, alternative, references }];
      }
      return { ...team, builds: team.slots.map((slot) => Object.fromEntries([slot].flat().map(prepareMonster))) };
    }),
  }));
}

export function tartarusEquipmentSlots(team) {
  return team.slots.map(({ monster, state, unit, presetEquipment }, index) => {
    const guide = team.builds[index][monster.id];
    const leadOnly = team.leadOnlySlot === index;
    const passiveOnly = team.passiveSlot === index;
    const trained = unit?.class === 6 && unit.unit_level === 40;
    return { guide, leadOnly, passiveOnly, presetEquipment, preservePreset: team.preservePreset,
      unit: state === "owned" && (trained || leadOnly || passiveOnly) ? unit : null };
  });
}

export function createTartarusBuildSearch(runes, minimumRuneLevel) {
  const search = createTeamRuneSearch(runes, minimumRuneLevel);
  return function fitRunes(slots, checks, speedTiers = []) {
    const order = slots.map((_, index) => index).filter((index) => slots[index].unit);
    const optional = (slot) => Boolean(slots[slot].leadOnly || slots[slot].passiveOnly);
    const tierBySlot = new Map(speedTiers.flatMap((tier, index) => tier.map((slot) => [slot, index])));
    const tier = (slot) => tierBySlot.get(slot) ?? speedTiers.length;
    order.sort((a, b) => tier(a) - tier(b) || Number(optional(a)) - Number(optional(b))
      || Number(checks.some((check) => check.slot === b)) - Number(checks.some((check) => check.slot === a))
      || slots[a].guide.runes.combinations.length - slots[b].guide.runes.combinations.length);

    // Reserve compatible sets from the selected deck before choosing any new pieces.
    const saved = Array(slots.length).fill(null);
    const reserved = new Set();
    for (const index of order) {
      const { unit, presetEquipment, preservePreset } = slots[index];
      if (!presetEquipment?.runeIds.length) continue;
      const build = describeSavedRuneBuild(unit, presetEquipment.runeIds, runes);
      const meetsChecks = preservePreset || checks.filter(({ slot }) => slot === index).every(({ set, minCrit }) =>
        (!set || build?.sets.includes(set)) && (!minCrit || build?.stats.cr >= minCrit));
      if (!build || !meetsChecks || build.runes.some(({ id }) => reserved.has(id))) continue;
      saved[index] = build;
      build.runes.forEach(({ id }) => reserved.add(id));
    }
    let states = [{ builds: saved, used: reserved, count: 0, quality: 0 }];
    for (const index of order) {
      if (saved[index]) continue;
      const { guide, unit } = slots[index];
      const minCrit = checks.find(({ slot }) => slot === index)?.minCrit ?? 0;
      const next = states.flatMap((state) => {
        const faster = tierBySlot.has(index) ? speedTiers.slice(0, tier(index)).flat() : [];
        const cap = Math.min(...faster.flatMap((slot) => state.builds[slot] ? [state.builds[slot].speed - 1] : []));
        let candidates = search(unit, guide.runes, state.used, cap);
        if (!candidates.length && guide.alternative) candidates = search(unit, guide.alternative, state.used, cap);
        if (!candidates.length && Number.isFinite(cap)) candidates = search(unit, guide.runes, state.used);
        return [state, ...candidates.map((build) => {
          const builds = [...state.builds];
          builds[index] = build;
          const meetsCrit = minCrit && build.stats.cr >= minCrit;
          return {
            builds,
            used: new Set([...state.used, ...build.runes.map(({ id }) => id)]),
            count: state.count + (optional(index) ? 0 : 1),
            quality: state.quality + (optional(index) ? .1 : 1) * build.quality
              + (meetsCrit ? 1 : 0) - (build.speed > cap ? 1 : 0),
          };
        })];
      });
      // Keep several complete and partial assignments so an earlier slot can yield a contested rune.
      states = next.sort((a, b) => b.count - a.count || b.quality - a.quality).slice(0, 6);
    }
    return states[0].builds;
  };
}

export function fitTartarusArtifacts(slots, inventory, policy, monsterTypes) {
  const id = "tartarus";
  const artifactSlots = Object.fromEntries(slots.map(({ guide }, index) => [index, {
    main: { [guide.main]: 1.2 },
    weights: Object.fromEntries(guide.lines.map((code, order) => [code, 2 - order * .25])),
  }]));
  const settings = {
    ...policy, defaultRole: id,
    roles: { [id]: { weights: {} } }, runeRoles: {},
    plans: { [id]: { [id]: { slots: artifactSlots } } },
  };
  const entries = [{ id, cards: slots.map(({ unit }) => ({ fitUnits: unit ? [unit] : [] })) }];
  const fit = { planId: id, builds: slots.map(({ unit, presetEquipment }) => ({
    unitId: unit?.id, preferredArtifactIds: presetEquipment?.artifactIds,
  })) };
  addArtifactRecommendations([{ id, fit }], entries, inventory, [], settings, monsterTypes, "labyrinth");
  return fit.builds.map(({ artifacts }) => artifacts);
}
