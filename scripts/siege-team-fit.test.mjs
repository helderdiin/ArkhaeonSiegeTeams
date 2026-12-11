import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { recommendSiegeTeams } from "../dist/siege-team-fit.js";

const recommendSiegeDefenses = (entries, runes, decks, policy) => recommendSiegeTeams(entries, runes, decks, policy, "defenses");

const readJson = (name) => JSON.parse(readFileSync(new URL(`../dist/data/${name}.json`, import.meta.url)));
const baseStats = { con: 650, atk: 600, def: 600, spd: 100, critical_rate: 15, critical_damage: 50, resist: 15, accuracy: 0 };
const unit = (id) => ({ id, baseStats });
const policy = {
  minimumRuneLevel: 12,
  defenseFit: {
    limit: 5, minimumGoalRatio: 0.8, minimumTeamCoverage: 0.95, guidePriorityBonus: 0.02,
    roles: { build: { goals: { spd: 48 }, sets: [["Will", "Will", "Will"]] } },
  },
};

function roster(id, unitIds, speedOrder = []) {
  const lineup = ["a", "b", "c"];
  return {
    id,
    tier: "main",
    slots: lineup.map((monsterId) => ({ monsterId })),
    cards: unitIds.map((id) => ({ fitUnits: [unit(id)] })),
    runeFit: {
      lineup, plans: [{ id: "build", name: "Exemplo", type: "speed", roles: ["build", "build", "build"], speedOrder }],
    },
  };
}

function inventory(values) {
  return Object.fromEntries(values.flatMap((speed, set) => Array.from({ length: 6 }, (_, index) => [
    6 * set + index + 1, { slot_no: index + 1, set_id: 15, upgrade_curr: 15, main: [8, speed] },
  ])));
}

test("propõe seis runas por monstro, respeita a ordem e reserva as peças do preset", () => {
  const runes = inventory([21, 20, 18, 16, 14, 12, 10]);
  const reserved = [{ equipment: [{ runeIds: [1, 2, 3, 4, 5, 6] }] }];
  const entries = [roster("one", [10, 20, 30], [[1, 0, 2]]), roster("two", [40, 50, 60])];
  const { picks } = recommendSiegeDefenses(entries, runes, reserved, policy);
  assert.equal(picks.length, 2);
  const [first, second, third] = picks.find(({ id }) => id === "one").fit.builds;
  assert.ok(second.speed > first.speed && first.speed > third.speed);

  const builds = picks.flatMap(({ fit }) => fit.builds);
  assert.ok(builds.every(({ runes, checks }) => runes.length === 6 && checks.every(({ actual, floor }) => actual >= floor)));
  const runeIds = builds.flatMap(({ runes }) => runes.map(({ id }) => Number(id)));
  assert.equal(new Set(runeIds).size, 36);
  assert.ok(runeIds.every((id) => id > 6));
});

test("troca a cópia disputada ou deixa o trio fora quando resta apenas a mesma", () => {
  const runes = inventory([20, 18, 16, 14, 12, 10]);
  const entries = [roster("one", [10, 20, 30]), roster("two", [10, 50, 60])];
  assert.equal(recommendSiegeDefenses(entries, runes, [], policy).picks.length, 1);
  entries[1].cards[0].fitUnits.push(unit(40));
  const { picks } = recommendSiegeDefenses(entries, runes, [], policy);
  assert.equal(picks.length, 2);
  assert.equal(new Set(picks.flatMap(({ fit }) => fit.builds.map(({ unitId }) => unitId))).size, 6);
});

test("trio com mesmo roster perde a indicação com runas fracas ou variante desativada", () => {
  const entry = roster("one", [10, 20, 30]);
  assert.equal(recommendSiegeDefenses([entry], inventory([3, 3, 3]), [], policy).picks.length, 0);
  const runes = inventory([20, 18, 16]);
  assert.equal(recommendSiegeDefenses([entry], runes, [], policy).picks.length, 1);
  entry.runeFit.plans[0].active = false;
  assert.equal(recommendSiegeDefenses([entry], runes, [], policy).evaluated, 0);
});

test("ataques reaproveitam runas entre prés-sets e preservam a regra de uma peça por trio", () => {
  const runes = inventory([20, 18, 16]);
  const reserved = [{ equipment: [{ runeIds: [1, 2, 3, 4, 5, 6] }] }];
  const entries = [roster("one", [10, 20, 30]), roster("two", [40, 50, 60])];
  const rules = { ...policy, attackFit: policy.defenseFit };
  const { picks } = recommendSiegeTeams(entries, runes, reserved, rules, "attacks");
  assert.equal(picks.length, 2);
  for (const pick of picks) {
    assert.equal(new Set(pick.fit.builds.flatMap(({ runes }) => runes.map(({ id }) => id))).size, 18);
  }
});

test("um confronto com evidência ativa ganha prioridade sobre o plano em teste", () => {
  const runes = inventory([20, 18, 16]);
  const entry = roster("one", [10, 20, 30]);
  const [plan] = entry.runeFit.plans;
  Object.assign(plan, { matchup: "Defesa A", trialFirst: true });
  entry.runeFit.plans.push({ ...plan, id: "proven", trialFirst: false, matchup: "Defesa B", referenceId: "REF2" });
  entry.collaborative = [{ counterId: "REF2", status: "proven" }];
  const rules = { ...policy, attackFit: { ...policy.defenseFit, evidenceBonus: 0.05, trialPenalty: 0.04 } };
  assert.equal(recommendSiegeTeams([entry], runes, [], rules, "attacks").picks[0].fit.matchup, "Defesa B");
  entry.collaborative.pop();
  assert.equal(recommendSiegeTeams([entry], runes, [], rules, "attacks").picks[0].fit.matchup, "Defesa A");
});

test("a configuração pública cobre as defesas e os ataques com planos válidos", () => {
  const guild = readJson("siege-guild-compositions");
  for (const kind of ["defenses", "attacks"]) {
    const entries = guild[kind].filter(({ active }) => active !== false).map((entry) => ({
      ...entry, collaborative: entry.collaborative?.references ?? [], cards: [1, 2, 3].map((id) => ({ fitUnits: [unit(id)] })),
    }));
    const result = recommendSiegeTeams(entries, {}, [], readJson("siege-rune-assessment"), kind);
    assert.equal(result.evaluated, entries.length);
  }
});
