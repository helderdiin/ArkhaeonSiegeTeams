import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { prepareTartarusTeams, rankTartarusTeams } from "../dist/swex-tartarus.js";

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const catalog = read("../dist/data/monsters.json");
const knowledge = read("../dist/data/tartarus-hell-teams.json");
const [leos, kotos, guilles, tartarus] = prepareTartarusTeams(catalog, knowledge);
const byId = new Map(catalog.monsters.map((monster) => [monster.id, monster]));
const baseStats = { con: 1000, atk: 800, def: 800, spd: 100, critical_rate: 15, critical_damage: 50, resist: 15, accuracy: 0 };

function profileWith(monsterIds) {
  const monstersById = Object.fromEntries(monsterIds.map((monsterId, index) => [index, {
    masterId: byId.get(monsterId).externalIds.com2us,
    unit_level: 40,
    runeIds: [],
    baseStats,
  }]));
  return { monstersById, runesById: {} };
}

test("oferece três times com cinco slots e fontes por chefe, antes de importar o JSON", () => {
  for (const boss of [leos, kotos, guilles, tartarus]) {
    assert.equal(boss.teams.length, 3);
    const ranked = rankTartarusTeams(boss, null);
    assert.deepEqual(ranked.map(({ name }) => name), boss.teams.map(({ name }) => name));
    for (const team of ranked) {
      assert.equal(team.slots.length, 5);
      assert.ok(team.slots.every(({ state }) => state === "reference"));
      assert.ok(team.sources.length > 0);
      assert.ok(team.sources.every(({ url }) => new URL(url).protocol === "https:"));
    }
  }
});

test("aceita o equivalente de collab, exige a forma 2A e não conta a mesma cópia duas vezes", () => {
  const profile = profileWith(["galleon", "silver-tail", "teshar", "icaru", "icaru-water"]);
  const [team] = rankTartarusTeams(leos, profile);
  assert.match(team.name, /Frodo/);
  assert.equal(team.slots[1].form.id, "silver-tail");
  assert.equal(team.owned, 4);
  assert.deepEqual(team.slots.slice(3).map(({ state }) => state), ["owned", "awakening"]);

  delete profile.monstersById[4];
  assert.equal(rankTartarusTeams(leos, profile)[0].slots[4].state, "missing");
});

test("usa a alternativa de líder e confere Vampire e CR na cópia 2A do Nickel", () => {
  const profile = profileWith(["talc", "icaru", "icaru", "icaru", "nickel"]);
  const nickel = profile.monstersById[4];
  nickel.runeIds = [1, 2, 3, 4, 5, 6];
  for (const id of nickel.runeIds) profile.runesById[id] = { slot_no: id, set_id: id <= 4 ? 11 : 2 };
  profile.runesById[5].main = [9, 69];
  const [team] = rankTartarusTeams(kotos, profile);
  assert.equal(team.slots[0].monster.id, "talc");
  assert.equal(team.owned, 5);
  assert.deepEqual(team.slots[4].met, ["Vampire"]);
  assert.deepEqual(team.slots[4].adjustments, ["84% CR de 85%"]);

  profile.runesById[5].main = [9, 70];
  assert.deepEqual(rankTartarusTeams(kotos, profile)[0].slots[4].met, ["Vampire", "85% CR"]);
});

test("prioriza o cenário de Tartarus antes de comparar inventário e builds", () => {
  const profile = profileWith(["bastet", "darion-light", "eladriel", "riley", "brandia"]);
  const [afterKotos, ...others] = rankTartarusTeams(tartarus, profile, { count: 1, kotos: true });
  assert.match(afterKotos.name, /Theomars/);
  assert.ok(afterKotos.scenarioFits && others.every(({ scenarioFits }) => !scenarioFits));
  const [allDown] = rankTartarusTeams(tartarus, profile, { count: 3, kotos: true });
  assert.match(allDown.name, /Bastet/);
  assert.equal(allDown.owned, 5);
  assert.ok(rankTartarusTeams(tartarus, profile, { count: 0 }).every(({ scenarioFits }) => !scenarioFits));
});
