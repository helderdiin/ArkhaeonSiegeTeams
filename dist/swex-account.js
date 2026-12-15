import { readStoredSwexProfile, readSwexFile, swexProfileKey } from "./swex-profile.js?v=deck-presets";
import { createInventoryCloudView } from "./swex-inventory-cloud.js?v=sync-confirmation";
import { createSiegeDupeView } from "./swex-dupes.js?v=active";
import { createSwexRuneReview } from "./swex-rune-review.js?v=g2";
import { createGuildCompositionViews } from "./swex-guild-compositions.js?v=tartarus-builds";
import { createSwexArtifactReview } from "./swex-artifact-review.js?v=artifacts";
import { createTartarusLabyrinthView } from "./swex-tartarus.js?v=monster-subjugation";

const formatNumber = new Intl.NumberFormat("pt-BR");
const formatDate = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" });

export function createSwexAccountView(view, presentation, onImport) {
  const find = (id) => view.querySelector(`#${id}`);
  const fileInput = find("swexProfileFile");
  const importButton = find("swexImportButton");
  const summary = find("swexProfileSummary");
  const sectionsNav = find("swexAccountSections");
  const tabs = ["swexSiegeTab", "swexLabyrinthTab", "swexSubjugationTab"].map(find);
  const errorNotice = find("swexImportError");
  const status = find("swexImportStatus");
  const dupes = createSiegeDupeView(find("swexDupes"), presentation);
  const runeReview = createSwexRuneReview(find("swexRuneReview"), presentation.escapeHtml);
  const artifactReview = createSwexArtifactReview(find("swexArtifactReview"), presentation.escapeHtml);
  const teamViews = [
    createTartarusLabyrinthView(find("swexLabyrinthPanel"), presentation),
    createTartarusLabyrinthView(find("swexSubjugationPanel"), presentation, "subjugation"),
  ];
  const guildComps = createGuildCompositionViews({ defenses: find("swexGuildDefenses"), attacks: find("swexGuildAttacks") }, presentation);
  const inventoryCloud = createInventoryCloudView(find("swexInventoryCloud"), (restored) => onImport(restored, { restored: true }));
  let player = "";
  let storageKey = "";
  let profile = null;
  let pendingImport = null;

  function showError(message = "") {
    errorNotice.hidden = !message;
    errorNotice.textContent = message;
  }

  function render() {
    inventoryCloud.setProfile(profile);
    dupes.setProfile(profile);
    runeReview.setProfile(profile);
    artifactReview.setProfile(profile);
    guildComps.setProfile(profile);
    teamViews.forEach((teamView) => teamView.setProfile(profile));
    importButton.disabled = Boolean(pendingImport);
    importButton.textContent = pendingImport ? "Importando…" : profile ? "Substituir JSON" : "Importar JSON";
    summary.hidden = !profile;
    sectionsNav.hidden = !profile;
    if (!profile) {
      summary.querySelectorAll("h3, time, dd").forEach((node) => { node.textContent = ""; });
      find("swexImportedAt").removeAttribute("datetime");
      return;
    }

    find("swexWizardName").textContent = profile.wizard.name;
    const importedAt = find("swexImportedAt");
    importedAt.dateTime = profile.importedAt;
    importedAt.textContent = `Importado em ${formatDate.format(new Date(profile.importedAt))}`;
    find("swexUnitCount").textContent = formatNumber.format(Object.keys(profile.monstersById).length);
    find("swexRuneCount").textContent = formatNumber.format(Object.keys(profile.runesById).length);
    find("swexArtifactCount").textContent = formatNumber.format(Object.keys(profile.artifactsById).length);
  }

  function restoreProfile() {
    profile = null;
    showError();
    try {
      profile = readStoredSwexProfile(player);
    } catch {
      showError("Não foi possível abrir o perfil salvo. Importe um JSON do SWEX para carregá-lo novamente.");
    }
    render();
  }

  importButton.addEventListener("click", () => fileInput.click());
  function selectTab(selected) {
    for (const tab of tabs) {
      const active = tab === selected;
      tab.setAttribute("aria-selected", String(active));
      tab.tabIndex = active ? 0 : -1;
      find(tab.getAttribute("aria-controls")).hidden = !active;
    }
  }

  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => selectTab(tab));
    tab.addEventListener("keydown", (event) => {
      const target = {
        ArrowLeft: tabs.at(index - 1),
        ArrowRight: tabs[(index + 1) % tabs.length],
        Home: tabs[0],
        End: tabs.at(-1),
      }[event.key];
      if (!target) return;
      event.preventDefault();
      selectTab(target);
      target.focus();
    });
  });
  sectionsNav.addEventListener("click", ({ target }) => {
    const button = target.closest("[data-account-section]");
    if (!button) return;
    const section = find(button.dataset.accountSection);
    section.querySelector("h2").focus({ preventScroll: true });
    section.scrollIntoView({ block: "start" });
  });
  fileInput.addEventListener("change", async () => {
    const file = fileInput.files[0];
    fileInput.value = "";
    if (!file || !storageKey || pendingImport) return;

    const operation = {};
    pendingImport = operation;
    showError();
    status.textContent = "Lendo o arquivo neste navegador.";
    render();

    try {
      const imported = await readSwexFile(file);
      if (pendingImport !== operation) return;
      await onImport(imported);
    } catch (error) {
      if (pendingImport === operation) {
        status.textContent = "";
        showError(error.message);
      }
    } finally {
      if (pendingImport === operation) {
        pendingImport = null;
        render();
      }
    }
  });

  window.addEventListener("storage", (event) => {
    if (storageKey && !pendingImport && (event.key === storageKey || event.key === null)) restoreProfile();
  });

  return {
    signOutInventory: inventoryCloud.signOut,
    setCatalog(catalog) {
      artifactReview.setCatalog(catalog);
      return Promise.all([dupes.setCatalog(catalog), guildComps.setCatalog(catalog), ...teamViews.map((teamView) => teamView.setCatalog(catalog))]);
    },
    setPlayer(nextPlayer, imported = null, { restored = false } = {}) {
      const nextKey = swexProfileKey(nextPlayer);
      if (nextKey === storageKey && !imported) return;
      if (!nextKey) selectTab(tabs[0]);

      player = nextPlayer;
      storageKey = nextKey;
      pendingImport = null;
      status.textContent = imported ? `Perfil importado. Jogando como ${nextPlayer}.` : "";
      if (imported) {
        profile = imported;
        showError();
        render();
        if (!restored) inventoryCloud.syncImport(imported);
      } else {
        restoreProfile();
      }
    },
  };
}
