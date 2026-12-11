import { compareGuildCompositions, prepareGuildCompositions } from "./siege-guild-compositions.js";

const number = new Intl.NumberFormat("pt-BR");
const statusText = { met: "Confere", missed: "Difere", unknown: "A conferir" };
const counterStatus = { proven: "Testado", recommended: "Recomendado", needs_testing: "Precisa de testes" };
const labels = { "4-star": "Torre 4★", open: "Torre aberta" };

export function createGuildCompositionViews(sections, { escapeHtml, renderPortrait }) {
  let profile = null;
  let knowledge = null;
  let loading = false;
  let failed = false;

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

  function guides(entry) {
    if (!entry.guides?.length) return "";
    return `<details class="guild-guide-notes"><summary>Notas e fontes do guia</summary>${entry.guides.map((guide) => {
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
              const value = build[stat];
              if (!Number.isFinite(value)) return [];
              const bonus = ["hp", "atk", "def", "spd"].includes(stat);
              return [`${bonus ? "+" : ""}${number.format(value)}${bonus ? "" : "%"} ${stat.toUpperCase()}`];
            });
            const lines = [build.runes, build.speedTune, stats.join(" · "), build.artifacts && `Artefatos · ${build.artifacts}`];
            return `<li><strong>${escapeHtml(entry.cards[build.slot].name)}</strong>
              ${lines.filter(Boolean).map((line) => `<div>${escapeHtml(line)}</div>`).join("")}</li>`;
          }).join("")}</ul>` : ""}
        </li>`;
      }).join("")}</ul>
    </details>`;
  }

  function teamCard(entry, defense) {
    const status = entry.savedDeck ? `Defesa salva · ${entry.savedDeck}` : entry.owned < 3 ? `${entry.owned}/3 no formato exigido`
      : entry.built < 3 ? "Falta evoluir" : entry.conflicts ? "Disputa cópias" : entry.trialFirst ? "Amistoso primeiro" : "Trio 6★ no Nv. 40";
    const category = entry.savedDeck ? "saved" : entry.owned < 3 || entry.built < 3 || entry.trialFirst || entry.conflicts ? "pending" : "available";
    const retention = Object.entries(entry.retention ?? {}).map(([key, sample]) =>
      `${key === "tournament" ? "Torneio" : key.toUpperCase()} ${number.format(sample.holdRate)}% (${number.format(sample.attacks)} ataques)`);
    return `<details class="guild-comp-entry">
      <summary><span><strong>${entry.cards.map(({ name }) => escapeHtml(name)).join(" · ")}</strong>
        ${entry.rank ? `<small>${entry.tier === "extra" ? "Candidato" : "Pré-set"} ${escapeHtml(entry.rank)}</small>` : ""}</span>
        <span class="guild-comp-tag ${category}">${status}</span></summary>
      <div class="guild-comp-body">
        <ul class="guild-comp-roster">${entry.cards.map(slotDetails).join("")}</ul>
        ${entry.summary ? `<p>${escapeHtml(entry.summary)}</p>` : ""}
        ${retention.length ? `<p class="guild-comp-muted">Retenção ${escapeHtml(knowledge.retentionSeason)} · ${retention.join(" · ")}</p>` : ""}
        ${entry.checks.length ? `<h5>Conferência da build registrada</h5><ul class="guild-build-checks">${entry.checks.map((check) => `<li><strong>${statusText[check.state]}</strong> · ${escapeHtml(check.label)} (${escapeHtml(check.detail)})</li>`).join("")}</ul><p class="guild-comp-muted">A ficha usa os bônus de runas e de sets conhecidos. Leads, artefatos e efeitos de combate exigem conferência em amistoso.</p>` : ""}
        ${collaborativeReferences(entry, defense)}
        ${guides(entry)}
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

  function render() {
    const result = profile && knowledge ? compareGuildCompositions(profile, knowledge) : null;
    for (const [kind, section] of Object.entries(sections)) {
      section.hidden = !profile;
      const status = section.querySelector("[data-guild-status]");
      const list = section.querySelector("[data-guild-results]");
      const rows = result?.[kind];
      if (!rows) {
        status.textContent = failed ? "Não foi possível carregar a base da guilda." : "Carregando a base de composições…";
        list.replaceChildren();
        continue;
      }
      const complete = rows.filter((entry) => entry.owned === 3).length;
      status.textContent = `${complete} de ${rows.length} trios completos na sua conta`;
      list.innerHTML = ["4-star", "open"].map((tower) => towerGroup(rows, tower, kind === "defenses")).join("");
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
