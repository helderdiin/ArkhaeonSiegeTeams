#!/usr/bin/env node

import { createClient } from "@supabase/supabase-js";
import { chmod, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildSnapshot, validateSnapshot } from "../lib/supabase-snapshot.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const cacheDirectory = resolve(root, "data/local-cache");
const snapshotPath = resolve(cacheDirectory, "siege-snapshot.json");
const sessionPath = resolve(cacheDirectory, ".supabase-session.json");
const catalogPath = resolve(root, "dist/data/monsters.json");
const pageSize = 500;

const selections = {
  defenses: "id, short_id, monsters, alternatives, fingerprint, is_seed, created_at, updated_at",
  strategies: "id, short_id, defense_id, player_name, attack, defense, attack_alternatives, defense_alternatives, safety, validation_status, sections, is_seed, is_active, created_at, updated_at",
  comments: "id, strategy_id, author_name, body, video_url, reaction, created_at, updated_at",
  edits: "id, strategy_id, editor_name, edited_at",
};

try {
  await mkdir(cacheDirectory, { recursive: true, mode: 0o700 });
  await chmod(cacheDirectory, 0o700);
  const config = await loadConfig();
  const storage = createFileStorage(sessionPath);
  const client = createClient(config.url, config.publishableKey, {
    auth: {
      storage,
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
  });

  try {
    await ensureAuthenticated(client);
    const [defenses, strategies, comments, edits, catalog] = await Promise.all([
      fetchAll(client, "defenses", selections.defenses),
      fetchAll(client, "strategies", selections.strategies),
      fetchAll(client, "strategy_comments", selections.comments),
      fetchAll(client, "strategy_edits", selections.edits),
      readJson(catalogPath),
    ]);
    const snapshot = buildSnapshot({
      rows: { defenses, strategies, comments, edits },
      catalog,
      projectRef: new URL(config.url).hostname.split(".")[0],
    });
    validateSnapshot(snapshot);
    await atomicJsonWrite(snapshotPath, snapshot, 0o600);
    console.log(JSON.stringify({
      snapshotPath,
      generatedAt: snapshot.generatedAt,
      counts: snapshot.counts,
      sha256: snapshot.integrity.sha256,
    }, null, 2));
  } finally {
    client.auth.stopAutoRefresh();
  }
} catch (error) {
  console.error(`Falha ao sincronizar snapshot do Supabase: ${error.message}`);
  process.exitCode = 1;
}

async function loadConfig() {
  const url = process.env.SUPABASE_URL?.trim();
  const publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY?.trim();
  if (url && publishableKey) return { url, publishableKey };

  const source = await readFile(resolve(root, "dist/supabase-config.js"), "utf8");
  const match = source.match(/window\.OXYTOCIN_SUPABASE\s*=\s*(\{[\s\S]*?\})\s*;/);
  if (!match) throw new Error("Configuração do Supabase não encontrada.");
  const localConfig = JSON.parse(match[1]);
  if (!localConfig.url || !localConfig.publishableKey) {
    throw new Error("SUPABASE_URL e SUPABASE_PUBLISHABLE_KEY são obrigatórios.");
  }
  return { url: localConfig.url, publishableKey: localConfig.publishableKey };
}

async function ensureAuthenticated(client) {
  const { data, error } = await client.auth.getSession();
  if (error) throw error;
  if (data.session) {
    const { error: userError } = await client.auth.getUser();
    if (!userError) return;
  }

  const { data: anonymous, error: signInError } = await client.auth.signInAnonymously();
  if (signInError) throw signInError;
  if (!anonymous.session?.user?.id) throw new Error("Não foi possível criar a sessão anônima.");
}

async function fetchAll(client, table, selection) {
  const rows = [];
  for (let start = 0; ; start += pageSize) {
    const { data, error } = await client
      .from(table)
      .select(selection)
      .order("id", { ascending: true })
      .range(start, start + pageSize - 1);
    if (error) throw new Error(`${table}: ${error.message}`);
    rows.push(...(data || []));
    if (!data || data.length < pageSize) return rows;
  }
}

function createFileStorage(path) {
  let pendingWrite = Promise.resolve();
  async function load() {
    try {
      return await readJson(path);
    } catch (error) {
      if (error.code === "ENOENT") return {};
      throw error;
    }
  }
  async function update(mutator) {
    pendingWrite = pendingWrite.then(async () => {
      const values = await load();
      mutator(values);
      await atomicJsonWrite(path, values, 0o600);
    });
    return pendingWrite;
  }
  return {
    async getItem(key) {
      await pendingWrite;
      return (await load())[key] ?? null;
    },
    setItem(key, value) {
      return update((values) => { values[key] = value; });
    },
    removeItem(key) {
      return update((values) => { delete values[key]; });
    },
  };
}

async function readJson(path) {
  return JSON.parse(await readFile(path, "utf8"));
}

async function atomicJsonWrite(path, value, mode) {
  const temporaryPath = `${path}.${process.pid}.tmp`;
  try {
    await writeFile(temporaryPath, `${JSON.stringify(value, null, 2)}\n`, { mode });
    await chmod(temporaryPath, mode);
    await rename(temporaryPath, path);
  } catch (error) {
    await rm(temporaryPath, { force: true });
    throw error;
  }
}
