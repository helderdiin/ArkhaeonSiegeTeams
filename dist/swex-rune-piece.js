import { describeRuneForLookup } from "./rune-assessment.js?v=tartarus-builds";

const number = new Intl.NumberFormat("pt-BR");
const effectText = ({ stat, value, percent }) => `${stat} +${number.format(value)}${percent ? "%" : ""}`;

export function renderRunePiece({ id, slot, set, main, level }, rune, html, previous) {
  const detail = describeRuneForLookup(rune);
  const type = detail?.ancient === true ? "Ancient" : detail?.ancient === false ? "Padrão" : "Tipo indisponível";
  const changed = previous && previous.id !== id;
  return `<li class="guild-rune-piece${changed ? " defense-piece-changed" : ""}" data-rune-slot="${slot}">
    <div class="guild-rune-title">
      <strong>Slot ${slot} · ${html(set)} +${level}</strong>
      <small class="${detail?.ancient ? "guild-rune-ancient" : ""}">${type}${detail?.stars ? ` · ${detail.stars}★` : ""}</small>
    </div>
    <div class="guild-rune-effects">
      <span>Principal <strong>${detail?.main ? effectText(detail.main) : html(main)}</strong></span>
      ${detail?.innate ? `<span>Inato <strong>${effectText(detail.innate)}</strong></span>` : ""}
    </div>
    ${detail?.substats.length ? `<div class="guild-rune-substats" role="group" aria-label="Substats">
      ${detail.substats.map((effect) => `<span>${effectText(effect)}</span>`).join("")}
    </div>` : ""}
    <small class="guild-rune-id">#${html(id)}</small>
    ${changed ? `<small class="defense-piece-before">Antes · ${html(previous.set)} #${html(previous.id)}</small>` : ""}
  </li>`;
}
