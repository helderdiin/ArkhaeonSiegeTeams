import assert from "node:assert/strict";
import test from "node:test";
import { gunzipSync, gzipSync } from "node:zlib";
import { normalizeSwexProfile, sanitizeSwexInventory } from "../dist/swex-profile.js";
import { createInventoryHandler } from "../supabase/functions/guild-swex-inventory/inventory.js";

const older = "2026-10-05T11:00:00.000Z";
const newer = "2026-10-06T11:00:00.000Z";
const newest = "2026-10-07T11:00:00.000Z";
const profile = {
  schemaVersion: 1,
  importedAt: newer,
  capturedAt: newer,
  wizard: { id: 12345, name: "Jogador" },
  monstersById: { 12: { masterId: 1234, runeIds: [567], baseStats: { spd: 100 } } },
  runesById: { 567: { class: 16, main: [8, 42], substats: [[2, 9, 0, 7]] } },
  artifactsById: {},
  siegeDefenses: [{ deckId: 45, unitIds: [12], equipment: [{ unitId: 12, runeIds: [567], artifactIds: [] }] }],
};

function createFixture() {
  const linked = [{ owner: "member-a", wizard_id: 12345, label: "Jogador", last_capture_at: null }];
  const objects = new Map();
  let locked = null;
  let writes = 0;
  let hold = async () => {};
  const objectPath = "12345.json.gz";
  const client = {
    auth: {
      async getUser(token) {
        return { data: { user: {
          id: token, is_anonymous: token === "guest", email_confirmed_at: token === "unconfirmed" ? null : newer,
        } } };
      },
    },
    async rpc(name, { p_owner, p_lease, p_captured }) {
      const account = linked.find(({ owner }) => owner === p_owner);
      if (name === "guild_swex_inventory_status") return { data: account ? [{ ...account, ...objects.get(objectPath)?.metadata }] : [] };
      if (name === "guild_swex_acquire_upload") {
        if (!account || locked) return { data: false };
        locked = p_lease;
        return { data: true };
      }
      assert.equal(locked, p_lease);
      if (p_captured) account.last_capture_at = p_captured;
      locked = null;
      return {};
    },
    storage: {
      from(bucket) {
        assert.equal(bucket, "guild-swex-inventory");
        return {
          async upload(path, bytes, options) {
            await hold();
            writes += 1;
            assert.ok(options.upsert);
            assert.equal(options.contentType, "application/gzip");
            objects.set(path, { data: bytes, metadata: {
              content_hash: options.metadata.hash, wizard_name: options.metadata.wizardName,
              captured_at: options.metadata.capturedAt, uploaded_at: newer,
            } });
            return {};
          },
          async download(path) { return { data: objects.get(path)?.data }; },
        };
      },
    },
  };
  const handle = createInventoryHandler(client);
  function call({ token = "member-a", wizardId, body } = {}) {
    const url = new URL("https://example.test/functions/v1/guild-swex-inventory");
    if (wizardId) url.searchParams.set("wizardId", wizardId);
    return handle(new Request(url, {
      method: body ? "POST" : "GET",
      body,
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { "Content-Type": "application/gzip" } : {}) },
    }));
  }
  return { call, objects, writes: () => writes, holdUpload: (pause) => { hold = pause; } };
}

const gzip = (payload) => gzipSync(JSON.stringify(payload));

