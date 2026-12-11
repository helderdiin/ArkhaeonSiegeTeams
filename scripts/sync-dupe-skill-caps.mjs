import { readFile, writeFile } from "node:fs/promises";
import { prepareDupeTargets } from "../dist/swex-dupes.js";

const data = new URL("../dist/data/", import.meta.url);
const api = "https://swarfarm.com/api/v2/";
const readData = async (name) => JSON.parse(await readFile(new URL(name, data), "utf8"));
const [catalog, rules] = await Promise.all([readData("monsters.json"), readData("siege-dupe-targets.json")]);
const { targets, mentions } = prepareDupeTargets(catalog, rules);
const masterIds = new Set([...targets, ...mentions].flatMap(({ forms }) => [...forms.keys()]));

async function readPages(collection, select) {
  const index = new Map();
  let url = `${api}${collection}/?page_size=500`;
  while (url) {
    const response = await fetch(url, {
      headers: { "User-Agent": "ArkhaeonSiegeTeams dupe skill catalog sync" },
      signal: AbortSignal.timeout(25000),
    });
    if (!response.ok) throw new Error(`SWARFARM ${collection}: HTTP ${response.status}`);
    const page = await response.json();
    for (const entry of page.results) {
      const item = select(entry);
      if (item) index.set(...item);
    }
    url = page.next;
  }
  return index;
}

const monsterSkills = await readPages("monsters", (entry) => masterIds.has(entry.com2us_id) && [entry.com2us_id, entry.skills]);
const wantedSkills = new Set([...monsterSkills.values()].flat());
const skillCaps = await readPages("skills", (entry) => wantedSkills.has(entry.id) && [entry.id, [entry.com2us_id, entry.max_level]]);

const byMasterId = {};
for (const [masterId, skills] of monsterSkills) {
  if (!Array.isArray(skills) || !skills.length) continue;
  const caps = skills.map((id) => skillCaps.get(id));
  if (caps.some((cap) => !cap || !cap.every((value) => Number.isInteger(value) && value > 0))) continue;
  byMasterId[masterId] = caps.filter(([, level]) => level > 1);
}
if (!Object.keys(byMasterId).length) throw new Error("Nenhum limite de habilidade encontrado no SWARFARM");

await writeFile(new URL("siege-dupe-skill-caps.json", data), JSON.stringify({
  source: api,
  synchronizedAt: new Date().toISOString(),
  byMasterId,
}, null, 2) + "\n");
console.log(`Limites de habilidade consultados para ${Object.keys(byMasterId).length} de ${masterIds.size} formas.`);
