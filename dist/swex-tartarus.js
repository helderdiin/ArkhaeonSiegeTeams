import { inspectRuneLoadout } from "./rune-assessment.js?v=team-fit";

const formKey = ({ familyId, element }) => `${familyId}:${element}`;
const scenarios = [
  { label: "Não informado" },
  { label: "Nenhum derrotado", count: 0 },
  { label: "Só Kotos", count: 1, kotos: true },
  { label: "Kotos e mais um", count: 2, kotos: true },
  { label: "Só Leos ou Guilles", count: 1 },
  { label: "Leos e Guilles", count: 2 },
  { label: "Todos derrotados", count: 3, kotos: true },
];
const statValues = new Intl.NumberFormat("pt-BR");

export function prepareTartarusTeams(catalog, knowledge) {
  const byId = new Map(catalog.monsters.map((monster) => [monster.id, monster]));
  const forms = new Map();
  for (const record of [...catalog.monsters, ...(catalog.lookupForms ?? [])]) {
    const key = formKey(record);
    if (!forms.has(key)) forms.set(key, []);
    forms.get(key).push(record);
  }

  function prepareSlot(id) {
    const monster = byId.get(id);
    if (!monster) throw new Error(`Monstro do Labirinto ausente no catálogo: ${id}`);
    const visualVariants = (monster.equivalence?.variantIds ?? [id]).map((variantId) => byId.get(variantId));
    const records = visualVariants.flatMap((variant) => forms.get(formKey(variant)));
    return { ...monster, visualVariants, forms: records };
  }

  return knowledge.bosses.map((boss) => ({
    ...boss,
    teams: boss.teams.map((team) => ({
      ...team,
      slots: team.slots.map((slot) => [slot].flat().map(prepareSlot)),
      sources: team.sources.map((key) => knowledge.sources[key]),
    })),
  }));
}

function inspectCopy(unit, runes, checks, leadOnly) {
  if (leadOnly) return { training: [], met: [], needsCheck: [], adjustments: [] };
  const loadout = inspectRuneLoadout(unit, unit.runeIds ?? [], runes);
  const training = [];
  if (unit.unit_level < 40) training.push(`nível ${unit.unit_level}`);
  if (loadout.equipped < 6) training.push(`${loadout.equipped}/6 runas`);

  const met = [];
  const needsCheck = [];
  const adjustments = [];
  for (const check of checks) {
    if (check.set) {
      if (loadout.sets.includes(check.set)) met.push(check.set);
      else if (!loadout.stats || loadout.uncertainSet) needsCheck.push(`confirmar ${check.set}`);
      else adjustments.push(`equipar ${check.set}`);
    }
    if (check.minCrit) {
      const crit = loadout.stats?.cr.total;
      if (crit === undefined) needsCheck.push(`confirmar ${check.minCrit}% CR`);
      else if (crit < check.minCrit) adjustments.push(`${statValues.format(crit)}% CR de ${check.minCrit}%`);
      else met.push(`${statValues.format(crit)}% CR`);
    }
  }
  return { training, met, needsCheck, adjustments };
}

