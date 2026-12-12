import { createTeamRuneSearch, isRuneCombination, statLabels } from "./rune-assessment.js?v=team-fit";

const planTypes = new Set(["speed", "rotation", "tank", "cleave", "snipe", "control"]);
const teamBeamWidth = 6;
const requiredGap = 1;

function compileRole(spec, settings, provisionalFloor, key) {
  const profileId = typeof spec === "string" ? spec : spec?.profile;
  const definition = settings[profileId];
  const targets = Object.entries(spec?.goals ?? definition?.goals ?? {});
  const combinations = spec?.sets ?? definition?.sets;
  const minimums = { ...definition?.minimums, ...spec?.minimums };
  if (!definition || !targets.length || !combinations?.length || !combinations.every(isRuneCombination)
      || targets.some(([stat, value]) => !Object.hasOwn(statLabels, stat) || !Number.isFinite(value) || value <= 0)
      || Object.entries(minimums).some(([stat, value]) => !targets.some(([key]) => key === stat) || !Number.isFinite(value) || value < 0)) {
    throw new Error(`Perfil de runas inválido: ${profileId} (${key}).`);
  }
  const goals = targets.map(([stat, target]) => ({
    stat, target, floor: Math.max(Math.ceil(target * provisionalFloor), minimums[stat] ?? 0), weight: 1 / targets.length,
  }));
  return { key: typeof spec === "string" ? profileId : key, profileId, goals, combinations };
}

function compilePlans(entry, settings) {
  const lineup = entry.runeFit?.lineup;
  if (!Array.isArray(lineup) || lineup.length !== entry.slots.length
      || !entry.slots.every(({ monsterId }, index) => lineup[index] === monsterId)) return [];
  return (entry.runeFit.plans ?? []).filter(({ active, referenceId }) => active !== false
    && (!referenceId || entry.collaborative?.some(({ counterId }) => counterId === referenceId))).map((plan) => {
    const key = `${entry.id}/${plan.id}`;
    if (!plan.id || !plan.name?.trim() || !planTypes.has(plan.type) || plan.roles?.length !== entry.slots.length) {
      throw new Error(`Plano de runas inválido: ${key}.`);
    }
    const roles = plan.roles.map((role, index) => compileRole(role, settings.roles, settings.minimumGoalRatio, `${key}/${index}`));
    const parents = roles.map(() => new Set());
    for (const chain of plan.speedOrder ?? []) {
      if (!Array.isArray(chain) || chain.length < 2 || chain.some((index) => !Number.isInteger(index) || !roles[index])
          || new Set(chain).size !== chain.length) throw new Error(`Ordem de SPD inválida: ${key}.`);
      chain.slice(1).forEach((slot, i) => parents[slot].add(chain[i]));
    }
    const unplaced = new Set(roles.keys());
    const order = [];
    while (unplaced.size) {
      const ready = [...unplaced].filter((slot) => [...parents[slot]].every((parent) => !unplaced.has(parent)));
      if (!ready.length) throw new Error(`Ordem de SPD circular: ${key}.`);
      // Atribua primeiro abridores de cadeia e slots com menos combinações.
      ready.sort((a, b) => parents.filter((group) => group.has(b)).length - parents.filter((group) => group.has(a)).length
        || roles[a].combinations.length - roles[b].combinations.length);
      unplaced.delete(ready[0]);
      order.push(ready[0]);
    }
    return { ...plan, roles, parents, order };
  });
}

function gradeSlot(build, role, unitId) {
  const checks = role.goals.map(({ stat, floor, target }) => ({ stat, floor, target, actual: build.stats[stat] }));
  const coverage = checks.reduce((sum, { actual, target }) => sum + Math.min(1, actual / target), 0) / checks.length;
  return { ...build, unitId, checks, coverage, artifactRole: role.profileId };
}

function teamQuality(builds) {
  const grades = builds.filter(Boolean);
  const average = grades.reduce((sum, build) => sum + build.quality, 0) / grades.length;
  return 0.5 * average + 0.5 * Math.min(...grades.map((build) => build.quality));
}

