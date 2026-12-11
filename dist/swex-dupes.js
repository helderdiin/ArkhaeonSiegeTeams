const formatNumber = new Intl.NumberFormat("pt-BR");

const dupeStates = {
  below: "Abaixo",
  ideal: "Ideal",
  above: "Acima",
};

const formKey = (monster) => `${monster.familyId}:${monster.element}`;

export function prepareDupeTargets(catalog, rules) {
  const monstersById = new Map(catalog.monsters.map((monster) => [monster.id, monster]));
  const formsByFamily = new Map();
  for (const monster of [...catalog.monsters, ...(catalog.lookupForms || [])]) {
    const key = formKey(monster);
    if (!formsByFamily.has(key)) formsByFamily.set(key, new Map());
    formsByFamily.get(key).set(monster.externalIds.com2us, monster.gameData.awakenLevel);
  }

  function prepare(rec) {
    const monster = monstersById.get(rec.monsterId);
    if (!monster || !rec.name) throw new Error("Monstro indisponível no catálogo");
    const visualVariants = (monster.equivalence?.variantIds || [monster.id]).map((id) => monstersById.get(id));
    const forms = new Map(visualVariants.flatMap((variant) => [...formsByFamily.get(formKey(variant))]));
    return { ...rec, monster: { ...monster, visualVariants }, forms };
  }

  const targets = rules.targets.filter((rec) => rec.active !== false).map((rec) => {
    if (!Number.isInteger(rec.min) || !Number.isInteger(rec.max) || rec.min < 0 || rec.max < rec.min) {
      throw new Error("Faixa inválida na lista de teste");
    }
    return prepare(rec);
  });
  return { ...rules, targets, mentions: rules.mentions.filter((rec) => rec.active !== false).map(prepare) };
}

function skillState(unit, caps) {
  if (!Array.isArray(caps) || !Array.isArray(unit.skills) || !unit.skills.length) return "unknown";
  const current = new Map(unit.skills);
  let complete = true;
  for (const [id, max] of caps) {
    const level = current.get(id);
    if (!Number.isInteger(level) || level < 1 || level > max) return "unknown";
    if (level < max) complete = false;
  }
  return complete ? "full" : "partial";
}

export function evaluateDupes(profile, targets, skillCaps = {}) {
  const copiesByMaster = new Map();
  for (const unit of Object.values(profile.monstersById)) {
    if (!copiesByMaster.has(unit.masterId)) copiesByMaster.set(unit.masterId, []);
    copiesByMaster.get(unit.masterId).push(unit);
  }

  return targets.map((target) => {
    const requiredAwakening = target.awakenLevel ?? 0;
    let count = 0;
    let pending = 0;
    let fullSkill = 0;
    let unknownSkills = 0;
    for (const [masterId, awakenLevel] of target.forms) {
      const copies = copiesByMaster.get(masterId) ?? [];
      if (awakenLevel < Math.max(1, requiredAwakening)) pending += copies.length;
      if (awakenLevel < requiredAwakening) continue;
      count += copies.length;
      for (const unit of copies) {
        const skill = skillState(unit, skillCaps[masterId]);
        if (skill === "full") fullSkill++;
        if (skill === "unknown") unknownSkills++;
      }
    }
    const state = target.min === undefined ? null : count < target.min ? "below" : count > target.max ? "above" : "ideal";
    return { ...target, count, pending, state, fullSkill, unknownSkills };
  });
}

export function createSiegeDupeView(section, { escapeHtml, renderPortrait }) {
  const label = section.querySelector("#swexDupeListLabel");
  const indicator = section.querySelector("#swexDupeIndicator");
  const notice = section.querySelector("#swexDupeNotice");
  const details = section.querySelector("#swexDupeDetails");
  const tableBody = section.querySelector("#swexDupeRows");
  const mentions = section.querySelector("#swexDupeMentions");
  let profile = null;
  let rules = null;
  let skillCaps = {};
  let loadingRules = false;
  let failed = false;

  function pendingLabel(entry) {
    if (!entry.pending) return "";
    const label = entry.awakenLevel === 2 ? (entry.pending === 1 ? "aguarda 2A" : "aguardam 2A") : "sem despertar";
    return `<small>${formatNumber.format(entry.pending)} ${label}</small>`;
  }

  function skillLabel(entry, inline = false) {
    const { count, fullSkill, unknownSkills } = entry;
    if (unknownSkills && unknownSkills === count) return `<small>${inline ? "Full skill " : ""}— <span class="sr-only">Sem dados para confirmar</span></small>`;
    return `<span class="${fullSkill ? "skill-confirmed" : ""}">${formatNumber.format(fullSkill)}${inline ? " full skill" : ""}</span>${
      unknownSkills ? `<small>${formatNumber.format(unknownSkills)} sem dados</small>` : ""}`;
  }

  function render() {
    section.hidden = !profile;
    details.hidden = !profile || !rules;
    indicator.textContent = "";
    label.textContent = rules ? `${rules.label} · ${rules.status}` : "";
    notice.hidden = !profile || Boolean(rules);
    notice.textContent = failed ? "Não foi possível carregar a lista de dupes. Recarregue a página para tentar novamente." : "Carregando a lista de dupes…";
    if (!profile || !rules) {
      tableBody.replaceChildren();
      mentions.replaceChildren();
      return;
    }

    const entries = evaluateDupes(profile, rules.targets, skillCaps);
    const reached = entries.filter((entry) => entry.state !== "below").length;
    indicator.textContent = `${reached} de ${entries.length} atingiram o mínimo`;
    tableBody.innerHTML = entries.map((entry) => `
      <tr>
        <th scope="row" class="dupe-character">
          <span class="dupe-character-content">${renderPortrait(entry.monster)}
            <span class="dupe-character-copy">
              <strong>${escapeHtml(entry.name)}</strong>
              ${entry.priority ? '<small class="dupe-priority">Prioridade máxima</small>' : ""}
              ${pendingLabel(entry)}
              <span class="dupe-skill-inline">${skillLabel(entry, true)}</span>
            </span>
          </span>
        </th>
        <td class="dupe-count">${formatNumber.format(entry.count)}</td>
        <td class="dupe-skill-cell">${skillLabel(entry)}</td>
        <td class="dupe-target">${entry.min}–${entry.max}</td>
        <td><span class="dupe-state ${entry.state}">${dupeStates[entry.state]}</span></td>
      </tr>`).join("");
    mentions.innerHTML = evaluateDupes(profile, rules.mentions, skillCaps).map((entry) => `
      <div><dt>${escapeHtml(entry.name)}${pendingLabel(entry)}<span class="dupe-mention-skill">${skillLabel(entry, true)}</span></dt><dd>${formatNumber.format(entry.count)}</dd></div>`).join("");
  }

  return {
    setProfile(nextProfile) {
      if (profile === nextProfile) return;
      profile = nextProfile;
      render();
    },
    async setCatalog(catalog) {
      if (rules || loadingRules) return;
      loadingRules = true;
      failed = false;
      try {
        const [response, skillData] = await Promise.all([
          fetch("/data/siege-dupe-targets.json", { cache: "no-cache" }),
          fetch("/data/siege-dupe-skill-caps.json", { cache: "no-cache" })
            .then((result) => result.ok ? result.json() : null).catch(() => null),
        ]);
        if (!response.ok) throw new Error("Lista indisponível");
        rules = prepareDupeTargets(catalog, await response.json());
        skillCaps = skillData?.byMasterId ?? {};
      } catch {
        failed = true;
      } finally {
        loadingRules = false;
        render();
      }
    },
  };
}
