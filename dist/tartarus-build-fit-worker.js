import { fetchArtifactPolicy } from "./artifact-assessment.js?v=labyrinth-presets";
import { createTartarusBuildSearch, fitTartarusArtifacts } from "./tartarus-build-fit.js?v=monster-subjugation";

let searchRunes;
let inventory;
let artifactSettings;

self.addEventListener("message", async ({ data }) => {
  if (data.runes) {
    searchRunes = createTartarusBuildSearch(data.runes, data.minimumRuneLevel);
    inventory = data.artifacts;
    return;
  }
  const { id, slots, checks, speedTiers } = data;
  try {
    const runes = searchRunes(slots, checks, speedTiers);
    artifactSettings ??= Promise.all([
      fetchArtifactPolicy(),
      fetch(new URL("./data/artifact-monster-types.json", import.meta.url)).then((response) => {
        if (!response.ok) throw new Error(`Tipos de monstro: HTTP ${response.status}`);
        return response.json();
      }),
    ]);
    let artifacts = null;
    let minimumArtifactLevel;
    try {
      const [policy, monsterTypes] = await artifactSettings;
      artifacts = fitTartarusArtifacts(slots, inventory, policy, monsterTypes);
      minimumArtifactLevel = policy.minimumLevel;
    } catch (error) {
      artifactSettings = null;
      console.error(error);
    }
    self.postMessage({ id, runes, artifacts, minimumArtifactLevel });
  } catch (error) {
    console.error(error);
    self.postMessage({ id, error: true });
  }
});
