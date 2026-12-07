import assert from "node:assert/strict";
import test from "node:test";
import { buildLocalSiegeSummary } from "../lib/siege-local-summary.js";
import { buildSnapshot } from "../lib/supabase-snapshot.js";

const catalog = { schemaVersion: 1, monsters: [
  monster("alpha", "Alpha"), monster("beta", "Beta"), monster("gamma", "Gamma"),
  monster("delta", "Delta"), monster("epsilon", "Epsilon"), monster("zeta", "Zeta"),
] };

test("cruza defesas com o snapshot e não inventa counter ausente", () => {
  const snapshot = buildSnapshot({
    catalog, projectRef: "local-test", generatedAt: "2026-11-21T12:00:00.000Z",
    rows: {
      defenses: [{ id: "defense-1", short_id: "DEFENSE1", monsters: ["alpha", "beta", "gamma"],
        alternatives: [[], [], []], fingerprint: "fp", is_seed: false,
        created_at: "2026-11-21T10:00:00.000Z", updated_at: "2026-11-21T10:00:00.000Z" }],
      strategies: [{ id: "counter-1", short_id: "COUNTER1", defense_id: "defense-1", player_name: "Guilda",
        attack: ["delta", "epsilon", "zeta"], attack_alternatives: [[], [], []],
        defense: ["alpha", "beta", "gamma"], defense_alternatives: [[], [], []],
        safety: "safe", validation_status: "proven", sections: { builds: [{
          monsterId: "delta", slot: 0, isAlternative: false,
          runes: "Violent / Will", slot2: "SPD", slot4: "CR", slot6: "HP%",
          hp: 25000, spd: 140, cr: 100, speedTune: "Abre o time",
          artifacts: "Redução de dano de Água",
        }] }, is_seed: false, is_active: true,
        created_at: "2026-11-21T10:00:00.000Z", updated_at: "2026-11-21T11:00:00.000Z" }],
      comments: [], edits: [],
    },
  });
  const report = { matchId: 7, actionableBases: [{
    baseNumber: 10, displayBaseNumber: 3, restriction: "open", enemySide: "red", deckCount: 2,
    defenses: [captured(["alpha", "beta", "gamma"], "Alpha / Beta / Gamma", [1]),
      captured(["beta", "gamma", "alpha"], "Beta / Gamma / Alpha", [2])],
  }] };
  const summary = buildLocalSiegeSummary(report, snapshot, { now: new Date("2026-11-21T13:00:00.000Z") });
  assert.equal(summary.bases[0].defenses[0].counters[0].attack, "Delta + Epsilon + Zeta");
  assert.equal(summary.bases[0].defenses[0].counters[0].counterUrl,
    "https://arkhaeon-siege-teams.vercel.app/counter/COUNTER1");
  assert.equal(summary.bases[0].defenses[0].counters[0].defenseUrl,
    "https://arkhaeon-siege-teams.vercel.app/defense/DEFENSE1");
  assert.match(summary.whatsapp,
    /🔗 Mais detalhes do counter: https:\/\/arkhaeon-siege-teams\.vercel\.app\/counter\/COUNTER1/);
  assert.deepEqual(summary.bases[0].defenses[0].counters[0].builds[0].stats, ["HP +25k", "SPD +140", "CR 100%"]);
  assert.match(summary.whatsapp, /↳ Delta: Violent \/ Will \| 2\/4\/6 SPD\/CR\/HP%/);
  assert.match(summary.whatsapp, /HP \+25k · SPD \+140 · CR 100%/);
  assert.match(summary.whatsapp, /Tune: Abre o time \| Art\.: Redução de dano de Água/);
  assert.ok(summary.whatsapp.indexOf("↳ Delta:") < summary.whatsapp.indexOf("🔗 Mais detalhes do counter:"));
  assert.equal(summary.bases[0].defenses[1].counters.length, 0);
  assert.match(summary.whatsapp, /Nenhum counter registrado localmente/);
  assert.doesNotMatch(summary.whatsapp, /Pesquisa|🌐/);
});

