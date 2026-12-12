export const SWEX_PROFILE_VERSION = 1;

export function swexProfileKey(player) {
  const nickname = player.trim().normalize("NFC").toLocaleLowerCase("pt-BR");
  return nickname ? `arkhaeon.swex-profile:${nickname}` : "";
}

export function readStoredSwexProfile(player) {
  const key = swexProfileKey(player);
  const stored = key && localStorage.getItem(key);
  if (!stored) return null;

  const profile = JSON.parse(stored);
  if (profile?.schemaVersion !== SWEX_PROFILE_VERSION || !profile?.wizard?.name
      || !Number.isFinite(Date.parse(profile.importedAt))
      || !profile.monstersById || !profile.runesById || !profile.artifactsById) {
    throw new Error("Formato local inválido");
  }
  return profile;
}

export function storeSwexProfile(profile) {
  try {
    localStorage.setItem(swexProfileKey(profile.wizard.name), JSON.stringify(profile));
  } catch (error) {
    throw new Error(error.name === "QuotaExceededError"
      ? "O armazenamento deste site está cheio. Libere espaço neste navegador e tente novamente."
      : "Não foi possível salvar o perfil. Permita o armazenamento deste site e tente novamente.");
  }
}

export async function readSwexFile(file) {
  let text;
  try {
    text = await file.text();
  } catch {
    throw new Error("Não foi possível ler o arquivo selecionado. Tente selecioná-lo novamente.");
  }
  let source;
  try {
    source = JSON.parse(text);
  } catch {
    throw new Error("O arquivo não contém um JSON válido. Gere um novo export no SWEX e tente novamente.");
  }
  return normalizeSwexProfile(source);
}

const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const asRows = (value) => Array.isArray(value) ? value : isRecord(value) ? Object.values(value) : [];
const records = (value) => asRows(value).filter(isRecord);

