import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import test from "node:test";
import { applySiegePreflight, inspectSiegePreflight } from "../lib/siege-preflight.js";

test("apaga captures, reinicia o batch e aguarda novos JSONs", async (context) => {
  const root = await mkdtemp(resolve(tmpdir(), "siege-preflight-"));
  context.after(() => rm(root, { recursive: true, force: true }));
  const capturesDir = resolve(root, "captures");
  const stateFile = resolve(root, "batch/state.json");
  const reportFile = resolve(root, "batch/latest.json");
  const readyFile = resolve(root, "preflight/ready.json");
  await mkdir(capturesDir, { recursive: true });
  await mkdir(resolve(root, "batch"), { recursive: true });
  await writeFile(resolve(capturesDir, "100-GetGuildSiegeMatchupInfo.json"), "{}\n");
  await writeFile(resolve(capturesDir, "101-GetGuildSiegeBaseDefenseUnitList.json"), "{}\n");
  await writeFile(resolve(capturesDir, "keep.txt"), "não mover\n");
  await writeFile(stateFile, '{"version":1,"files":{"old":true},"bases":{},"pending":{}}\n');
  await writeFile(reportFile, '{"old":true}\n');
  const options = {
    capturesDir, stateFile, reportFile, readyFile,
    now: new Date("2026-11-23T20:00:00.000Z"),
  };

  const preview = await inspectSiegePreflight(options);
  assert.equal(preview.captureCount, 2);
  assert.equal(preview.commandCounts.GetGuildSiegeBaseDefenseUnitList, 1);
  assert.equal(preview.batchStateExists, true);

  const applied = await applySiegePreflight(options);
  assert.equal(applied.deletedCaptureCount, 2);
  assert.equal(applied.batchStateReset, true);
  assert.deepEqual((await readdir(capturesDir)).sort(), ["keep.txt"]);
  await assert.rejects(readFile(reportFile, "utf8"), /ENOENT/);
  const state = JSON.parse(await readFile(stateFile, "utf8"));
  assert.deepEqual(state.files, {});
  assert.deepEqual(state.pending, {});
  const ready = JSON.parse(await readFile(readyFile, "utf8"));
  assert.equal(ready.status, "awaiting_captures");
  assert.equal(ready.deletedCaptureCount, 2);

  await writeFile(resolve(capturesDir, "200-GetGuildSiegeBaseDefenseUnitList.json"), "{}\n");
  const status = await inspectSiegePreflight(options);
  assert.equal(status.captureCount, 1);
  assert.equal(status.readyForSummary, true);
});