test("preserva itens e pré-sets registrados no backup, incluindo equipamento por cópia do monstro", async () => {
  const artifact = { rid: 25, type: 1, attribute: 2, level: 15, pri_effect: [1, 1500, 0, 0, 0], sec_effects: [[120, 12, 0, 0, 0]] };
  const relic = { rid: 33, type: 2, upgrade_curr: 7, durability: 30, pri_effect: [1, 100], sec_effect: [14, 8, 0] };
  const unit = (id) => ({ unit_id: id, unit_master_id: 111, artifacts: id === 12 ? [artifact] : [], relics: [relic] });
  const equip = { unit_id: 12, rune_id_list: [567, 0], artifact_id_list: [25, 34] };
  const raw = {
    wizard_info: { wizard_id: 12345, wizard_name: "Jogador" },
    unit_list: [unit(12), unit(13)],
    artifacts: [{ ...artifact, rid: 26 }], relics: [relic],
    guildsiege_defense_deck_unit_list: { 45: { deck_id: 45, unit_id_list: [12, 13, 0] } },
    guildsiege_defense_deck_equip_list: { 45: { deck_id: 45, equip: [equip] } },
    deck_list: [
      { deck_type: 2, deck_seq: 1, unit_id_list: [13, 0, 12], leader_unit_id: 12, equip: [equip], session_key: "drop" },
      { deck_type: 1, deck_seq: 1, unit_id_list: [13], leader_unit_id: 0 },
      { deck_type: 2, deck_seq: 2, unit_id_list: [12], leader_unit_id: 12, equip: [] },
    ],
    deck_recent_list: [{ deck_type: 2, deck_seq: 9, unit_id_list: [12] }],
  };
  const normalized = normalizeSwexProfile(raw);
  const linked = { unitId: 12, runeIds: [567, null], artifactIds: [25, 34] };
  assert.deepEqual(normalized.deckPresets, [
    { deckType: 2, sequence: 1, unitIds: [13, null, 12], leaderUnitId: 12, equipment: [linked] },
    { deckType: 1, sequence: 1, unitIds: [13], leaderUnitId: null },
    { deckType: 2, sequence: 2, unitIds: [12], leaderUnitId: 12, equipment: [] },
  ]);
  assert.deepEqual(normalized.siegeDefenses, [{ deckId: 45, unitIds: [12, 13, null], equipment: [linked] }]);
  assert.deepEqual(normalized.monstersById[12].artifactIds, [25]);
  assert.deepEqual(normalized.monstersById[12].relicIds, [33]);
  assert.deepEqual(normalized.monstersById[13].relicIds, [33]);

  // Simulate input bypassing the browser's allowlist to exercise the Edge Function's validation too.
  normalized.deckPresets[0].equipment[0].session_key = "drop";
  const store = createFixture();
  const saved = await store.call({ body: gzip(normalized) });
  assert.equal((await saved.json()).result, "saved");
  const response = await store.call({ wizardId: 12345 });
  const restored = JSON.parse(gunzipSync(Buffer.from(await response.arrayBuffer())));
  assert.deepEqual(restored.artifactsById[25].substats, artifact.sec_effects);
  assert.ok(restored.artifactsById[26]);
  assert.deepEqual(restored.relicsById[33].secondary, relic.sec_effect);
  assert.deepEqual(restored.monstersById[13].relicIds, [33]);
  assert.deepEqual(restored.deckPresets[0].equipment[0], linked);
  assert.equal(restored.deckPresets.length, 3);
  assert.doesNotMatch(JSON.stringify(restored), /session_key|drop/);
});

test("distingue export sem lista de pré-sets de export com lista vazia", () => {
  const raw = { wizard_info: { wizard_id: 12345, wizard_name: "Jogador" }, unit_list: [] };
  assert.equal(Object.hasOwn(sanitizeSwexInventory(profile), "deckPresets"), false);
  assert.equal(Object.hasOwn(normalizeSwexProfile(raw), "deckPresets"), false);
  assert.deepEqual(sanitizeSwexInventory(normalizeSwexProfile({ ...raw, deck_list: {} })).deckPresets, []);
});

test("atualiza um backup antigo com os pré-sets do Labirinto da mesma captura", async () => {
  const store = createFixture();
  await store.call({ body: gzip(profile) });
  const deckPresets = [{
    deckType: 11, sequence: 3, unitIds: [12], leaderUnitId: 12,
    equipment: [{ unitId: 12, runeIds: [567], artifactIds: [25] }],
  }];
  assert.equal((await (await store.call({ body: gzip({ ...profile, deckPresets }) })).json()).result, "saved");
  const response = await store.call({ wizardId: 12345 });
  const restored = JSON.parse(gunzipSync(Buffer.from(await response.arrayBuffer())));
  assert.equal(restored.capturedAt, profile.capturedAt);
  assert.deepEqual(restored.deckPresets, deckPresets);
});

