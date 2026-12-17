import { compareGuildCompositions, prepareGuildCompositions } from "./siege-guild-compositions.js?v=artifacts";
import { statLabels } from "./rune-assessment.js?v=tartarus-builds";
import { renderRunePiece } from "./swex-rune-piece.js?v=joint-defense";
import { describeRelicEffect, suggestSiegeRelic } from "./siege-relic.js";
import { describeArtifact } from "./artifact-assessment.js?v=artifacts";
import { createArtifactPresentation, equippedArtifactPair } from "./swex-artifact-review.js?v=artifacts";

const number = new Intl.NumberFormat("pt-BR");
const decimal = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
const quality = (score) => decimal.format(score * 100);
const seconds = (ms) => `${decimal.format(ms / 1000)} s`;
const statusText = { met: "Confere", missed: "Difere", unknown: "A conferir" };
const counterStatus = { proven: "Testado", recommended: "Recomendado", needs_testing: "Precisa de testes" };
const labels = { "4-star": "Torre 4★", open: "Torre aberta" };
const fitTypes = { speed: "Velocidade", rotation: "Rotação / RNG", tank: "Tanque / HP", cleave: "Cleave", snipe: "Snipe", control: "Controle" };
const bonusStats = new Set(["hp", "atk", "def", "spd"]);
const formatStat = (key, value) => bonusStats.has(key) ? `+${number.format(value)}` : `${number.format(value)}%`;
const skeletonLine = '<i class="guild-skeleton-line"></i>';

function fitSkeleton(count) {
  return `<div class="defense-fit-workspace guild-fit-skeleton" aria-hidden="true">
    <div class="defense-fit-rail"><div class="defense-fit-choices">
      ${Array.from({ length: count }, () => `<div class="guild-fit-skeleton-trio">${skeletonLine.repeat(3)}</div>`).join("")}
    </div></div>
    <div class="guild-comp-body defense-fit-build">
      <div class="defense-loading-heading">${skeletonLine.repeat(2)}</div>
      <div class="defense-monster-picker">${skeletonLine.repeat(3)}</div>
      <div class="defense-monster-stats">${skeletonLine.repeat(8)}</div>
      <div class="defense-monster-gear defense-loading-gear">
        <div class="defense-rune-board"><ul class="defense-rune-wheel">
          ${Array.from({ length: 6 }, (_, index) => `<li class="guild-rune-piece" data-rune-slot="${index + 1}">${skeletonLine.repeat(4)}</li>`).join("")}
          <li class="defense-rune-portrait">${skeletonLine}</li>
        </ul></div>
        <div class="defense-extra-gear">${skeletonLine.repeat(3)}</div>
      </div>
    </div>
  </div>`;
}