function gameId(value) {
  const id = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function numbers(row, fields) {
  return Object.fromEntries(fields.filter((field) => Number.isFinite(row[field])).map((field) => [field, row[field]]));
}

function tuple(value) {
  return Array.isArray(value) && value.every(Number.isFinite) ? value : undefined;
}

function tuples(values) {
  return asRows(values).map(tuple).filter(Boolean);
}

function indexItems(table, items, idField, readItem) {
  const ids = [];
  for (const item of records(items)) {
    const id = gameId(item[idField]);
    if (!id) continue;
    table[id] = readItem(item);
    ids.push(id);
  }
  return [...new Set(ids)];
}

function readRune(row) {
  return {
    ...numbers(row, ["slot_no", "set_id", "class", "rank", "upgrade_curr", "upgrade_limit", "extra", "base_value"]),
    main: tuple(row.pri_eff ?? row.main),
    innate: tuple(row.prefix_eff ?? row.innate),
    substats: tuples(row.sec_eff ?? row.substats),
  };
}

function readArtifact(row) {
  return {
    ...numbers(row, ["type", "attribute", "unit_style", "slot", "level", "rank", "natural_rank", "extra"]),
    locked: typeof row.locked === "boolean" ? row.locked : numbers(row, ["locked"]).locked,
    main: tuple(row.pri_effect ?? row.main),
    substats: tuples(row.sec_effects ?? row.substats),
  };
}

function readRelic(row) {
  return {
    ...numbers(row, ["type", "upgrade_curr", "durability", "extra"]),
    locked: typeof row.locked === "boolean" ? row.locked : numbers(row, ["locked"]).locked,
    main: tuple(row.pri_effect ?? row.main),
    secondary: tuple(row.sec_effect ?? row.secondary),
  };
}

function readRtaAssignments(rows, itemIdField, extraFields = []) {
  return records(rows).flatMap((row) => {
    const unitId = gameId(row.occupied_id);
    const itemId = gameId(row[itemIdField]);
    return unitId && itemId ? [{ unitId, itemId, ...numbers(row, extraFields) }] : [];
  });
}

const itemIds = (list) => asRows(list).map(gameId);
const isList = (list) => Array.isArray(list) || isRecord(list);

function readDeckEquipment(loadout) {
  return records(loadout).flatMap((row) => {
    const unitId = gameId(row.unit_id ?? row.unitId);
    if (!unitId) return [];
    const relicIds = row.relic_id_list ?? row.relicIds;
    return [{
      unitId,
      runeIds: itemIds(row.rune_id_list ?? row.runeIds),
      artifactIds: itemIds(row.artifact_id_list ?? row.artifactIds),
      ...(isList(relicIds) ? { relicIds: itemIds(relicIds) } : {}),
    }];
  });
}

function readDeckPresets(decks) {
  if (!isList(decks)) return undefined;
  return records(decks).flatMap((deck) => {
    const deckType = gameId(deck.deck_type ?? deck.deckType);
    const sequence = deck.deck_seq ?? deck.sequence;
    if (!deckType || !Number.isSafeInteger(sequence) || sequence < 0) return [];
    const equipment = deck.equip ?? deck.equipment;
    return [{
      deckType, sequence,
      leaderUnitId: gameId(deck.leader_unit_id ?? deck.leaderUnitId),
      unitIds: itemIds(deck.unit_id_list ?? deck.unitIds),
      ...(isList(equipment) ? { equipment: readDeckEquipment(equipment) } : {}),
    }];
  });
}

function readSiegeDefenses(compositions, loadouts) {
  const byDeckId = new Map(records(loadouts).map((deck) => [gameId(deck.deck_id), deck.equip]));
  return records(compositions).flatMap((deck) => {
    const deckId = gameId(deck.deck_id);
    if (!deckId) return [];

    return [{ deckId, unitIds: itemIds(deck.unit_id_list), equipment: readDeckEquipment(byDeckId.get(deckId)) }];
  });
}

const unitFields = ["unit_level", "class", "attribute", "building_id", "homunculus"];
const baseStatFields = ["con", "atk", "def", "spd", "critical_rate", "critical_damage", "resist", "accuracy"];
const skillFields = ["skill_id", "level"];
const runeLockFields = ["rune_id", "lock_type"];
const runeCraftFields = ["craft_item_id", "craft_type", "craft_type_id", "amount"];
const artifactCraftFields = ["rid", "master_id", "type", "quantity"];

function captureTime(value) {
  const time = typeof value === "string" ? Date.parse(value) : Number.isFinite(value) ? value * 1000 : NaN;
  if (time >= Date.UTC(2015, 0, 1) && time <= Date.now() + 600_000) return new Date(time).toISOString();
}

// Revalidate the normalized shape before cloud storage. This also works with older local inventories.
export function sanitizeSwexInventory(profile) {
  const wizardId = gameId(profile?.wizard?.id);
  const wizardName = typeof profile?.wizard?.name === "string" ? profile.wizard.name.trim() : "";
  if (profile?.schemaVersion !== SWEX_PROFILE_VERSION || !wizardId || !wizardName || [...wizardName].length > 32
      || !isRecord(profile.monstersById) || !isRecord(profile.runesById) || !isRecord(profile.artifactsById)) {
    throw new Error("Inventário inválido.");
  }
  const readTable = (table, read) => Object.fromEntries(Object.entries(table ?? {}).flatMap(([key, item]) =>
    gameId(key) && isRecord(item) ? [[key, read(item)]] : []));
  const readNumbers = (list, fields) => records(list).map((item) => numbers(item, fields));
  const deckPresets = readDeckPresets(profile.deckPresets);
  const importedAt = Date.parse(profile.importedAt);
  return {
    schemaVersion: SWEX_PROFILE_VERSION,
    importedAt: Number.isFinite(importedAt) ? new Date(importedAt).toISOString() : new Date().toISOString(),
    capturedAt: captureTime(profile.capturedAt),
    wizard: { id: wizardId, name: wizardName, ...numbers(profile.wizard, ["wizard_level"]) },
    monstersById: readTable(profile.monstersById, (unit) => {
      const masterId = gameId(unit.masterId);
      if (!masterId) throw new Error("Monstro inválido no inventário.");
      return {
        masterId,
        ...numbers(unit, unitFields),
        baseStats: numbers(isRecord(unit.baseStats) ? unit.baseStats : {}, baseStatFields),
        skills: tuples(unit.skills),
        runeIds: itemIds(unit.runeIds),
        artifactIds: itemIds(unit.artifactIds),
        relicIds: itemIds(unit.relicIds),
      };
    }),
    runesById: readTable(profile.runesById, readRune),
    artifactsById: readTable(profile.artifactsById, readArtifact),
    relicsById: readTable(profile.relicsById, readRelic),
    rta: {
      runeAssignments: readNumbers(profile.rta?.runeAssignments, ["unitId", "itemId"]),
      artifactAssignments: readNumbers(profile.rta?.artifactAssignments, ["unitId", "itemId", "slot", "artifact_type"]),
    },
    siegeDefenses: records(profile.siegeDefenses).flatMap((deck) => {
      const deckId = gameId(deck.deckId);
      if (!deckId) return [];
      return [{
        deckId, unitIds: itemIds(deck.unitIds),
        equipment: readDeckEquipment(deck.equipment),
      }];
    }),
    ...(deckPresets !== undefined ? { deckPresets } : {}),
    runeLocks: readNumbers(profile.runeLocks, runeLockFields),
    runeCrafts: readNumbers(profile.runeCrafts, runeCraftFields),
    artifactCrafts: readNumbers(profile.artifactCrafts, artifactCraftFields),
    wizardSkills: readNumbers(profile.wizardSkills, skillFields),
    guildSkills: readNumbers(profile.guildSkills, skillFields),
  };
}

export function normalizeSwexProfile(source) {
  const wizard = source?.wizard_info;
  const wizardId = gameId(wizard?.wizard_id) ?? gameId(source?.wizard_id);
  const wizardName = typeof wizard?.wizard_name === "string" ? wizard.wizard_name.trim() : "";
  if (!wizardId || !wizardName || !Array.isArray(source.unit_list)
      || (source.command !== undefined && source.command !== "HubUserLogin")
      || (source.ret_code !== undefined && source.ret_code !== 0)) {
    throw new Error("O arquivo não é um export de conta do SWEX. Selecione o JSON do perfil gerado pelo exportador.");
  }

  const monstersById = Object.create(null);
  const runesById = Object.create(null);
  const artifactsById = Object.create(null);
  const relicsById = Object.create(null);
  const deckPresets = readDeckPresets(source.deck_list);
  indexItems(runesById, source.runes, "rune_id", readRune);
  indexItems(artifactsById, source.artifacts, "rid", readArtifact);
  indexItems(relicsById, source.relics, "rid", readRelic);

  for (const unit of source.unit_list) {
    const unitId = gameId(unit?.unit_id);
    const masterId = gameId(unit?.unit_master_id);
    if (!unitId || !masterId || Object.hasOwn(monstersById, unitId)) {
      throw new Error("O export contém um registro de monstro inválido. Gere um novo JSON no SWEX e tente novamente.");
    }
    monstersById[unitId] = {
      masterId,
      ...numbers(unit, unitFields),
      baseStats: numbers(unit, baseStatFields),
      skills: tuples(unit.skills),
      runeIds: indexItems(runesById, unit.runes, "rune_id", readRune),
      artifactIds: indexItems(artifactsById, unit.artifacts, "rid", readArtifact),
      relicIds: indexItems(relicsById, unit.relics, "rid", readRelic),
    };
  }

  // Only keep fields used for account inventory and loadouts. The login payload has session keys and social data.
  return {
    schemaVersion: SWEX_PROFILE_VERSION,
    importedAt: new Date().toISOString(),
    capturedAt: captureTime(source.tvalue),
    wizard: { id: wizardId, name: wizardName, ...numbers(wizard, ["wizard_level"]) },
    monstersById,
    runesById,
    artifactsById,
    relicsById,
    rta: {
      runeAssignments: readRtaAssignments(source.world_arena_rune_equip_list, "rune_id"),
      artifactAssignments: readRtaAssignments(source.world_arena_artifact_equip_list, "artifact_id", ["slot", "artifact_type"]),
    },
    siegeDefenses: readSiegeDefenses(source.guildsiege_defense_deck_unit_list, source.guildsiege_defense_deck_equip_list),
    ...(deckPresets !== undefined ? { deckPresets } : {}),
    runeLocks: records(source.rune_lock_list).map((row) => numbers(row, runeLockFields)),
    runeCrafts: records(source.rune_craft_item_list).map((row) => numbers(row, runeCraftFields)),
    artifactCrafts: records(source.artifact_crafts).map((row) => numbers(row, artifactCraftFields)),
    wizardSkills: records(source.wizard_skill_list).map((row) => numbers(row, skillFields)),
    guildSkills: records(source.guild?.guild_skills).map((row) => numbers(row, skillFields)),
  };
}