test("normaliza a data de captura e filtra chaves de sessão até em objetos internos", () => {
  const raw = { wizard_info: { wizard_id: 12345, wizard_name: "Jogador", session_key: "private" }, unit_list: [],
    tvalue: Date.parse(newer) / 1000, session_key: "private" };
  const normalized = normalizeSwexProfile(raw);
  assert.equal(normalized.capturedAt, newer);
  assert.doesNotMatch(JSON.stringify(normalized), /session_key|private/);
  const filtered = sanitizeSwexInventory({
    ...profile, session_key: "private",
    wizard: { ...profile.wizard, password: "private" },
    monstersById: { 12: { ...profile.monstersById[12], session_key: "private" } },
    runesById: { 567: { ...profile.runesById[567], token: "private" } },
  });
  assert.doesNotMatch(JSON.stringify(filtered), /session_key|password|token|private/);
  assert.equal(filtered.runesById[567].class, 16);
  assert.deepEqual(filtered.siegeDefenses, profile.siegeDefenses);
});

test("atualiza um arquivo por vínculo, restaura e evita regravar o inventário idêntico", async () => {
  const store = createFixture();
  const first = await store.call({ body: gzip({ ...profile, session_key: "drop-me" }) });
  assert.equal((await first.json()).result, "saved");
  const repeated = await store.call({ body: gzip({ ...profile, importedAt: newest }) });
  assert.equal((await repeated.json()).result, "unchanged");
  assert.equal(store.writes(), 1);
  const next = await store.call({ body: gzip({ ...profile, capturedAt: newest, wizard: { ...profile.wizard, name: "Novo nome" } }) });
  assert.equal((await next.json()).result, "saved");
  assert.equal(store.objects.size, 1);
  for (const token of ["", "guest", "unconfirmed"]) assert.equal((await store.call({ token })).status, 401);
  assert.deepEqual(await (await store.call({ token: "member-b" })).json(), { accounts: [] });
  assert.equal((await store.call({ token: "member-b", wizardId: 12345 })).status, 403);
  assert.equal((await store.call({ token: "member-b", body: gzip(profile) })).status, 403);
  assert.equal((await store.call({ wizardId: 99999 })).status, 403);
  const downloadable = await store.call({ wizardId: 12345 });
  assert.equal(downloadable.headers.get("content-type"), "application/gzip");
  const restored = JSON.parse(gunzipSync(Buffer.from(await downloadable.arrayBuffer())));
  assert.equal(restored.wizard.name, "Novo nome");
  assert.equal(restored.capturedAt, newest);
  assert.doesNotMatch(JSON.stringify(restored), /drop-me|session_key/);
});

test("bloqueia envios simultâneos, exports antigos e corpos malformados", async () => {
  const store = createFixture();
  let release;
  let start;
  const uploading = new Promise((resolve) => { start = resolve; });
  store.holdUpload(() => new Promise((resolve) => { release = resolve; start(); }));
  const first = store.call({ body: gzip(profile) });
  await uploading;
  assert.equal((await store.call({ body: gzip(profile) })).status, 409);
  release();
  assert.equal((await first).status, 200);
  const stale = await store.call({ body: gzip({ ...profile, capturedAt: older }) });
  assert.equal((await stale.json()).result, "older");
  assert.equal((await store.call({ body: Buffer.from("invalid gzip") })).status, 400);
  assert.equal((await store.call({ body: Buffer.alloc(2 * 1024 * 1024 + 1) })).status, 413);
  assert.equal((await store.call({ body: gzip("a".repeat(12 * 1024 * 1024)) })).status, 413);
  assert.equal(store.writes(), 1);
});