export function createGuildCompositionViews(sections, { escapeHtml, renderPortrait }) {
  const artifactUI = createArtifactPresentation(escapeHtml);
  let profile = null;
  let knowledge = null;
  let loading = false;
  let failed = false;
  const fitViews = Object.fromEntries(Object.entries(sections).map(([kind, section]) => [kind, createFitView(kind, section)]));

  function cardStatus(card) {
    if (!card.eligible) return card.available ? "Falta despertar" : "Falta na conta";
    if (card.level !== 40 || card.stars !== 6) return `Nv. ${card.level} · ${card.stars}★ · Evoluir`;
    return `Nv. 40 · 6★ · ${card.eligible} ${card.eligible === 1 ? "cópia" : "cópias"}`;
  }

  function slotDetails(card) {
    const gear = card.gear;
    const source = gear?.fromDeck ? `Pré-set de Assalto ${gear.fromDeck}` : "Ficha normal";
    return `<li class="guild-comp-unit">${renderPortrait(card.portrait)}<div><strong>${escapeHtml(card.name)}</strong>
      <p>${cardStatus(card)}${card.conflictingDeck ? ` · Usado na defesa ${card.conflictingDeck}` : ""}</p>
      ${gear ? `<p>${source} · ${gear.equipped}/6 runas · ${gear.artifacts}/2 artefatos${gear.stats ? ` · ${gear.stats.spd.total} SPD${gear.sets.length ? ` · ${gear.sets.join(" + ")}` : ""}` : ""}</p>` : ""}
    </div></li>`;
  }

  function recordedArtifacts(cards) {
    const slots = cards.filter(({ gear }) => gear).map(({ name, gear }) => ({
      name, artifactIds: equippedArtifactPair(gear.artifactIds, profile.artifactsById),
    }));
    const count = slots.flatMap(({ artifactIds }) => artifactIds).filter(Boolean).length;
    if (!count) return "";
    return `<details class="guild-fit-artifacts"><summary>Artefatos equipados · ${count}/${slots.length * 2}</summary>
      ${artifactUI.loadouts(slots, (id) => artifactUI.card(describeArtifact(profile.artifactsById[id]), id))}
    </details>`;
  }

  function guideNotes(entry) {
    return (entry.guides ?? []).map((guide) => {
      const source = knowledge.sources?.[guide.source];
      return `<h5>${escapeHtml(source?.title ?? guide.source)}</h5>
        ${(guide.notes ?? []).map((note) => `<p><strong>${escapeHtml(note.label)}</strong> · ${escapeHtml(note.text)}</p>`).join("")}
        <ul class="guild-source-links">${(guide.links ?? []).filter(({ url }) => url.startsWith("https://") || url.startsWith("http://"))
          .map(({ url, label }) => `<li><a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a></li>`).join("")}</ul>`;
    }).join("");
  }

  function collaborativeReferences(entry, defense) {
    if (!entry.collaborative.length) return "";
    const title = defense ? "Counters para ensaiar" : "Builds da base colaborativa";
    return `<details class="guild-guide-notes"><summary>${title} · ${entry.collaborative.length}</summary>
      ${!defense ? '<p class="guild-comp-muted">Os valores com + são metas de bônus da build. Os percentuais são metas totais.</p>' : ""}
      <ul class="guild-collaborative-list">${entry.collaborative.map((reference) => {
        const builds = defense ? [] : (reference.builds ?? []).filter(({ slot }) => entry.cards[slot]);
        return `<li><strong>${defense ? "" : "Contra "}${escapeHtml(reference.team)}</strong>
          <div class="guild-comp-muted">${escapeHtml(counterStatus[reference.status] ?? reference.status)} · Ref. ${escapeHtml(reference.counterId)}</div>
          ${builds.length ? `<ul class="guild-reference-builds">${builds.map((build) => {
            const stats = ["hp", "atk", "def", "spd", "cr", "cd", "res", "acc"].flatMap((stat) => {
              return Number.isFinite(build[stat]) ? [`${formatStat(stat, build[stat])} ${statLabels[stat]}`] : [];
            });
            const lines = [build.runes, build.speedTune, stats.join(" · "), build.artifacts && `Artefatos · ${build.artifacts}`];
            return `<li><strong>${escapeHtml(entry.cards[build.slot].name)}</strong>
              ${lines.filter(Boolean).map((line) => `<div>${escapeHtml(line)}</div>`).join("")}</li>`;
          }).join("")}</ul>` : ""}
        </li>`;
      }).join("")}</ul>
    </details>`;
  }

  function retentionText(entry) {
    const retention = Object.entries(entry.retention ?? {}).map(([key, sample]) =>
      `${key === "tournament" ? "Torneio" : key.toUpperCase()} ${number.format(sample.holdRate)}% (${number.format(sample.attacks)} ataques)`);
    return retention.length ? `<p class="guild-comp-muted">Retenção ${escapeHtml(knowledge.retentionSeason)} · ${retention.join(" · ")}</p>` : "";
  }

  function recommendationLabel(entry, fit, defense, matchesPreferences = true) {
    const trial = !defense && (fit.trialFirst || entry.trialFirst);
    const state = entry.savedDeck ? `Ajustar defesa ${entry.savedDeck}` : trial ? "Amistoso primeiro" : "";
    const metadata = [labels[entry.tower], fit.matchup ? `Contra ${fit.matchup}` : fitTypes[fit.type]];
    if (!matchesPreferences) metadata.push("Alternativa");
    return `<span class="guild-fit-portraits" aria-hidden="true">${entry.cards.map(({ portrait }) => renderPortrait(portrait)).join("")}</span>
      <span class="guild-fit-name"><strong>${entry.cards.map(({ name }) => escapeHtml(name)).join(" · ")}</strong>
        <small>${metadata.map(escapeHtml).join(" · ")}${state ? ` · <span class="${trial ? "guild-fit-trial" : "guild-fit-saved"}">${state}</span>` : ""}</small></span>`;
  }

  function monsterStats(unit, build, baseline) {
    const base = unit?.baseStats ?? {};
    const baseStats = { hp: base.con * 15, atk: base.atk, def: base.def, spd: base.spd };
    const statNames = { hp: "HP", atk: "ATK", def: "DEF", spd: "SPD", cr: "Taxa CR", cd: "Dano CR", res: "RES", acc: "ACC" };
    return `<dl class="defense-monster-stats" aria-label="Atributos com runas">${Object.entries(statNames).map(([stat, label]) => {
      const actual = build.stats[stat];
      const check = build.checks.find((item) => item.stat === stat);
      const baseValue = baseStats[stat];
      const delta = baseline ? actual - baseline.stats[stat] : 0;
      return `<div><dt>${label}</dt><dd>${Number.isFinite(baseValue)
        ? `<span>${number.format(baseValue)}</span> <strong>+${number.format(actual)}</strong>`
        : `<strong>${formatStat(stat, actual)}</strong>`}</dd>
        ${check ? `<small data-met="${actual >= check.target}">Meta ${formatStat(stat, check.target)}</small>` : ""}
        ${delta ? `<small class="defense-stat-delta" data-gain="${delta > 0}">${delta > 0 ? "+" : "−"}${number.format(Math.abs(delta))}${bonusStats.has(stat) ? "" : " p.p."} vs. original</small>` : ""}</div>`;
    }).join("")}</dl>`;
  }

  function monsterArtifacts(fit, build, baseline, assessment) {
    const artifacts = build.artifacts;
    if (!artifacts) return '<p class="guild-comp-muted">A análise de artefatos está indisponível.</p>';
    return `<div class="defense-artifact-cards">${["Elemento", "Tipo"].map((slot, index) => {
      const piece = artifacts.pieces[index];
      const item = piece && describeArtifact(profile.artifactsById[piece.id]);
      const card = item ? artifactUI.card(item, piece.id, {
        focus: artifacts.focus, ...(assessment?.artifactBands && { scores: piece, policy: { bands: assessment.artifactBands } }),
      })
        : `<p class="artifact-missing">${slot} · sem peça disponível</p>`;
      const original = baseline?.artifacts?.pieces[index];
      if (!baseline?.artifacts || original?.id === piece?.id) return card;
      return `<div class="defense-artifact-changed">${card}<small class="defense-piece-before">Antes · ${original
        ? `#${escapeHtml(original.id)}` : "sem peça"}</small></div>`;
    }).join("")}</div>
    ${artifacts.targets.length ? `<details class="guild-fit-context defense-artifact-targets">
      <summary>Metas de artefato${fit.artifactThreat ? ` · contra ${escapeHtml(fit.artifactThreat)}` : ""}</summary>
      <ul class="artifact-targets">${artifacts.targets.map(({ label, value, target }) =>
        `<li data-met="${value >= target}">${escapeHtml(label)} <strong>${number.format(value)}% / ${number.format(target)}%</strong></li>`).join("")}</ul>
    </details>` : ""}`;
  }

  function monsterRelic(unit, build) {
    const choice = suggestSiegeRelic(profile.relicsById, unit, build.checks);
    if (!choice) return '<p class="artifact-missing">Sem relíquia compatível com as metas desta build no export.</p>';
    const { relic, stat, amount, id, equipped } = choice;
    const effect = describeRelicEffect(relic.secondary);
    return `<div class="artifact-piece defense-relic-piece">
      <div class="artifact-piece-title"><strong>Relíquia${Number.isFinite(relic.upgrade_curr) ? ` +${relic.upgrade_curr}` : ""}</strong>
        <span>${equipped ? "Equipada no export" : "Sugestão pelo atributo principal"}</span></div>
      <strong>${statLabels[stat]} +${number.format(amount)}%</strong>
      ${effect ? `<p>${effect.label} ${effect.amount > 0 ? "+" : "−"}${number.format(Math.abs(effect.amount))}% a cada
        ${number.format(effect.threshold)} de ${effect.stat} no início da batalha.</p>` : ""}
      <small class="artifact-piece-meta">#${escapeHtml(id)}</small>
    </div>`;
  }

  function monsterBuild(card, fit, slot, originalFit, assessment) {
    const build = fit.builds[slot];
    const baseline = originalFit?.builds[slot];
    const unit = profile.monstersById[build.unitId];
    const artifactRole = assessment?.artifactRoles?.[build.artifacts?.role];
    return `<div class="defense-monster-summary">
        <div class="defense-monster-title"><h4>${escapeHtml(card.name)}</h4>
          <div class="defense-set-badges">${build.sets.map((set) => `<span>${escapeHtml(set)}</span>`).join("")}</div></div>
        ${baseline && baseline.unitId !== build.unitId ? '<small>Cópia do monstro alterada.</small>' : ""}
        ${monsterStats(unit, build, baseline)}
        <small>HP, ATK, DEF e SPD mostram base + bônus de runas. Artefatos e relíquia aparecem abaixo.</small>
      </div>
      <div class="defense-monster-gear">
        <section class="defense-rune-board" aria-label="Runas por posição">
          <h5>Runas <span>${build.runes.length}/6</span></h5>
          <ul class="defense-rune-wheel">
            ${build.runes.map((rune) => renderRunePiece(rune, profile.runesById[rune.id], escapeHtml,
              baseline?.runes.find(({ slot }) => slot === rune.slot))).join("")}
            <li class="defense-rune-portrait">${renderPortrait(card.portrait)}<strong>${escapeHtml(card.name)}</strong></li>
          </ul>
        </section>
        <div class="defense-extra-gear">
          <section><h5>Artefatos${build.artifacts ? ` <span>${build.artifacts.pieces.filter(Boolean).length}/2</span>` : ""}</h5>
            ${artifactRole ? `<p class="guild-artifact-role">Encaixe para ${escapeHtml(artifactRole.toLowerCase())}</p>` : ""}
            ${monsterArtifacts(fit, build, baseline, assessment)}</section>
          <section><h5>Relíquia</h5>${monsterRelic(unit, build)}</section>
        </div>
      </div>`;
  }

  function renderFitPicks(list, data, byId, selection, { defense, baseline }) {
    const prefix = defense ? "defense" : "attack";
    const assessment = defense ? undefined : data;
    list.innerHTML = `<div class="defense-fit-workspace">
      <aside class="defense-fit-rail">
        <button type="button" class="defense-fit-toggle" aria-expanded="${selection.expanded}" aria-controls="${prefix}FitChoices">${selection.expanded ? "Só retratos" : "Ver nomes"}</button>
        <div class="defense-fit-choices" id="${prefix}FitChoices" role="group" aria-label="${defense ? "Trios sugeridos" : "Pré-sets sugeridos"}">
          ${data.picks.map(({ id, fit, matchesPreferences }) => {
            const entry = byId.get(id);
            const name = entry.cards.map((card) => card.name).join(" · ");
            return `<button type="button" aria-pressed="false" aria-controls="${prefix}FitBuild" aria-label="${escapeHtml(name)}" title="${escapeHtml(name)}">${recommendationLabel(entry, fit, defense, matchesPreferences)}</button>`;
          }).join("")}
        </div>
      </aside>
      <section class="guild-fit-entry guild-comp-body defense-fit-build" id="${prefix}FitBuild" aria-label="${defense ? "Build de defesa sugerida" : "Build de ataque sugerida"}"></section>
    </div>`;
    const buttons = [...list.querySelectorAll(".defense-fit-choices button")];
    const build = list.querySelector(`#${prefix}FitBuild`);
    const toggle = list.querySelector(".defense-fit-toggle");
    toggle.addEventListener("click", () => {
      selection.expanded = !selection.expanded;
      toggle.setAttribute("aria-expanded", String(selection.expanded));
      toggle.textContent = selection.expanded ? "Só retratos" : "Ver nomes";
    });
    function select(index) {
      if (selection.trio !== index) selection.monster = 0;
      selection.trio = index;
      buttons.forEach((button, i) => button.setAttribute("aria-pressed", String(i === index)));
      const { id, fit, matchesPreferences } = data.picks[index];
      const originalFit = baseline?.picks[index].fit;
      const entry = byId.get(id);
      const turns = fit.speedOrder.map((chain) => chain.map((slot) => entry.cards[slot].name).join(" → ")).join(" · ");
      const reference = fit.referenceId && entry.collaborative.find(({ counterId }) => counterId === fit.referenceId);
      const tags = [labels[entry.tower], fitTypes[fit.type], entry.savedDeck && `Defesa salva ${entry.savedDeck}`,
        matchesPreferences === false && "Alternativa", !defense && (fit.trialFirst || entry.trialFirst) && "Amistoso primeiro",
        reference && (counterStatus[reference.status] ?? reference.status)];
      const notes = (entry.summary ? `<p>${escapeHtml(entry.summary)}</p>` : "")
        + retentionText(entry) + collaborativeReferences(entry, defense) + guideNotes(entry);
      build.innerHTML = `<header class="defense-build-heading">
        <div class="defense-build-meta">${tags.filter(Boolean).map((label) => `<span>${escapeHtml(label)}</span>`).join("")}</div>
        <h3>${entry.cards.map(({ name }) => escapeHtml(name)).join(" · ")}</h3>
        <p><strong>${escapeHtml(fit.name)}</strong>${defense && turns ? ` · ${escapeHtml(turns)}` : ""}</p>
        ${fit.matchup ? `<p><strong>Contra</strong> ${escapeHtml(fit.matchup)}</p>` : ""}
        ${!defense && turns ? `<p><strong>Ordem de SPD</strong> · ${escapeHtml(turns)}</p>` : ""}
        ${originalFit ? `<p class="defense-trio-score">Encaixe das runas · ${quality(originalFit.quality)} → <strong>${quality(fit.quality)}</strong> / 100</p>` : ""}
        ${fit.condition ? `<p>${escapeHtml(fit.condition)}</p>` : ""}
      </header>
      <div class="defense-monster-picker" role="group" aria-label="Monstros do trio">
        ${entry.cards.map((card, slot) => `<button type="button" aria-pressed="${slot === selection.monster}" aria-controls="${prefix}MonsterBuild">
          ${renderPortrait(card.portrait, slot === 0)}<span><strong>${escapeHtml(card.name)}</strong>
          <small>${number.format(fit.builds[slot].speed)} SPD</small></span></button>`).join("")}
      </div>
      <div id="${prefix}MonsterBuild">${monsterBuild(entry.cards[selection.monster], fit, selection.monster, originalFit, assessment)}</div>
      ${notes ? `<details class="guild-fit-context"><summary>Guia do trio</summary>${notes}</details>` : ""}`;
      const monsters = [...build.querySelectorAll(".defense-monster-picker button")];
      const detail = build.querySelector(`#${prefix}MonsterBuild`);
      monsters.forEach((button, slot) => button.addEventListener("click", () => {
        selection.monster = slot;
        monsters.forEach((item, i) => item.setAttribute("aria-pressed", String(i === slot)));
        detail.innerHTML = monsterBuild(entry.cards[slot], fit, slot, originalFit, assessment);
      }));
    }
    buttons.forEach((button, index) => button.addEventListener("click", () => select(index)));
    select(selection.trio);
  }

  function comparisonSummary(original, optimized) {
    const { comparison } = optimized;
    let runes = 0;
    let artifacts = 0;
    optimized.picks.forEach(({ fit }, index) => fit.builds.forEach((build, slot) => {
      const previous = original.picks[index].fit.builds[slot];
      runes += build.runes.filter((rune) => previous.runes.find(({ slot }) => slot === rune.slot)?.id !== rune.id).length;
      artifacts += (build.artifacts?.pieces ?? []).filter((piece, index) => piece?.id !== previous.artifacts?.pieces[index]?.id).length;
    }));
    return `<dl class="defense-comparison-metrics">
      <div><dt>Trio mais fraco · nota / 100</dt><dd>${quality(comparison.before.weakest)} → <strong>${quality(comparison.after.weakest)}</strong></dd></div>
      <div><dt>Média dos 3 · nota / 100</dt><dd>${quality(comparison.before.average)} → <strong>${quality(comparison.after.average)}</strong></dd></div>
      <div><dt>Tempo · original → conjunta</dt><dd>${seconds(original.elapsedMs)} → <strong>${seconds(comparison.elapsedMs)}</strong></dd></div>
      <div><dt>Peças alteradas</dt><dd><strong>${runes}</strong> runas · <strong>${artifacts}</strong> artefatos</dd></div>
    </dl>`;
  }

  function teamCard(entry, defense) {
    const status = entry.savedDeck ? `Defesa salva · ${entry.savedDeck}` : entry.owned < 3 ? `${entry.owned}/3 no formato exigido`
      : entry.built < 3 ? "Falta evoluir" : entry.conflicts ? "Disputa cópias" : entry.trialFirst ? "Amistoso primeiro" : "Trio 6★ no Nv. 40";
    const category = entry.savedDeck ? "saved" : entry.owned < 3 || entry.built < 3 || entry.trialFirst || entry.conflicts ? "pending" : "available";
    const notes = guideNotes(entry);
    return `<details class="guild-comp-entry">
      <summary><span><strong>${entry.cards.map(({ name }) => escapeHtml(name)).join(" · ")}</strong>
        ${entry.rank ? `<small>${entry.tier === "extra" ? "Candidato" : "Pré-set"} ${escapeHtml(entry.rank)}</small>` : ""}</span>
        <span class="guild-comp-tag ${category}">${status}</span></summary>
      <div class="guild-comp-body">
        <ul class="guild-comp-roster">${entry.cards.map(slotDetails).join("")}</ul>
        ${recordedArtifacts(entry.cards)}
        ${entry.summary ? `<p>${escapeHtml(entry.summary)}</p>` : ""}
        ${retentionText(entry)}
        ${entry.checks.length ? `<h5>Conferência da build registrada</h5><ul class="guild-build-checks">${entry.checks.map((check) => `<li><strong>${statusText[check.state]}</strong> · ${escapeHtml(check.label)} (${escapeHtml(check.detail)})</li>`).join("")}</ul><p class="guild-comp-muted">Valide a ordem em combate com leads e artefatos.</p>` : ""}
        ${collaborativeReferences(entry, defense)}
        ${notes ? `<details class="guild-guide-notes"><summary>Notas e variantes do guia</summary>${notes}</details>` : ""}
      </div>
    </details>`;
  }

  function towerGroup(rows, tower, defense) {
    const entries = rows.filter((entry) => entry.tower === tower);
    if (!entries.length) return "";
    const shown = entries.slice(0, 2);
    const rest = entries.slice(2);
    return `<div class="guild-tower-group"><h3>${labels[tower]}</h3>${shown.map((entry) => teamCard(entry, defense)).join("")}
      ${rest.length ? `<details class="guild-more"><summary>Ver mais ${number.format(rest.length)}</summary>${rest.map((entry) => teamCard(entry, defense)).join("")}</details>` : ""}</div>`;
  }

  function createFitView(kind, section) {
    const defense = kind === "defenses";
    const panel = section.querySelector("[data-guild-fit-panel]");
    const fitList = section.querySelector("[data-guild-fit]");
    const fitStatus = section.querySelector("[data-guild-fit-status]");
    const fitCount = section.querySelector("[data-guild-fit-count]");
    const wizard = section.querySelector("[data-defense-wizard]");
    const styleStatus = wizard?.querySelector("[data-defense-style-status]");
    const styleNotes = [...(wizard?.querySelectorAll("[data-style-advice]") ?? [])];
    const limitButtons = [...(wizard?.querySelectorAll("[data-defense-limit]") ?? [])];
    const optimizeButton = section.querySelector("[data-defense-optimize]");
    const comparisonPanel = section.querySelector("[data-defense-comparison]");
    const compareStatus = comparisonPanel?.querySelector("[data-defense-optimize-status]");
    const compareSummary = comparisonPanel?.querySelector("[data-defense-comparison-summary]");
    const compareToggle = comparisonPanel?.querySelector("[data-defense-comparison-toggle]");
    let worker = null;
    let candidates = [];
    let styleAdvice = null;
    let original = null;
    let optimized = null;
    let selection;

    function resetComparison() {
      original = optimized = null;
      optimizeButton.hidden = true;
      optimizeButton.disabled = false;
      comparisonPanel.hidden = true;
      comparisonPanel.removeAttribute("aria-busy");
      compareToggle.hidden = true;
      compareSummary.replaceChildren();
      compareStatus.textContent = "";
    }

    function showComparison(view) {
      const isOptimized = view === "optimized";
      const byId = new Map(candidates.map((entry) => [entry.id, entry]));
      for (const button of compareToggle.querySelectorAll("button")) {
        button.setAttribute("aria-pressed", String(button.dataset.defenseView === view));
      }
      renderFitPicks(fitList, isOptimized ? optimized : original, byId, selection, { defense, baseline: isOptimized ? original : null });
    }

    function setLimit(value) {
      wizard.elements.limit.value = value;
      limitButtons.forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.defenseLimit === value)));
    }

    function showStyleAdvice() {
      const styles = styleAdvice?.styles[wizard.elements.focus.value] ?? [];
      for (const note of styleNotes) {
        const rank = styles.findIndex(({ type }) => type === note.dataset.styleAdvice);
        const style = styles[rank];
        note.classList.toggle("is-best", rank === 0);
        if (!styleAdvice) {
          note.innerHTML = skeletonLine.repeat(2);
        } else if (!style) {
          note.textContent = "Nenhuma build atingiu as metas";
        } else {
          const label = rank === 0 ? "Melhor encaixe" : `${rank + 1}º em encaixe`;
          const count = style.count === 1 ? "1 trio viável" : `${style.count} trios viáveis`;
          const artifacts = style.artifactCount === null ? "" : ` · ${style.artifactCount}/6 artefatos`;
          const badge = document.createElement("strong");
          badge.className = "defense-style-rank";
          badge.textContent = label;
          const summary = document.createElement("span");
          summary.textContent = `${count}${artifacts}`;
          note.replaceChildren(badge, summary);
        }
      }
      if (styleAdvice) {
        styleStatus.textContent = styleAdvice.artifactsReady ? "Encaixe do melhor trio por estilo, pelas runas e pelos artefatos."
          : "Encaixe estimado pelas runas. A análise de artefatos está indisponível.";
      } else {
        styleStatus.textContent = "Comparando os estilos com o seu inventário…";
        if (!worker) startWorker(candidates, { preview: true }, (data) => {
          styleAdvice = data;
          showStyleAdvice();
        }, () => {
          styleStatus.textContent = "A comparação de estilos está indisponível. Você ainda pode simular as defesas.";
          styleNotes.forEach((note) => { note.textContent = "Sem avaliação de encaixe"; });
        });
      }
    }

    function showStep(step, focus = true) {
      wizard.hidden = false;
      panel.hidden = true;
      wizard.querySelector('[data-defense-step="style"] legend').textContent = wizard.elements.focus.value === "bait"
        ? "Que tipo de isca você quer montar?"
        : "Como você quer que a defesa jogue?";
      for (const fieldset of wizard.querySelectorAll("[data-defense-step]")) {
        const active = fieldset.dataset.defenseStep === step;
        fieldset.hidden = fieldset.disabled = !active;
        if (active && focus) fieldset.querySelector("legend").focus();
      }
      if (step === "style") showStyleAdvice();
    }

    if (wizard) {
      optimizeButton.addEventListener("click", () => {
        if (!original || worker) return;
        const ids = new Set(original.picks.map(({ id }) => id));
        comparisonPanel.hidden = false;
        comparisonPanel.setAttribute("aria-busy", "true");
        optimizeButton.disabled = true;
        compareStatus.textContent = "Testando a distribuição de peças entre os mesmos três trios…";
        compareSummary.innerHTML = `<div class="defense-comparison-metrics defense-comparison-skeleton" aria-hidden="true">${skeletonLine.repeat(4)}</div>`;
        startWorker(candidates.filter(({ id }) => ids.has(id)), {
          fixedPicks: original.picks, baselineArtifactError: original.artifactError,
        }, (data) => {
          optimized = data;
          comparisonPanel.removeAttribute("aria-busy");
          optimizeButton.hidden = true;
          compareStatus.textContent = data.comparison.improved
            ? `Comparadas ${data.comparison.tested} ordens. A busca priorizou o trio mais fraco.`
            : `Comparadas ${data.comparison.tested} ordens. A simulação original já foi a melhor encontrada.`;
          compareSummary.innerHTML = comparisonSummary(original, data);
          compareToggle.hidden = false;
          showComparison(data.comparison.improved ? "optimized" : "original");
          compareToggle.querySelector('[aria-pressed="true"]').focus();
        }, () => {
          comparisonPanel.removeAttribute("aria-busy");
          optimizeButton.disabled = false;
          compareSummary.replaceChildren();
          compareStatus.textContent = "A otimização falhou. A simulação original continua disponível.";
        });
      });
      compareToggle.addEventListener("click", ({ target }) => {
        const button = target.closest("button[data-defense-view]");
        if (button && optimized) showComparison(button.dataset.defenseView);
      });
      limitButtons.forEach((button) => button.addEventListener("click", () => setLimit(button.dataset.defenseLimit)));
      wizard.querySelector("[data-defense-back]").addEventListener("click", () => showStep("focus"));
      section.querySelector("[data-defense-edit]").addEventListener("click", () => {
        worker?.terminate();
        worker = null;
        resetComparison();
        showStep("focus");
        fitCount.textContent = "";
      });
      wizard.addEventListener("submit", (event) => {
        event.preventDefault();
        if (!wizard.querySelector('[data-defense-step="style"]').hidden) {
          wizard.hidden = true;
          simulate(candidates, {
            focus: wizard.elements.focus.value, style: wizard.elements.style.value, limit: Number(wizard.elements.limit.value),
          });
          fitStatus.focus();
          return;
        }
        showStep("style");
      });
    }

    const fail = () => {
      fitList.replaceChildren();
      fitList.setAttribute("aria-busy", "false");
      fitStatus.textContent = defense ? "Não foi possível simular as builds. Edite as escolhas e tente novamente."
        : "Não foi possível simular as builds. Recarregue a página para tentar de novo.";
    };

    function startWorker(entries, preferences, receive, onError) {
      worker?.terminate();
      worker = null;
      try {
        const task = new Worker(new URL("./siege-team-fit-worker.js?v=joint-defense", import.meta.url), { type: "module" });
        worker = task;
        function complete(data) {
          if (worker !== task) return;
          task.terminate();
          worker = null;
          if (data?.error || !data) onError();
          else receive(data);
        }
        task.addEventListener("error", () => complete());
        task.addEventListener("message", ({ data }) => complete(data));
        task.postMessage({
          kind,
          preferences,
          entries: entries.map(({ id, tier, savedDeck, trialFirst, cards, runeFit, slots, collaborative, guides }) => ({
            id, tier, savedDeck, runeFit, trialFirst,
            bait: guides?.some(({ source }) => source === "anti-cleave" || source === "anti-counter"),
            cards: cards.map(({ fitUnits }) => ({ fitUnits: fitUnits.map(({ id, baseStats, masterId, attribute, class: stars, artifactIds }) =>
              ({ id, baseStats, masterId, attribute, class: stars, artifactIds })) })),
            slots: slots.map(({ monsterId }) => ({ monsterId })),
            collaborative: collaborative.map(({ counterId, status }) => ({ counterId, status })),
          })),
          runes: profile.runesById,
          inventory: profile.artifactsById,
          decks: defense ? profile.siegeDefenses ?? [] : [],
        });
      } catch {
        worker?.terminate();
        worker = null;
        onError();
      }
    }

    function simulate(entries, preferences) {
      if (wizard) resetComparison();
      selection = { trio: 0, monster: 0, expanded: false };
      panel.hidden = !entries?.length;
      fitList.replaceChildren();
      fitList.setAttribute("aria-busy", "false");
      fitStatus.textContent = "";
      fitCount.textContent = "";
      if (!entries?.length) {
        worker?.terminate();
        worker = null;
        return;
      }
      const byId = new Map(entries.map((entry) => [entry.id, entry]));
      fitList.setAttribute("aria-busy", "true");
      fitStatus.textContent = defense ? "Simulando suas defesas…" : "Montando os pré-sets de ataque…";
      fitList.innerHTML = fitSkeleton(defense ? preferences.limit : 5);
      startWorker(entries, preferences, (data) => {
        fitList.setAttribute("aria-busy", "false");
        if (!data.picks.length) {
          fitList.replaceChildren();
          fitStatus.textContent = data.evaluated ? "Nenhum trio simulado atingiu as metas de runas."
            : "Para simular, é preciso ter os três monstros despertados, 6★ e no nível 40.";
          return;
        }
        fitCount.textContent = `${data.picks.length} ${data.picks.length === 1 ? "sugestão" : "sugestões"}`;
        if (defense) {
          const hasAlternatives = data.picks.some(({ matchesPreferences }) => !matchesPreferences);
          fitStatus.textContent = hasAlternatives ? "As alternativas são builds viáveis fora das suas preferências." : "Selecione um trio para conferir a build.";
          original = data;
          optimizeButton.hidden = data.picks.length !== 3;
        } else {
          fitStatus.textContent = "Você pode reaproveitar runas e artefatos entre pré-sets de ataque.";
        }
        renderFitPicks(fitList, data, byId, selection, { defense });
      }, fail);
    }

    return function renderFit(entries) {
      if (!wizard) return simulate(entries);
      worker?.terminate();
      worker = null;
      candidates = entries ?? [];
      styleAdvice = null;
      resetComparison();
      wizard.reset();
      setLimit("3");
      wizard.hidden = !candidates.length;
      panel.hidden = true;
      fitList.replaceChildren();
      fitCount.textContent = "";
      if (candidates.length) showStep("focus", false);
    };
  }

  function render() {
    const result = profile && knowledge ? compareGuildCompositions(profile, knowledge) : null;
    for (const [kind, section] of Object.entries(sections)) {
      section.hidden = !profile;
      const status = section.querySelector("[data-guild-status]");
      const pending = section.querySelector("[data-guild-pending]");
      const list = section.querySelector("[data-guild-results]");
      const rows = result?.[kind];
      pending.hidden = !profile || Boolean(rows) || failed;
      if (kind === "attacks" && !pending.hidden) pending.innerHTML = fitSkeleton(5);
      if (kind === "defenses") {
        const owned = rows?.filter(({ cards }) => cards.every(({ available }) => available > 0));
        fitViews[kind](owned);
        status.textContent = !owned ? failed ? "Não foi possível carregar a base da guilda." : "Carregando a base de composições…"
          : owned.length ? "" : "Nenhum trio do guia tem os três monstros neste inventário.";
        continue;
      }
      fitViews[kind](rows);
      if (!rows) {
        status.textContent = failed ? "Não foi possível carregar a base da guilda." : "Carregando a base de composições…";
        list.replaceChildren();
        continue;
      }
      const complete = rows.filter((entry) => entry.owned === 3).length;
      status.textContent = "";
      const towers = ["4-star", "open"].map((tower) => towerGroup(rows, tower, kind === "defenses")).join("");
      list.innerHTML = towers ? `<details class="guild-full-guide">
        <summary>Guia completo <small>${complete}/${rows.length} trios na conta</small></summary>${towers}</details>`
        : "Nenhum trio ativo no guia.";
    }
  }

  return {
    setProfile(next) {
      if (profile === next) return;
      profile = next;
      render();
    },
    async setCatalog(catalog) {
      if (knowledge || loading) return;
      loading = true;
      failed = false;
      try {
        const response = await fetch("/data/siege-guild-compositions.json", { cache: "no-cache" });
        if (!response.ok) throw new Error("Base da guilda indisponível");
        knowledge = prepareGuildCompositions(await response.json(), catalog);
      } catch (error) {
        console.error(error);
        failed = true;
      } finally {
        loading = false;
        render();
      }
    },
  };
}
