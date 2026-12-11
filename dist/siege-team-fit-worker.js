import { recommendSiegeTeams } from "./siege-team-fit.js?v=team-fit";

self.addEventListener("message", async ({ data }) => {
  try {
    const response = await fetch(new URL("./data/siege-rune-assessment.json", import.meta.url), { cache: "no-cache" });
    if (!response.ok) throw new Error(`Régua de runas: HTTP ${response.status}`);
    const { entries, runes, decks, kind } = data;
    self.postMessage(recommendSiegeTeams(entries, runes, decks, await response.json(), kind));
  } catch (error) {
    console.error(error);
    self.postMessage({ error: true });
  }
});
