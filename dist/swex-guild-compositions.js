import { compareGuildCompositions, prepareGuildCompositions } from "./siege-guild-compositions.js?v=artifacts";
import { describeRuneForLookup, statLabels } from "./rune-assessment.js?v=rune-lookup";
import { describeArtifact } from "./artifact-assessment.js?v=artifacts";
import { createArtifactPresentation, equippedArtifactPair } from "./swex-artifact-review.js?v=artifacts";

const number = new Intl.NumberFormat("pt-BR");
const statusText = { met: "Confere", missed: "Difere", unknown: "A conferir" };
const counterStatus = { proven: "Testado", recommended: "Recomendado", needs_testing: "Precisa de testes" };
const labels = { "4-star": "Torre 4★", open: "Torre aberta" };
const fitTypes = { speed: "Velocidade", rotation: "Rotação / RNG", tank: "Tanque / HP", cleave: "Cleave", snipe: "Snipe", control: "Controle" };
const bonusStats = new Set(["hp", "atk", "def", "spd"]);
const formatStat = (key, value) => bonusStats.has(key) ? `+${number.format(value)}` : `${number.format(value)}%`;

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
    const source = gear?.fromDeck ? `Preset de Siege ${gear.fromDeck}` : "Ficha normal";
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

  function runeLookupRow({ id, slot, set, main, level }) {
    const detail = describeRuneForLookup(profile.runesById[id]);
    const type = detail?.ancient === true ? "Ancient" : detail?.ancient === false ? "Padrão" : "Tipo indisponível";
    const effectText = ({ stat, value, percent }) => `${stat} +${number.format(value)}${percent ? "%" : ""}`;
    return `<li class="guild-rune-piece">
      <div class="guild-rune-title">
        <strong>Slot ${slot} · ${escapeHtml(set)} +${level}</strong>
        <small class="${detail?.ancient ? "guild-rune-ancient" : ""}">${type}${detail?.stars ? ` · ${detail.stars}★` : ""}</small>
      </div>
      <div class="guild-rune-effects">
        <span>Principal <strong>${detail?.main ? effectText(detail.main) : escapeHtml(main)}</strong></span>
        ${detail?.innate ? `<span>Inato <strong>${effectText(detail.innate)}</strong></span>` : ""}
      </div>
      ${detail?.substats.length ? `<div class="guild-rune-substats" role="group" aria-label="Substats">
        ${detail.substats.map((effect) => `<span>${effectText(effect)}</span>`).join("")}
      </div>` : ""}
      <small class="guild-rune-id">#${escapeHtml(id)}</small>
    </li>`;
  }

  function suggestedArtifacts(entry, fit, slots, defense, data) {
    if (data.artifactError) return '<p class="guild-comp-muted">A análise de artefatos está indisponível.</p>';
    const builds = slots.map((slot) => {
      const { role, targets, pieces, focus } = fit.builds[slot].artifacts;
      return { name: entry.cards[slot].name, role: data.artifactRoles[role], targets, artifactIds: pieces, focus };
    });
    const count = builds.flatMap(({ artifactIds }) => artifactIds).filter(Boolean).length;
    const gaps = builds.flatMap(({ targets }) => targets).filter((line) => line.value < line.target).length;
    return `<details class="guild-fit-artifacts"><summary>Artefatos sugeridos · ${count}/${slots.length * 2}${gaps ? ` · ${gaps} abaixo da meta` : ""}</summary>
      ${fit.artifactThreat ? `<p class="guild-comp-muted">Contra ${escapeHtml(fit.artifactThreat)} · Metas provisórias. Valide a sobrevivência em amistoso.</p>` : ""}
      ${artifactUI.loadouts(builds, (piece, focus) => artifactUI.card(describeArtifact(profile.artifactsById[piece.id]), piece.id, {
        scores: piece, policy: { bands: data.artifactBands }, focus,
      }))}
      <p class="guild-comp-muted">${defense ? "Peças reservadas em outras defesas ficam fora desta build." : "Você pode reaproveitar peças entre pré-sets de ataque."}</p>
    </details>`;
  }

  function fitDetails(entry, fit, defense, data) {
    const [chain] = fit.speedOrder;
    const orderedList = fit.speedOrder.length === 1 && chain.length === fit.builds.length;
    const slots = orderedList ? chain : fit.builds.map((_, slot) => slot);
    const order = orderedList ? "" : fit.speedOrder.map((chain) => chain.map((slot) => entry.cards[slot].name).join(" → ")).join(" · ");
    const reference = fit.referenceId && entry.collaborative.find(({ counterId }) => counterId === fit.referenceId);
    return `<p class="guild-fit-plan"><strong>${escapeHtml(fit.name)}</strong>
      ${reference ? `<small>${escapeHtml(counterStatus[reference.status] ?? reference.status)}</small>` : ""}</p>
      ${orderedList || order ? `<p class="guild-fit-order"><span>Ordem de SPD</span> ${escapeHtml(order)}</p>` : ""}
      <ul class="guild-fit-loadouts">${slots.map((slot) => {
        const build = fit.builds[slot];
        return `<li>
          <strong>${escapeHtml(entry.cards[slot].name)}</strong>
          <span>${escapeHtml(build.sets.join(" + "))}</span>
          <span><strong>${number.format(build.speed)}</strong> SPD</span>
        </li>`;
      }).join("")}</ul>
      ${fit.condition ? `<p class="guild-fit-condition">${escapeHtml(fit.condition)}</p>` : ""}
      <details class="guild-fit-runes"><summary>Runas e metas</summary>
        <p class="guild-comp-muted">Build simulada / meta da variante. Substats incluem os grinds.</p>
        ${slots.map((slot, index) => {
          const build = fit.builds[slot];
          return `<details class="guild-fit-rune-group" name="runes-${escapeHtml(entry.id)}"${index === 0 ? " open" : ""}>
          <summary>${escapeHtml(entry.cards[slot].name)}</summary>
          <p class="guild-comp-muted">${build.checks.map(({ stat, actual, target }) =>
            `${statLabels[stat]} ${formatStat(stat, actual)} / ${formatStat(stat, target)}`).join(" · ")}</p>
          <ol>${build.runes.map(runeLookupRow).join("")}</ol>
        </details>`;
        }).join("")}
        <p class="guild-comp-muted">Stats de runas. Confira a build completa em amistoso.${defense ? "" : " Você pode reaproveitar runas entre pré-sets de ataque."}</p>
      </details>
      ${suggestedArtifacts(entry, fit, slots, defense, data)}`;
  }

  function retentionText(entry) {
    const retention = Object.entries(entry.retention ?? {}).map(([key, sample]) =>
      `${key === "tournament" ? "Torneio" : key.toUpperCase()} ${number.format(sample.holdRate)}% (${number.format(sample.attacks)} ataques)`);
    return retention.length ? `<p class="guild-comp-muted">Retenção ${escapeHtml(knowledge.retentionSeason)} · ${retention.join(" · ")}</p>` : "";
  }

  function recommendationRow(entry, fit, defense, data) {
    const trial = !defense && (fit.trialFirst || entry.trialFirst);
    const state = entry.savedDeck ? `Ajustar defesa ${entry.savedDeck}` : trial ? "Amistoso primeiro" : "";
    const metadata = [labels[entry.tower], fit.matchup ? `Contra ${fit.matchup}` : fitTypes[fit.type]];
    const notes = (entry.summary ? `<p>${escapeHtml(entry.summary)}</p>` : "")
      + retentionText(entry) + collaborativeReferences(entry, defense) + guideNotes(entry);
    return `<details class="guild-comp-entry guild-fit-entry" name="guild-fit-${defense ? "defense" : "attack"}">
      <summary>
        <span class="guild-fit-portraits" aria-hidden="true">${entry.cards.map(({ portrait }) => renderPortrait(portrait)).join("")}</span>
        <span class="guild-fit-name"><strong>${entry.cards.map(({ name }) => escapeHtml(name)).join(" · ")}</strong>
          <small>${metadata.map(escapeHtml).join(" · ")}${state ? ` · <span class="${trial ? "guild-fit-trial" : "guild-fit-saved"}">${state}</span>` : ""}</small></span>
      </summary>
      <div class="guild-comp-body">
        ${fitDetails(entry, fit, defense, data)}
        ${notes ? `<details class="guild-fit-context"><summary>Guia do trio</summary>${notes}</details>` : ""}
      </div>
    </details>`;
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
    let worker = null;

    const fail = () => {
      worker?.terminate();
      worker = null;
      fitList.setAttribute("aria-busy", "false");
      fitStatus.textContent = "Não foi possível simular as builds. Recarregue a página para tentar de novo.";
    };

    return function renderFit(entries) {
      worker?.terminate();
      worker = null;
      panel.hidden = !entries?.length;
      fitList.replaceChildren();
      fitList.setAttribute("aria-busy", "false");
      fitStatus.textContent = "";
      fitCount.textContent = "";
      if (!entries?.length) return;
      const byId = new Map(entries.map((entry) => [entry.id, entry]));
      fitList.setAttribute("aria-busy", "true");
      fitStatus.textContent = "Montando os trios com o inventário do export…";
      try {
        const task = new Worker(new URL("./siege-team-fit-worker.js?v=artifacts", import.meta.url), { type: "module" });
        worker = task;
        task.addEventListener("error", () => { if (worker === task) fail(); });
        task.addEventListener("message", ({ data }) => {
          if (worker !== task) return;
          if (data.error) return fail();
          task.terminate();
          worker = null;
          fitList.setAttribute("aria-busy", "false");
          if (!data.picks.length) {
            fitStatus.textContent = data.evaluated ? "Nenhum trio simulado atingiu as metas de runas." : "Ainda não há um trio completo e disponível para simular.";
            return;
          }
          fitCount.textContent = `${data.picks.length} ${data.picks.length === 1 ? "sugestão" : "sugestões"}`;
          fitStatus.textContent = "";
          fitList.innerHTML = data.picks.map(({ id, fit }) => recommendationRow(byId.get(id), fit, defense, data)).join("");
        });
        task.postMessage({
          kind,
          entries: entries.map(({ id, tier, savedDeck, trialFirst, cards, runeFit, slots, collaborative }) => ({
            id, tier, savedDeck, runeFit, trialFirst,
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
        fail();
      }
    };
  }

  function render() {
    const result = profile && knowledge ? compareGuildCompositions(profile, knowledge) : null;
    for (const [kind, section] of Object.entries(sections)) {
      section.hidden = !profile;
      const status = section.querySelector("[data-guild-status]");
      const list = section.querySelector("[data-guild-results]");
      const rows = result?.[kind];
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
