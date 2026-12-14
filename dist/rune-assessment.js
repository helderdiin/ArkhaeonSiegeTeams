const statKeys = ["hp", "atk", "def", "spd", "cr", "cd", "res", "acc"];
const wholePercent = new Set(["cr", "res", "acc"]);
export const statLabels = { hp: "HP", atk: "ATK", def: "DEF", spd: "SPD", cr: "CR", cd: "CD", res: "RES", acc: "ACC" };
const runeEffects = { 1: [0, false], 2: [0, true], 3: [1, false], 4: [1, true], 5: [2, false], 6: [2, true],
  8: [3, false], 9: [4, false], 10: [5, false], 11: [6, false], 12: [7, false] };
export const effectLabels = { 1: "HP", 2: "HP%", 3: "ATK", 4: "ATK%", 5: "DEF", 6: "DEF%",
  8: "SPD", 9: "CR", 10: "CD", 11: "RES", 12: "ACC" };
const wildcard = 25;
const slotOrder = [2, 4, 6, 1, 3, 5];
const beamWidth = 12;

// Com2uS set IDs and individual sheet bonuses. Siege policy lives in data/siege-rune-assessment.json.
const setDefinitions = [
  { id: 13, name: "Violent", pieces: 4 },
  { id: 3, name: "Swift", pieces: 4, bonus: ["spd", .25, true] },
  { id: 15, name: "Will", pieces: 2 },
  { id: 10, name: "Despair", pieces: 4 },
  { id: 5, name: "Rage", pieces: 4, bonus: ["cd", 40] },
  { id: 8, name: "Fatal", pieces: 4, bonus: ["atk", .35, true] },
  { id: 11, name: "Vampire", pieces: 4 },
  { id: 18, name: "Destroy", pieces: 2 },
  { id: 17, name: "Revenge", pieces: 2 },
  { id: 14, name: "Nemesis", pieces: 2 },
  { id: 16, name: "Shield", pieces: 2 },
  { id: 24, name: "Seal", pieces: 2 },
  { id: 4, name: "Blade", pieces: 2, bonus: ["cr", 12] },
  { id: 19, name: "Fight", pieces: 2 },
  { id: 1, name: "Energy", pieces: 2, bonus: ["hp", .15, true] },
  { id: 2, name: "Guard", pieces: 2, bonus: ["def", .15, true] },
  { id: 6, name: "Focus", pieces: 2, bonus: ["acc", 20] },
  { id: 7, name: "Endure", pieces: 2, bonus: ["res", 20] },
  { id: 20, name: "Determination", pieces: 2 },
  { id: 21, name: "Enhance", pieces: 2 },
  { id: 22, name: "Accuracy", pieces: 2 },
  { id: 23, name: "Tolerance", pieces: 2 },
];
const setsById = new Map(setDefinitions.map((set) => [set.id, set]));
const setsByName = new Map(setDefinitions.map((set) => [set.name, set]));

