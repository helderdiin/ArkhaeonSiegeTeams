#!/usr/bin/env node

import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runSiegeBatch } from "../lib/siege-batch.js";
import { buildLocalSiegeSummary, DEFAULT_PROJECT_URL } from "../lib/siege-local-summary.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const defaults = {
  capturesDir: "~/Library/Application Support/com.diegomn.swexng/profiles/captures",
  catalogPath: resolve(root, "dist/data/monsters.json"),
  stateFile: resolve(root, ".siege-batch/state.json"),
  reportFile: resolve(root, ".siege-batch/latest.json"),
  snapshotPath: resolve(root, "data/local-cache/siege-snapshot.json"),
  projectUrl: DEFAULT_PROJECT_URL,
  includePresets: false,
  dryRun: false,
  json: false,
  matchId: null,
};

try {
  const options = parseArgs(process.argv.slice(2), defaults);
  const [report, snapshot] = await Promise.all([runSiegeBatch(options), loadSnapshot(options.snapshotPath)]);
  const summary = buildLocalSiegeSummary(report, snapshot, { projectUrl: options.projectUrl });
  if (options.json) console.log(JSON.stringify(summary, null, 2));
  else if (summary.whatsapp) console.log(summary.whatsapp);
  else console.log("Nenhuma base inimiga nova ou alterada está pendente.");
} catch (error) {
  console.error(`Erro no resumo local de Siege: ${error.message}`);
  process.exitCode = 1;
}

async function loadSnapshot(path) {
  try { return JSON.parse(await readFile(path, "utf8")); }
  catch (error) {
    if (error.code === "ENOENT") throw new Error(`Snapshot local não encontrado em ${path}.`);
    throw error;
  }
}

function parseArgs(args, options) {
  const result = { ...options };
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === "--json") result.json = true;
    else if (argument === "--dry-run") result.dryRun = true;
    else if (argument === "--include-presets") result.includePresets = true;
    else if (argument === "--match-id") result.matchId = requiredInteger(args, ++index, argument);
    else if (argument === "--captures-dir") result.capturesDir = requiredValue(args, ++index, argument);
    else if (argument === "--catalog") result.catalogPath = requiredValue(args, ++index, argument);
    else if (argument === "--state-file") result.stateFile = requiredValue(args, ++index, argument);
    else if (argument === "--report-file") result.reportFile = requiredValue(args, ++index, argument);
    else if (argument === "--snapshot") result.snapshotPath = requiredValue(args, ++index, argument);
    else if (argument === "--project-url") result.projectUrl = requiredValue(args, ++index, argument);
    else throw new Error(`Opção desconhecida: ${argument}`);
  }
  return result;
}

function requiredInteger(args, index, flag) {
  const value = requiredValue(args, index, flag);
  const number = Number(value);
  if (!Number.isInteger(number)) throw new Error(`${flag} exige um número inteiro.`);
  return number;
}
function requiredValue(args, index, flag) {
  const value = args[index];
  if (!value || value.startsWith("--")) throw new Error(`${flag} exige um valor.`);
  return value;
}
