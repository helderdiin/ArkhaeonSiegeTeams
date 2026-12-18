import { renderRunePiece } from "./swex-rune-piece.js?v=joint-defense";

const number = new Intl.NumberFormat("pt-BR");
const bonusStats = new Set(["hp", "atk", "def", "spd"]);
const formatStat = (key, value) => bonusStats.has(key) ? `+${number.format(value)}` : `${number.format(value)}%`;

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

export function renderSwexMonsterBuild({ name, portrait, unit, build, baseline, runes, escapeHtml, renderPortrait,
  artifacts, artifactCount, artifactNote, relic, runeNote, emptyRunes }) {
  return `<div class="defense-monster-summary">
    <div class="defense-monster-title"><h4>${escapeHtml(name)}</h4>
      ${build?.sets.length ? `<div class="defense-set-badges">${build.sets.map((set) => `<span>${escapeHtml(set)}</span>`).join("")}</div>` : ""}</div>
    ${baseline && baseline.unitId !== build.unitId ? '<small>Cópia do monstro alterada.</small>' : ""}
    ${build ? `${monsterStats(unit, build, baseline)}
      <small>HP, ATK, DEF e SPD mostram base + bônus de runas. Artefatos e relíquia aparecem abaixo.</small>` : ""}
  </div>
  <div class="defense-monster-gear">
    <section class="defense-rune-board" aria-label="Runas por posição">
      <h5>Runas${build ? ` <span>${build.runes.length}/6</span>` : ""}</h5>
      ${runeNote ? `<p class="guild-artifact-role">${escapeHtml(runeNote)}</p>` : ""}
      ${build ? `<ul class="defense-rune-wheel">
        ${build.runes.map((rune) => renderRunePiece(rune, runes[rune.id], escapeHtml,
          baseline?.runes.find(({ slot }) => slot === rune.slot))).join("")}
        <li class="defense-rune-portrait">${renderPortrait(portrait)}<strong>${escapeHtml(name)}</strong></li>
      </ul>` : `<p class="artifact-missing">${escapeHtml(emptyRunes)}</p>`}
    </section>
    <div class="defense-extra-gear">
      <section><h5>Artefatos${artifactCount == null ? "" : ` <span>${artifactCount}/2</span>`}</h5>
        ${artifactNote ? `<p class="guild-artifact-role">${escapeHtml(artifactNote)}</p>` : ""}
        ${artifacts}</section>
      <section><h5>Relíquia</h5>${relic}</section>
    </div>
  </div>`;
}
