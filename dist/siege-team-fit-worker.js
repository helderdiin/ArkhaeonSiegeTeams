import { recommendSiegeTeams } from "./siege-team-fit.js?v=artifacts";
import { addArtifactRecommendations, fetchArtifactPolicy } from "./artifact-assessment.js?v=artifacts";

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
  try {
    const [response, artifacts] = await Promise.all([
      fetch(new URL("./data/siege-rune-assessment.json", import.meta.url), { cache: "no-cache" }),
      artifactSettings(),
    ]);
    if (!response.ok) throw new Error(`Régua de runas: HTTP ${response.status}`);
    const { entries, runes, inventory, decks, kind } = data;
    const result = recommendSiegeTeams(entries, runes, decks, await response.json(), kind);
    if (artifacts) {
      try {
        addArtifactRecommendations(result.picks, entries, inventory, decks, ...artifacts, kind);
        self.postMessage({ ...result, artifactRoles: Object.fromEntries(Object.entries(artifacts[0].roles)
          .map(([id, { label }]) => [id, label])), artifactBands: artifacts[0].bands });
        return;
      } catch (error) {
        console.error(error);
      }
    }
    self.postMessage({ ...result, artifactError: true });
  } catch (error) {
    console.error(error);
    self.postMessage({ error: true });
  }
});
