import { artifactSlots, describeArtifact, describeArtifactEffect } from "./artifact-assessment.js?v=artifacts";
import { effectLabels, inspectRuneLoadout, statLabels } from "./rune-assessment.js?v=labyrinth-presets";
import { createArtifactPresentation } from "./swex-artifact-review.js?v=artifacts";
import { describeRelicEffect } from "./siege-relic.js";
import { renderSwexMonsterBuild } from "./swex-monster-build.js";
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
      && (!defeated.element || ((!team.bossElements || team.bossElements.includes(defeated.element))
        && !team.avoidBossElements?.includes(defeated.element)));
    return {
      ...team, ...best, buildMonsters: team.slots, priority, scenarioFits, preservePreset: isSubjugation,
      elementMatch: Boolean(defeated.element && team.bossElements?.includes(defeated.element)),
    };
  }

  return boss.teams.map(matchTeam).sort((a, b) => Number(b.scenarioFits) - Number(a.scenarioFits)
    || Number(b.elementMatch) - Number(a.elementMatch)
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
  const views = new Map();
  const fits = new Map();
  const pending = new Set();
  let profile = null;
  let bosses = null;
  let failed = false;
  let scenarioIndex = 0;
  let minimumRuneLevel;
  let worker;

  const visibleBosses = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      if (isIntersecting) requestFit(views.get(target.dataset.labyrinthBoss));
    }
  }, { rootMargin: "72px 0px" });

  const buildSkeleton = `<div class="labyrinth-fit-skeleton" aria-hidden="true">
    <div class="defense-monster-stats">${'<i class="guild-skeleton-line"></i>'.repeat(8)}</div>
    <div class="labyrinth-fit-skeleton-gear">${'<i class="guild-skeleton-line"></i>'.repeat(3)}</div>
  </div>`;

  function sourceLink({ title, url }) {
    return `<a href="${html(url)}" target="_blank" rel="noopener noreferrer">${html(title)}</a>`;
  }

  function runeGuide({ combinations, mainStats, goals }) {
    return `<p><strong>Sets</strong> ${combinations.map((sets) => html(sets.join(" + "))).join(" / ")}</p>
      <p><strong>Principais</strong> ${[2, 4, 6].map((slot) =>
        `<span class="labyrinth-rune-main">Slot ${slot} · ${mainStats[slot].map((id) => effectLabels[id]).join(" ou ")}</span>`).join(" ")}</p>
      <p><strong>Substats</strong> ${goals.map(({ stat }) => statLabels[stat]).join(" · ")}</p>`;
  }

  function renderGuide(spec) {
    return `<p>${html(spec.role)}</p>${runeGuide(spec.runes)}
      ${spec.alternative ? `<p><strong>Variante de dano</strong></p>${runeGuide(spec.alternative)}` : ""}
      <p><strong>Artefatos</strong> ${html(spec.main)} como principal. Priorize
        ${html(spec.lines.map((code) => describeArtifactEffect(code, 0).label).join(" · "))}.</p>
      ${spec.note ? `<p>${html(spec.note)}</p>` : ""}
      ${spec.references.map((ref) => `<p>${html(ref.text)} ${sourceLink({ ...ref, title: "Ver relato" })}</p>`).join("")}`;
  }

  function monsterGuide(team, index, { guide, leadOnly }) {
    const { monster } = team.slots[index];
    const alternatives = Object.entries(team.builds[index]).filter(([id]) => id !== monster.id)
      .map(([id, variant]) => ({ name: monsterName(team.buildMonsters[index].find((entry) => entry.id === id)), variant }));
    return `<details class="labyrinth-details labyrinth-build-guide"${profile ? "" : " open"}>
      <summary>Guia do monstro</summary>${renderGuide(guide)}
      ${leadOnly ? "<p>A lead funciona sem artefatos. Use Determination se os Icarus precisarem de DEF.</p>" : ""}
      ${alternatives.map(({ name, variant }) => `<details class="labyrinth-build-alternative">
        <summary>Alternativa · ${html(name)}</summary>${renderGuide(variant)}</details>`).join("")}
    </details>`;
  }

  function recordedRelic(unit, presetEquipment) {
    const ids = presetEquipment?.relicIds ?? unit.relicIds ?? [];
    const relic = ids.map((id) => profile.relicsById?.[id]).find(Boolean);
    if (!relic) return '<p class="artifact-missing">Sem relíquia registrada nesta cópia.</p>';
    const [code, amount] = relic.main ?? [];
    const main = { 100: "HP", 101: "ATK", 102: "DEF" }[code];
    const effect = describeRelicEffect(relic.secondary);
    return `<div class="artifact-piece defense-relic-piece">
      <div class="artifact-piece-title"><strong>Relíquia${Number.isFinite(relic.upgrade_curr) ? ` +${relic.upgrade_curr}` : ""}</strong>
        <span>${presetEquipment?.relicIds ? "Pré-set salvo" : "Ficha do monstro"}</span></div>
      ${main && Number.isFinite(amount) ? `<strong>${main} +${statValues.format(amount)}%</strong>` : ""}
      ${effect ? `<p>${effect.label} ${effect.amount > 0 ? "+" : "−"}${statValues.format(Math.abs(effect.amount))}% a cada
        ${statValues.format(effect.threshold)} de ${effect.stat} no início da batalha.</p>` : ""}
    </div>`;
  }

  function equipmentContent(team, equipment, index) {
    const { monster, state } = team.slots[index];
    const { unit, guide, leadOnly, passiveOnly, presetEquipment } = equipment;
    const fit = fits.get(team.id);
    if (!profile) return `<p class="labyrinth-equipment-note">Importe seu JSON do SWEX para ver as peças do seu inventário.</p>`;
    if (!unit) {
      const message = state === "missing" ? "Monstro ausente no JSON."
        : state === "awakening" ? "Desperte esta cópia para simular as peças."
          : "A simulação precisa de uma cópia no nível 40 com 6★.";
      return `<p class="labyrinth-equipment-note">${message}</p>`;
    }
    if (fit?.error) return '<button type="button" class="button button-secondary" data-labyrinth-retry>Tentar analisar as peças novamente</button>';
    if (!fit) return buildSkeleton;
    const build = fit.runes[index];
    const artifacts = fit.artifacts?.[index];
    const artifactsOptional = (leadOnly || passiveOnly) && unit.class !== 6;
    const savedRunes = new Set(presetEquipment?.runeIds.map(String));
    const fromPreset = build?.runes.every(({ id }) => savedRunes.has(id));
    const savedArtifacts = new Set(presetEquipment?.artifactIds.map(String));
    const pieces = artifacts?.pieces.filter(Boolean) ?? [];
    const artifactSources = pieces.map(({ id }) => savedArtifacts.has(id));
    const artifactNote = artifactSources.length && artifactSources.every(Boolean) ? "Artefatos salvos no pré-set"
      : artifactSources.some(Boolean) ? "Artefatos do pré-set e do inventário" : "Artefatos do inventário";
    const checks = guide.runes.goals.map(({ stat, target }) => ({ stat, target }));
    const minCrit = team.checks?.find(({ slot }) => slot === index)?.minCrit;
    if (minCrit) {
      const crit = checks.find(({ stat }) => stat === "cr");
      if (crit) crit.target = Math.max(crit.target, minCrit);
      else checks.push({ stat: "cr", target: minCrit });
    }
    return renderSwexMonsterBuild({
      name: monsterName(monster), portrait: monster, unit, build: build && { ...build, checks },
      runes: profile.runesById, escapeHtml: html, renderPortrait,
      runeNote: build && (fromPreset ? "Runas salvas no pré-set" : "Runas sugeridas do inventário"),
      emptyRunes: `${leadOnly || passiveOnly ? "Sem jogo completo para esta função." : "Sem seis runas compatíveis nesta composição."} A busca usa runas +${minimumRuneLevel} ou acima.`,
      artifactNote: pieces.length ? artifactNote : "",
      artifactCount: artifacts && !artifactsOptional ? pieces.length : null,
      artifacts: artifacts && !artifactsOptional ? `<div class="defense-artifact-cards">${artifacts.pieces.map((piece, i) => {
        const item = piece && describeArtifact(profile.artifactsById[piece.id]);
        return item ? artifactUI.card(item, piece.id, { focus: artifacts.focus })
          : `<p class="artifact-missing">${artifactSlots[i + 1]} · sem peça compatível +${fit.minimumArtifactLevel}</p>`;
      }).join("")}</div>`
        : `<p class="artifact-missing">${artifactsOptional ? "Artefatos são opcionais nesta função e exigem 6★." : "Análise de artefatos indisponível."}</p>`,
      relic: recordedRelic(unit, presetEquipment),
    });
  }

  function buildStatus(team) {
    if (!profile || !tartarusEquipmentSlots(team).some(({ unit }) => unit)) return "";
    const fit = fits.get(team.id);
    if (fit?.error) return "Não foi possível analisar as peças.";
    if (!fit) return "Buscando peças no seu JSON…";
    const runes = fit.runes.filter(Boolean).length;
    const artifacts = fit.artifacts?.flatMap(({ pieces }) => pieces).filter(Boolean).length;
    const levels = (team.speedTiers ?? []).map((tier) => tier.flatMap((slot) => fit.runes[slot] ? [fit.runes[slot].speed] : []));
    const speedGap = levels.some((speeds, i) => Math.max(...speeds) >= Math.min(...levels.slice(0, i).flat()));
    return `${runes} ${runes === 1 ? "jogo de runas" : "jogos de runas"}${artifacts == null
      ? " · artefatos indisponíveis" : ` · ${artifacts} ${artifacts === 1 ? "artefato" : "artefatos"}`}${speedGap
      ? " · confira a ordem de SPD indicada" : ""}`;
  }

  function teamDetail(view) {
    const { team, index, section } = view;
    const detail = section.querySelector("[data-labyrinth-team-build]");
    if (!team || !detail) return;
    const equipment = tartarusEquipmentSlots(team);
    const full = team.owned === team.slots.length;
    const fit = !team.scenarioFits ? "Fora do cenário" : !profile ? ""
      : full ? (team.buildGaps ? "Ajustar build" : "Time completo") : `${team.owned}/${team.slots.length} no inventário`;
    const requirement = team.requiresDefeated ? conditionLabel(team.requiresDefeated) : team.matchup;
    const equippedChecks = team.slots.filter(({ state, adjustments, needsCheck, met }) =>
      state === "owned" && (adjustments.length || needsCheck.length || met.length));
    const turns = team.speedTiers?.map((tier) => tier.map((slot) => monsterName(team.slots[slot].monster)).join(" / ")).join(" → ");
    detail.innerHTML = `<header class="defense-build-heading">
      <div class="defense-build-meta">${[requirement, fit].filter(Boolean).map((label) => `<span>${html(label)}</span>`).join("")}</div>
      <h3>${html(team.name)}</h3>
      <p>${html(team.plan)}</p>
      ${turns ? `<p><strong>Ordem de SPD</strong> · ${html(turns)}</p>` : ""}
    </header>
    <div class="defense-monster-picker labyrinth-monster-picker" role="group" aria-label="Monstros do time">
      ${team.slots.map((slot, i) => {
        const { monster, state, training = [], adjustments = [] } = slot;
        const name = monsterName(monster);
        const speed = fits.get(team.id)?.runes?.[i]?.speed;
        const status = state === "missing" ? "Falta na conta" : state === "awakening" ? "Despertar pendente"
          : slot.leadOnly ? "Só líder" : slot.passiveOnly ? "Passiva" : training[0] || adjustments[0];
        return `<button type="button" data-labyrinth-slot="${i}" aria-pressed="${i === index}" aria-controls="${detail.id}-gear">
          ${renderPortrait(monster, i === team.leaderSlot)}<span><strong>${html(name)}</strong>
          <small data-labyrinth-slot-speed>${Number.isFinite(speed) ? `${statValues.format(speed)} SPD` : ""}</small>
          ${status ? `<small>${html(status)}</small>` : ""}</span></button>`;
      }).join("")}
    </div>
    <p class="labyrinth-scenario-status" data-labyrinth-build-status role="status">${html(buildStatus(team))}</p>
    <div id="${detail.id}-gear" data-labyrinth-equipment>${equipmentContent(team, equipment[index], index)}</div>
    <div data-labyrinth-monster-guide>${monsterGuide(team, index, equipment[index])}</div>
    <details class="labyrinth-details labyrinth-sources">
      <summary>Estratégia e fontes</summary>
      <p>${html(team.note)}</p>
      ${equippedChecks.map(({ monster, adjustments, needsCheck, met }) =>
        `<p><strong>${html(monsterName(monster))} no JSON</strong> · ${html([...adjustments, ...needsCheck, ...met].join(" · "))}</p>`).join("")}
      <ul>${team.sources.map((source) => `<li>${sourceLink(source)}</li>`).join("")}</ul>
    </details>`;
  }

  function renderBossTeams(boss, section) {
    const scenario = isFinalBoss(boss) ? options[scenarioIndex] : {};
    const teams = rankTartarusTeams(boss, profile, scenario);
    const filterElement = isSubjugation && Boolean(scenario.element);
    const compatible = filterElement ? teams.filter(({ scenarioFits }) => scenarioFits) : teams;
    const outside = filterElement ? teams.filter(({ scenarioFits }) => !scenarioFits) : [];
    const view = { section, teams, team: compatible[0], index: 0 };
    views.set(boss.id, view);
    const list = section.querySelector("[data-labyrinth-teams]");
    const detailId = `${headingId(boss.id)}-build`;
    const teamButton = (team) => `<button type="button" data-labyrinth-team="${html(team.id)}" title="${html(team.name)}"
      aria-label="${html(team.name)}" aria-pressed="${team === view.team}" aria-controls="${detailId}">
      <span class="guild-fit-portraits" aria-hidden="true">${team.slots.map(({ monster }) => renderPortrait(monster)).join("")}</span>
      <span class="guild-fit-name"><strong>${html(team.name)}</strong></span></button>`;
    list.innerHTML = `<div class="defense-fit-workspace labyrinth-fit-workspace">
      <aside class="defense-fit-rail">
        <button type="button" class="defense-fit-toggle" aria-expanded="false" aria-controls="${detailId}-teams">Ver nomes</button>
        <div class="defense-fit-choices" id="${detailId}-teams" role="group" aria-label="Times sugeridos">
          ${compatible.map(teamButton).join("")}
        </div>
        ${outside.length ? `<details class="labyrinth-outside"><summary>Outros elementos</summary>
          <div class="defense-fit-choices" role="group" aria-label="Referências fora do elemento">${outside.map(teamButton).join("")}</div></details>` : ""}
      </aside>
      <section class="guild-comp-body defense-fit-build" id="${detailId}" data-labyrinth-team-build aria-label="Build do time">
        ${compatible.length ? "" : '<p>Nenhuma referência para o elemento escolhido.</p>'}
      </section></div>`;
    teamDetail(view);
    const status = section.querySelector("[data-labyrinth-scenario-status]");
    if (status) {
      const team = view.team;
      status.textContent = filterElement && team?.elementMatch
        ? profile && team.owned < team.slots.length
          ? `Referência para ${scenario.label}. A conta tem ${team.owned} de ${team.slots.length} monstros do time.`
          : `Prioridade para o Rei Slime de ${scenario.label}.`
        : filterElement && team ? "Referência geral disponível. O guia ainda não tem um time específico para este elemento."
          : teams.some(({ scenarioFits }) => scenarioFits) ? ""
            : "Nenhum time do guia foi validado para este cenário.";
    }
  }

  function render() {
    if (!bosses) {
      context.textContent = failed ? "Não foi possível carregar os times. Recarregue a página para tentar novamente." : "Carregando os times…";
      results.innerHTML = failed ? "" : buildSkeleton;
      return;
    }
    context.textContent = profile
      ? "Selecione um time e um monstro para conferir as builds. As peças podem ser reaproveitadas entre times."
      : "Importe seu JSON do SWEX para ordenar os times pelo seu inventário.";
    visibleBosses.disconnect();
    views.clear();
    results.innerHTML = bosses.map((boss) => `<section class="labyrinth-boss" data-labyrinth-boss="${html(boss.id)}" aria-labelledby="${headingId(boss.id)}">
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
    bosses.forEach((boss, index) => {
      const section = results.children[index];
      renderBossTeams(boss, section);
      visibleBosses.observe(section);
    });
  }

  function updateEquipment(id) {
    for (const view of views.values()) {
      if (view.team?.id !== id) continue;
      updateMonster(view, false);
      const fit = fits.get(id);
      view.section.querySelectorAll("[data-labyrinth-slot-speed]").forEach((node, index) => {
        const speed = fit?.runes?.[index]?.speed;
        if (Number.isFinite(speed)) node.textContent = `${statValues.format(speed)} SPD`;
      });
    }
  }

  function updateMonster(view, refreshGuide = true) {
    const { team, index, section } = view;
    const equipment = tartarusEquipmentSlots(team)[index];
    const target = section.querySelector("[data-labyrinth-equipment]");
    target.setAttribute("aria-busy", String(pending.has(team.id)));
    target.innerHTML = equipmentContent(team, equipment, index);
    if (refreshGuide) section.querySelector("[data-labyrinth-monster-guide]").innerHTML = monsterGuide(team, index, equipment);
    section.querySelector("[data-labyrinth-build-status]").textContent = buildStatus(team);
    section.querySelectorAll("[data-labyrinth-slot]").forEach((button) =>
      button.setAttribute("aria-pressed", String(Number(button.dataset.labyrinthSlot) === index)));
  }

  function failWorker() {
    worker?.terminate();
    worker = null;
    const failedIds = [...pending];
    pending.clear();
    for (const id of failedIds) {
      fits.set(id, { error: true });
      updateEquipment(id);
    }
  }

  function requestFit(view) {
    const team = view?.team;
    if (!profile || !team || fits.has(team.id) || pending.has(team.id)) return;
    const slots = tartarusEquipmentSlots(team);
    if (!slots.some(({ unit }) => unit)) return;
    pending.add(team.id);
    updateEquipment(team.id);
    try {
      if (!worker) {
        const task = new Worker(new URL("./tartarus-build-fit-worker.js?v=monster-subjugation", import.meta.url), { type: "module" });
        worker = task;
        task.addEventListener("message", ({ data }) => {
          if (worker !== task) return;
          pending.delete(data.id);
          fits.set(data.id, data);
          updateEquipment(data.id);
        });
        task.addEventListener("error", () => { if (worker === task) failWorker(); });
        task.postMessage({ runes: profile.runesById, artifacts: profile.artifactsById, minimumRuneLevel });
      }
      worker.postMessage({ id: team.id, slots, checks: team.checks ?? [], speedTiers: team.speedTiers });
    } catch (error) {
      console.error(error);
      failWorker();
    }
  }

  results.addEventListener("click", ({ target }) => {
    const section = target.closest("[data-labyrinth-boss]");
    const view = views.get(section?.dataset.labyrinthBoss);
    const button = target.closest("button");
    if (!view || !button) return;
    if (button.matches(".defense-fit-toggle")) {
      const expanded = button.getAttribute("aria-expanded") === "false";
      button.setAttribute("aria-expanded", String(expanded));
      button.textContent = expanded ? "Só retratos" : "Ver nomes";
    } else if (button.hasAttribute("data-labyrinth-team")) {
      const selected = view.teams.find(({ id }) => id === button.dataset.labyrinthTeam);
      if (view.team === selected) return;
      view.team = selected;
      view.index = 0;
      section.querySelectorAll("[data-labyrinth-team]").forEach((item) =>
        item.setAttribute("aria-pressed", String(item === button)));
      teamDetail(view);
      requestFit(view);
    } else if (button.hasAttribute("data-labyrinth-slot")) {
      view.index = Number(button.dataset.labyrinthSlot);
      updateMonster(view);
      requestFit(view);
    } else if (button.hasAttribute("data-labyrinth-retry")) {
      fits.delete(view.team.id);
      requestFit(view);
    }
  });

  results.addEventListener("change", (event) => {
    if (!event.target.matches("[data-labyrinth-scenario]")) return;
    scenarioIndex = Number(event.target.value);
    const boss = bosses.find(isFinalBoss);
    renderBossTeams(boss, event.target.closest(".labyrinth-boss"));
    requestFit(views.get(boss.id));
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
          if (!response.ok) throw new Error(`Base ${dataPrefix} (${file}) · HTTP ${response.status}`);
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
