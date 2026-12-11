import { statLabels } from "./rune-assessment.js";

const number = new Intl.NumberFormat("pt-BR");
const grade = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const percent = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 1 });

function showStat(key, value) {
  if (value == null) return "—";
  return ["hp", "atk", "def", "spd"].includes(key) ? `+${number.format(value)}` : `${number.format(value)}%`;
}

function label(entry, bands) {
  if (!entry.best) return ["empty", "Sem build"];
  if (entry.score >= bands.strong) return ["strong", "Forte"];
  if (entry.score >= bands.developing) return ["developing", "Em ajuste"];
  return ["limited", "Limitado"];
}

function runesLine(build, label) {
  return `<p class="rune-evidence"><strong>${label}</strong> ${build.runes.map((rune) => (
    `<span title="Runa ${rune.id} · ${rune.set} · ${rune.main}">S${rune.slot} ${rune.set} +${rune.level} <small>(+${rune.speed} SPD)</small></span>`
  )).join("")}</p>`;
}

function buildEvidence(entry) {
  if (!entry.best) return "<p>As combinações de referência ficaram incompletas com as peças elegíveis.</p>";
  const met = entry.targets.filter(({ key, target }) => entry.best.stats[key] >= target).length;
  const secondary = entry.second ? "A segunda build usa seis runas diferentes." : "Nenhuma segunda build do mesmo par fechou com as peças restantes.";
  return `
    <p>${met} de ${entry.targets.length} metas atingidas na primeira build. ${secondary}</p>
    <table class="rune-goals" aria-label="Metas e builds de ${entry.set}">
      <thead><tr><th scope="col">Stat</th><th scope="col">Meta</th><th scope="col">Build 1</th><th scope="col">Build 2</th></tr></thead>
      <tbody>${entry.targets.map(({ key, target }) => `
        <tr><th scope="row">${statLabels[key]}</th><td>${showStat(key, target)}</td>
          ${[entry.best, entry.second].map((build) => {
            const value = build?.stats[key];
            const passed = value != null && value >= target;
            return `<td class="${passed ? "goal-met" : ""}">${showStat(key, value)}${passed ? '<span class="sr-only">. Meta atingida</span>' : ""}</td>`;
          }).join("")}
        </tr>`).join("")}</tbody>
    </table>
    <details class="rune-evidence-list"><summary>Ver as runas usadas</summary>
      ${runesLine(entry.best, "Build 1")}${entry.second ? runesLine(entry.second, "Build 2") : ""}
    </details>`;
}

function renderSet(entry, { scoring, minimumRuneLevel }, escapeHtml, isOpen = false) {
  const [color, name] = label(entry, scoring.bands);
  return `<details class="rune-review-set"${isOpen ? " open" : ""}>
    <summary>
      <span class="rune-review-title"><strong>${entry.set}</strong><small>${entry.pair} · ${escapeHtml(entry.role)}</small></span>
      <span class="rune-grade ${color}"><strong>${grade.format(entry.score)}<small> / 5</small></strong><span>${name}</span></span>
    </summary>
    <div class="rune-review-body">
      <p class="rune-role">Simulação com ${escapeHtml(entry.reference)} (nível 40, 6★)</p>
      <p>${number.format(entry.eligible)} runas do set em +${minimumRuneLevel} ou mais</p>
      ${buildEvidence(entry)}
    </div>
  </details>`;
}

export function createSwexRuneReview(section, escapeHtml) {
  const status = section.querySelector("#swexRuneReviewStatus");
  const results = section.querySelector("#swexRuneReviewResults");
  const method = section.querySelector(".rune-review-method");
  const scoreMethod = section.querySelector("#swexRuneScoreMethod");
  const depthMethod = section.querySelector("#swexRuneDepthMethod");
  const searchMethod = section.querySelector("#swexRuneSearchMethod");
  let profile = null;
  let worker = null;

  function report(message) {
    status.textContent = message;
    status.hidden = !message;
  }

  function explainScoring({ scoring, minimumRuneLevel }) {
    const weight = scoring.secondBuildWeight;
    const margin = scoring.marginWeight
      ? ` A margem acima das metas de HP, ATK, DEF, SPD ou CD vale ${percent.format(scoring.marginWeight)} da nota da build e é limitada a ${percent.format(scoring.marginLimit)} por atributo.` : "";
    scoreMethod.textContent = `As metas por função são provisórias. A meta menos atendida vale ${percent.format(scoring.weakestGoalWeight)} do componente de cumprimento.${margin}`;
    depthMethod.textContent = `A primeira build vale ${percent.format(1 - weight)} da nota do set. A segunda usa outras seis runas da mesma combinação e vale ${percent.format(weight)}. Cada set é avaliado de forma independente.`;
    searchMethod.textContent = `A busca é aproximada e usa a primeira combinação de referência que fecha. Considera runas +${minimumRuneLevel} ou melhores, equipadas ou no inventário, com os grinds já aplicados e até uma Intangible por build. As peças podem precisar ser realocadas.`;
    method.hidden = false;
  }

  return {
    setProfile(next) {
      if (profile === next) return;
      profile = next;
      worker?.terminate();
      worker = null;
      section.hidden = !profile;
      section.setAttribute("aria-busy", "false");
      results.replaceChildren();
      method.hidden = true;
      report("");
      if (!profile) return;

      const fail = () => {
        worker?.terminate();
        worker = null;
        section.setAttribute("aria-busy", "false");
        report("Não foi possível avaliar as runas. Recarregue a página para tentar de novo.");
      };
      section.setAttribute("aria-busy", "true");
      report("Procurando builds com as suas runas…");
      try {
        const task = new Worker(new URL("./rune-assessment-worker.js?v=policy", import.meta.url), { type: "module" });
        worker = task;
        task.addEventListener("error", () => { if (worker === task) fail(); });
        task.addEventListener("message", ({ data }) => {
          if (worker !== task) return;
          task.terminate();
          worker = null;
          section.setAttribute("aria-busy", "false");
          if (data.error) {
            report(`${data.error} Recarregue a página para tentar de novo.`);
            return;
          }
          explainScoring(data);
          if (!data.eligible) {
            report(`Nenhuma runa de set reconhecido em +${data.minimumRuneLevel} ou mais neste export.`);
            return;
          }
          report(`${number.format(data.eligible)} runas analisadas, incluindo ${number.format(data.intangible)} Intangible.`);
          const featured = data.sets.filter((entry) => entry.featured);
          const primary = featured.length ? featured : data.sets;
          const more = featured.length ? data.sets.filter((entry) => !entry.featured) : [];
          results.innerHTML = `<div class="rune-review-list">${primary.map((entry, index) => renderSet(entry, data, escapeHtml, index === 0)).join("")}</div>
            ${more.length ? `<details class="rune-review-more"><summary>Mais sets <span>${more.length}</span></summary>
              <div class="rune-review-list">${more.map((entry) => renderSet(entry, data, escapeHtml)).join("")}</div>
            </details>` : ""}`;
        });
        task.postMessage(profile.runesById);
      } catch {
        fail();
      }
    },
  };
}
