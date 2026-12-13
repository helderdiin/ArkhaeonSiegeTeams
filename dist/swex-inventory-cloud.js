import { sanitizeSwexInventory } from "./swex-profile.js?v=deck-presets";

const messages = {
  account_not_linked: "Peça à liderança para vincular este ID à sua conta de sincronização.",
  invalid_inventory: "O inventário está inválido. Importe um novo export do SWEX.",
  inventory_too_large: "O inventário é grande demais para sincronizar. Você ainda pode usá-lo neste navegador.",
  no_inventory: "Esse perfil ainda está sem backup.",
  sign_in_required: "Entre novamente para sincronizar.",
  upload_in_progress: "Já existe um envio em andamento. Tente novamente em instantes.",
};
const dateTime = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" });
const authStorageKey = "arkhaeon-inventory-auth";
const confirmationUrl = "https://arkhaeon-siege-teams.vercel.app/confirmar-inventario";
const authMessages = {
  email_not_confirmed: "Seu e-mail ainda precisa de confirmação. Use Reenviar confirmação para pedir um novo link.",
  invalid_credentials: "Confira o e-mail e a senha fornecidos pela liderança.",
  email_address_not_authorized: "O envio de confirmação para este endereço está indisponível. Peça ajuda à liderança.",
  over_email_send_rate_limit: "Aguarde um pouco antes de pedir outro e-mail.",
  over_request_rate_limit: "Muitas tentativas. Aguarde um pouco e tente novamente.",
};