function compilePolicy(policy) {
  if (policy?.version !== 1 || !Number.isInteger(policy.minimumRuneLevel) || policy.minimumRuneLevel < 0) {
    throw new Error("Versão ou nível mínimo inválido na régua de runas.");
  }
  const scoring = policy.scoring;
  const fractions = [scoring?.weakestGoalWeight, scoring?.marginWeight, scoring?.secondBuildWeight];
  if (fractions.some((value) => !Number.isFinite(value) || value < 0 || value > 1)
      || !Number.isFinite(scoring?.marginLimit) || scoring.marginLimit <= 0
      || !Number.isFinite(scoring?.bands?.strong) || !Number.isFinite(scoring?.bands?.developing)
      || scoring.bands.developing < 0 || scoring.bands.strong > 5 || scoring.bands.strong < scoring.bands.developing) {
    throw new Error("Pesos, margem ou faixas inválidos na régua de runas.");
  }
  if (!Array.isArray(policy.assessments) || !policy.assessments.length) {
    throw new Error("A régua precisa ter pelo menos uma avaliação.");
  }

  const profiles = new Map();
  for (const [id, profile] of Object.entries(policy.profiles ?? {})) {
    const base = statKeys.map((key) => profile.reference?.baseStats?.[key]);
    const goals = profile.goals;
    if (!profile.name?.trim() || !profile.reference?.name?.trim()
        || base.some((value) => !Number.isFinite(value) || value < 0)
        || !Array.isArray(goals) || !goals.length || new Set(goals.map(({ stat }) => stat)).size !== goals.length
        || goals.some(({ stat, target, weight }) => !statKeys.includes(stat)
          || !Number.isFinite(target) || target <= 0 || (wholePercent.has(stat) && target > 100)
          || !Number.isFinite(weight) || weight <= 0)) {
      throw new Error(`Perfil de runas inválido: ${id}.`);
    }
    const totalWeight = goals.reduce((sum, { weight }) => sum + weight, 0);
    profiles.set(id, { name: profile.name, reference: profile.reference.name, base, scoring,
      goals: goals.map(({ stat, target, weight }) => ({ stat, target, weight: weight / totalWeight })) });
  }

  const assessments = policy.assessments.map(({ set, profile, featured, combinations }) => {
    const definition = setsByName.get(set);
    if (!definition || !profiles.has(profile) || !Array.isArray(combinations) || !combinations.length) {
      throw new Error(`Set, perfil ou combinações inválidos na avaliação de ${set}.`);
    }
    const resolved = combinations.map((names) => {
      const pair = Array.isArray(names) ? names.map((name) => setsByName.get(name)) : [];
      if (pair.some((entry) => !entry) || !pair.includes(definition)
          || pair.reduce((pieces, entry) => pieces + entry.pieces, 0) !== slotOrder.length) {
        throw new Error(`A combinação de ${set} precisa incluir esse set e completar seis runas.`);
      }
      return pair;
    });
    return { set: definition, profile, featured: featured === true, combinations: resolved };
  });

  return { scoring, profiles, assessments, minimumRuneLevel: policy.minimumRuneLevel };
}

export function runeBonuses(rune, base) {
  const stats = Array(statKeys.length).fill(0);
  function add([type, value, , grind = 0], secondary = false) {
    const effect = runeEffects[type];
    if (!effect) return;
    const [index, percentage] = effect;
    const total = value + (secondary ? grind : 0);
    stats[index] += percentage ? base[index] * total / 100 : total;
  }
  add(rune.main ?? []);
  add(rune.innate ?? []);
  for (const effect of rune.substats ?? []) add(effect, true);
  return stats;
}

export function describeRuneForLookup(rune) {
  if (!rune) return null;

  function describeEffect([type, value, , grind = 0] = [], includeGrind = false) {
    const effect = runeEffects[type];
    if (!effect || !Number.isFinite(value)) return null;
    const [index, percentBonus] = effect;
    return {
      stat: statLabels[statKeys[index]],
      value: value + (includeGrind ? grind : 0),
      percent: percentBonus || index >= 4,
    };
  }

  // SWEX uses the rune's star count plus 10 for Ancient runes.
  const grade = rune.class;
  const ancient = Number.isInteger(grade) && grade >= 11 && grade <= 16;
  const stars = ancient ? grade - 10 : grade;
  const hasType = Number.isInteger(stars) && stars >= 1 && stars <= 6;
  return {
    ancient: hasType ? ancient : null,
    stars: hasType ? stars : null,
    main: describeEffect(rune.main),
    innate: describeEffect(rune.innate),
    substats: (rune.substats ?? []).map((effect) => describeEffect(effect, true)).filter(Boolean),
  };
}

function displayedStat(key, total) {
  const value = Math.max(0, Math.ceil(total - 1e-9));
  return wholePercent.has(key) ? Math.min(100, value) : value;
}

function addSetBonus(stats, base, set, count = 1) {
  if (!set.bonus) return;
  const [stat, amount, percentage] = set.bonus;
  const index = statKeys.indexOf(stat);
  stats[index] += count * (percentage ? amount * base[index] : amount);
}

