import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { assessRuneSets, describeRuneForLookup, runeBonuses } from "../dist/rune-assessment.js";

const policy = JSON.parse(readFileSync(new URL("../dist/data/siege-rune-assessment.json", import.meta.url), "utf8"));

test("converte stats percentuais pela base e soma somente o grind de cada substat", () => {
  const rune = {
    main: [2, 60], innate: [6, 10],
    substats: [[8, 24, 1, 5], [2, 10, 1, 7], [11, 8, 0, 0]],
  };
  assert.deepEqual(runeBonuses(rune, [10000, 500, 600, 110, 15, 50, 15, 0]), [7700, 0, 60, 29, 0, 0, 8, 0]);
});

test("identifica Ancient e descreve principal, inato e substats como aparecem na runa", () => {
  const data = {
    class: 16,
    main: [6, 63],
    innate: [5, 19],
    substats: [[8, 7, 0, 5], [2, 16, 1, 9], [9, 15, 0, 0], [1, 590, 0, 471]],
  };
  assert.deepEqual(describeRuneForLookup(data), {
    ancient: true,
    stars: 6,
    main: { stat: "DEF", value: 63, percent: true },
    innate: { stat: "DEF", value: 19, percent: false },
    substats: [
      { stat: "SPD", value: 12, percent: false },
      { stat: "HP", value: 25, percent: true },
      { stat: "CR", value: 15, percent: true },
      { stat: "HP", value: 1061, percent: false },
    ],
  });
  assert.equal(describeRuneForLookup({ ...data, class: 6 }).ancient, false);
  assert.equal(describeRuneForLookup({ ...data, class: undefined }).ancient, null);
  assert.equal(describeRuneForLookup({ ...data, innate: [0, 0] }).innate, null);
});

function swiftBuild(offset, speed) {
  return Object.fromEntries([3, 3, 25, 3, 15, 15].map((setId, index) => [
    String(offset + index + 1),
    { set_id: setId, slot_no: index + 1, upgrade_curr: 15, main: [8, speed] },
  ]));
}

const swiftResult = (runes, rules = policy) => assessRuneSets(runes, rules).sets.find(({ set }) => set === "Swift");

test("fecha Swift + Will com uma Intangible e arredonda o bônus de SPD no fim", () => {
  const result = swiftResult(swiftBuild(0, 10));
  assert.equal(result.pair, "Swift + Will");
  assert.equal(result.best.stats.spd, 86);
  assert.deepEqual(result.best.runes.map(({ slot }) => slot), [1, 2, 3, 4, 5, 6]);
  assert.equal(result.best.runes.filter(({ set }) => set === "Intangible").length, 1);
  assert.equal(result.second, null);
});

test("a segunda build exclui todas as runas usadas pela primeira", () => {
  const result = swiftResult({ ...swiftBuild(0, 12), ...swiftBuild(10, 10) });
  assert.equal(result.best.stats.spd, 98);
  assert.equal(result.second.stats.spd, 86);
  assert.equal(new Set([...result.best.runes, ...result.second.runes].map(({ id }) => id)).size, 12);
});

test("marca o set incompleto quando precisaria de duas Intangible ou de uma runa abaixo de +12", () => {
  const runes = swiftBuild(0, 10);
  runes["2"].set_id = 25;
  assert.equal(swiftResult(runes).best, null);
  runes["2"].set_id = 3;
  runes["2"].upgrade_curr = 11;
  assert.equal(swiftResult(runes).score, 0);
});

test("a régua pode trocar a referência, as metas e o peso da segunda build", () => {
  const rules = structuredClone(policy);
  rules.profiles.opener.reference.name = "Referência de teste";
  rules.profiles.opener.reference.baseStats.spd = 120;
  rules.profiles.opener.goals = [{ stat: "spd", target: 90, weight: 100 }];
  rules.scoring.secondBuildWeight = 0;
  rules.scoring.marginWeight = 0;
  const result = swiftResult(swiftBuild(0, 10), rules);
  assert.equal(result.reference, "Referência de teste");
  assert.equal(result.best.stats.spd, 90);
  assert.equal(result.targets[0].target, 90);
  assert.equal(result.score, 5);
});

test("aceita dois perfis para um set e permite combinações de três sets de duas peças", () => {
  const rules = structuredClone(policy);
  rules.assessments = [
    { set: "Will", profile: "support", combinations: [["Will", "Energy", "Guard"]] },
    { set: "Will", profile: "control", combinations: [["Energy", "Will", "Guard"]] },
  ];
  const runes = Object.fromEntries([15, 15, 1, 1, 2, 2].map((set_id, index) => [
    String(index + 1), { set_id, slot_no: index + 1, upgrade_curr: 15, main: [8, 15] },
  ]));
  const { sets } = assessRuneSets(runes, rules);
  assert.deepEqual(sets.map(({ reference }) => reference), ["Racuni", "Moore"]);
  assert.ok(sets.every(({ best }) => best?.runes.length === 6));
  rules.assessments[0].combinations = [["Will", "Swift", "Guard"]];
  assert.throws(() => assessRuneSets(runes, rules), /completar seis runas/);
});