export function createInventoryCloudView(panel, onRestore) {
  const config = window.OXYTOCIN_SUPABASE;
  if (!config?.url || !config.publishableKey || !window.supabase?.createClient
      || !window.CompressionStream || !window.DecompressionStream) {
    return { setProfile() {}, syncImport() {}, signOut() {} };
  }
  const client = window.supabase.createClient(config.url, config.publishableKey, {
    auth: { storageKey: authStorageKey, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
  });
  const endpoint = `${config.url}/functions/v1/guild-swex-inventory`;
  const login = panel.querySelector("form");
  const resendConfirmation = panel.querySelector("[data-inventory-resend]");
  const controls = panel.querySelector("[data-inventory-controls]");
  const accountPicker = panel.querySelector("select");
  const pickerLabel = accountPicker.closest("label");
  const save = panel.querySelector("[data-inventory-save]");
  const restore = panel.querySelector("[data-inventory-restore]");
  const leave = panel.querySelector("[data-inventory-sign-out]");
  const summary = panel.querySelector("[data-inventory-summary]");
  const feedback = panel.querySelector("[data-inventory-feedback]");
  const gameId = panel.querySelector("[data-inventory-game-id]");
  let currentUser = null;
  let profile = null;
  let accounts = [];
  let pending = false;
  let waiting = null;
  let revision = 0;
  let authReady = false;
  let unconfirmedEmail = "";

  const accountFor = (id) => accounts.find((entry) => String(entry.wizardId) === String(id));
  const localAccount = () => accountFor(profile?.wizard.id);
  const cloudAccount = () => accounts.find((entry) => String(entry.wizardId) === accountPicker.value) ?? accounts[0];

  function render() {
    const account = cloudAccount();
    login.hidden = Boolean(currentUser);
    controls.hidden = !currentUser;
    pickerLabel.hidden = accounts.length < 2;
    for (const input of login.elements) input.disabled = pending;
    resendConfirmation.hidden = !(unconfirmedEmail && unconfirmedEmail === login.elements.email.value.trim());
    accountPicker.disabled = pending;
    save.disabled = pending || !profile;
    restore.disabled = pending || !account?.uploadedAt;
    leave.disabled = pending;
    gameId.textContent = profile ? `ID no jogo · ${profile.wizard.id}` : "";
    const synced = profile ? localAccount() : account;
    summary.textContent = synced?.uploadedAt ? `Em nuvem · ${dateTime.format(new Date(synced.uploadedAt))}` : "";
  }

  function setAccounts(next) {
    const former = accountPicker.value;
    accounts = next;
    accountPicker.replaceChildren(...next.map(({ wizardId, name }) => new Option(name, wizardId)));
    if (next.some(({ wizardId }) => String(wizardId) === former)) accountPicker.value = former;
    else if (localAccount()) accountPicker.value = localAccount().wizardId;
    render();
  }

  async function request({ wizardId, body } = {}) {
    const { data, error } = await client.auth.getSession();
    if (error || !data.session || data.session.user.id !== currentUser?.id) throw new Error(messages.sign_in_required);
    const url = new URL(endpoint);
    if (wizardId) url.searchParams.set("wizardId", wizardId);
    const headers = {
      apikey: config.publishableKey,
      Authorization: `Bearer ${data.session.access_token}`,
    };
    if (body) headers["Content-Type"] = "application/gzip";
    const response = await fetch(url, { method: body ? "POST" : "GET", body, headers, cache: "no-store" });
    if (!response.ok) {
      const result = await response.json().catch(() => ({}));
      if (response.status === 401) void signOut();
      throw new Error(messages[result.error] ?? "A nuvem está indisponível. Tente novamente.");
    }
    return response;
  }

  async function reloadAccounts() {
    const started = revision;
    const response = await request();
    const data = await response.json();
    if (revision !== started) return;
    setAccounts(data.accounts);
    feedback.textContent = accounts.length ? "" : "A liderança ainda precisa vincular sua conta do jogo.";
  }

  async function run(action) {
    if (pending) return;
    const started = revision;
    pending = true;
    render();
    try {
      await action();
    } catch (error) {
      if (revision === started) feedback.textContent = error.message;
    } finally {
      if (revision === started) {
        pending = false;
        render();
        if (waiting && currentUser) {
          const next = waiting;
          waiting = null;
          syncImport(next);
        }
      }
    }
  }

  async function saveProfile(imported) {
    const revisionAtStart = revision;
    if (!accountFor(imported.wizard.id)) {
      await reloadAccounts();
      if (revision !== revisionAtStart) return;
      if (!accountFor(imported.wizard.id)) throw new Error(messages.account_not_linked);
    }
    feedback.textContent = "Salvando inventário…";
    const stream = new Blob([JSON.stringify(sanitizeSwexInventory(imported))]).stream()
      .pipeThrough(new CompressionStream("gzip"));
    const body = await new Response(stream).blob();
    if (revision !== revisionAtStart) return;
    const response = await request({ body });
    const { result, account } = await response.json();
    if (revision !== revisionAtStart) return;
    if (account) {
      setAccounts(accounts.map((item) => String(item.wizardId) === String(account.wizardId) ? account : item));
    }
    feedback.textContent = {
      saved: "Inventário atualizado na nuvem.",
      unchanged: "A nuvem já tem esse inventário.",
      older: "A nuvem já tem um export mais recente.",
    }[result] ?? "";
  }

  function syncImport(imported) {
    if (!authReady) {
      waiting = imported;
      return;
    }
    if (!currentUser) return;
    if (pending) waiting = imported;
    else void run(() => saveProfile(imported));
  }

  async function signOut() {
    const started = ++revision;
    waiting = null;
    authReady = true;
    currentUser = null;
    unconfirmedEmail = "";
    setAccounts([]);
    pending = true;
    feedback.textContent = "";
    render();
    try {
      const { error } = await client.auth.signOut({ scope: "local" });
      if (error) localStorage.removeItem(authStorageKey);
    } finally {
      if (revision === started) {
        pending = false;
        render();
      }
    }
  }

  login.addEventListener("submit", (event) => {
    event.preventDefault();
    const { email, password } = login.elements;
    const credentials = { email: email.value.trim(), password: password.value };
    password.value = "";
    void run(async () => {
      const started = revision;
      const { data, error } = await client.auth.signInWithPassword(credentials);
      if (revision !== started) {
        if (!error) void signOut();
        return;
      }
      unconfirmedEmail = error?.code === "email_not_confirmed" ? credentials.email : "";
      if (error) throw new Error(authMessages[error.code] ?? "O login da sincronização está indisponível. Tente novamente.");
      currentUser = data.user;
      await reloadAccounts();
      if (revision === started && profile && localAccount()) await saveProfile(profile);
    });
  });
  login.elements.email.addEventListener("input", () => {
    if (unconfirmedEmail && unconfirmedEmail !== login.elements.email.value.trim()) {
      feedback.textContent = "";
      unconfirmedEmail = "";
      render();
    }
  });
  resendConfirmation.addEventListener("click", () => {
    const email = login.elements.email.value.trim();
    if (!unconfirmedEmail || email !== unconfirmedEmail) return;
    void run(async () => {
      const started = revision;
      feedback.textContent = "Solicitando um novo link de confirmação…";
      const { error } = await client.auth.resend({
        type: "signup", email, options: { emailRedirectTo: confirmationUrl },
      });
      if (revision !== started) return;
      if (error) throw new Error(authMessages[error.code] ?? "Não foi possível reenviar a confirmação. Tente novamente ou peça ajuda à liderança.");
      feedback.textContent = "Novo link solicitado. Abra o e-mail mais recente, confirme e volte aqui para entrar.";
    });
  });
  accountPicker.addEventListener("change", render);
  save.addEventListener("click", () => { if (profile) syncImport(profile); });
  restore.addEventListener("click", () => {
    const account = cloudAccount();
    if (!account?.uploadedAt) return;
    void run(async () => {
      feedback.textContent = "Carregando inventário da nuvem…";
      const revisionAtStart = revision;
      const response = await request({ wizardId: account.wizardId });
      const stream = response.body.pipeThrough(new DecompressionStream("gzip"));
      const restored = sanitizeSwexInventory(await new Response(stream).json());
      if (revision !== revisionAtStart) return;
      if (String(restored.wizard.id) !== String(account.wizardId)) throw new Error("A nuvem retornou outro inventário.");
      await onRestore(restored);
      feedback.textContent = "Inventário da nuvem carregado.";
    });
  });
  leave.addEventListener("click", () => void signOut());

  panel.hidden = false;
  render();
  void run(async () => {
    const started = revision;
    const { data } = await client.auth.getSession();
    if (revision !== started) return;
    currentUser = data.session?.user ?? null;
    authReady = true;
    if (currentUser) await reloadAccounts();
    else waiting = null;
  });

  return {
    setProfile(next) { profile = next; render(); },
    syncImport,
    signOut,
  };
}
