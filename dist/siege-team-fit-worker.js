import { rankDefenseStyles, recommendSiegeTeams, summarizeSiegeAllocation } from "./siege-team-fit.js?v=all-attack-presets";
import { addArtifactRecommendations, fetchArtifactPolicy } from "./artifact-assessment.js?v=defense-advice";

async function artifactSettings() {
  const types = fetch(new URL("./data/artifact-monster-types.json", import.meta.url)).then((response) => {
    if (!response.ok) throw new Error(`Tipos de monstro: HTTP ${response.status}`);
    return response.json();
  });
  try {
    return await Promise.all([fetchArtifactPolicy(), types]);
  } catch (error) {
    console.error(error);
    return null;
  }
}

self.addEventListener("message", async ({ data }) => {
  const started = performance.now();
  try {
    const [response, artifacts] = await Promise.all([
      fetch(new URL("./data/siege-rune-assessment.json", import.meta.url), { cache: "no-cache" }),
      artifactSettings(),
    ]);
    if (!response.ok) throw new Error(`Régua de runas: HTTP ${response.status}`);
    const { entries, runes, inventory, decks, kind, preferences } = data;
    const result = recommendSiegeTeams(entries, runes, decks, await response.json(), kind, preferences);
    if (result.allocations) {
      const baseline = preferences.fixedPicks;
      const before = summarizeSiegeAllocation(baseline);
      let best = { picks: baseline, summary: before };
      for (const picks of result.allocations) {
        if (artifacts && !preferences.baselineArtifactError) {
          addArtifactRecommendations(picks, entries, inventory, decks, ...artifacts, kind);
        }
        const summary = summarizeSiegeAllocation(picks);
        const improvement = summary.weakest - best.summary.weakest
          || summary.average - best.summary.average
          || summary.artifacts - best.summary.artifacts
          || summary.artifactFit - best.summary.artifactFit;
        if (summary.artifacts >= before.artifacts && improvement > 1e-8) best = { picks, summary };
      }
      const byId = new Map(best.picks.map((pick) => [pick.id, pick]));
      self.postMessage({
        picks: baseline.map(({ id }) => byId.get(id)),
        artifactError: Boolean(preferences.baselineArtifactError),
        comparison: { before, after: best.summary, tested: result.tested, improved: best.picks !== baseline,
          elapsedMs: performance.now() - started },
      });
      return;
    }
    if (result.styleBuilds) {
      let artifactsReady = false;
      if (artifacts) {
        try {
          addArtifactRecommendations(result.styleBuilds, entries, inventory, decks, ...artifacts, kind, { independent: true });
          artifactsReady = true;
        } catch (error) {
          console.error(error);
        }
      }
      self.postMessage({ styles: rankDefenseStyles(result.styleBuilds, artifactsReady), artifactsReady });
      return;
    }
    if (artifacts) {
      try {
        addArtifactRecommendations(result.picks, entries, inventory, decks, ...artifacts, kind);
        self.postMessage({ ...result, elapsedMs: performance.now() - started, artifactRoles: Object.fromEntries(Object.entries(artifacts[0].roles)
          .map(([id, { label }]) => [id, label])), artifactBands: artifacts[0].bands });
        return;
      } catch (error) {
        console.error(error);
      }
    }
    self.postMessage({ ...result, elapsedMs: performance.now() - started, artifactError: true });
  } catch (error) {
    console.error(error);
    self.postMessage({ error: true });
  }
});
