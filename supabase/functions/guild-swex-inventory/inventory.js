import { sanitizeSwexInventory } from "../../../dist/swex-profile.js";

const bucketName = "guild-swex-inventory";
const maxCompressedBytes = 2 * 1024 * 1024;
const maxInventoryBytes = 12 * 1024 * 1024;
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
};

class InventoryError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
  }
}

function requireOk({ data, error }) {
  if (error) throw error;
  return data;
}

async function limitedBytes(stream, limit) {
  const reader = stream.getReader();
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) throw new InventoryError(413, "inventory_too_large");
      chunks.push(value);
    }
    return new Uint8Array(await new Blob(chunks).arrayBuffer());
  } catch (error) {
    // A malformed or oversized stream must not continue reading in the background.
    void reader.cancel().catch(() => {});
    throw error;
  }
}

async function readInventory(request) {
  if (!request.body || request.headers.get("content-type") !== "application/gzip") {
    throw new InventoryError(415, "invalid_inventory");
  }
  if (Number(request.headers.get("content-length")) > maxCompressedBytes) {
    throw new InventoryError(413, "inventory_too_large");
  }
  const compressed = await limitedBytes(request.body, maxCompressedBytes);
  try {
    const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream("gzip"));
    const bytes = await limitedBytes(stream, maxInventoryBytes);
    return sanitizeSwexInventory(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
  } catch (error) {
    if (error instanceof InventoryError) throw error;
    throw new InventoryError(400, "invalid_inventory");
  }
}

const json = (payload, status = 200) => Response.json(payload, { status, headers });
const objectPath = (wizardId) => `${wizardId}.json.gz`;

function publicStatus(account) {
  return {
    wizardId: account.wizard_id,
    name: account.wizard_name ?? account.label,
    uploadedAt: account.uploaded_at,
    capturedAt: account.captured_at,
  };
}

export function createInventoryHandler(client) {
  const bucket = client.storage.from(bucketName);
  const accountsFor = async (ownerId) => requireOk(await client.rpc("guild_swex_inventory_status", { p_owner: ownerId }));
  const matchingAccount = (accounts, id) => accounts.find((account) => String(account.wizard_id) === String(id));

  async function save(profile, ownerId) {
    const wizardId = profile.wizard.id;
    if (!matchingAccount(await accountsFor(ownerId), wizardId)) throw new InventoryError(403, "account_not_linked");
    // Dates are transport metadata and do not make identical inventories distinct.
    const { importedAt: _importedAt, capturedAt, ...inventory } = profile;
    const bytes = new TextEncoder().encode(JSON.stringify(inventory));
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    const hash = Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, "0")).join("");
    const lease = crypto.randomUUID();
    const args = { p_owner: ownerId, p_wizard: wizardId, p_lease: lease };
    if (!requireOk(await client.rpc("guild_swex_acquire_upload", args))) {
      throw new InventoryError(409, "upload_in_progress");
    }

    let lastCapture = null;
    try {
      const current = matchingAccount(await accountsFor(ownerId), wizardId);
      if (!current) throw new InventoryError(403, "account_not_linked");
      const latest = Math.max(Date.parse(current.last_capture_at ?? "") || 0, Date.parse(current.captured_at ?? "") || 0);
      if (capturedAt && Date.parse(capturedAt) < latest) {
        return { result: "older", account: publicStatus(current) };
      }
      if (current.content_hash === hash) {
        lastCapture = capturedAt ?? null;
        return { result: "unchanged", account: publicStatus(current) };
      }
      const stream = new Blob([JSON.stringify({ ...inventory, capturedAt })]).stream().pipeThrough(new CompressionStream("gzip"));
      const compressed = await limitedBytes(stream, maxCompressedBytes);
      requireOk(await bucket.upload(objectPath(wizardId), compressed, {
        upsert: true,
        contentType: "application/gzip",
        cacheControl: "0",
        metadata: { hash, wizardName: profile.wizard.name, capturedAt: capturedAt ?? null },
      }));
      lastCapture = capturedAt ?? null;
      const saved = matchingAccount(await accountsFor(ownerId), wizardId);
      return { result: "saved", account: publicStatus(saved) };
    } finally {
      const { error } = await client.rpc("guild_swex_release_upload", { ...args, p_captured: lastCapture });
      if (error) console.error("guild-swex: release failed", error.code);
    }
  }

  return async function handle(request) {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (!["GET", "POST"].includes(request.method)) return json({ error: "method_not_allowed" }, 405);
    try {
      const token = request.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
      if (!token) throw new InventoryError(401, "sign_in_required");
      const { data, error } = await client.auth.getUser(token);
      const user = data?.user;
      if (error || !user || user.is_anonymous || !user.email_confirmed_at) {
        throw new InventoryError(401, "sign_in_required");
      }
      if (request.method === "POST") return json(await save(await readInventory(request), user.id));

      const accounts = await accountsFor(user.id);
      const wizardId = new URL(request.url).searchParams.get("wizardId");
      if (wizardId === null) return json({ accounts: accounts.map(publicStatus) });
      const account = matchingAccount(accounts, wizardId);
      if (!account) throw new InventoryError(403, "account_not_linked");
      if (!account.uploaded_at) throw new InventoryError(404, "no_inventory");
      const file = requireOk(await bucket.download(objectPath(wizardId),
        { cacheNonce: account.content_hash }, { cache: "no-store" }));
      return new Response(file, { headers: { ...headers, "Content-Type": "application/gzip" } });
    } catch (error) {
      if (error instanceof InventoryError) return json({ error: error.message }, error.status);
      console.error("guild-swex: request failed", error?.code ?? error?.name);
      return json({ error: "inventory_unavailable" }, 503);
    }
  };
}
