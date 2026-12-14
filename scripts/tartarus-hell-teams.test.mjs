import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { prepareTartarusTeams, rankTartarusTeams } from "../dist/swex-tartarus.js";
import { createTartarusBuildSearch, fitTartarusArtifacts, tartarusEquipmentSlots } from "../dist/tartarus-build-fit.js";

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const catalog = read("../dist/data/monsters.json");
const knowledge = read("../dist/data/tartarus-hell-teams.json");
const builds = read("../dist/data/tartarus-hell-builds.json");
const [leos, kotos, guilles, tartarus] = prepareTartarusTeams(catalog, knowledge, builds);
const byId = new Map(catalog.monsters.map((monster) => [monster.id, monster]));
const baseStats = { con: 1000, atk: 800, def: 800, spd: 100, critical_rate: 15, critical_damage: 50, resist: 15, accuracy: 0 };

function profileWith(monsterIds) {
  const monstersById = Object.fromEntries(monsterIds.map((monsterId, index) => [index, {
    masterId: byId.get(monsterId).externalIds.com2us,
    unit_level: 40,
    class: 6,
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
      for (const [index, alternatives] of team.buildMonsters.entries()) {
        for (const { id } of alternatives) {
          const guide = team.builds[index][id];
          assert.ok(guide.runes.combinations.length && guide.role && guide.main && guide.lines.length);
          assert.ok(guide.references.every(({ url }) => new URL(url).protocol === "https:"));
        }
      }
      assert.ok(team.sources.length > 0);
      assert.ok(team.sources.every(({ url }) => new URL(url).protocol === "https:"));
    }
  }
});

test("Labirinto pode reaproveitar runas de uma composição em outra, sem repetir dentro do time", () => {
  const { guide } = tartarusEquipmentSlots(rankTartarusTeams(leos, null).find(({ id }) => id === "frodo"))[1];
  const rune = (slot, main, set, power) => ({
    slot_no: slot, set_id: set, main: [main, power], substats: [[9, 12]], upgrade_curr: 15,
  });
  const mains = [3, 4, 5, 10, 1, 4];
  const inventory = Object.fromEntries(mains.flatMap((main, index) => {
    const slot = index + 1;
    const set = slot <= 4 ? 11 : 4;
    return [[slot, rune(slot, main, set, 50)], [slot + 6, rune(slot, main, set, 40)], [slot + 12, rune(slot, 11, set, 99)]];
  }));
  const solve = createTartarusBuildSearch(inventory, builds.minimumRuneLevel);
  const unit = { id: "1", baseStats };
  const firstComp = solve([{ guide, unit }, { guide, unit: { ...unit, id: "2" } }, { guide, unit: null }], []);
  const secondComp = solve([{ guide, unit }], []);
  const runeIds = firstComp.filter(Boolean).flatMap(({ runes }) => runes.map(({ id }) => id));
  assert.equal(runeIds.length, 12);
  assert.equal(new Set(runeIds).size, 12);
  assert.equal(firstComp[2], null);
  assert.ok(firstComp.slice(0, 2).every((build) => build.sets.includes("Vampire") && build.runes[3].main === "CD"));
  assert.ok(secondComp[0].runes.every(({ id }) => runeIds.includes(id)));

  const saved = {
    guide, unit: { ...unit, id: "2" },
    presetEquipment: { runeIds: [7, 8, 9, 10, 11, 12] },
  };
  const withPreset = solve([{ guide, unit }, saved], []);
  assert.deepEqual(withPreset[1].runes.map(({ id }) => id), ["7", "8", "9", "10", "11", "12"]);
  assert.deepEqual(withPreset[0].runes.map(({ id }) => id), ["1", "2", "3", "4", "5", "6"]);
  assert.ok(solve([saved], [{ slot: 0, set: "Vampire" }])[0]);
});

test("Labirinto distribui artefatos por compatibilidade e repete a recomendação em outra composição", () => {
  const policy = read("../dist/data/siege-artifact-assessment.json");
  const { guide } = tartarusEquipmentSlots(rankTartarusTeams(leos, null).find(({ id }) => id === "racuni"))[3];
  const carriers = [
    { guide, unit: { id: "1", class: 6, attribute: 2, masterId: 100 } },
    { guide, unit: { id: "2", class: 6, attribute: 2, masterId: 100 } },
    { guide, unit: { id: "3", class: 5, attribute: 2, masterId: 100 } },
  ];
  const artifact = (type, restriction, amount) => ({
    type, attribute: restriction, unit_style: restriction, main: [100, 1500], substats: [[406, amount]], level: 15,
  });
  const inventory = {
    1: artifact(1, 2, 18), 2: artifact(1, 98, 12), 3: artifact(2, 4, 18), 4: artifact(2, 98, 12), 5: artifact(1, 1, 23),
  };
  const firstComp = fitTartarusArtifacts(carriers, inventory, policy, { 100: 4 });
  const secondComp = fitTartarusArtifacts(carriers.slice(0, 1), inventory, policy, { 100: 4 });
  const ids = (picks) => picks.flatMap(({ pieces }) => pieces.filter(Boolean).map(({ id }) => id)).sort();
  assert.deepEqual(ids(firstComp), ["1", "2", "3", "4"]);
  assert.deepEqual(ids(secondComp), ["1", "3"]);
  assert.ok(firstComp.every(({ focus }) => focus.includes(406)));

  inventory[6] = { ...artifact(1, 2, 6), level: 9 };
  const withPreset = fitTartarusArtifacts([
    carriers[0], { ...carriers[1], presetEquipment: { artifactIds: [6, 4] } },
  ], inventory, policy, { 100: 4 });
  assert.deepEqual(withPreset.map(({ pieces }) => pieces.map(({ id }) => id)), [["1", "3"], ["6", "4"]]);
});

test("encaixa pré-sets de Boss por cópia do monstro, sem misturar decks nem usar outros modos", () => {
  const profile = profileWith(["chow", "baleygr", "kaki", "shaina", "riley", "taranys", "riley", "eladriel", "bastet", "darion-light", "brandia"]);
  const row = (unitId, id) => ({ unitId, runeIds: [id], artifactIds: [id] });
  const deck = (deckType, sequence, unitIds, equipment) => ({ deckType, sequence, unitIds, equipment });
  profile.deckPresets = [
    deck(6, 1, [1, 2, 3, 4, 5], [row(4, 61)]),
    deck(11, 1, [1, 2, 3, 5], [row(5, 111)]),
    deck(11, 3, [6, 2, 1, 5, 3], [row(6, 113)]),
    deck(11, 5, [8, 9, 7, 4, 10], [row(4, 115)]),
  ];
  const [guillesFit] = rankTartarusTeams(guilles, profile);
  assert.equal(guillesFit.id, "baleygr-taranys");
  assert.equal(guillesFit.exact, true);
  assert.equal(guillesFit.slots[3].unit.id, "6");
  assert.deepEqual(guillesFit.slots[3].presetEquipment, row(6, 113));
  assert.equal(guillesFit.slots[4].presetEquipment, undefined);

  const [tartarusFit] = rankTartarusTeams(tartarus, profile, { count: 3, kotos: true });
  assert.equal(tartarusFit.id, "bastet-brandia");
  assert.equal(tartarusFit.slots[3].unit.id, "4");
  assert.deepEqual(tartarusFit.slots[3].presetEquipment, row(4, 115));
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
