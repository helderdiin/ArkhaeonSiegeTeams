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
