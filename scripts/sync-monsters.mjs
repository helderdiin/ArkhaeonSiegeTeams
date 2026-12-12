import { mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { detectEquivalentMonsterGroups } from "../lib/monster-equivalence.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const catalogPath = resolve(root, "dist/data/monsters.json");
const artifactTypesPath = resolve(root, "dist/data/artifact-monster-types.json");
const imageDirectory = resolve(root, "dist/assets/monsters");
const apiRoot = "https://swarfarm.com/api/v2/monsters/";
const imageRoot = "https://swarfarm.com/static/herders/images/monsters/";
const validElements = new Set(["fire", "water", "wind", "light", "dark"]);

const localCatalog = JSON.parse(await readFile(catalogPath, "utf8"));
const remote = await fetchAllMonsters();
const playable = remote.filter((monster) =>
  monster.obtainable === true &&
  monster.awaken_level >= 1 &&
  validElements.has(String(monster.element).toLowerCase()) &&
  monster.image_filename
);

const remoteByFamily = Map.groupBy(playable, (monster) => monster.family_id);
const existingByCom2us = new Map(localCatalog.monsters.map((monster) => [monster.externalIds?.com2us, monster]));
const usedIds = new Set(localCatalog.monsters.map((monster) => monster.id));
const merged = [...localCatalog.monsters];

for (const remoteMonster of playable) {
  const existingMonster = existingByCom2us.get(remoteMonster.com2us_id);
  if (existingMonster) {
    existingMonster.familyId = remoteMonster.family_id;
    existingMonster.skillGroupId = remoteMonster.skill_group_id;
    existingMonster.bestiarySlug = remoteMonster.bestiary_slug;
    existingMonster.gameData ||= {};
    existingMonster.gameData.awakenLevel = remoteMonster.awaken_level;
    existingMonster.gameData.obtainable = remoteMonster.obtainable;
    existingMonster.gameData.relatedForms = (remoteByFamily.get(remoteMonster.family_id) || [])
      .filter((form) => form.com2us_id !== remoteMonster.com2us_id)
      .map(toRelatedForm);
    existingMonster.gameData.leaderSkill = toLeaderSkill(remoteMonster.leader_skill);
    if (remoteMonster.awaken_level === 2) {
      existingMonster.image = `assets/monsters/${basename(remoteMonster.image_filename)}`;
      existingMonster.gameData.awakenLevel = remoteMonster.awaken_level;
    }
    continue;
  }
  const element = remoteMonster.element.toLowerCase();
  const id = uniqueId(remoteMonster, usedIds);
  usedIds.add(id);
  const forms = (remoteByFamily.get(remoteMonster.family_id) || [])
    .filter((form) => form.com2us_id !== remoteMonster.com2us_id)
    .map(toRelatedForm);
  merged.push({
    id,
    name: remoteMonster.awaken_level === 2 ? `${remoteMonster.name} 2A` : remoteMonster.name,
    canonicalName: remoteMonster.name,
    element,
    image: `assets/monsters/${basename(remoteMonster.image_filename)}`,
    aliases: remoteMonster.awaken_level === 2 ? [remoteMonster.name] : [],
    externalIds: { com2us: remoteMonster.com2us_id, swarfarm: remoteMonster.id },
    familyId: remoteMonster.family_id,
    skillGroupId: remoteMonster.skill_group_id,
    bestiarySlug: remoteMonster.bestiary_slug,
    gameData: {
      awakenLevel: remoteMonster.awaken_level,
      obtainable: remoteMonster.obtainable,
      leaderSkill: toLeaderSkill(remoteMonster.leader_skill),
      relatedForms: forms,
    },
    identitySource: { providerId: "swarfarm", matchedBy: "name_and_element" },
  });
}

merged.sort((a, b) => a.name.localeCompare(b.name, "en") || a.element.localeCompare(b.element));
const deduplicated = [...new Map(merged.map((monster) => [monster.externalIds.com2us, monster])).values()];
const primaryCom2usIds = new Set(deduplicated.map((monster) => monster.externalIds.com2us));
const lookupForms = remote
  .filter((monster) =>
    Number.isFinite(Number(monster.com2us_id)) &&
    validElements.has(String(monster.element).toLowerCase()) &&
    String(monster.name || "").trim()
  )
  .filter((monster) => !primaryCom2usIds.has(monster.com2us_id))
  .map(toLookupForm)
  .sort((a, b) => a.externalIds.com2us - b.externalIds.com2us);

deduplicated.forEach((monster) => delete monster.equivalence);
const catalogByCom2us = new Map(deduplicated.map((monster) => [monster.externalIds.com2us, monster]));
const equivalentGroups = detectEquivalentMonsterGroups(playable);
for (const group of equivalentGroups) {
  const variants = group.variantCom2usIds.map((com2usId) => catalogByCom2us.get(com2usId)).filter(Boolean);
  const canonical = catalogByCom2us.get(group.canonicalCom2usId);
  if (!canonical || variants.length !== group.variantCom2usIds.length) continue;
  const equivalence = {
    key: group.key,
    canonicalId: canonical.id,
    variantIds: variants.map((monster) => monster.id),
  };
  variants.forEach((monster) => { monster.equivalence = equivalence; });
}

await mkdir(imageDirectory, { recursive: true });
const missingImages = deduplicated.filter((monster) => !existsSync(resolve(root, "dist", monster.image)));
let downloaded = 0;
await runPool(missingImages, 8, async (monster) => {
  const remoteMonster = remote.find((item) => item.com2us_id === monster.externalIds.com2us);
  if (!remoteMonster?.image_filename) return;
  const response = await fetch(`${imageRoot}${encodeURIComponent(basename(remoteMonster.image_filename))}`, {
    headers: { "User-Agent": "ArkhaeonSiegeTeams/0.2 catalog sync" },
  });
  if (!response.ok) throw new Error(`Imagem ${remoteMonster.image_filename}: HTTP ${response.status}`);
  await writeFile(resolve(imageDirectory, basename(remoteMonster.image_filename)), Buffer.from(await response.arrayBuffer()));
  downloaded += 1;
  if (downloaded % 100 === 0) console.log(`${downloaded}/${missingImages.length} imagens baixadas`);
});

const output = {
  schemaVersion: 4,
  metadata: {
    identityProvider: "swarfarm",
    leaderSkillProvider: "swarfarm",
    synchronizedAt: new Date().toISOString(),
    remoteRecordCount: remote.length,
    equivalentKitCount: equivalentGroups.length,
    selection: "primary monsters are obtainable awakened forms; lookupForms covers every named elemental form returned by SWARFARM",
  },
  lookupForms,
  monsters: deduplicated,
};
await writeFile(catalogPath, `${JSON.stringify(output, null, 2)}\n`);

const archetypes = new Map([["Attack", 1], ["Defense", 2], ["HP", 3], ["Support", 4]]);
const artifactTypes = Object.fromEntries([...Map.groupBy(remote, (monster) => monster.com2us_id)]
  .flatMap(([id, forms]) => {
    const types = new Set(forms.map(({ archetype }) => archetypes.get(archetype)).filter(Boolean));
    return id && types.size === 1 ? [[id, [...types][0]]] : [];
  }));
await writeFile(artifactTypesPath, `${JSON.stringify(artifactTypes)}\n`);

console.log(JSON.stringify({
  remoteRecords: remote.length,
  playableRecords: playable.length,
  previousCatalog: localCatalog.monsters.length,
  currentCatalog: deduplicated.length,
  lookupForms: lookupForms.length,
  equivalentKits: equivalentGroups.length,
  downloadedImages: downloaded,
}, null, 2));

async function fetchAllMonsters() {
  const first = await fetchPage(1);
  const pageSize = first.results.length;
  const pageCount = Math.ceil(first.count / pageSize);
  const pages = await Promise.all(Array.from({ length: pageCount - 1 }, (_, index) => fetchPage(index + 2)));
  return [first, ...pages].flatMap((page) => page.results);
}

async function fetchPage(page) {
  const response = await fetch(`${apiRoot}?page=${page}`, {
    headers: { "User-Agent": "ArkhaeonSiegeTeams/0.2 catalog sync" },
  });
  if (!response.ok) throw new Error(`SWARFARM página ${page}: HTTP ${response.status}`);
  return response.json();
}

function uniqueId(monster, used) {
  const base = slugify(monster.name);
  const element = String(monster.element).toLowerCase();
  const candidates = [
    base,
    `${base}-${element}`,
    monster.awaken_level === 2 ? `${base}-${element}-2a` : `${base}-${element}-${monster.com2us_id}`,
    `${base}-${element}-${monster.com2us_id}`,
  ];
  return candidates.find((candidate) => !used.has(candidate));
}

function slugify(value) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function toRelatedForm(monster) {
  return {
    com2usId: monster.com2us_id,
    swarfarmId: monster.id,
    awakenLevel: monster.awaken_level,
    obtainable: monster.obtainable,
    bestiarySlug: monster.bestiary_slug,
  };
}

function toLookupForm(monster) {
  const element = String(monster.element).toLowerCase();
  const elementLabel = element[0].toUpperCase() + element.slice(1);
  const image = monster.image_filename ? `assets/monsters/${basename(monster.image_filename)}` : null;
  return {
    id: null,
    name: monster.name,
    canonicalName: `${monster.name} (${elementLabel})`,
    element,
    image: image && existsSync(resolve(root, "dist", image)) ? image : null,
    aliases: [],
    externalIds: { com2us: monster.com2us_id, swarfarm: monster.id },
    familyId: monster.family_id,
    skillGroupId: monster.skill_group_id,
    bestiarySlug: monster.bestiary_slug,
    gameData: {
      awakenLevel: monster.awaken_level,
      obtainable: monster.obtainable,
      leaderSkill: toLeaderSkill(monster.leader_skill),
    },
    identitySource: { providerId: "swarfarm", matchedBy: "com2us_id" },
  };
}

function toLeaderSkill(leaderSkill) {
  if (!leaderSkill) return null;
  const attribute = String(leaderSkill.attribute || "").trim();
  const amount = Number(leaderSkill.amount);
  const area = leaderSkill.area ? String(leaderSkill.area).trim() : null;
  const element = leaderSkill.element ? String(leaderSkill.element).toLowerCase() : null;
  const attributeMeta = leaderAttributeMeta(attribute);
  return {
    sourceId: Number(leaderSkill.id) || null,
    attribute,
    attributeLabel: attributeMeta.label,
    amount: Number.isFinite(amount) ? amount : null,
    area,
    areaLabel: leaderAreaLabel(area),
    element,
    elementLabel: leaderElementLabel(element),
    icon: attributeMeta.icon,
    description: leaderSkillDescription({ attributeMeta, amount, area, element }),
  };
}

function leaderAttributeMeta(attribute) {
  const attributes = {
    "Attack Power": { label: "Poder de Ataque", article: "o", icon: "attack" },
    "Attack Speed": { label: "Velocidade de Ataque", article: "a", icon: "speed" },
    Defense: { label: "Defesa", article: "a", icon: "defense" },
    HP: { label: "HP", article: "o", icon: "hp" },
    "Critical DMG": { label: "Dano Crítico", article: "o", icon: "critical-damage" },
    "Critical Rate": { label: "Taxa Crítica", article: "a", icon: "critical-rate" },
    Accuracy: { label: "Precisão", article: "a", icon: "accuracy" },
    Resistance: { label: "Resistência", article: "a", icon: "resistance" },
  };
  return attributes[attribute] || { label: attribute || "Atributo", article: "o", icon: "generic" };
}

function leaderAreaLabel(area) {
  const areas = {
    Arena: "Arena",
    Dungeon: "Dungeons",
    Element: "Elemento",
    General: "Todos os conteúdos",
    Guild: "Conteúdo de Guilda",
  };
  return area ? (areas[area] || area) : "Todos os conteúdos";
}

function leaderAreaPhrase(area) {
  const phrases = {
    Arena: " na Arena",
    Dungeon: " nas Dungeons",
    Element: "",
    General: "",
    Guild: " em Batalhas de Guilda",
  };
  return area ? (phrases[area] ?? ` em ${leaderAreaLabel(area)}`) : "";
}

function leaderElementLabel(element) {
  const elements = { fire: "Fogo", water: "Água", wind: "Vento", light: "Luz", dark: "Trevas" };
  return element ? (elements[element] || element) : null;
}

function leaderSkillDescription({ attributeMeta, amount, area, element }) {
  const scope = element
    ? ` dos monstros aliados de ${leaderElementLabel(element)}`
    : " dos monstros aliados";
  const areaPhrase = leaderAreaPhrase(area);
  const amountPhrase = Number.isFinite(amount) ? ` em ${amount}%` : "";
  return `Aumenta ${attributeMeta.article} ${attributeMeta.label}${scope}${areaPhrase}${amountPhrase}.`;
}

async function runPool(items, concurrency, worker) {
  const queue = [...items];
  const workers = Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
    while (queue.length) await worker(queue.shift());
  });
  await Promise.all(workers);
}