export function inspectRuneLoadout(unit, runeIds, runesById) {
  const runes = [...new Set(runeIds)].map((id) => runesById[id]).filter(Boolean);
  const equipped = new Set(runes.map((rune) => rune.slot_no).filter((slot) => slotOrder.includes(slot))).size;
  const base = unitRuneBase(unit);
  if (equipped !== slotOrder.length || runes.length !== equipped || !base.every(Number.isFinite)) return { equipped, stats: null, sets: [], uncertainSet: false };

  const counts = new Map();
  const bonus = Array(statKeys.length).fill(0);
  for (const rune of runes) {
    counts.set(rune.set_id, (counts.get(rune.set_id) ?? 0) + 1);
    runeBonuses(rune, base).forEach((value, index) => { bonus[index] += value; });
  }
  const oneShort = setDefinitions.filter((set) => (counts.get(set.id) ?? 0) % set.pieces === set.pieces - 1);
  const hasWildcard = counts.get(wildcard) === 1;
  const uncertainSet = hasWildcard && oneShort.length > 1;
  if (hasWildcard && oneShort.length === 1) counts.set(oneShort[0].id, counts.get(oneShort[0].id) + 1);
  const sets = setDefinitions.flatMap((set) => {
    const count = Math.floor((counts.get(set.id) ?? 0) / set.pieces);
    if (!count) return [];
    addSetBonus(bonus, base, set, count);
    return Array(count).fill(set.name);
  });
  const stats = Object.fromEntries(statKeys.map((key, index) => {
    const value = displayedStat(key, base[index] + bonus[index]);
    return [key, { total: value, bonus: value - base[index] }];
  }));
  return { equipped, stats, sets, uncertainSet };
}

function unitRuneBase(unit) {
  const raw = unit.baseStats ?? {};
  return [raw.con * 15, raw.atk, raw.def, raw.spd, raw.critical_rate, raw.critical_damage, raw.resist, raw.accuracy];
}

function assess(stats, goals, scoring) {
  let mean = 0;
  let lowest = 1;
  let headroom = 0;
  let headroomWeight = 0;
  for (const goal of goals) {
    const ratio = (stats[goal.index] + goal.base) / goal.target;
    const attainment = Math.min(1, ratio);
    mean += attainment * goal.weight;
    lowest = Math.min(lowest, attainment);
    if (goal.headroom) {
      headroom += Math.max(0, Math.min(1, (ratio - 1) / scoring.marginLimit)) * goal.weight;
      headroomWeight += goal.weight;
    }
  }
  const coverage = (1 - scoring.weakestGoalWeight) * mean + scoring.weakestGoalWeight * lowest;
  const marginWeight = headroomWeight ? scoring.marginWeight : 0;
  const margin = headroomWeight ? marginWeight * (headroom / headroomWeight) * lowest : 0;
  const quality = (1 - marginWeight) * coverage + margin;
  return { quality, rank: quality + mean * .001 };
}

function prepareRole(role, eligible) {
  const goals = role.goals.map(({ stat: key, target, weight }) => {
    const index = statKeys.indexOf(key);
    return { key, index, target, weight, base: index < 4 ? 0 : role.base[index], headroom: !wholePercent.has(key) };
  });
  const pools = new Map();
  for (const entry of eligible) {
    const { rune } = entry;
    const allowedMain = role.mainStats?.[rune.slot_no];
    if (allowedMain && !allowedMain.includes(rune.main[0])) continue;
    const key = `${rune.set_id}:${rune.slot_no}`;
    const stats = runeBonuses(rune, role.base);
    const priority = goals.reduce((sum, goal) => sum + stats[goal.index] / goal.target * goal.weight, 0);
    if (!pools.has(key)) pools.set(key, []);
    pools.get(key).push({ ...entry, stats, priority });
  }
  for (const items of pools.values()) items.sort((a, b) => b.priority - a.priority || a.id.localeCompare(b.id));
  return { ...role, goals, pools };
}

