import { artifactBand, artifactElements, artifactSlots, artifactTypes, describeArtifact, fetchArtifactPolicy, scoreArtifact } from "./artifact-assessment.js?v=artifacts";

const number = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
const grade = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1, roundingMode: "trunc" });
const pageSize = 12;
const normalize = (value) => String(value).normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("pt-BR");
const effectValue = ({ value, reduction }) => `${reduction ? "−" : "+"}${number.format(value)}%`;

export function createArtifactPresentation(escapeHtml) {
  function identification(piece) {
    return `${piece.slot} · ${piece.restrictionLabel}${Number.isFinite(piece.level) ? ` +${piece.level}` : ""}`;
  }

  function main(piece) {
    return piece.main ? `+${number.format(piece.main.value)} ${piece.main.label}` : "Principal indisponível";
  }

  function scoreLabel(label, score, policy) {
    if (score == null) return "";
    const band = artifactBand(score, policy);
    return `<span class="artifact-score" data-band="${band.id}" title="${band.label}">
      ${label} <strong>${grade.format(score)}/5</strong><span class="sr-only"> · ${band.label}</span></span>`;
  }

  function effects(piece, focus) {
    return `<dl class="artifact-effects">${piece.lines.map((line) =>
      `<div${focus.includes(line.code) ? ' class="artifact-effect-priority"' : ""}><dt>${escapeHtml(line.label)}
        ${focus.includes(line.code) ? '<span class="sr-only"> · Linha priorizada</span>' : ""}</dt><dd>${effectValue(line)}</dd></div>`).join("")}</dl>`;
  }

  function detail(piece, id, owner, incomplete, focus = []) {
    return `${effects(piece, focus)}<small class="artifact-piece-meta">${[
      piece.rarity, owner && `Equipado em ${owner}`, incomplete && "Efeito sem referência de roll", `#${id}`,
    ].filter(Boolean).map(escapeHtml).join(" · ")}</small>`;
  }

  function card(piece, id, { scores, policy, owner, focus } = {}) {
    return `<div class="artifact-piece">
      <div class="artifact-piece-title"><strong>${escapeHtml(identification(piece))}</strong><span>${escapeHtml(main(piece))}</span></div>
      ${scores ? `<div class="artifact-scores">${scoreLabel("Rolls", scores.rolls, policy)}${scoreLabel("Encaixe", scores.fit, policy)}</div>` : ""}
      ${detail(piece, id, owner, scores?.incomplete, focus)}
    </div>`;
  }

  function loadouts(slots, pieceCard) {
    return slots.map(({ name, artifactIds, role, focus, targets = [] }, index) => `<details class="artifact-loadout"${index === 0 ? " open" : ""}>
      <summary class="artifact-loadout-heading"><strong>${escapeHtml(name)}</strong>${role ? `<small>${escapeHtml(role)}</small>` : ""}</summary>
      <div class="artifact-pair">${[1, 2].map((type) => artifactIds[type - 1] ? pieceCard(artifactIds[type - 1], focus)
        : `<span class="artifact-missing">${artifactSlots[type]} · sem peça identificada</span>`).join("")}</div>
      ${targets.length ? `<ul class="artifact-targets">${targets.map((line) => `<li data-met="${line.value >= line.target}">
        ${escapeHtml(line.label)} <strong>${effectValue(line)} / ${effectValue({ ...line, value: line.target })}</strong>
        <span>${line.value >= line.target ? "Meta atingida" : "Abaixo da meta"}</span></li>`).join("")}</ul>` : ""}
    </details>`).join("");
  }

  return { identification, main, scoreLabel, detail, card, loadouts };
}

export function equippedArtifactPair(ids, inventory) {
  return [1, 2].map((type) => ids.find((id) => inventory[id]?.type === type));
}

export function createSwexArtifactReview(section, escapeHtml) {
  const ui = createArtifactPresentation(escapeHtml);
  const find = (selector) => section.querySelector(selector);
  const status = find("[data-artifact-status]");
  const panel = find("[data-artifact-panel]");
  const list = find("[data-artifact-list]");
  const restriction = find("[data-artifact-restriction]");
  const role = find("[data-artifact-role]");
  const search = find("[data-artifact-search]");
  const order = find("[data-artifact-order]");
  const more = find("[data-artifact-more]");
  const saved = find("[data-artifact-saved]");
  const decks = find("[data-artifact-deck]");
  const loadout = find("[data-artifact-saved-build]");
  const count = find("[data-artifact-count]");
  let profile;
  let policy;
  let policyRequest;
  let policyUnavailable = false;
  let names = new Map();
  let pieces = [];
  let owners = new Map();
  let savedDecks = [];
  let limit = pageSize;

  function unitName(unitId) {
    const unit = profile?.monstersById[unitId];
    return names.get(unit?.masterId) ?? (unit ? `Monstro #${unit.masterId}` : `Cópia #${unitId}`);
  }

  function renderList(openPieces = new Set()) {
    if (!profile) return;
    const query = normalize(search.value.trim());
    const selectedRole = role.value || policy?.defaultRole;
    const filtered = pieces.filter(({ id, piece }) =>
      (!restriction.value || restriction.value === `${piece.type}:${piece.restriction}`)
      && (!query || normalize([id, ui.identification(piece), ui.main(piece), piece.rarity,
        owners.get(id), ...piece.lines.map(({ label }) => label)].join(" ")).includes(query)))
      .map(({ id, piece }) => ({ id, piece, scores: policy && scoreArtifact(piece, policy, selectedRole) }));
    filtered.sort((a, b) => (b.scores?.[order.value] ?? -1) - (a.scores?.[order.value] ?? -1)
      || (b.scores?.rolls ?? -1) - (a.scores?.rolls ?? -1) || a.id.localeCompare(b.id));
    list.innerHTML = filtered.slice(0, limit).map(({ id, piece, scores }) => `
      <details class="artifact-inventory-piece" data-piece="${escapeHtml(id)}"${openPieces.has(id) ? " open" : ""}>
        <summary><span class="artifact-inventory-name"><strong>${escapeHtml(ui.identification(piece))}</strong>
          <small>${escapeHtml(ui.main(piece))}</small></span>
          <span class="artifact-scores">${scores ? ui.scoreLabel("Rolls", scores.rolls, policy) + ui.scoreLabel("Encaixe", scores.fit, policy) : ""}
          ${policy && scores.rolls == null && scores.fit == null ? '<small>Sem nota</small>' : ""}</span></summary>
        <div class="artifact-inventory-details">${ui.detail(piece, id, owners.get(id), scores?.incomplete)}</div>
      </details>`).join("");
    const strong = filtered.filter(({ scores }) => artifactBand(scores?.[order.value], policy).id === "strong").length;
    count.textContent = filtered.length ? `${number.format(Math.min(filtered.length, limit))} de ${number.format(filtered.length)}${policy ? ` · ${number.format(strong)} fortes` : ""}`
      : "Nenhum artefato encontrado.";
    more.hidden = filtered.length <= limit;
    more.textContent = `Mostrar mais ${Math.min(filtered.length - limit, pageSize)}`;
  }

  function renderLoadout() {
    const deck = savedDecks[decks.value];
    if (!deck) {
      loadout.replaceChildren();
      return;
    }
    const { unitIds, equipment } = deck;
    const slots = unitIds.filter(Boolean).map((unitId) => ({
      name: unitName(unitId),
      artifactIds: equippedArtifactPair(equipment?.find((entry) => entry.unitId === unitId)?.artifactIds ?? [], profile.artifactsById),
    }));
    const recorded = slots.some(({ artifactIds }) => artifactIds.some(Boolean));
    loadout.innerHTML = recorded
      ? ui.loadouts(slots, (id) => ui.card(describeArtifact(profile.artifactsById[id]), id, {
        scores: policy && scoreArtifact(describeArtifact(profile.artifactsById[id]), policy),
        policy, owner: owners.get(String(id)),
      }))
      : '<p class="rune-review-status">O export não identificou artefatos neste pré-set.</p>';
  }

  function renderSaved() {
    const current = decks.value;
    savedDecks = [
      ...(profile?.siegeDefenses ?? []).map((deck, index) => ({ ...deck, label: `Defesa de Siege ${index + 1}` })),
      ...(profile?.deckPresets ?? []).map((deck) => ({ ...deck, label: `Pré-set · Modo ${deck.deckType} · #${deck.sequence}` })),
    ].filter(({ unitIds }) => unitIds.some(Boolean));
    saved.hidden = !savedDecks.length;
    decks.innerHTML = savedDecks.map(({ label, unitIds }, index) =>
      `<option value="${index}">${escapeHtml(label)} · ${unitIds.filter(Boolean).map(unitName).map(escapeHtml).join(" / ")}</option>`).join("");
    if (current && savedDecks[current]) decks.value = current;
    renderLoadout();
  }

  function render() {
    if (!profile) return;
    owners = new Map(Object.entries(profile.monstersById).flatMap(([id, unit]) =>
      (unit.artifactIds ?? []).map((itemId) => [String(itemId), unitName(id)])));
    status.textContent = !pieces.length ? "Este perfil não tem artefatos no export."
      : policyUnavailable ? "A régua ficou indisponível. Você ainda pode consultar as peças." : "";
    panel.hidden = !pieces.length;
    role.disabled = !policy;
    order.disabled = !policy;
    const selectedRole = role.value || policy?.defaultRole;
    role.innerHTML = Object.entries(policy?.roles ?? {}).map(([id, { label }]) =>
      `<option value="${escapeHtml(id)}">${escapeHtml(label)}</option>`).join("");
    if (selectedRole && policy) role.value = selectedRole;
    const method = find("[data-artifact-method]");
    find("[data-artifact-bands]").textContent = policy ? `A partir de ${grade.format(policy.bands.strong)}, a nota é forte. De ${grade.format(policy.bands.developing)} até esse corte, fica em desenvolvimento.` : "";
    method.hidden = !policy;
    renderList();
    renderSaved();
  }

  restriction.innerHTML += [[1, artifactElements], [2, artifactTypes]].map(([type, labels]) =>
    `<optgroup label="${artifactSlots[type]}">${Object.entries(labels).map(([id, label]) =>
      `<option value="${type}:${id}">${label}${id === "98" ? ` · ${artifactSlots[type]}` : ""}</option>`).join("")}</optgroup>`).join("");
  function applyFilters() {
    limit = pageSize;
    renderList();
  }
  search.addEventListener("input", applyFilters);
  for (const control of [restriction, role, order]) control.addEventListener("change", applyFilters);
  decks.addEventListener("change", renderLoadout);
  more.addEventListener("click", () => {
    const next = limit;
    const opened = new Set([...list.querySelectorAll("details[open]")].map(({ dataset }) => dataset.piece));
    limit += pageSize;
    renderList(opened);
    list.children[next]?.querySelector("summary")?.focus();
  });

  return {
    setCatalog(catalog) {
      names = new Map([...(catalog.lookupForms ?? []), ...catalog.monsters].map(({ externalIds, name }) => [externalIds.com2us, name]));
      render();
    },
    setProfile(next) {
      if (profile === next) return;
      profile = next;
      section.hidden = !profile;
      search.value = "";
      decks.replaceChildren();
      if (!profile) {
        list.replaceChildren();
        loadout.replaceChildren();
        return;
      }
      pieces = Object.entries(profile.artifactsById ?? {}).map(([id, item]) => ({ id, piece: describeArtifact(item) }));
      limit = pageSize;
      render();
      if (!policy && !policyRequest) {
        policyRequest = fetchArtifactPolicy().then((settings) => {
          policy = settings;
          policyUnavailable = false;
        }).catch((error) => {
          console.error(error);
          policyUnavailable = true;
        }).finally(() => {
          policyRequest = null;
          render();
        });
      }
    },
  };
}
