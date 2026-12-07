import { mkdir, readFile, readdir, rename, stat, unlink, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const READY_SCHEMA_VERSION = 1;
const BATCH_STATE_VERSION = 1;

export async function inspectSiegePreflight(options = {}) {
  const paths = resolvePaths(options);
  const entries = await readDirectory(paths.capturesDir);
  const captureFiles = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
    .map((entry) => entry.name)
    .sort();
  const [stateExists, reportExists, ready] = await Promise.all([
    fileExists(paths.stateFile),
    fileExists(paths.reportFile),
    readOptionalJson(paths.readyFile),
  ]);
  return {
    schemaVersion: 1,
    inspectedAt: (options.now || new Date()).toISOString(),
    ...paths,
    status: ready?.status || "not_prepared",
    preparedAt: ready?.preparedAt || null,
    captureCount: captureFiles.length,
    captureFiles,
    commandCounts: countCommands(captureFiles),
    batchStateExists: stateExists,
    batchReportExists: reportExists,
    readyForSummary: ready?.status === "awaiting_captures" && captureFiles.length > 0,
  };
}

export async function applySiegePreflight(options = {}) {
  const now = options.now || new Date();
  const before = await inspectSiegePreflight({ ...options, now });
  for (const name of before.captureFiles) await unlink(resolve(before.capturesDir, name));
  if (before.batchReportExists) await unlink(before.reportFile);

  const preparedAt = now.toISOString();
  await writeJsonAtomic(before.stateFile, {
    version: BATCH_STATE_VERSION,
    createdAt: preparedAt,
    files: {},
    bases: {},
    pending: {},
    preflight: { preparedAt },
  });
  const ready = {
    schemaVersion: READY_SCHEMA_VERSION,
    status: "awaiting_captures",
    preparedAt,
    capturesDir: before.capturesDir,
    deletedCaptureCount: before.captureFiles.length,
    batchReportRemoved: before.batchReportExists,
  };
  await writeJsonAtomic(before.readyFile, ready);

  return {
    schemaVersion: 1,
    action: "prepared",
    preparedAt,
    capturesDir: before.capturesDir,
    deletedCaptureCount: before.captureFiles.length,
    batchReportRemoved: before.batchReportExists,
    batchStateReset: true,
    status: ready.status,
  };
}

function resolvePaths(options) {
  return {
    capturesDir: resolve(expandHome(options.capturesDir)),
    stateFile: resolve(expandHome(options.stateFile)),
    reportFile: resolve(expandHome(options.reportFile)),
    readyFile: resolve(expandHome(options.readyFile)),
  };
}

async function readDirectory(path) {
  try {
    return await readdir(path, { withFileTypes: true });
  } catch (error) {
    if (error.code === "ENOENT") throw new Error(`Diretório de captures não encontrado: ${path}`);
    throw error;
  }
}

async function fileExists(path) {
  try {
    await stat(path);
    return true;
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
}

async function readOptionalJson(path) {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

function countCommands(files) {
  const counts = {};
  for (const file of files) {
    const command = file.replace(/^\d+-/, "").replace(/\.json$/, "");
    counts[command] = (counts[command] || 0) + 1;
  }
  return Object.fromEntries(Object.entries(counts).sort(([left], [right]) => left.localeCompare(right)));
}

async function writeJsonAtomic(path, value) {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.tmp-${process.pid}`;
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  await rename(temporary, path);
}

function expandHome(path) {
  if (!path) throw new Error("Caminho obrigatório não informado.");
  return path.startsWith("~/") ? resolve(process.env.HOME || "", path.slice(2)) : path;
}