function slotCandidates(role, setId, slot, excluded) {
  const pool = role.pools.get(`${setId}:${slot}`) ?? [];
  const available = pool.filter((entry) => !excluded.has(entry.id));
  const selected = new Set(available.slice(0, 10));
  for (const { index } of role.goals) {
    const specialist = available.reduce((best, current) => !best || current.stats[index] > best.stats[index] ? current : best, null);
    if (specialist) selected.add(specialist);
  }
  return [...selected];
}

function keepCandidate(buckets, candidate) {
  const key = `${candidate.remaining.join(":")}:${candidate.wildcard}`;
  if (!buckets.has(key)) buckets.set(key, []);
  const bucket = buckets.get(key);
  if (bucket.length === beamWidth && candidate.rank <= bucket.at(-1).rank) return;
  const index = bucket.findIndex((other) => candidate.rank > other.rank);
  if (index < 0) bucket.push(candidate);
  else bucket.splice(index, 0, candidate);
  if (bucket.length > beamWidth) bucket.pop();
}

function searchBuilds(role, combination, excluded, limit = 1, maxSpeed = Infinity) {
  const counts = new Map();
  const initial = Array(statKeys.length).fill(0);
  for (const set of combination) {
    counts.set(set.id, (counts.get(set.id) ?? 0) + set.pieces);
    addSetBonus(initial, role.base, set);
  }
  const ids = [...counts.keys()];
  let states = [{ stats: initial, remaining: [...counts.values()], used: [], wildcard: false }];
  for (const slot of slotOrder) {
    const candidates = ids.map((id) => slotCandidates(role, id, slot, excluded));
    const wildcards = slotCandidates(role, wildcard, slot, excluded);
    const buckets = new Map();
    for (const state of states) {
      state.remaining.forEach((pieces, index) => {
        if (!pieces) return;
        const options = state.wildcard ? candidates[index] : [...candidates[index], ...wildcards];
        for (const entry of options) {
          const remaining = [...state.remaining];
          remaining[index]--;
          const stats = state.stats.map((value, stat) => value + entry.stats[stat]);
          if (displayedStat("spd", role.base[3] + stats[3]) > maxSpeed) continue;
          const { rank } = assess(stats, role.goals, role.scoring);
          keepCandidate(buckets, {
            stats, remaining, rank,
            used: [...state.used, entry], wildcard: state.wildcard || entry.rune.set_id === wildcard,
          });
        }
      });
    }
    states = [...buckets.values()].flat();
    if (!states.length) return [];
  }
  return states.sort((a, b) => b.rank - a.rank).slice(0, limit).map((state) => describeBuild(role, state, combination));
}

function describeBuild(role, chosen, combination) {
  const bonuses = chosen.stats.map((value, index) => displayedStat(statKeys[index], value + (index < 4 ? 0 : role.base[index])));
  const roundedGoals = role.goals.map((goal) => ({ ...goal, base: 0 }));
  const { quality } = assess(bonuses, roundedGoals, role.scoring);
  return {
    quality,
    sets: combination.map(({ name }) => name),
    speed: role.base[3] + bonuses[3],
    stats: Object.fromEntries(statKeys.map((key, index) => [key, bonuses[index]])),
    runes: chosen.used.map(({ id, rune, stats }) => ({ ...runePiece(id, rune), speed: stats[3] }))
      .sort((a, b) => a.slot - b.slot),
  };
}

function runePiece(id, rune) {
  return {
    id, slot: rune.slot_no, set: setsById.get(rune.set_id)?.name ?? (rune.set_id === wildcard ? "Intangible" : "Set desconhecido"),
    main: effectLabels[rune.main?.[0]] ?? "—", level: rune.upgrade_curr,
  };
}

export function describeSavedRuneBuild(unit, runeIds, inventory) {
  const ids = [...new Set(runeIds.map(String))].filter((id) => inventory[id]);
  const loadout = inspectRuneLoadout(unit, ids, inventory);
  if (!loadout.stats) return null;
  if (ids.some((id) => !runeEffects[inventory[id].main?.[0]] || !Number.isFinite(inventory[id].main[1]))) return null;
  return {
    sets: loadout.sets,
    speed: loadout.stats.spd.total,
    stats: Object.fromEntries(statKeys.map((key, index) => [key, loadout.stats[key][index < 4 ? "bonus" : "total"]])),
    runes: ids.map((id) => runePiece(id, inventory[id])).sort((a, b) => a.slot - b.slot),
  };
}

