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
    main: tuple(row.pri_eff),
    innate: tuple(row.prefix_eff),
    substats: tuples(row.sec_eff),
  };
}

function readArtifact(row) {
  return {
    ...numbers(row, ["type", "attribute", "unit_style", "slot", "level", "rank", "natural_rank", "extra"]),
    locked: typeof row.locked === "boolean" ? row.locked : numbers(row, ["locked"]).locked,
    main: tuple(row.pri_effect),
    substats: tuples(row.sec_effects),
  };
}

function readRelic(row) {
  return {
    ...numbers(row, ["type", "upgrade_curr", "durability", "extra"]),
    locked: typeof row.locked === "boolean" ? row.locked : numbers(row, ["locked"]).locked,
    main: tuple(row.pri_effect),
    secondary: tuple(row.sec_effect),
  };
}

function readRtaAssignments(rows, itemIdField, extraFields = []) {
  return records(rows).flatMap((row) => {
    const unitId = gameId(row.occupied_id);
    const itemId = gameId(row[itemIdField]);
    return unitId && itemId ? [{ unitId, itemId, ...numbers(row, extraFields) }] : [];
  });
}

function readSiegeDefenses(compositions, loadouts) {
  const byDeckId = new Map(records(loadouts).map((deck) => [gameId(deck.deck_id), deck.equip]));
  return records(compositions).flatMap((deck) => {
    const deckId = gameId(deck.deck_id);
    if (!deckId) return [];

    const equipment = records(byDeckId.get(deckId)).flatMap((row) => {
      const unitId = gameId(row.unit_id);
      if (!unitId) return [];
      return [{ unitId, runeIds: asRows(row.rune_id_list).map(gameId), artifactIds: asRows(row.artifact_id_list).map(gameId) }];
    });
    return [{ deckId, unitIds: asRows(deck.unit_id_list).map(gameId), equipment }];
  });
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
      ...numbers(unit, ["unit_level", "class", "attribute", "building_id", "homunculus"]),
      baseStats: numbers(unit, ["con", "atk", "def", "spd", "critical_rate", "critical_damage", "resist", "accuracy"]),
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
    runeLocks: records(source.rune_lock_list).map((row) => numbers(row, ["rune_id", "lock_type"])),
    runeCrafts: records(source.rune_craft_item_list).map((row) => numbers(row, ["craft_item_id", "craft_type", "craft_type_id", "amount"])),
    artifactCrafts: records(source.artifact_crafts).map((row) => numbers(row, ["rid", "master_id", "type", "quantity"])),
    wizardSkills: records(source.wizard_skill_list).map((row) => numbers(row, ["skill_id", "level"])),
    guildSkills: records(source.guild?.guild_skills).map((row) => numbers(row, ["skill_id", "level"])),
  };
}