test("adapta counter local somente com o mesmo líder e 2 de 3 monstros", () => {
  const snapshot = buildSnapshot({
    catalog, projectRef: "local-test", generatedAt: "2026-11-21T12:00:00.000Z",
    rows: {
      defenses: [{ id: "defense-1", short_id: "DEFENSE1", monsters: ["alpha", "beta", "gamma"],
        alternatives: [[], [], []], fingerprint: "fp", is_seed: false,
        created_at: "2026-11-21T10:00:00.000Z", updated_at: "2026-11-21T10:00:00.000Z" }],
      strategies: [{ id: "counter-1", short_id: "COUNTER1", defense_id: "defense-1", player_name: "Guilda",
        attack: ["delta", "epsilon", "zeta"], attack_alternatives: [[], [], []],
        defense: ["alpha", "beta", "gamma"], defense_alternatives: [[], [], []],
        safety: "safe", validation_status: "proven", sections: {}, is_seed: false, is_active: true,
        created_at: "2026-11-21T10:00:00.000Z", updated_at: "2026-11-21T11:00:00.000Z" }],
      comments: [], edits: [],
    },
  });
  const report = { matchId: 7, actionableBases: [{
    baseNumber: 3, displayBaseNumber: 3, restriction: "nat4", enemySide: "unknown", deckCount: 2,
    defenses: [
      captured(["alpha", "gamma", "zeta"], "Alpha / Gamma / Zeta", [1]),
      captured(["beta", "alpha", "gamma"], "Beta / Alpha / Gamma", [2]),
    ],
  }] };
  const summary = buildLocalSiegeSummary(report, snapshot, { now: new Date("2026-11-21T13:00:00.000Z") });
  const adapted = summary.bases[0].defenses[0].counters[0];
  assert.equal(adapted.adapted, true);
  assert.equal(adapted.adaptedFrom, "Alpha + Beta + Gamma");
  assert.equal(adapted.sharedMonsters, 2);
  assert.equal(adapted.counterUrl, "https://arkhaeon-siege-teams.vercel.app/counter/COUNTER1");
  assert.equal(adapted.defenseUrl, "https://arkhaeon-siege-teams.vercel.app/defense/DEFENSE1");
  assert.match(summary.whatsapp, /⚠️ Adaptado/);
  assert.match(summary.whatsapp, /Defesa de origem: Alpha \+ Beta \+ Gamma · 2\/3 monstros em comum/);
  assert.match(summary.whatsapp, /use por sua conta e risco/);
  assert.equal(summary.bases[0].defenses[1].counters.length, 0);
});

test("usa o link da defesa quando o counter não possui short ID", () => {
  const snapshot = buildSnapshot({
    catalog, projectRef: "local-test", generatedAt: "2026-11-21T12:00:00.000Z",
    rows: {
      defenses: [{ id: "defense-1", short_id: "DEFENSE1", monsters: ["alpha", "beta", "gamma"],
        alternatives: [[], [], []], fingerprint: "fp", is_seed: false,
        created_at: "2026-11-21T10:00:00.000Z", updated_at: "2026-11-21T10:00:00.000Z" }],
      strategies: [{ id: "counter-1", short_id: null, defense_id: "defense-1", player_name: "Guilda",
        attack: ["delta", "epsilon", "zeta"], attack_alternatives: [[], [], []],
        defense: ["alpha", "beta", "gamma"], defense_alternatives: [[], [], []],
        safety: "safe", validation_status: "proven", sections: {}, is_seed: false, is_active: true,
        created_at: "2026-11-21T10:00:00.000Z", updated_at: "2026-11-21T11:00:00.000Z" }],
      comments: [], edits: [],
    },
  });
  const report = { matchId: 7, actionableBases: [{
    baseNumber: 3, displayBaseNumber: 3, restriction: "nat4", enemySide: "unknown", deckCount: 1,
    defenses: [captured(["alpha", "beta", "gamma"], "Alpha / Beta / Gamma", [1])],
  }] };
  const summary = buildLocalSiegeSummary(report, snapshot, { now: new Date("2026-11-21T13:00:00.000Z") });
  const counter = summary.bases[0].defenses[0].counters[0];
  assert.equal(counter.counterUrl, null);
  assert.equal(counter.urlLabel, "Ver defesa e counters");
  assert.equal(counter.url, "https://arkhaeon-siege-teams.vercel.app/defense/DEFENSE1");
});

test("rejeita snapshot vencido sem tentar outra fonte", () => {
  const snapshot = buildSnapshot({ catalog, projectRef: "local-test", generatedAt: "2026-11-19T00:00:00.000Z",
    rows: { defenses: [], strategies: [], comments: [], edits: [] } });
  assert.throws(() => buildLocalSiegeSummary({ matchId: 7, actionableBases: [] }, snapshot, {
    now: new Date("2026-11-21T13:00:00.000Z"),
  }), /Snapshot local vencido/);
});

function monster(id, name) { return { id, localizedName: name, element: "wind", image: `${id}.png`, gameData: { awakenLevel: 1 } }; }
function captured(ids, display, slots) {
  return { display, slots, occurrences: 1, monsters: ids.map((id) => ({ id, name: id, element: "wind" })) };
}