function matchPlan(plan, units, blocked, search, minimumCoverage) {
  let states = [{ builds: [], used: blocked }];
  for (const slot of plan.order) {
    const role = plan.roles[slot];
    const next = [];
    for (const state of states) {
      const maxSpeed = Math.min(...[...plan.parents[slot]].map((parent) => state.builds[parent].speed - requiredGap));
      for (const build of search(units[slot], role, state.used, maxSpeed)) {
        const slotBuild = gradeSlot(build, role, units[slot].id);
        const builds = [...state.builds];
        builds[slot] = slotBuild;
        next.push({ builds, quality: teamQuality(builds), used: new Set([...state.used, ...build.runes.map(({ id }) => id)]) });
      }
    }
    states = next.sort((a, b) => b.quality - a.quality).slice(0, teamBeamWidth);
    if (!states.length) return null;
  }
  const best = states.find(({ builds }) => builds.reduce((sum, slot) => sum + slot.coverage, 0) / builds.length >= minimumCoverage);
  return best ? {
    planId: plan.id, type: plan.type, name: plan.name, speedOrder: plan.speedOrder ?? [], builds: best.builds, quality: best.quality,
    matchup: plan.matchup, condition: plan.condition, trialFirst: plan.trialFirst === true, referenceId: plan.referenceId,
  } : null;
}

export function recommendSiegeTeams(entries, runes, decks, policy, kind) {
  const isDefense = kind === "defenses";
  const rules = isDefense ? policy.defenseFit : policy.attackFit;
  const settings = {
    evidenceBonus: 0, trialPenalty: 0, ...rules,
    roles: { ...policy.defenseFit?.roles, ...rules?.roles },
  };
  if (!Number.isInteger(settings?.limit) || settings.limit < 1 || settings.limit > 5
      || !Number.isInteger(policy.minimumRuneLevel) || policy.minimumRuneLevel < 0
      || !Number.isFinite(settings.guidePriorityBonus) || settings.guidePriorityBonus < 0 || settings.guidePriorityBonus > 1
      || [settings.minimumGoalRatio, settings.minimumTeamCoverage].some((value) => !Number.isFinite(value) || value <= 0 || value > 1)
      || [settings.evidenceBonus, settings.trialPenalty].some((value) => !Number.isFinite(value) || value < 0 || value > 1)) {
    throw new Error("Régua de recomendações de Siege inválida.");
  }

  const search = createTeamRuneSearch(runes, policy.minimumRuneLevel);
  const reservedByDeck = isDefense
    ? decks.map(({ equipment }) => (equipment ?? []).flatMap(({ runeIds }) => runeIds ?? []).filter(Boolean).map(String))
    : [];
  const allocatedRunes = new Set();
  const allocatedUnits = new Set();
  const eligible = entries.filter((entry) => entry.cards.every(({ fitUnits }) => fitUnits.length)).map((entry) => ({
    entry, plans: compilePlans(entry, settings),
    blocked: new Set(reservedByDeck.flatMap((ids, index) => entry.savedDeck === index + 1 ? [] : ids)),
  }));

  function evaluate(candidate) {
    const { entry, plans, blocked } = candidate;
    const units = entry.cards.map(({ fitUnits }) => fitUnits.find(({ id }) => !allocatedUnits.has(id)));
    if (units.some((unit) => !unit)) return null;
    const excluded = new Set([...blocked, ...allocatedRunes]);
    const matches = plans.map((plan) => matchPlan(plan, units, excluded, search, settings.minimumTeamCoverage)).filter(Boolean);
    return matches.sort((a, b) => rankFit(b, entry) - rankFit(a, entry))[0] ?? null;
  }

  function rankFit(fit, entry) {
    const reference = fit.referenceId && entry.collaborative?.find(({ counterId }) => counterId === fit.referenceId);
    const evidence = reference?.status === "proven" ? settings.evidenceBonus : 0;
    const trial = !isDefense && (fit.trialFirst || entry.trialFirst) ? settings.trialPenalty : 0;
    return fit.quality + (entry.tier === "main" ? settings.guidePriorityBonus : 0) + evidence - trial;
  }

  const picks = [];
  const fitted = eligible.flatMap((candidate) => {
    const fit = evaluate(candidate);
    return fit ? [{ ...candidate, fit }] : [];
  });
  // Refaça encaixes que disputam cópias. Só as defesas também disputam runas entre si.
  const remaining = [...fitted];
  const priority = ({ fit, entry }) => rankFit(fit, entry);
  while (remaining.length && picks.length < settings.limit) {
    remaining.sort((a, b) => priority(b) - priority(a));
    const candidate = remaining.shift();
    const { fit, entry } = candidate;
    const overlaps = fit.builds.some((build) => allocatedUnits.has(build.unitId) || build.runes.some(({ id }) => allocatedRunes.has(id)));
    if (overlaps) {
      const alternate = evaluate(candidate);
      if (alternate) remaining.push({ ...candidate, fit: alternate });
      continue;
    }
    for (const build of fit.builds) {
      allocatedUnits.add(build.unitId);
      if (isDefense) build.runes.forEach(({ id }) => allocatedRunes.add(id));
    }
    picks.push({ id: entry.id, fit });
  }
  return { picks, evaluated: eligible.filter(({ plans }) => plans.length).length };
}
