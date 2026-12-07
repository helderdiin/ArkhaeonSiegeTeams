import { createHash } from "node:crypto";

export const SNAPSHOT_SCHEMA_VERSION = 1;
export const SNAPSHOT_FRESHNESS_HOURS = 26;

const EMPTY_ALTERNATIVES = [[], [], []];

function normalizedAlternatives(value) {
  return [0, 1, 2].map((index) => (
    Array.isArray(value?.[index]) ? value[index].map(String) : []
  ));
}

function individualMonsterName(monster) {
  const name = String(
    monster.localizedName || monster.canonicalName || monster.name || monster.id,
  ).replace(/\s+2A$/i, "").trim();
  return Number(monster.gameData?.awakenLevel || 0) === 2 ? `${name} 2A` : name;
}

export function createCatalogIndex(catalog) {
  if (!Array.isArray(catalog?.monsters) || catalog.monsters.length === 0) {
    throw new Error("Catálogo local de monstros inválido ou vazio.");
  }

  const rawById = new Map(catalog.monsters.map((monster) => [monster.id, monster]));
  const byId = new Map();

  for (const monster of catalog.monsters) {
    const canonical = rawById.get(monster.equivalence?.canonicalId) || monster;
    const variants = (monster.equivalence?.variantIds || [canonical.id])
      .map((id) => rawById.get(id))
      .filter(Boolean);
    const uniqueVariants = variants.filter((variant, index) => (
      variants.findIndex((candidate) => candidate.id === variant.id) === index
    ));
    byId.set(monster.id, {
      id: canonical.id,
      sourceId: monster.id,
      name: [...new Set(uniqueVariants.map(individualMonsterName))].join(" / "),
      element: canonical.element || monster.element || "neutral",
      image: canonical.image || monster.image || null,
      images: uniqueVariants.map((variant) => variant.image).filter(Boolean),
    });
  }

  return { schemaVersion: catalog.schemaVersion, byId };
}

function resolveMonster(id, catalogIndex, side) {
  if (id === "*") {
    return {
      id: "*",
      sourceId: "*",
      name: side === "attack" ? "Sem terceiro" : "Qualquer terceiro",
      element: "neutral",
      image: null,
      images: [],
    };
  }
  const monster = catalogIndex.byId.get(id);
  if (!monster) throw new Error(`Monstro desconhecido no snapshot: ${id}`);
  return monster;
}

function buildTeam(primary, alternatives, catalogIndex, side) {
  const normalizedPrimary = primary.map(String);
  const normalizedOptions = normalizedAlternatives(alternatives);
  const slots = normalizedPrimary.map((id, index) => ({
    slot: index + 1,
    primary: resolveMonster(id, catalogIndex, side),
    alternatives: normalizedOptions[index].map((alternativeId) => (
      resolveMonster(alternativeId, catalogIndex, side)
    )),
  }));
  const label = slots
    .filter((slot, index) => index < 2 || slot.primary.id !== "*")
    .map((slot) => [slot.primary.name, ...slot.alternatives.map((option) => option.name)].join(" / "))
    .join(" + ");

  return {
    monsterIds: normalizedPrimary,
    alternatives: normalizedOptions,
    label,
    slots,
  };
}

function assertUnique(rows, label) {
  const ids = new Set();
  for (const row of rows) {
    if (!row?.id) throw new Error(`${label}: registro sem id.`);
    if (ids.has(row.id)) throw new Error(`${label}: id duplicado ${row.id}.`);
    ids.add(row.id);
  }
  return ids;
}

function assertTeam(primary, alternatives, catalogIndex, label) {
  if (!Array.isArray(primary) || primary.length !== 3) {
    throw new Error(`${label}: composição precisa ter exatamente 3 slots.`);
  }
  if (!Array.isArray(alternatives) || alternatives.length !== 3
    || alternatives.some((slot) => !Array.isArray(slot))) {
    throw new Error(`${label}: alternativas precisam ter exatamente 3 listas.`);
  }
  for (const id of [...primary, ...alternatives.flat()]) {
    if (!id || (id !== "*" && !catalogIndex.byId.has(id))) {
      throw new Error(`${label}: monstro desconhecido ${id || "(vazio)"}.`);
    }
  }
}