export function rankTartarusTeams(boss, profile, defeated = {}) {
  const byMaster = new Map();
  for (const [id, unit] of Object.entries(profile?.monstersById ?? {})) {
    if (!byMaster.has(unit.masterId)) byMaster.set(unit.masterId, []);
    byMaster.get(unit.masterId).push({ ...unit, id });
  }

  function matchTeam(team, priority) {
    const used = new Set();
    const slots = team.slots.map((monsters, index) => {
      if (!profile) return { monster: monsters[0], state: "reference" };
      const checks = (team.checks ?? []).filter((check) => check.slot === index);
      const leadOnly = team.leadOnlySlot === index;
      const candidates = monsters.flatMap((monster) => {
        const required = monster.gameData.awakenLevel;
        return monster.forms.flatMap((form) => (byMaster.get(form.externalIds.com2us) ?? [])
          .filter((unit) => !used.has(unit.id))
          .map((unit) => ({
            monster, unit, form,
            qualified: form.gameData.awakenLevel >= required,
            ...inspectCopy(unit, profile.runesById, checks, leadOnly),
          })));
      });
      const [copy] = candidates.sort((a, b) => Number(b.qualified) - Number(a.qualified)
        || a.adjustments.length + a.needsCheck.length - b.adjustments.length - b.needsCheck.length
        || a.training.length - b.training.length
        || (b.unit.unit_level ?? 0) - (a.unit.unit_level ?? 0));
      if (!copy) return { monster: monsters[0], state: "missing" };
      used.add(copy.unit.id);
      return { ...copy, state: copy.qualified ? "owned" : "awakening", leadOnly };
    });
    const owned = slots.filter(({ state }) => state === "owned");
    const requires = team.requiresDefeated;
    const scenarioFits = !requires || defeated.count === undefined
      || (defeated.count >= requires.count && (!requires.kotos || defeated.kotos));
    return {
      ...team, slots, priority, scenarioFits,
      owned: owned.length,
      buildGaps: owned.filter(({ adjustments, needsCheck, training }) => adjustments.length || needsCheck.length || training.length).length,
    };
  }

  return boss.teams.map(matchTeam).sort((a, b) => Number(b.scenarioFits) - Number(a.scenarioFits)
    || Number(b.owned === b.slots.length) - Number(a.owned === a.slots.length)
    || b.owned - a.owned || a.buildGaps - b.buildGaps || a.priority - b.priority);
}

function monsterName(monster) {
  if (monster.id === "homunculus-attack-water") return "Homunculus de Água";
  const name = monster.canonicalName ?? monster.name;
  return monster.gameData.awakenLevel === 2 ? `${name.replace(/ 2A$/, "")} 2A` : name;
}

function conditionLabel({ count, kotos }) {
  if (count === 3) return "3 minibosses derrotados";
  return kotos && count === 2 ? "Kotos e mais 1 derrotados" : "Kotos derrotado";
}

