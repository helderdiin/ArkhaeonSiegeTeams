import { artifactSlots, describeArtifact, describeArtifactEffect } from "./artifact-assessment.js?v=artifacts";
import { effectLabels, inspectRuneLoadout, statLabels } from "./rune-assessment.js?v=labyrinth-presets";
import { createArtifactPresentation } from "./swex-artifact-review.js?v=artifacts";
import { renderRunePiece } from "./swex-rune-piece.js?v=tartarus-builds";
import { prepareTartarusBuilds, tartarusEquipmentSlots } from "./tartarus-build-fit.js?v=monster-subjugation";

const formKey = ({ familyId, element }) => `${familyId}:${element}`;
const labyrinthBossDeckType = "11";
const subjugationDeckType = "27";
const scenarios = [
  { label: "Não informado" },
  { label: "Nenhum derrotado", count: 0 },
  { label: "Só Kotos", count: 1, kotos: true },
  { label: "Kotos e mais um", count: 2, kotos: true },
  { label: "Só Leos ou Guilles", count: 1 },
  { label: "Leos e Guilles", count: 2 },
  { label: "Todos derrotados", count: 3, kotos: true },
];
const slimeElements = [
  { label: "Não informado" },
  { label: "Fogo", element: "fire" },
  { label: "Água", element: "water" },
  { label: "Vento", element: "wind" },
];
const statValues = new Intl.NumberFormat("pt-BR");

export function prepareTartarusTeams(catalog, knowledge, builds) {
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

  return prepareTartarusBuilds(knowledge, builds).map((boss) => ({
    ...boss,
    teams: boss.teams.map((team) => ({
      ...team,
      slots: team.slots.map((slot) => [slot].flat().map(prepareSlot)),
      sources: team.sources.map((key) => knowledge.sources[key]),
    })),
  }));
}