export function validateSourceRows(rows, catalogIndex) {
  const defenses = rows.defenses || [];
  const strategies = rows.strategies || [];
  const comments = rows.comments || [];
  const edits = rows.edits || [];
  const defenseIds = assertUnique(defenses, "Defesas");
  const strategyIds = assertUnique(strategies, "Counters");
  assertUnique(comments, "Comentários");
  assertUnique(edits, "Edições");

  for (const defense of defenses) {
    assertTeam(defense.monsters, defense.alternatives, catalogIndex, `Defesa ${defense.id}`);
  }
  const defenseById = new Map(defenses.map((defense) => [defense.id, defense]));
  for (const strategy of strategies) {
    if (!defenseIds.has(strategy.defense_id)) {
      throw new Error(`Counter ${strategy.id}: defesa ${strategy.defense_id} não encontrada.`);
    }
    assertTeam(strategy.attack, strategy.attack_alternatives, catalogIndex, `Counter ${strategy.id}`);
    assertTeam(strategy.defense, strategy.defense_alternatives, catalogIndex, `Counter ${strategy.id} (defesa)`);
    const defense = defenseById.get(strategy.defense_id);
    if (JSON.stringify(strategy.defense) !== JSON.stringify(defense.monsters)
      || JSON.stringify(strategy.defense_alternatives || EMPTY_ALTERNATIVES)
        !== JSON.stringify(defense.alternatives || EMPTY_ALTERNATIVES)) {
      throw new Error(`Counter ${strategy.id}: composição diverge da defesa vinculada.`);
    }
  }
  for (const comment of comments) {
    if (!strategyIds.has(comment.strategy_id)) {
      throw new Error(`Comentário ${comment.id}: counter ${comment.strategy_id} não encontrado.`);
    }
  }
  for (const edit of edits) {
    if (!strategyIds.has(edit.strategy_id)) {
      throw new Error(`Edição ${edit.id}: counter ${edit.strategy_id} não encontrado.`);
    }
  }
}

function compactComment(row) {
  return {
    id: row.id,
    author: row.author_name,
    body: row.body,
    videoUrl: row.video_url || null,
    reaction: row.reaction === 1 || row.reaction === -1 ? row.reaction : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at || null,
  };
}

function compactEdit(row) {
  return {
    id: row.id,
    editor: row.editor_name,
    editedAt: row.edited_at,
  };
}

function timestampValue(value) {
  const time = Date.parse(value || "");
  return Number.isFinite(time) ? time : 0;
}

function latestTimestamp(values) {
  return values.filter(Boolean).sort((left, right) => timestampValue(right) - timestampValue(left))[0] || null;
}

export function snapshotDigest(snapshotWithoutIntegrity) {
  return createHash("sha256").update(`${JSON.stringify(snapshotWithoutIntegrity, null, 2)}\n`).digest("hex");
}

