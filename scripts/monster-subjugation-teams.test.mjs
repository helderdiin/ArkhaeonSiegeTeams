import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { prepareTartarusTeams, rankTartarusTeams } from "../dist/swex-tartarus.js";
import { createTartarusBuildSearch, tartarusEquipmentSlots } from "../dist/tartarus-build-fit.js";

const read = (name) => JSON.parse(readFileSync(new URL(`../dist/data/${name}.json`, import.meta.url)));
const catalog = read("monsters");
const knowledge = read("monster-subjugation-teams");
const builds = read("monster-subjugation-builds");
const [fire, water, wind, slime] = prepareTartarusTeams(catalog, knowledge, builds);
const baseStats = { con: 1000, atk: 800, def: 800, spd: 100, critical_rate: 15, critical_damage: 50, resist: 15, accuracy: 0 };
const unit = (id, fields) => ({
  masterId: catalog.monsters.find((monster) => monster.id === id).externalIds.com2us,
  unit_level: 40, class: 6, runeIds: [], baseStats, ...fields,
});

test("tem referências com builds completas por fase e prioriza o elemento do Rei Slime", () => {
  for (const stage of [fire, water, wind, slime]) {
    const teams = rankTartarusTeams(stage, null);
    assert.equal(teams.length, stage === slime ? 4 : 3);
    assert.equal(new Set(teams.map(({ id }) => id)).size, teams.length);
    for (const team of teams) {
      assert.equal(team.slots.length, 5);
      assert.ok(team.sources.length && team.sources.every(({ url }) => new URL(url).protocol === "https:"));
      assert.ok(tartarusEquipmentSlots(team).every(({ guide }) =>
        guide.runes.combinations.length && guide.runes.goals.length && guide.lines.length));
    }
  }
  const windSlime = rankTartarusTeams(slime, null, { element: "wind" });
  assert.ok(windSlime.find(({ id }) => id === "slime-frigate").scenarioFits);
  assert.equal(windSlime.find(({ id }) => id === "slime-ardella").scenarioFits, false);
  const waterSlime = rankTartarusTeams(slime, null, { element: "water" });
  assert.equal(waterSlime[0].id, "slime-ardella");
  assert.deepEqual(waterSlime.filter(({ scenarioFits }) => scenarioFits).map(({ id }) => id), ["slime-ardella", "slime-woosa"]);
});

test("o pré-set de Fogo completo não passa na frente da referência específica de Água", () => {
  const saved = ["baleygr", "riley", "kaki", "raoq", "verdehile"];
  const monstersById = Object.fromEntries(saved.map((id, index) => [index + 1, unit(id)]));
  const profile = { monstersById, runesById: {},
    deckPresets: [{ deckType: 27, sequence: 1001, unitIds: [1, 2, 3, 4, 5], leaderUnitId: 2 }] };
  assert.equal(rankTartarusTeams(slime, profile)[0].id, "slime-baleygr");
  const teams = rankTartarusTeams(slime, profile, { element: "water" });
  assert.equal(teams[0].id, "slime-ardella");
  assert.equal(teams[0].owned, 1);
  const baleygr = teams.find(({ id }) => id === "slime-baleygr");
  assert.equal(baleygr.exact, true);
  assert.equal(baleygr.scenarioFits, false);

  const readyForWater = { ...profile, monstersById: { ...monstersById,
    6: unit("hraesvelg"), 7: unit("woosa"), 8: unit("sabrina"), 9: unit("talia"), 10: unit("melissa"),
  } };
  const [best] = rankTartarusTeams(slime, readyForWater, { element: "water" });
  assert.equal(best.id, "slime-woosa");
  assert.equal(best.trained, 5);
});

test("usa as peças da cópia salva no pré-set daquela fase e ignora a ficha normal", () => {
  const runes = (start, set, speed) => Object.fromEntries([3, 8, 5, 10, 1, 4].map((main, index) => [
    start + index, { slot_no: index + 1, set_id: index < 4 ? set : 4, main: [main, 35], substats: [[8, speed]], upgrade_curr: 15 },
  ]));
  const runesById = { ...runes(30, 3, 30), ...runes(40, 8, 10), ...runes(50, 13, 12), ...runes(60, 11, 14) };
  const gear = (unitId, start) => ({
    unitId, runeIds: Array.from({ length: 6 }, (_, i) => start + i), artifactIds: [start + 1000],
  });
  const preset = (deckType, sequence, unitId, start) => ({
    deckType, sequence, unitIds: [unitId], leaderUnitId: unitId, equipment: [gear(unitId, start)],
  });
  const profile = {
    monstersById: {
      1: unit("hraesvelg", { runeIds: gear(1, 30).runeIds }),
      2: unit("hraesvelg", { runeIds: gear(2, 30).runeIds }),
    },
    runesById,
    deckPresets: [preset(11, 1, 1, 30), preset(27, 101, 2, 40), preset(27, 201, 1, 50), preset(27, 301, 2, 60)],
  };
  for (const [stage, teamId, copyId, start] of [
    [fire, "fire-icaru", "1", 50], [water, "water-lushen", "2", 40], [wind, "wind-astar", "2", 60],
  ]) {
    const team = rankTartarusTeams(stage, profile).find(({ id }) => id === teamId);
    const slots = tartarusEquipmentSlots(team);
    assert.equal(slots[0].unit.id, copyId);
    assert.deepEqual(slots[0].presetEquipment, gear(Number(copyId), start));
    const [fit] = createTartarusBuildSearch(runesById, 12)(slots, [], team.speedTiers);
    assert.deepEqual(fit.runes.map(({ id }) => Number(id)), gear(Number(copyId), start).runeIds);
  }
  const unsaved = rankTartarusTeams(fire, { ...profile, deckPresets: [] }).find(({ id }) => id === "fire-icaru");
  assert.equal(unsaved.slots[0].presetEquipment, undefined);
  assert.deepEqual(unsaved.slots[0].training, []);
});

test("usa Celine de 5 estrelas na passiva e preserva a build de Boss mesmo abaixo da meta do guia", () => {
  const artifactIds = [101, 102];
  const runeIds = [10, 11, 12, 13, 14, 15];
  const runesById = Object.fromEntries(runeIds.map((id, index) => [id, {
    slot_no: index + 1, set_id: index < 4 ? 5 : 15, main: [4, 40], upgrade_curr: 9,
  }]));
  const profile = { monstersById: { 1: unit("celine", { class: 5, unit_level: 35 }), 2: unit("baleygr") }, runesById,
    deckPresets: [{ deckType: 27, sequence: 1001, unitIds: [2], equipment: [{ unitId: 2, runeIds, artifactIds }] }] };
  const wave = rankTartarusTeams(fire, profile).find(({ id }) => id === "fire-celine");
  assert.equal(tartarusEquipmentSlots(wave)[4].unit.id, "1");
  const boss = rankTartarusTeams(slime, profile).find(({ id }) => id === "slime-baleygr");
  const [baleygr] = createTartarusBuildSearch(runesById, 12)(tartarusEquipmentSlots(boss), boss.checks);
  assert.equal(baleygr.stats.cr, 15);
  assert.deepEqual(baleygr.runes.map(({ id }) => Number(id)), runeIds);
});
