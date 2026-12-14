import { addArtifactRecommendations } from "./artifact-assessment.js?v=artifacts";
import { createTeamRuneSearch, effectLabels, isRuneCombination, statLabels } from "./rune-assessment.js?v=tartarus-builds";

function compileRuneProfile(key, { sets, main, goals }) {
  const targets = Object.entries(goals);
  if (!sets.length || !sets.every(isRuneCombination) || !targets.length
      || targets.some(([stat, target]) => !Object.hasOwn(statLabels, stat) || !Number.isFinite(target) || target <= 0)
      || [2, 4, 6].some((slot) => !main[slot]?.length || main[slot].some((id) => !effectLabels[id]))) {
    throw new Error(`Perfil de runas inválido no Labirinto: ${key}`);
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
  return team.slots.map(({ monster, state, unit }, index) => {
    const guide = team.builds[index][monster.id];
    const leadOnly = team.leadOnlySlot === index;
    const trained = unit?.class === 6 && unit.unit_level === 40;
    return { guide, leadOnly, unit: state === "owned" && (trained || leadOnly) ? unit : null };
  });
}

export function createTartarusBuildSearch(runes, minimumRuneLevel) {
  const search = createTeamRuneSearch(runes, minimumRuneLevel);
  return function fitRunes(slots, checks) {
    const order = slots.map((_, index) => index).filter((index) => slots[index].unit);
    order.sort((a, b) => Number(slots[a].leadOnly) - Number(slots[b].leadOnly)
      || Number(checks.some((check) => check.slot === b)) - Number(checks.some((check) => check.slot === a))
      || slots[a].guide.runes.combinations.length - slots[b].guide.runes.combinations.length);

    let states = [{ builds: Array(slots.length).fill(null), used: new Set(), count: 0, quality: 0 }];
    for (const index of order) {
      const { guide, unit, leadOnly } = slots[index];
      const minCrit = checks.find(({ slot }) => slot === index)?.minCrit ?? 0;
      const next = states.flatMap((state) => {
        let candidates = search(unit, guide.runes, state.used);
        if (!candidates.length && guide.alternative) candidates = search(unit, guide.alternative, state.used);
        return [state, ...candidates.map((build) => {
          const builds = [...state.builds];
          builds[index] = build;
          const meetsCrit = minCrit && build.stats.cr >= minCrit;
          return {
            builds,
            used: new Set([...state.used, ...build.runes.map(({ id }) => id)]),
            count: state.count + (leadOnly ? 0 : 1),
            quality: state.quality + (leadOnly ? .1 : 1) * build.quality + (meetsCrit ? 1 : 0),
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
  const fit = { planId: id, builds: slots.map(({ unit }) => ({ unitId: unit?.id })) };
  addArtifactRecommendations([{ id, fit }], entries, inventory, [], settings, monsterTypes, "labyrinth");
  return fit.builds.map(({ artifacts }) => artifacts);
}