function findBuild(role, combination, excluded = new Set()) {
  return searchBuilds(role, combination, excluded)[0] ?? null;
}

function eligibleRunes(runesById, minimumRuneLevel) {
  return Object.entries(runesById).flatMap(([id, rune]) => (
    /^\d+$/.test(id) && rune && Number.isInteger(rune.upgrade_curr) && rune.upgrade_curr >= minimumRuneLevel
      && slotOrder.includes(rune.slot_no) && runeEffects[rune.main?.[0]]
      && Number.isFinite(rune.main[1]) && (setsById.has(rune.set_id) || rune.set_id === wildcard)
      ? [{ id, rune }] : []
  ));
}

export function createTeamRuneSearch(runesById, minimumRuneLevel) {
  const eligible = eligibleRunes(runesById, minimumRuneLevel);
  const prepared = new Map();
  const scoring = { weakestGoalWeight: 0.45, marginWeight: 0.1, marginLimit: 0.25 };

  return function search(unit, role, excluded, maxSpeed) {
    const base = unitRuneBase(unit);
    if (!base.every(Number.isFinite)) return [];
    const key = `${role.key}:${base.join(":")}`;
    if (!prepared.has(key)) {
      prepared.set(key, prepareRole({ base, goals: role.goals, mainStats: role.mainStats, scoring }, eligible));
    }
    const options = role.combinations.flatMap((names) => searchBuilds(
      prepared.get(key), names.map((name) => setsByName.get(name)), excluded, 3, maxSpeed,
    ));
    const seen = new Set();
    return options.sort((a, b) => b.quality - a.quality).filter(({ runes, stats }) => {
      if (role.goals.some(({ stat, floor }) => stats[stat] < floor)) return false;
      const ids = runes.map(({ id }) => id).join(":");
      if (seen.has(ids)) return false;
      seen.add(ids);
      return true;
    }).slice(0, 6);
  };
}

export function isRuneCombination(names) {
  return Array.isArray(names) && names.reduce((total, name) => total + (setsByName.get(name)?.pieces ?? NaN), 0) === slotOrder.length;
}

export function assessRuneSets(runesById, policy) {
  const { scoring, profiles, assessments, minimumRuneLevel } = compilePolicy(policy);
  const eligible = eligibleRunes(runesById, minimumRuneLevel);
  const inventory = new Map();
  for (const { rune } of eligible) inventory.set(rune.set_id, (inventory.get(rune.set_id) ?? 0) + 1);
  const roles = new Map();
  const examined = new Map();
  const results = assessments.map(({ set, profile, featured, combinations }) => {
    if (!roles.has(profile)) roles.set(profile, prepareRole(profiles.get(profile), eligible));
    const role = roles.get(profile);
    let best = null;
    let pair = combinations[0];
    for (const combination of combinations) {
      const key = `${profile}:${combination.map(({ id }) => id).join(":")}`;
      if (!examined.has(key)) examined.set(key, findBuild(role, combination));
      best = examined.get(key);
      if (best) {
        pair = combination;
        break;
      }
    }
    const second = best ? findBuild(role, pair, new Set(best.runes.map(({ id }) => id))) : null;
    const weight = scoring.secondBuildWeight;
    const score = best ? Math.round(50 * ((1 - weight) * best.quality + weight * (second?.quality ?? 0))) / 10 : 0;
    const name = pair.every((entry) => entry === set) ? `${pair.length}× ${set.name}` : pair.map((entry) => entry.name).join(" + ");
    return { set: set.name, role: role.name, reference: role.reference, targets: role.goals, featured,
      eligible: inventory.get(set.id) ?? 0, pair: name, score, best, second };
  });
  return { eligible: eligible.length, intangible: inventory.get(wildcard) ?? 0, sets: results, minimumRuneLevel, scoring };
}