export function buildSnapshot({ rows, catalog, projectRef, generatedAt = new Date().toISOString() }) {
  const catalogIndex = createCatalogIndex(catalog);
  validateSourceRows(rows, catalogIndex);

  const commentsByStrategy = Map.groupBy(rows.comments || [], (row) => row.strategy_id);
  const editsByStrategy = Map.groupBy(rows.edits || [], (row) => row.strategy_id);
  const strategiesByDefense = Map.groupBy(rows.strategies || [], (row) => row.defense_id);

  const defenses = (rows.defenses || []).map((defense) => {
    const counters = (strategiesByDefense.get(defense.id) || []).map((strategy) => ({
      id: strategy.id,
      shortId: strategy.short_id,
      player: strategy.player_name,
      safety: strategy.safety,
      status: strategy.validation_status,
      attack: buildTeam(
        strategy.attack,
        strategy.attack_alternatives || EMPTY_ALTERNATIVES,
        catalogIndex,
        "attack",
      ),
      sections: strategy.sections || {},
      isSeed: Boolean(strategy.is_seed),
      isActive: strategy.is_active !== false,
      createdAt: strategy.created_at,
      updatedAt: strategy.updated_at,
      comments: (commentsByStrategy.get(strategy.id) || [])
        .sort((left, right) => timestampValue(left.created_at) - timestampValue(right.created_at))
        .map(compactComment),
      edits: (editsByStrategy.get(strategy.id) || [])
        .sort((left, right) => timestampValue(left.edited_at) - timestampValue(right.edited_at))
        .map(compactEdit),
    })).sort((left, right) => (
      Number(right.isActive) - Number(left.isActive)
      || timestampValue(right.updatedAt) - timestampValue(left.updatedAt)
      || left.id.localeCompare(right.id)
    ));

    return {
      id: defense.id,
      shortId: defense.short_id,
      fingerprint: defense.fingerprint,
      team: buildTeam(
        defense.monsters,
        defense.alternatives || EMPTY_ALTERNATIVES,
        catalogIndex,
        "defense",
      ),
      isSeed: Boolean(defense.is_seed),
      createdAt: defense.created_at,
      updatedAt: defense.updated_at,
      counters,
    };
  }).sort((left, right) => (
    left.team.label.localeCompare(right.team.label, "pt-BR")
    || left.id.localeCompare(right.id)
  ));

  const activeCounters = (rows.strategies || []).filter((row) => row.is_active !== false).length;
  const timestamps = [
    ...(rows.defenses || []).flatMap((row) => [row.created_at, row.updated_at]),
    ...(rows.strategies || []).flatMap((row) => [row.created_at, row.updated_at]),
    ...(rows.comments || []).flatMap((row) => [row.created_at, row.updated_at]),
    ...(rows.edits || []).map((row) => row.edited_at),
  ];
  const snapshot = {
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    generatedAt,
    freshnessHours: SNAPSHOT_FRESHNESS_HOURS,
    source: {
      provider: "supabase",
      projectRef,
      maxUpdatedAt: latestTimestamp(timestamps),
      monsterCatalogSchemaVersion: catalogIndex.schemaVersion,
    },
    counts: {
      defenses: defenses.length,
      counters: (rows.strategies || []).length,
      activeCounters,
      inactiveCounters: (rows.strategies || []).length - activeCounters,
      comments: (rows.comments || []).length,
      edits: (rows.edits || []).length,
    },
    defenses,
  };

  return {
    ...snapshot,
    integrity: {
      algorithm: "sha256",
      sha256: snapshotDigest(snapshot),
    },
  };
}

export function validateSnapshot(snapshot) {
  if (snapshot?.schemaVersion !== SNAPSHOT_SCHEMA_VERSION) {
    throw new Error(`Versão de snapshot não suportada: ${snapshot?.schemaVersion}.`);
  }
  if (!Number.isFinite(Date.parse(snapshot.generatedAt))) {
    throw new Error("Snapshot sem generatedAt válido.");
  }
  if (!Array.isArray(snapshot.defenses)) throw new Error("Snapshot sem lista de defesas.");
  const { integrity, ...payload } = snapshot;
  if (integrity?.algorithm !== "sha256" || integrity.sha256 !== snapshotDigest(payload)) {
    throw new Error("Hash de integridade do snapshot é inválido.");
  }
  const counters = snapshot.defenses.reduce((total, defense) => total + defense.counters.length, 0);
  if (snapshot.counts?.defenses !== snapshot.defenses.length || snapshot.counts?.counters !== counters) {
    throw new Error("Contagens do snapshot não conferem com o conteúdo.");
  }
  return true;
}
