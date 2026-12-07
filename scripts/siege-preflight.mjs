#!/usr/bin/env node

import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { applySiegePreflight, inspectSiegePreflight } from "../lib/siege-preflight.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const defaults = {
  capturesDir: "~/Library/Application Support/com.diegomn.swexng/profiles/captures",
  stateFile: resolve(root, ".siege-batch/state.json"),
  reportFile: resolve(root, ".siege-batch/latest.json"),
  readyFile: resolve(root, ".siege-preflight/ready.json"),
  apply: false,
  status: false,
  json: false,
};

try {
  const options = parseArgs(process.argv.slice(2), defaults);
  const result = options.apply
    ? await applySiegePreflight(options)
    : await inspectSiegePreflight(options);
  console.log(options.json ? JSON.stringify(result, null, 2) : formatResult(result, options));
} catch (error) {
  console.error(`Erro no preflight de Siege: ${error.message}`);
  process.exitCode = 1;
}

function parseArgs(args, options) {
  const result = { ...options };
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === "--apply") result.apply = true;
    else if (argument === "--status") result.status = true;
    else if (argument === "--json") result.json = true;
    else if (argument === "--captures-dir") result.capturesDir = requiredValue(args, ++index, argument);
    else if (argument === "--state-file") result.stateFile = requiredValue(args, ++index, argument);
    else if (argument === "--report-file") result.reportFile = requiredValue(args, ++index, argument);
    else if (argument === "--ready-file") result.readyFile = requiredValue(args, ++index, argument);
    else throw new Error(`Opção desconhecida: ${argument}`);
  }
  if (result.apply && result.status) throw new Error("Use apenas um entre --apply e --status.");
  return result;
}

function requiredValue(args, index, flag) {
  const value = args[index];
  if (!value || value.startsWith("--")) throw new Error(`${flag} exige um valor.`);
  return value;
}

function formatResult(result, options) {
  if (options.apply) {
    return [
      "SIEGE PREFLIGHT CONCLUÍDO",
      `Captures apagados: ${result.deletedCaptureCount}`,
      `Estado do batch reiniciado: ${result.batchStateReset ? "sim" : "não"}`,
      "Status: aguardando novos captures. Diga ready depois de abrir as bases.",
    ].join("\n");
  }
  const label = options.status ? "STATUS DO SIEGE PREFLIGHT" : "PRÉVIA DO SIEGE PREFLIGHT";
  return [
    label,
    `JSONs na raiz de captures: ${result.captureCount}`,
    `Estado anterior do batch: ${result.batchStateExists ? "presente" : "ausente"}`,
    `Preparação: ${result.status}`,
    `Pronto para resumir: ${result.readyForSummary ? "sim" : "não"}`,
  ].join("\n");
}