function inspectCopy(unit, runeIds, runes, checks, leadOnly) {
  if (leadOnly) return { training: [], met: [], needsCheck: [], adjustments: [] };
  const loadout = runeIds && inspectRuneLoadout(unit, runeIds, runes);
  const training = [];
  if (unit.class < 6) training.push(`${unit.class}★`);
  if (unit.unit_level < 40) training.push(`nível ${unit.unit_level}`);
  if (loadout && loadout.equipped < 6) training.push(`${loadout.equipped} de 6 runas equipadas`);

  const met = [];
  const needsCheck = [];
  const adjustments = [];
  for (const check of loadout ? checks : []) {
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

  const isSubjugation = Number.isInteger(boss.presetGroup);
  // Subjugation uses deck type 27. The hundreds in deck_seq identify the phase.
  const presets = (profile?.deckPresets ?? []).filter(({ deckType, sequence }) => isSubjugation
    ? String(deckType) === subjugationDeckType && Math.floor(sequence / 100) === boss.presetGroup
    : String(deckType) === labyrinthBossDeckType)
    .map(({ unitIds, equipment, leaderUnitId, sequence }) => ({
      members: new Set(unitIds.filter(Boolean).map(String)),
      equipment: new Map((equipment ?? []).map((gear) => [String(gear.unitId), gear])),
      leaderUnitId: String(leaderUnitId), sequence,
    })).filter(({ members }) => members.size);
  const isTrained = (unit, leadOnly) => leadOnly || (unit.class === 6 && unit.unit_level === 40);
  const adjustments = (slot) => slot.adjustments.length + slot.needsCheck.length;

  function matchSlots(team, preset) {
    const used = new Set();
    return team.slots.map((monsters, index) => {
      if (!profile) return { monster: monsters[0], state: "reference" };
      const checks = (team.checks ?? []).filter((check) => check.slot === index);
      const leadOnly = team.leadOnlySlot === index;
      const passiveOnly = team.passiveSlot === index;
      const candidates = monsters.flatMap((monster) => {
        const required = monster.gameData.awakenLevel;
        return monster.forms.flatMap((form) => (byMaster.get(form.externalIds.com2us) ?? [])
          .filter((unit) => !used.has(unit.id))
          .map((unit) => {
            const inPreset = preset?.members.has(unit.id) ?? false;
            const presetEquipment = inPreset ? preset.equipment.get(unit.id) : undefined;
            const keptLeader = inPreset && team.leaderSlot === index && preset.leaderUnitId === unit.id;
            return {
              monster, unit, form, inPreset, presetEquipment, keptLeader,
              qualified: form.gameData.awakenLevel >= required,
              ...inspectCopy(unit, presetEquipment?.runeIds ?? (isSubjugation ? null : unit.runeIds ?? []),
                profile.runesById, checks, leadOnly || passiveOnly),
            };
          }));
      });
      const [copy] = candidates.sort((a, b) => Number(b.qualified) - Number(a.qualified)
        || Number(isTrained(b.unit, leadOnly || passiveOnly)) - Number(isTrained(a.unit, leadOnly || passiveOnly))
        || Number(b.inPreset) - Number(a.inPreset) || Number(b.keptLeader) - Number(a.keptLeader)
        || adjustments(a) - adjustments(b)
        || a.training.length - b.training.length
        || (b.unit.unit_level ?? 0) - (a.unit.unit_level ?? 0));
      if (!copy) return { monster: monsters[0], state: "missing" };
      used.add(copy.unit.id);
      return { ...copy, state: copy.qualified ? "owned" : "awakening", leadOnly, passiveOnly };
    });
  }

  function matchTeam(team, priority) {
    const [best] = [null, ...presets].map((preset) => {
      const slots = matchSlots(team, preset);
      const owned = slots.filter(({ state }) => state === "owned");
      const trained = owned.filter(({ unit, leadOnly, passiveOnly }) => isTrained(unit, leadOnly || passiveOnly));
      const saved = trained.filter(({ inPreset }) => inPreset);
      if (preset && !saved.length) return null;
      return {
        slots, owned: owned.length, trained: trained.length, matched: saved.length,
        savedBuilds: saved.filter(({ presetEquipment }) =>
          presetEquipment?.runeIds.some(Boolean) || presetEquipment?.artifactIds.some(Boolean)).length,
        exact: Boolean(preset?.members.size === slots.length && saved.length === slots.length),
        keptLeader: saved.some(({ keptLeader }) => keptLeader),
        buildGaps: owned.filter((slot) => adjustments(slot) + slot.training.length).length,
        sequence: preset?.sequence ?? Infinity,
      };
    }).filter(Boolean).sort((a, b) => b.owned - a.owned || b.trained - a.trained || Number(b.exact) - Number(a.exact)
      || b.matched - a.matched || b.savedBuilds - a.savedBuilds
      || a.buildGaps - b.buildGaps || Number(b.keptLeader) - Number(a.keptLeader) || a.sequence - b.sequence);
    const requires = team.requiresDefeated;
    const scenarioFits = (!requires || defeated.count === undefined
      || (defeated.count >= requires.count && (!requires.kotos || defeated.kotos)))
      && (!defeated.element || !team.bossElements || team.bossElements.includes(defeated.element));
    return {
      ...team, ...best, buildMonsters: team.slots, priority, scenarioFits, preservePreset: isSubjugation,
    };
  }

  return boss.teams.map(matchTeam).sort((a, b) => Number(b.scenarioFits) - Number(a.scenarioFits)
    || Number(b.owned === b.slots.length) - Number(a.owned === a.slots.length)
    || b.owned - a.owned || Number(b.exact) - Number(a.exact)
    || a.buildGaps - b.buildGaps || b.matched - a.matched || a.priority - b.priority);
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

export function createTartarusLabyrinthView(panel, { escapeHtml: html, renderPortrait }, mode = "tartarus") {
  const isSubjugation = mode === "subjugation";
  const dataPrefix = isSubjugation ? "monster-subjugation" : "tartarus-hell";
  const headingPrefix = isSubjugation ? "subjugation" : "labyrinth";
  const options = isSubjugation ? slimeElements : scenarios;
  const context = panel.querySelector("[data-labyrinth-context]");
  const jump = panel.querySelector("[data-labyrinth-jump]");
  const results = panel.querySelector("[data-labyrinth-bosses]");
  const isFinalBoss = (boss) => boss.id === (isSubjugation ? "king-slime" : "tartarus");
  const headingId = (id) => `${headingPrefix}-${id}`;
  const artifactUI = createArtifactPresentation(html);
  const renderedTeams = new Map();
  const fits = new Map();
  const pending = new Set();
  let profile = null;
  let bosses = null;
  let failed = false;
  let scenarioIndex = 0;
  let minimumRuneLevel;
  let worker;

  function renderSlot(slot, isLeader) {
    const { monster, state, training = [], met = [], needsCheck = [], adjustments = [] } = slot;
    const owned = state === "owned";
    const label = {
      owned: slot.leadOnly ? "Só líder" : slot.passiveOnly ? "Passiva" : training[0] || adjustments[0] || needsCheck[0] || met[0],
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

  function sourceLink({ title, url }) {
    return `<a href="${html(url)}" target="_blank" rel="noopener noreferrer">${html(title)}</a>`;
  }

  function runeGuide({ combinations, mainStats, goals }) {
    return `<p><strong>Sets</strong> ${combinations.map((sets) => html(sets.join(" + "))).join(" / ")}</p>
      <p><strong>Principais</strong> ${[2, 4, 6].map((slot) =>
        `<span class="labyrinth-rune-main">Slot ${slot} · ${mainStats[slot].map((id) => effectLabels[id]).join(" ou ")}</span>`).join(" ")}</p>
      <p><strong>Substats</strong> ${goals.map(({ stat }) => statLabels[stat]).join(" · ")}</p>`;
  }

  function equipmentContent(team, equipment, index, fit) {
    const { unit, leadOnly, passiveOnly, presetEquipment } = equipment;
    if (!profile) return "";
    if (!unit) {
      const { state } = team.slots[index];
      const text = state === "missing" ? "Monstro ausente no JSON."
        : state === "awakening" ? "Desperte esta cópia para simular as peças."
          : "A simulação precisa de uma cópia no nível 40 com 6★.";
      return `<p class="labyrinth-equipment-note">${text}</p>`;
    }
    if (!fit || fit.error) return "";
    const build = fit.runes[index];
    const artifacts = fit.artifacts?.[index];
    const target = team.checks?.find(({ slot }) => slot === index)?.minCrit;
    const crit = build?.stats.cr;
    const artifactsOptional = (leadOnly || passiveOnly) && unit.class !== 6;
    const savedRunes = new Set(presetEquipment?.runeIds.map(String));
    const fromPreset = build?.runes.every(({ id }) => savedRunes.has(id));
    const savedArtifacts = new Set(presetEquipment?.artifactIds.map(String));
    const artifactSources = artifacts?.pieces.filter(Boolean).map(({ id }) => savedArtifacts.has(id)) ?? [];
    const artifactLabel = artifactSources.length && artifactSources.every(Boolean) ? "Artefatos salvos no pré-set"
      : artifactSources.some(Boolean) ? "Artefatos do pré-set e do inventário" : "Artefatos sugeridos do inventário";
    return `<div class="labyrinth-inventory">
      <p><strong>${isSubjugation ? (fromPreset ? "Runas salvas no pré-set" : "Runas sugeridas do inventário") : "Runas do seu JSON"}</strong></p>
      ${build ? `<p>${html(build.sets.join(" + ") || "Sets incompletos")} · ${statValues.format(build.speed)} SPD</p>
        <p>${["hp", "atk", "def"].map((stat) => `+${statValues.format(build.stats[stat])} ${statLabels[stat]}`).join(" · ")}
          · ${crit}% CR${target && crit < target ? ` (referência de ${target}%)` : ""} · ${build.stats.cd}% CD</p>
        <div class="guild-fit-runes"><ol>${build.runes.map((rune) => renderRunePiece(rune, profile.runesById[rune.id], html)).join("")}</ol></div>`
        : `<p>${leadOnly ? "Sem um jogo completo para a lead." : "Sem seis runas compatíveis nesta composição."} A busca usa runas +${minimumRuneLevel} ou acima.</p>`}
      <p><strong>${isSubjugation ? artifactLabel : "Artefatos do seu JSON"}</strong></p>
      ${artifacts && !artifactsOptional ? `<div class="artifact-pair">${artifacts.pieces.map((piece, i) =>
        piece ? artifactUI.card(describeArtifact(profile.artifactsById[piece.id]), piece.id, { focus: artifacts.focus })
          : `<span class="artifact-missing">${artifactSlots[i + 1]} · sem peça compatível +${fit.minimumArtifactLevel} nesta composição</span>`).join("")}</div>`
        : `<p>${artifactsOptional ? "Artefatos são opcionais nesta função e exigem 6★." : "Análise de artefatos indisponível."}</p>`}
    </div>`;
  }

  function renderBuild(team, index, equipment) {
    const { guide, leadOnly } = equipment;
    const { monster } = team.slots[index];
    const alternatives = Object.entries(team.builds[index]).filter(([id]) => id !== monster.id)
      .map(([id, variant]) => ({ name: monsterName(team.buildMonsters[index].find((entry) => entry.id === id)), variant }));
    function renderGuide(spec) {
      return `<p>${html(spec.role)}</p>
        ${runeGuide(spec.runes)}
        ${spec.alternative ? `<p><strong>Variante de dano</strong></p>${runeGuide(spec.alternative)}` : ""}
        <p><strong>Artefatos de elemento e tipo</strong> ${html(spec.main)} como principal. Priorize
          ${html(spec.lines.map((code) => describeArtifactEffect(code, 0).label).join(" · "))}.</p>
        ${spec.note ? `<p>${html(spec.note)}</p>` : ""}
        ${spec.references.map((ref) => `<p>${html(ref.text)} ${sourceLink({ ...ref, title: "Ver relato" })}</p>`).join("")}`;
    }
    const sameMonster = team.slots.slice(0, index).some((slot) => slot.monster.id === monster.id);
    return `<details class="labyrinth-build">
      <summary>${html(monsterName(monster))}${sameMonster ? ` · cópia ${team.slots.slice(0, index + 1).filter((slot) => slot.monster.id === monster.id).length}` : ""}</summary>
      ${renderGuide(guide)}
      ${leadOnly ? "<p>A lead funciona sem artefatos. Use Determination se os Icarus precisarem de DEF.</p>" : ""}
      ${alternatives.map(({ name, variant }) => `<details class="labyrinth-build-alternative">
        <summary>Alternativa · ${html(name)}</summary>${renderGuide(variant)}</details>`).join("")}
      <div data-labyrinth-equipment="${index}">${equipmentContent(team, equipment, index, fits.get(team.id))}</div>
    </details>`;
  }

  function buildStatus(team, equipment) {
    if (!profile || !equipment.some(({ unit }) => unit)) return "";
    const fit = fits.get(team.id);
    if (fit?.error) return "Não foi possível analisar as peças. Feche e abra a build para tentar de novo.";
    if (!fit) return "Buscando peças no seu JSON…";
    const runes = fit.runes.filter(Boolean).length;
    const artifacts = fit.artifacts?.flatMap(({ pieces }) => pieces).filter(Boolean).length;
    const levels = (team.speedTiers ?? []).map((tier) => tier.flatMap((slot) => fit.runes[slot] ? [fit.runes[slot].speed] : []));
    const speedGap = levels.some((speeds, i) => Math.max(...speeds) >= Math.min(...levels.slice(0, i).flat()));
    return `${runes} ${runes === 1 ? "jogo de runas" : "jogos de runas"}${artifacts == null
      ? " · artefatos indisponíveis" : ` · ${artifacts} ${artifacts === 1 ? "artefato" : "artefatos"}`}${speedGap
      ? " · confira a ordem de SPD indicada" : ""}`;
  }

  function renderTeam(team, rank) {
    renderedTeams.set(team.id, team);
    const equipment = tartarusEquipmentSlots(team);
    const fullTeam = team.owned === team.slots.length;
    const fit = !team.scenarioFits ? "Fora do cenário"
      : !profile ? "" : fullTeam
        ? (team.buildGaps ? "Ajustar build" : "Time completo")
        : `${team.owned}/${team.slots.length} no inventário`;
    const complete = Boolean(profile && fullTeam && !team.buildGaps && team.scenarioFits);
    const requirement = team.requiresDefeated ? conditionLabel(team.requiresDefeated) : team.matchup ?? "";
    const equippedChecks = team.slots.filter(({ state, adjustments, needsCheck, met }) =>
      state === "owned" && (adjustments.length || needsCheck.length || met.length));
    return `<li class="labyrinth-team" value="${rank}">
      <div class="labyrinth-team-heading">
        <h4>${html(team.name)}</h4>
        ${fit ? `<span class="labyrinth-fit" data-complete="${complete}">${html(fit)}</span>` : ""}
      </div>
      ${requirement ? `<p class="labyrinth-condition">${html(requirement)}</p>` : ""}
      <ul class="labyrinth-lineup" role="list" aria-label="Monstros do time">
        ${team.slots.map((slot, index) => renderSlot(slot, index === team.leaderSlot)).join("")}
      </ul>
      <p class="labyrinth-plan">${html(team.plan)}</p>
      <details class="labyrinth-details" data-labyrinth-team-build="${html(team.id)}">
        <summary>Runas e artefatos</summary>
        <p>${!profile ? "Importe seu JSON do SWEX para ver as peças do seu inventário."
          : isSubjugation ? "As peças salvas no pré-set da fase têm prioridade. Você pode reaproveitá-las entre times."
            : "Peças sugeridas a partir do seu JSON. Você pode reaproveitá-las em outros times do Labirinto."}</p>
        <p data-labyrinth-build-status role="status">${html(buildStatus(team, equipment))}</p>
        ${equipment.map((slot, index) => renderBuild(team, index, slot)).join("")}
      </details>
      <details class="labyrinth-details labyrinth-sources">
        <summary>Estratégia e fontes</summary>
        <p>${html(team.note)}</p>
        ${equippedChecks.map(({ monster, adjustments, needsCheck, met }) =>
          `<p><strong>${html(monsterName(monster))} no JSON</strong> · ${html([...adjustments, ...needsCheck, ...met].join(" · "))}</p>`).join("")}
        <ul>${team.sources.map((source) => `<li>${sourceLink(source)}</li>`).join("")}</ul>
      </details>
    </li>`;
  }

  function renderBossTeams(boss, section) {
    const teams = rankTartarusTeams(boss, profile, options[scenarioIndex]);
    const [first, ...alternatives] = teams;
    const list = section.querySelector("[data-labyrinth-teams]");
    const wasOpen = list.querySelector(".labyrinth-more")?.open;
    list.innerHTML = `<ol role="list">${first ? renderTeam(first, 1) : ""}</ol>
      ${alternatives.length ? `<details class="labyrinth-more"${wasOpen ? " open" : ""}>
        <summary><span class="labyrinth-more-show">Ver mais ${alternatives.length} ${alternatives.length === 1 ? "time" : "times"}</span>
          <span class="labyrinth-more-hide">Recolher outros times</span></summary>
        <ol role="list" start="2">${alternatives.map((team, index) => renderTeam(team, index + 2)).join("")}</ol>
      </details>` : ""}`;
    const status = section.querySelector("[data-labyrinth-scenario-status]");
    if (status) status.textContent = teams.some(({ scenarioFits }) => scenarioFits)
      ? "" : isSubjugation ? "Selecione outro elemento para ver as referências disponíveis."
        : "Nenhum dos três times tem referência de Auto Hell para este cenário.";
  }

  function render() {
    if (!bosses) {
      context.textContent = failed
        ? "Não foi possível carregar os times. Recarregue a página para tentar novamente."
        : "Carregando os times…";
      return;
    }
    context.textContent = profile
      ? "Ordem por encaixe no seu JSON e prioridade das referências. Confira as builds em combate."
      : "Importe seu JSON do SWEX acima para ordenar os times pelo seu inventário.";
    renderedTeams.clear();
    results.innerHTML = bosses.map((boss) => `<section class="labyrinth-boss" aria-labelledby="${headingId(boss.id)}">
      <header>
        ${boss.element ? `<img src="./assets/ui/elements/${boss.element}.png" width="25" height="25" alt="" loading="lazy">` : ""}
        <h3 id="${headingId(boss.id)}" tabindex="-1">${html(boss.name)}</h3>
        <small>${html(boss.kind)}</small>
      </header>
      ${isFinalBoss(boss) ? `<label class="labyrinth-scenario">${isSubjugation ? "Elemento do Rei Slime" : "Minibosses derrotados"}
        <select data-labyrinth-scenario>
          ${options.map(({ label }, index) => `<option value="${index}" ${index === scenarioIndex ? "selected" : ""}>${label}</option>`).join("")}
        </select>
      </label><p class="labyrinth-scenario-status" data-labyrinth-scenario-status role="status"></p>` : ""}
      <div class="labyrinth-teams" data-labyrinth-teams></div>
    </section>`).join("");
    bosses.forEach((boss, index) => renderBossTeams(boss, results.children[index]));
  }

  function updateEquipment(id) {
    const details = results.querySelector(`[data-labyrinth-team-build="${id}"]`);
    const team = renderedTeams.get(id);
    if (!details || !team) return;
    const equipment = tartarusEquipmentSlots(team);
    details.querySelector("[data-labyrinth-build-status]").textContent = buildStatus(team, equipment);
    details.querySelectorAll("[data-labyrinth-equipment]").forEach((node, index) => {
      node.innerHTML = equipmentContent(team, equipment[index], index, fits.get(id));
    });
  }

  function failWorker() {
    worker?.terminate();
    worker = null;
    for (const id of pending) {
      fits.set(id, { error: true });
      updateEquipment(id);
    }
    pending.clear();
  }

  results.addEventListener("toggle", ({ target }) => {
    const id = target.dataset?.labyrinthTeamBuild;
    if (!id || !target.open || !results.contains(target) || !profile || pending.has(id) || fits.get(id)?.artifacts) return;
    const team = renderedTeams.get(id);
    const slots = tartarusEquipmentSlots(team);
    if (!slots.some(({ unit }) => unit)) return;
    fits.delete(id);
    pending.add(id);
    updateEquipment(id);
    try {
      if (!worker) {
        worker = new Worker(new URL("./tartarus-build-fit-worker.js?v=monster-subjugation", import.meta.url), { type: "module" });
        worker.addEventListener("message", ({ data }) => {
          pending.delete(data.id);
          fits.set(data.id, data);
          updateEquipment(data.id);
        });
        worker.addEventListener("error", failWorker);
        worker.postMessage({ runes: profile.runesById, artifacts: profile.artifactsById, minimumRuneLevel });
      }
      worker.postMessage({ id, slots, checks: team.checks ?? [], speedTiers: team.speedTiers });
    } catch (error) {
      console.error(error);
      failWorker();
    }
  }, true);

  results.addEventListener("change", (event) => {
    if (!event.target.matches("[data-labyrinth-scenario]")) return;
    scenarioIndex = Number(event.target.value);
    const boss = bosses.find(isFinalBoss);
    renderBossTeams(boss, event.target.closest(".labyrinth-boss"));
  });

  jump.addEventListener("click", (event) => {
    const button = event.target.closest("[data-labyrinth-target]");
    if (!button) return;
    const heading = panel.querySelector(`#${headingId(button.dataset.labyrinthTarget)}`);
    heading.focus({ preventScroll: true });
    heading.closest(".labyrinth-boss").scrollIntoView({ block: "start" });
  });

  render();
  return {
    setProfile(nextProfile) {
      if (profile === nextProfile) return;
      if (profile?.wizard.id !== nextProfile?.wizard.id) scenarioIndex = 0;
      worker?.terminate();
      worker = null;
      fits.clear();
      pending.clear();
      profile = nextProfile;
      render();
    },
    async setCatalog(catalog) {
      try {
        async function load(file) {
          const response = await fetch(`./data/${dataPrefix}-${file}.json`, { cache: "no-cache" });
          if (!response.ok) throw new Error(`Base ${dataPrefix} (${file}): HTTP ${response.status}`);
          return response.json();
        }
        const [knowledge, builds] = await Promise.all([load("teams"), load("builds")]);
        minimumRuneLevel = builds.minimumRuneLevel;
        bosses = prepareTartarusTeams(catalog, knowledge, builds);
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
