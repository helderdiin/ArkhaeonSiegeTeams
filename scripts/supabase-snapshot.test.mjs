import test from "node:test";
import assert from "node:assert/strict";
import { buildSnapshot, createCatalogIndex, validateSnapshot, validateSourceRows } from "../lib/supabase-snapshot.js";

const catalog = {
  schemaVersion: 10,
  monsters: [
    { id: "alpha", localizedName: "Alfa", element: "fire", image: "alpha.png", gameData: { awakenLevel: 1 } },
    { id: "beta", localizedName: "Beta", element: "water", image: "beta.png", gameData: { awakenLevel: 1 } },
    { id: "gamma", localizedName: "Gama", element: "wind", image: "gamma.png", gameData: { awakenLevel: 1 } },
    {
      id: "collab",
      localizedName: "Collab",
      element: "light",
      image: "collab.png",
      gameData: { awakenLevel: 1 },
      equivalence: { canonicalId: "original", variantIds: ["original", "collab"] },
    },
    {
      id: "original",
      localizedName: "Original",
      element: "light",
      image: "original.png",
      gameData: { awakenLevel: 1 },
      equivalence: { canonicalId: "original", variantIds: ["original", "collab"] },
    },
  ],
};

function sourceRows() {
  const defense = ["alpha", "beta", "*"];
  const alternatives = [[], ["gamma"], []];
  return {
    defenses: [{
      id: "defense-1", short_id: "ABCDEFGH", monsters: defense, alternatives,
      fingerprint: "fingerprint", is_seed: true,
      created_at: "2026-11-18T10:00:00.000Z", updated_at: "2026-11-18T11:00:00.000Z",
    }],
    strategies: [{
      id: "strategy-1", short_id: "BCDEFGHJ", defense_id: "defense-1", player_name: "Arkhaeon",
      attack: ["alpha", "collab", "gamma"], defense,
      attack_alternatives: [[], ["original"], []], defense_alternatives: alternatives,
      safety: "safe", validation_status: "proven", sections: { gamePlan: "Teste" },
      is_seed: true, is_active: true,
      created_at: "2026-11-18T10:00:00.000Z", updated_at: "2026-11-18T12:00:00.000Z",
    }],
    comments: [{
      id: "comment-1", strategy_id: "strategy-1", author_name: "Jogador", body: "Funcionou",
      video_url: null, reaction: 1, created_at: "2026-11-18T13:00:00.000Z", updated_at: null,
      author_id: "auth-id-must-not-leak",
    }],
    edits: [{
      id: "edit-1", strategy_id: "strategy-1", editor_name: "Editor",
      edited_at: "2026-11-18T14:00:00.000Z", editor_id: "auth-id-must-not-leak",
    }],
  };
}

test("gera snapshot agrupado, localizado, íntegro e sem ids de autenticação", () => {
  const snapshot = buildSnapshot({
    rows: sourceRows(),
    catalog,
    projectRef: "project-ref",
    generatedAt: "2026-11-19T09:00:00.000Z",
  });

  assert.equal(validateSnapshot(snapshot), true);
  assert.deepEqual(snapshot.counts, {
    defenses: 1, counters: 1, activeCounters: 1, inactiveCounters: 0, comments: 1, edits: 1,
  });
  assert.equal(snapshot.defenses[0].team.label, "Alfa + Beta / Gama");
  assert.equal(snapshot.defenses[0].counters[0].attack.slots[1].primary.name, "Original / Collab");
  assert.doesNotMatch(JSON.stringify(snapshot), /auth-id-must-not-leak/);
});

test("rejeita counter ligado a uma defesa inexistente", () => {
  const rows = sourceRows();
  rows.strategies[0].defense_id = "missing";
  assert.throws(
    () => validateSourceRows(rows, createCatalogIndex(catalog)),
    /defesa missing não encontrada/,
  );
});

test("rejeita monstros ausentes do catálogo", () => {
  const rows = sourceRows();
  rows.strategies[0].attack[1] = "inventado";
  assert.throws(
    () => validateSourceRows(rows, createCatalogIndex(catalog)),
    /monstro desconhecido inventado/,
  );
});

test("detecta alteração no conteúdo pelo hash de integridade", () => {
  const snapshot = buildSnapshot({ rows: sourceRows(), catalog, projectRef: "project-ref" });
  snapshot.defenses[0].counters[0].player = "Alterado";
  assert.throws(() => validateSnapshot(snapshot), /Hash de integridade/);
});