export function createTartarusLabyrinthView(panel, { escapeHtml: html, renderPortrait }) {
  const context = panel.querySelector("[data-labyrinth-context]");
  const jump = panel.querySelector("[data-labyrinth-jump]");
  const results = panel.querySelector("[data-labyrinth-bosses]");
  const isFinalBoss = (boss) => boss.id === "tartarus";
  let profile = null;
  let bosses = null;
  let failed = false;
  let scenarioIndex = 0;

  function renderSlot(slot, isLeader) {
    const { monster, state, training = [], met = [], needsCheck = [], adjustments = [] } = slot;
    const owned = state === "owned";
    const label = {
      owned: slot.leadOnly ? "Só líder" : training[0] || adjustments[0] || needsCheck[0] || met[0],
      awakening: monster.gameData.awakenLevel === 2 ? "2A pendente" : "Despertar pendente",
      missing: "Falta",
    }[state];
    const variantName = owned && slot.form.familyId !== monster.familyId ? slot.form.canonicalName ?? slot.form.name : "";
    return `<li class="labyrinth-slot" data-state="${state}">
      ${renderPortrait(monster, isLeader)}
      <strong>${html(monsterName(monster))}</strong>
      ${isLeader ? '<span class="sr-only">Líder</span>' : ""}
      ${variantName ? `<small>${html(variantName)}</small>` : ""}
      ${label ? `<small>${html(label)}</small>` : ""}
    </li>`;
  }

  function renderTeam(team) {
    const fullTeam = team.owned === team.slots.length;
    const fit = !team.scenarioFits ? "Fora do cenário"
      : !profile ? "" : fullTeam
        ? (team.buildGaps ? "Ajustar build" : "Time completo")
        : `${team.owned}/${team.slots.length} no inventário`;
    const complete = Boolean(profile && fullTeam && !team.buildGaps && team.scenarioFits);
    const requirement = team.requiresDefeated ? conditionLabel(team.requiresDefeated) : "";
    const equippedChecks = team.slots.filter(({ state, adjustments, needsCheck, met }) =>
      state === "owned" && (adjustments.length || needsCheck.length || met.length));
    return `<li class="labyrinth-team">
      <div class="labyrinth-team-heading">
        <h4>${html(team.name)}</h4>
        ${fit ? `<span class="labyrinth-fit" data-complete="${complete}">${html(fit)}</span>` : ""}
      </div>
      ${requirement ? `<p class="labyrinth-condition">${html(requirement)}</p>` : ""}
      <ul class="labyrinth-lineup" role="list" aria-label="Monstros do time">
        ${team.slots.map((slot, index) => renderSlot(slot, index === team.leaderSlot)).join("")}
      </ul>
      <p class="labyrinth-plan">${html(team.plan)}</p>
      <details class="labyrinth-details">
        <summary>Build e fontes</summary>
        <p>${html(team.note)}</p>
        ${equippedChecks.map(({ monster, adjustments, needsCheck, met }) =>
          `<p><strong>${html(monsterName(monster))}</strong> · ${html([...adjustments, ...needsCheck, ...met].join(" · "))}</p>`).join("")}
        <ul>${team.sources.map(({ title, url }) => `<li><a href="${html(url)}" target="_blank" rel="noopener noreferrer">${html(title)}</a></li>`).join("")}</ul>
      </details>
    </li>`;
  }

  function renderBossTeams(boss, section) {
    const teams = rankTartarusTeams(boss, profile, scenarios[scenarioIndex]);
    section.querySelector("ol").innerHTML = teams.map(renderTeam).join("");
    const status = section.querySelector("[data-labyrinth-scenario-status]");
    if (status) status.textContent = teams.some(({ scenarioFits }) => scenarioFits)
      ? "" : "Nenhum dos três times tem referência de Auto Hell para este cenário.";
  }

  function render() {
    if (!bosses) {
      context.textContent = failed
        ? "Não foi possível carregar os times. Recarregue a página para tentar novamente."
        : "Carregando os times do Labirinto…";
      return;
    }
    context.textContent = profile
      ? "Ordem por encaixe no seu JSON e prioridade das referências. Confira as builds em combate."
      : "Importe seu JSON do SWEX acima para ordenar os times pelo seu inventário.";
    results.innerHTML = bosses.map((boss) => `<section class="labyrinth-boss" aria-labelledby="labyrinth-${boss.id}">
      <header>
        ${boss.element ? `<img src="./assets/ui/elements/${boss.element}.png" width="25" height="25" alt="" loading="lazy">` : ""}
        <h3 id="labyrinth-${boss.id}" tabindex="-1">${html(boss.name)}</h3>
        <small>${html(boss.kind)}</small>
      </header>
      ${isFinalBoss(boss) ? `<label class="labyrinth-scenario">Minibosses derrotados
        <select data-labyrinth-scenario>
          ${scenarios.map(({ label }, index) => `<option value="${index}" ${index === scenarioIndex ? "selected" : ""}>${label}</option>`).join("")}
        </select>
      </label><p class="labyrinth-scenario-status" data-labyrinth-scenario-status role="status"></p>` : ""}
      <ol role="list"></ol>
    </section>`).join("");
    bosses.forEach((boss, index) => renderBossTeams(boss, results.children[index]));
  }

  results.addEventListener("change", (event) => {
    if (!event.target.matches("[data-labyrinth-scenario]")) return;
    scenarioIndex = Number(event.target.value);
    const boss = bosses.find(isFinalBoss);
    renderBossTeams(boss, event.target.closest(".labyrinth-boss"));
  });

  jump.addEventListener("click", (event) => {
    const button = event.target.closest("[data-labyrinth-target]");
    if (!button) return;
    const heading = panel.querySelector(`#labyrinth-${button.dataset.labyrinthTarget}`);
    heading.focus({ preventScroll: true });
    heading.closest(".labyrinth-boss").scrollIntoView({ block: "start" });
  });

  render();
  return {
    setProfile(nextProfile) {
      if (profile === nextProfile) return;
      if (profile?.wizard.id !== nextProfile?.wizard.id) scenarioIndex = 0;
      profile = nextProfile;
      render();
    },
    async setCatalog(catalog) {
      try {
        const response = await fetch("./data/tartarus-hell-teams.json", { cache: "no-cache" });
        if (!response.ok) throw new Error("Base do Labirinto indisponível");
        bosses = prepareTartarusTeams(catalog, await response.json());
        jump.innerHTML = bosses.map(({ id, name }) =>
          `<button type="button" data-labyrinth-target="${id}">${html(name)}</button>`).join("");
        jump.hidden = false;
      } catch (error) {
        failed = true;
        console.error(error);
      }
      render();
    },
  };
}
