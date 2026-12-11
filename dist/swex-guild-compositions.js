import { compareGuildCompositions, prepareGuildCompositions } from "./siege-guild-compositions.js?v=team-fit";
import { statLabels } from "./rune-assessment.js?v=team-fit";

const number = new Intl.NumberFormat("pt-BR");
const statusText = { met: "Confere", missed: "Difere", unknown: "A conferir" };
const counterStatus = { proven: "Testado", recommended: "Recomendado", needs_testing: "Precisa de testes" };
const labels = { "4-star": "Torre 4★", open: "Torre aberta" };
const fitTypes = { speed: "Velocidade", rotation: "Rotação / RNG", tank: "Tanque / HP", cleave: "Cleave", snipe: "Snipe", control: "Controle" };
const bonusStats = new Set(["hp", "atk", "def", "spd"]);
const formatStat = (key, value) => bonusStats.has(key) ? `+${number.format(value)}` : `${number.format(value)}%`;

export function createGuildCompositionViews(sections, { escapeHtml, renderPortrait }) {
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

  function guides(entry, showOverview) {
    if (!entry.guides?.length && !(showOverview && entry.summary)) return "";
    return `<details class="guild-guide-notes"><summary>Notas e variantes do guia</summary>
      ${showOverview && entry.summary ? `<p>${escapeHtml(entry.summary)}</p>` : ""}
      ${(entry.guides ?? []).map((guide) => {
      const source = knowledge.sources?.[guide.source];
      return `<h5>${escapeHtml(source?.title ?? guide.source)}</h5>
        ${(guide.notes ?? []).map((note) => `<p><strong>${escapeHtml(note.label)}</strong> · ${escapeHtml(note.text)}</p>`).join("")}
        <ul class="guild-source-links">${(guide.links ?? []).filter(({ url }) => url.startsWith("https://") || url.startsWith("http://"))
          .map(({ url, label }) => `<li><a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a></li>`).join("")}</ul>`;
    }).join("")}</details>`;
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

  function fitDetails(entry, fit) {
    const order = fit.speedOrder.map((chain) => chain.map((slot) => entry.cards[slot].name).join(" → ")).join(" · ");
    const reference = fit.referenceId && entry.collaborative.find(({ counterId }) => counterId === fit.referenceId);
    return `<h4>${escapeHtml(fit.name)}</h4>
      ${fit.matchup ? `<p><strong>Contra</strong> · ${escapeHtml(fit.matchup)}${reference ? ` · ${escapeHtml(counterStatus[reference.status])}` : ""}</p>` : ""}
      ${order ? `<p><strong>SPD de ficha</strong> · ${escapeHtml(order)}</p>` : ""}
      ${fit.condition ? `<p>${escapeHtml(fit.condition)}</p>` : ""}
      <p class="guild-comp-muted">Os valores abaixo comparam a build encontrada com as metas da variante.</p>
      <ul class="guild-fit-builds">${fit.builds.map((build, slot) => `<li>
        <strong>${escapeHtml(entry.cards[slot].name)}</strong>
        <div>${escapeHtml(build.sets.join(" + "))} · ${number.format(build.speed)} SPD total</div>
        <div class="guild-comp-muted">${build.checks.map(({ stat, actual, target }) => (
          `${statLabels[stat]} ${formatStat(stat, actual)} / ${formatStat(stat, target)}`
        )).join(" · ")}</div>
        <details class="guild-fit-runes"><summary>Ver as seis runas</summary>
          <ul>${build.runes.map(({ id, slot, set, main, level, speed }) =>
            `<li>Slot ${slot} · ${escapeHtml(set)} +${level} · ${escapeHtml(main)} · +${speed} SPD <small>#${escapeHtml(id)}</small></li>`).join("")}</ul>
        </details></li>`).join("")}</ul>`;
  }

  function teamCard(entry, defense, fit = null) {
    const status = entry.savedDeck ? `Defesa salva · ${entry.savedDeck}` : entry.owned < 3 ? `${entry.owned}/3 no formato exigido`
      : entry.built < 3 ? "Falta evoluir" : entry.conflicts ? "Disputa cópias" : entry.trialFirst ? "Amistoso primeiro" : "Trio 6★ no Nv. 40";
    const category = entry.savedDeck ? "saved" : entry.owned < 3 || entry.built < 3 || entry.trialFirst || entry.conflicts ? "pending" : "available";
    const requiresTrial = !defense && (fit?.trialFirst || entry.trialFirst);
    const fitBadge = entry.savedDeck ? `Ajustar defesa ${entry.savedDeck}` : requiresTrial ? "Amistoso primeiro" : "Montar";
    const retention = Object.entries(entry.retention ?? {}).map(([key, sample]) =>
      `${key === "tournament" ? "Torneio" : key.toUpperCase()} ${number.format(sample.holdRate)}% (${number.format(sample.attacks)} ataques)`);
    return `<details class="guild-comp-entry">
      <summary><span><strong>${entry.cards.map(({ name }) => escapeHtml(name)).join(" · ")}</strong>
        ${fit ? `<small>${labels[entry.tower]} · ${fitTypes[fit.type]}</small>`
          : entry.rank ? `<small>${entry.tier === "extra" ? "Candidato" : "Pré-set"} ${escapeHtml(entry.rank)}</small>` : ""}</span>
        <span class="guild-comp-tag ${fit ? (entry.savedDeck ? "saved" : requiresTrial ? "pending" : "available") : category}">${fit ? fitBadge : status}</span></summary>
      <div class="guild-comp-body">
        ${fit ? fitDetails(entry, fit) : `<ul class="guild-comp-roster">${entry.cards.map(slotDetails).join("")}</ul>`}
        ${!fit && entry.summary ? `<p>${escapeHtml(entry.summary)}</p>` : ""}
        ${retention.length ? `<p class="guild-comp-muted">Retenção ${escapeHtml(knowledge.retentionSeason)} · ${retention.join(" · ")}</p>` : ""}
        ${!fit && entry.checks.length ? `<h5>Conferência da build registrada</h5><ul class="guild-build-checks">${entry.checks.map((check) => `<li><strong>${statusText[check.state]}</strong> · ${escapeHtml(check.label)} (${escapeHtml(check.detail)})</li>`).join("")}</ul><p class="guild-comp-muted">A ficha usa os bônus de runas e de sets conhecidos. Leads, artefatos e efeitos de combate exigem conferência em amistoso.</p>` : ""}
        ${collaborativeReferences(entry, defense)}
        ${guides(entry, Boolean(fit))}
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
      if (!entries?.length) return;
      const byId = new Map(entries.map((entry) => [entry.id, entry]));
      fitList.setAttribute("aria-busy", "true");
      fitStatus.textContent = "Montando os trios com as runas do export…";
      try {
        const task = new Worker(new URL("./siege-team-fit-worker.js?v=team-fit", import.meta.url), { type: "module" });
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
          fitStatus.textContent = defense ? "Sugestões com cópias e runas distintas. Valide em amistoso com leads e artefatos."
            : "Cópias distintas, com runas que podem ser reaproveitadas entre pré-sets. Confira cada confronto em amistoso.";
          fitList.innerHTML = data.picks.map(({ id, fit }) => teamCard(byId.get(id), defense, fit)).join("");
        });
        task.postMessage({
          kind,
          entries: entries.map(({ id, tier, savedDeck, trialFirst, cards, runeFit, slots, collaborative }) => ({
            id, tier, savedDeck, runeFit, trialFirst,
            cards: cards.map(({ fitUnits }) => ({ fitUnits: fitUnits.map(({ id, baseStats }) => ({ id, baseStats })) })),
            slots: slots.map(({ monsterId }) => ({ monsterId })),
            collaborative: collaborative.map(({ counterId, status }) => ({ counterId, status })),
          })),
          runes: profile.runesById,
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
      status.textContent = `${complete} de ${rows.length} trios completos na sua conta`;
      const towers = ["4-star", "open"].map((tower) => towerGroup(rows, tower, kind === "defenses")).join("");
      list.innerHTML = towers ? `<details class="guild-full-guide"><summary>Explorar guia completo · ${rows.length} ${kind === "defenses" ? "defesas" : "ataques"}</summary>${towers}</details>` : "";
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
