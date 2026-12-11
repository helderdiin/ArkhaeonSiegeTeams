import { assessRuneSets } from "./rune-assessment.js?v=policy";

self.addEventListener("message", async ({ data }) => {
  try {
    const response = await fetch(new URL("./data/siege-rune-assessment.json", import.meta.url), { cache: "no-cache" });
    if (!response.ok) throw new Error(`Régua de runas: HTTP ${response.status}`);
    self.postMessage(assessRuneSets(data, await response.json()));
  } catch (error) {
    console.error(error);
    self.postMessage({ error: "Não foi possível aplicar a régua de runas." });
  }
});
