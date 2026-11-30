/* Café da Firma — service worker (Chrome/Edge) e event page (Firefox).
 *
 * Dono dos dados da extensão: busca feitas e xícaras, guarda um "snapshot" em
 * storage.local (o popup lê dele e abre na hora) e decide os avisos.
 *
 * Ao vivo: no Chrome/Edge a extensão se inscreve para receber push do site.
 * Cada café, xícara ou nota registrada em qualquer lugar gera um push vazio
 * que acorda este worker, que busca os dados e atualiza ícone, notificações,
 * popup e abas abertas do site. Sem push (Firefox, site antigo), confere a
 * revisão do servidor a cada minuto e só baixa tudo quando ela muda.
 */
if (typeof importScripts === "function") importScripts("shared.js");

const api = Cafe.api;
const ALARM = "cafe-check";
const BRIDGE_ID = "cafe-bridge";
/** Com push ativo, revalida tudo mesmo sem aviso a cada 10 min (rede de segurança). */
const LIVE_REVALIDATE_MS = 10 * 60 * 1000;
/** Renova a inscrição no servidor pelo menos a cada 12 h. */
const PUSH_RENEW_MS = 12 * 60 * 60 * 1000;
/**
 * Na primeira vez o Chrome leva ~30 s para registrar no serviço de push; em
 * navegadores sem o serviço a chamada nunca volta. Desiste depois disso e
 * tenta de novo no próximo despertar do worker (a cada minuto).
 */
const PUSH_SUBSCRIBE_TIMEOUT_MS = 45_000;

function withTimeout(promise, ms, message) {
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

const STATE_DEFAULTS = {
  lastNotified: 0, // último lembrete de intervalo
  lastFirstDay: "", // dia em que o aviso de primeiro café já saiu
  lastTeamTs: 0, // maior timestamp já avisado ("colega fez café")
};

const supportsPush = () =>
  typeof self !== "undefined" &&
  typeof ServiceWorkerGlobalScope !== "undefined" &&
  self instanceof ServiceWorkerGlobalScope &&
  Boolean(self.registration?.pushManager);

/* ------------------------------ estado ao vivo ------------------------------ */

/** `live`: { mode: "push" | "poll" | "off", ok, detail, at } — o popup e as opções mostram. */
async function setLive(next) {
  const { live } = await api.storage.local.get({ live: null });
  const same =
    live && live.mode === next.mode && live.ok === next.ok && live.detail === next.detail;
  if (!same) await api.storage.local.set({ live: { ...next, at: Date.now() } });
}

async function getLive() {
  const { live } = await api.storage.local.get({ live: null });
  return live || { mode: "off", ok: false, detail: "" };
}

/* --------------------------------- ícone --------------------------------- */

function setBadge(text, color = "#b4693a") {
  try {
    api.action?.setBadgeText?.({ text });
    api.action?.setBadgeBackgroundColor?.({ color });
    if (!Cafe.isFirefox) api.action?.setBadgeTextColor?.({ color: "#ffffff" });
  } catch {
    /* navegador sem essas chamadas */
  }
}

function setTitle(title) {
  try {
    api.action?.setTitle?.({ title });
  } catch {
    /* ignora */
  }
}

/* ------------------------------ notificações ------------------------------ */

/** Cria notificação; `buttons` = até 2 títulos (Chrome/Edge mostram, Firefox ignora). */
function notify(id, title, message, buttons = null) {
  const payload = {
    type: "basic",
    iconUrl: "icons/icon-128.png",
    title,
    message,
    priority: 1,
  };
  if (Array.isArray(buttons) && buttons.length > 0 && !Cafe.isFirefox) {
    payload.buttons = buttons.slice(0, 2).map((text) => ({ title: text }));
  }
  try {
    const done = api.notifications.create(id, payload);
    if (done && typeof done.catch === "function") done.catch(() => {});
  } catch {
    /* sem permissão de notificação */
  }
}

const BTN_REGISTER = "☕ Fiz café agora";
const BTN_DRINK = "🥤 Tomei um café";
const CUP_BUTTONS = ["👍 Estava bom", "👎 Não curti"];
const CUP_BUTTON_RATING = [4, 2];

/* ---------------------------------- dados ---------------------------------- */

let syncChain = Promise.resolve();

/**
 * Atualiza o snapshot (se preciso) e reavalia ícone e avisos. As chamadas
 * entram numa fila para não buscarem em paralelo.
 *
 * - `force`: busca tudo agora (push, ação própria, pedido do popup/site).
 * - `excludeTab`: aba do site que originou a mudança (não precisa ser avisada).
 */
function syncData(options = {}) {
  const run = syncChain.then(() => doSync(options));
  syncChain = run.catch(() => undefined);
  return run;
}

async function doSync({ force = false, excludeTab = null } = {}) {
  const config = await Cafe.getConfig();
  if (!config.baseUrl) {
    setBadge("");
    setTitle("Café da Firma — configure o endereço do site");
    return { ok: false, error: "sem endereço" };
  }

  let snapshot = await Cafe.readSnapshot(config.baseUrl);
  const live = await getLive();
  const age = snapshot ? Date.now() - snapshot.at : Infinity;
  let fetchNow = force || !snapshot;

  if (!fetchNow) {
    const checkedAge = Date.now() - Number(snapshot.checkedAt || snapshot.at);
    if (live.mode === "push" && live.ok) {
      fetchNow = age >= LIVE_REVALIDATE_MS;
    } else if (checkedAge >= config.watchMin * 60_000 - 30_000) {
      // sem push: confere só a revisão (uma leitura) e baixa tudo se mudou.
      // A folga de 30 s garante a conferência a cada tique do alarme de 1 min.
      try {
        const rev = await Cafe.fetchRevision(config.baseUrl);
        fetchNow = rev === null || rev !== snapshot.rev;
        if (!fetchNow) {
          snapshot = { ...snapshot, checkedAt: Date.now() };
          await Cafe.saveSnapshot(snapshot);
        }
      } catch {
        fetchNow = true;
      }
    }
  }

  if (fetchNow) {
    try {
      const fresh = await Cafe.fetchSnapshot(config.baseUrl);
      const changed = !snapshot || fresh.rev === null || fresh.rev !== snapshot.rev;
      snapshot = fresh;
      await api.storage.local.set({ snapshot: fresh, syncError: null });
      if (changed) void notifySiteTabs({ type: "cafe:changed", rev: fresh.rev }, excludeTab);
    } catch (error) {
      const message = Cafe.networkMessage(error, "Não foi possível falar com o site");
      await api.storage.local.set({ syncError: { message, at: Date.now() } });
      setBadge("!", "#c2452d");
      setTitle(`Café da Firma — ${message}`);
      return { ok: false, error: message };
    }
  }

  await evaluate(config, snapshot);
  return { ok: true, rev: snapshot.rev };
}

/** Ícone, título e avisos a partir do snapshot. */
async function evaluate(config, snapshot) {
  const now = Date.now();
  const entries = snapshot.entries;
  const today = entries.filter((entry) => Cafe.sameDay(entry.ts, now));
  const last = entries.reduce((acc, entry) => (!acc || entry.ts > acc.ts ? entry : acc), null);
  const interval = Cafe.intervalFor(config, now);
  const lastToday = last && Cafe.sameDay(last.ts, now) ? last : null;
  const due = Boolean(lastToday && now - lastToday.ts >= interval * 60_000);

  setBadge(today.length > 0 ? String(today.length) : "", due ? "#c2452d" : "#b4693a");
  setTitle(
    lastToday
      ? `Café da Firma — café das ${Cafe.timeLabel(lastToday.ts)} (${Cafe.relative(lastToday.ts, now)})${
          lastToday.who ? ` por ${lastToday.who}` : ""
        }`
      : "Café da Firma — nenhum café hoje ainda",
  );

  const state = await api.storage.local.get(STATE_DEFAULTS);
  const updates = {};
  const hour = new Date(now).getHours();

  // 1) primeiro café do dia
  const todayKey = Cafe.dayKey(now);
  if (
    config.firstAt >= 0 &&
    today.length === 0 &&
    hour >= config.firstAt &&
    state.lastFirstDay !== todayKey
  ) {
    notify(
      `cafe-first-${todayKey}`,
      "Bom dia! ☕",
      "Ninguém registrou café hoje ainda. Bora passar o primeiro?",
      [BTN_REGISTER],
    );
    updates.lastFirstDay = todayKey;
  }

  // 2) lembrete de intervalo (manhã x tarde)
  if (due && now - Number(state.lastNotified || 0) >= interval * 60_000) {
    notify(
      `cafe-reminder-${now}`,
      "Hora do café ☕",
      `O último foi às ${Cafe.timeLabel(lastToday.ts)}, já passou de ${Cafe.duration(
        interval,
      )}. Passa outro?`,
      [BTN_REGISTER],
    );
    updates.lastNotified = now;
  }

  // 3) "Ana fez café" — feitas novas de outras pessoas
  const baseline = Number(state.lastTeamTs) > 0 ? Number(state.lastTeamTs) : now - 60 * 60 * 1000;
  const fresh = today.filter((entry) => entry.ts > baseline).sort((a, b) => a.ts - b.ts);
  if (config.teamNotify) {
    const fromOthers = fresh.filter((entry) => entry.who && !Cafe.sameName(entry.who, config.name));
    for (const entry of fromOthers.slice(-2)) {
      notify(
        `cafe-team-${entry.id || entry.ts}`,
        `${entry.who} passou café ☕`,
        `Às ${Cafe.timeLabel(entry.ts)}. Já são ${today.length} hoje na firma.`,
        snapshot.cups ? [BTN_DRINK] : null,
      );
    }
  }
  if (fresh.length > 0) updates.lastTeamTs = fresh[fresh.length - 1].ts;

  if (Object.keys(updates).length > 0) await api.storage.local.set(updates);
}

/* ------------------------------- ações rápidas ------------------------------- */

async function quickRegister() {
  const config = await Cafe.getConfig();
  if (!config.baseUrl) {
    notify("cafe-erro", "Configure o site", "Abra as configurações da extensão.");
    return;
  }
  try {
    const data = await Cafe.post(config.baseUrl, "/api/entries", { who: config.name || undefined });
    const ts = data?.entry?.ts ?? Date.now();
    notify(
      `cafe-ok-${ts}`,
      "Café registrado ☕",
      `Feita das ${Cafe.timeLabel(ts)}${config.name ? ` — ${config.name}` : ""}.`,
    );
    await syncData({ force: true });
  } catch {
    notify(
      `cafe-erro-${Date.now()}`,
      "Não deu para registrar",
      "Verifique a conexão ou o endereço do site nas configurações.",
    );
  }
}

/** "Tomei um café" pelo atalho, menu ou notificação: grava a xícara e pergunta a nota. */
async function quickDrink() {
  const config = await Cafe.getConfig();
  if (!config.baseUrl) {
    notify("cafe-erro", "Configure o site", "Abra as configurações da extensão.");
    return;
  }
  if (!config.name) {
    notify("cafe-erro-nome", "Falta o seu nome", "Defina seu nome para contar as suas xícaras.");
    return;
  }
  try {
    const data = await Cafe.post(config.baseUrl, "/api/cups", { who: config.name });
    const cup = data?.cup;
    if (!cup) throw new Error("sem banco");
    await api.storage.local.set({
      pendingRate: { id: cup.id, until: Date.now() + Cafe.RATE_WINDOW_MS },
    });
    notify(
      `cafe-cup-${cup.id}`,
      "Xícara registrada 🥤",
      `Às ${Cafe.timeLabel(cup.ts)} — ${config.name}. Como estava o café?`,
      CUP_BUTTONS,
    );
    await syncData({ force: true });
  } catch {
    notify(
      `cafe-erro-${Date.now()}`,
      "Não deu para registrar a xícara",
      "Verifique a conexão ou o endereço do site nas configurações.",
    );
  }
}

async function rateFromNotification(notificationId, buttonIndex) {
  const cupId = String(notificationId).replace(/^cafe-cup-/, "");
  const rating = CUP_BUTTON_RATING[buttonIndex];
  if (!cupId || !rating) return;
  const config = await Cafe.getConfig();
  try {
    await Cafe.post(config.baseUrl, `/api/cups?id=${encodeURIComponent(cupId)}`, { rating }, "PATCH");
    await api.storage.local.set({ pendingRate: null });
    notify(`cafe-rated-${cupId}`, "Nota registrada ⭐", `Nota ${rating} para o café. Valeu!`);
    await syncData({ force: true });
  } catch {
    notify(`cafe-erro-${Date.now()}`, "Não deu para salvar a nota", "Tente pelo painel.");
  }
  try {
    api.notifications.clear(notificationId);
  } catch {
    /* ignora */
  }
}

/* ---------------------------------- push ---------------------------------- */

function base64UrlToBytes(text) {
  const padded = text.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.length + 3) % 4);
  const raw = atob(padded);
  return Uint8Array.from(raw, (char) => char.charCodeAt(0));
}

function sameKey(buffer, bytes) {
  if (!buffer) return false;
  const current = new Uint8Array(buffer);
  return current.length === bytes.length && current.every((value, i) => value === bytes[i]);
}

function browserName() {
  if (Cafe.isFirefox) return "firefox";
  const brands = globalThis.navigator?.userAgentData?.brands || [];
  return brands.some((brand) => /edge/i.test(brand.brand)) ? "edge" : "chrome";
}

async function forgetPush(baseUrl, endpoint) {
  if (!baseUrl || !endpoint) return;
  try {
    await fetch(`${baseUrl}/api/push?endpoint=${encodeURIComponent(endpoint)}`, { method: "DELETE" });
  } catch {
    /* site fora do ar: a inscrição vence sozinha */
  }
}

let pushChain = Promise.resolve();

/**
 * Garante a inscrição de push no site configurado. Só usa a rede quando algo
 * mudou (site, nome, chave do servidor) ou a cada 12 h. Em fila, para a
 * instalação e o primeiro despertar não se inscreverem duas vezes.
 */
function ensurePush(options = {}) {
  const run = pushChain.then(() => doEnsurePush(options));
  pushChain = run.catch(() => undefined);
  return run;
}

async function doEnsurePush({ force = false } = {}) {
  const config = await Cafe.getConfig();
  const saved = await api.storage.local.get({
    pushEndpoint: "",
    pushBase: "",
    pushWho: "",
    pushSentAt: 0,
  });

  if (!config.baseUrl) {
    await setLive({ mode: "off", ok: false, detail: "sem endereço" });
    return;
  }
  if (!supportsPush()) {
    await setLive({
      mode: "poll",
      ok: true,
      detail: Cafe.isFirefox ? "o Firefox não recebe push em extensões" : "navegador sem push",
    });
    return;
  }

  try {
    const registration = self.registration;
    let subscription = await registration.pushManager.getSubscription();
    const fresh =
      !force &&
      subscription &&
      subscription.endpoint === saved.pushEndpoint &&
      saved.pushBase === config.baseUrl &&
      saved.pushWho === config.name &&
      Date.now() - Number(saved.pushSentAt || 0) < PUSH_RENEW_MS;
    if (fresh) {
      await setLive({ mode: "push", ok: true, detail: "" });
      return;
    }

    const res = await fetch(`${config.baseUrl}/api/push`, { cache: "no-store" });
    const info = res.ok ? await res.json() : null;
    if (!info?.enabled || !info.publicKey) {
      await setLive({
        mode: "poll",
        ok: true,
        detail: res.status === 404 ? "o site ainda não tem o modo ao vivo" : "site sem banco compartilhado",
      });
      return;
    }

    const key = base64UrlToBytes(info.publicKey);
    if (subscription && !sameKey(subscription.options?.applicationServerKey, key)) {
      await subscription.unsubscribe().catch(() => false);
      subscription = null;
    }
    if (!subscription) {
      subscription = await withTimeout(
        registration.pushManager.subscribe({ userVisibleOnly: false, applicationServerKey: key }),
        PUSH_SUBSCRIBE_TIMEOUT_MS,
        "o serviço de push do navegador não respondeu",
      );
    }

    // trocou de site: tira a inscrição do anterior
    if (saved.pushBase && saved.pushBase !== config.baseUrl) {
      void forgetPush(saved.pushBase, saved.pushEndpoint);
    }

    try {
      await Cafe.post(config.baseUrl, "/api/push", {
        endpoint: subscription.endpoint,
        who: config.name || undefined,
        browser: browserName(),
      });
    } catch (error) {
      // 400 = o site não reconhece esse serviço de push (ex.: Chromium sem os serviços do Google)
      const host = Cafe.originOf(subscription.endpoint).replace(/^https?:\/\//, "");
      throw /HTTP 400/.test(String(error))
        ? new Error(`serviço de push não suportado (${host || "desconhecido"})`)
        : error;
    }
    await api.storage.local.set({
      pushEndpoint: subscription.endpoint,
      pushBase: config.baseUrl,
      pushWho: config.name,
      pushSentAt: Date.now(),
    });
    await setLive({ mode: "push", ok: true, detail: "" });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.warn("[cafe] push indisponível:", detail);
    await setLive({ mode: "poll", ok: true, detail: `push indisponível: ${detail}` });
  }
}

let pushTimer = null;
let pushWaiters = [];

/** Vários pushes em sequência (ex.: importação) viram uma busca só. */
function onPush() {
  return new Promise((resolve) => {
    pushWaiters.push(resolve);
    clearTimeout(pushTimer);
    pushTimer = setTimeout(async () => {
      const waiters = pushWaiters;
      pushWaiters = [];
      await syncData({ force: true }).catch(() => undefined);
      await api.storage.local.set({ lastPushAt: Date.now() });
      for (const done of waiters) done();
    }, 350);
  });
}

if (supportsPush()) {
  self.addEventListener("push", (event) => event.waitUntil(onPush()));
  self.addEventListener("pushsubscriptionchange", (event) =>
    event.waitUntil(ensurePush({ force: true })),
  );
}

/* ------------------------- ponte com as abas do site ------------------------- */

/**
 * Registra `bridge.js` nas páginas do site configurado. É por ele que o site e
 * a extensão do mesmo navegador se avisam na hora (e trocam o nome).
 */
async function ensureBridge() {
  if (!api.scripting?.registerContentScripts) return;
  const config = await Cafe.getConfig();
  const pattern = config.baseUrl ? Cafe.originPattern(config.baseUrl) : null;
  try {
    const existing = await api.scripting.getRegisteredContentScripts({ ids: [BRIDGE_ID] });
    const current = existing[0]?.matches?.[0] ?? null;
    const granted = pattern ? await Cafe.hasHostAccess(config.baseUrl) : false;
    const wanted = granted ? pattern : null;
    if (current === wanted) return;
    if (existing.length > 0) await api.scripting.unregisterContentScripts({ ids: [BRIDGE_ID] });
    if (!wanted) return;
    await api.scripting.registerContentScripts([
      {
        id: BRIDGE_ID,
        matches: [wanted],
        js: ["bridge.js"],
        runAt: "document_idle",
        persistAcrossSessions: true,
      },
    ]);
    // abas que já estavam abertas não recebem o script registrado agora
    const tabs = await api.tabs.query({ url: wanted });
    for (const tab of tabs) {
      if (tab.id === undefined) continue;
      Promise.resolve(
        api.scripting.executeScript({ target: { tabId: tab.id }, files: ["bridge.js"] }),
      ).catch(() => {});
    }
  } catch (error) {
    console.warn("[cafe] ponte com o site indisponível:", error);
  }
}

async function notifySiteTabs(message, excludeTab = null) {
  const config = await Cafe.getConfig();
  const pattern = config.baseUrl ? Cafe.originPattern(config.baseUrl) : null;
  if (!pattern || !api.tabs?.query) return;
  try {
    const tabs = await api.tabs.query({ url: pattern });
    for (const tab of tabs) {
      if (tab.id === undefined || tab.id === excludeTab) continue;
      Promise.resolve(api.tabs.sendMessage(tab.id, message)).catch(() => {});
    }
  } catch {
    /* sem acesso às abas */
  }
}

/** Mensagem veio de uma aba do site configurado? */
async function fromSite(sender) {
  if (sender?.id !== api.runtime.id || !sender.tab || !sender.url) return false;
  const config = await Cafe.getConfig();
  return Boolean(config.baseUrl) && Cafe.originOf(sender.url) === Cafe.originOf(config.baseUrl);
}

async function siteHello(name) {
  const config = await Cafe.getConfig();
  const siteName = String(name || "").trim().slice(0, 20);
  // a extensão sem nome adota o do site (é a mesma pessoa, no mesmo navegador)
  if (!config.name && siteName) await api.storage.local.set({ name: siteName });
  const live = await getLive();
  return {
    name: config.name || siteName,
    live: live.mode === "push" && live.ok,
    version: api.runtime.getManifest().version,
  };
}

/* --------------------------- configuração inicial --------------------------- */

/**
 * O zip baixado pelo site traz `config.json` com o endereço dele: a extensão
 * já nasce conectada, sem colar URL.
 */
async function adoptBakedConfig() {
  const { baseUrl } = await api.storage.local.get({ baseUrl: "" });
  if (baseUrl) return false;
  try {
    const res = await fetch(api.runtime.getURL("config.json"), { cache: "no-store" });
    if (!res.ok) return false;
    const data = await res.json();
    const base = Cafe.normalizeBase(data?.baseUrl);
    if (!Cafe.isHttpUrl(base)) return false;
    await api.storage.local.set({ baseUrl: base });
    return true;
  } catch {
    return false; // zip sem config.json (baixado do GitHub ou gerado localmente)
  }
}

async function syncActionBehavior() {
  const config = await Cafe.getConfig();
  try {
    await api.action?.setPopup?.({ popup: config.clickAction === "register" ? "" : "popup.html" });
  } catch {
    /* ignora */
  }
}

function openPanel() {
  if (api.action?.openPopup) {
    try {
      Promise.resolve(api.action.openPopup()).catch(() => openPanelWindow());
      return;
    } catch {
      /* segue para a janela */
    }
  }
  openPanelWindow();
}

function openPanelWindow() {
  try {
    api.windows.create({ url: "popup.html", type: "popup", width: 380, height: 640 });
  } catch {
    /* ignora */
  }
}

function setupContextMenu() {
  if (!api.contextMenus?.create) return;
  const items = [
    { id: "cafe-register", title: "☕ Fiz café agora" },
    { id: "cafe-drink", title: "🥤 Tomei um café" },
    { id: "cafe-panel", title: "Abrir painel" },
    { id: "cafe-options", title: "Configurações" },
  ];
  try {
    Promise.resolve(api.contextMenus.removeAll()).then(() => {
      for (const item of items) {
        try {
          api.contextMenus.create({ ...item, contexts: ["action"] }, () => void api.runtime.lastError);
        } catch {
          /* item duplicado */
        }
      }
    });
  } catch {
    /* navegador sem menu na ação */
  }
}

/** Alarme de 1 min: lembretes por horário e, sem push, a conferência da revisão. */
async function ensureAlarm() {
  const current = await api.alarms.get(ALARM);
  if (current && current.periodInMinutes === 1) return;
  await api.alarms.clear(ALARM);
  api.alarms.create(ALARM, { periodInMinutes: 1, delayInMinutes: 1 });
}

/** Tudo que depende do endereço/nome: ponte, dados e push (nessa ordem). */
async function reconnect({ forcePush = false } = {}) {
  await ensureBridge();
  await syncData({ force: true });
  await ensurePush({ force: forcePush });
}

let booting = null;

/** Roda uma vez por despertar do worker (chamadas simultâneas esperam a mesma). */
function boot() {
  booting ??= doBoot().finally(() => {
    booting = null;
  });
  return booting;
}

async function doBoot() {
  await adoptBakedConfig();
  await syncActionBehavior();
  await ensureAlarm();
  await ensureBridge();
  // dados primeiro: a inscrição de push pode levar alguns segundos
  await syncData();
  await ensurePush();
}

/* --------------------------------- eventos --------------------------------- */

api.runtime.onInstalled.addListener(async () => {
  // preferências não são gravadas aqui (getConfig já aplica os padrões): gravar
  // `baseUrl: ""` poderia apagar o endereço que acabou de vir do config.json
  const { lastTeamTs } = await api.storage.local.get({ lastTeamTs: 0 });
  // não avisa de cafés antigos na primeira execução
  if (!lastTeamTs) await api.storage.local.set({ lastTeamTs: Date.now() });
  setupContextMenu();
  await boot();
});

api.runtime.onStartup.addListener(() => {
  setupContextMenu();
  void boot();
});

api.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM) void syncData();
});

// preferências mudaram (popup, opções ou o site via ponte)
api.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes.baseUrl) {
    void reconnect({ forcePush: true });
  } else if (changes.name) {
    void ensurePush();
    void notifySiteTabs({ type: "cafe:name", name: changes.name.newValue || "" });
  }
  if (changes.clickAction) void syncActionBehavior();
  if (changes.remindMin || changes.afternoonMin || changes.firstAt || changes.teamNotify) {
    void syncData();
  }
});

api.permissions?.onAdded?.addListener(() => void reconnect());

api.notifications.onButtonClicked.addListener((notificationId, buttonIndex) => {
  const id = String(notificationId);
  if (id.startsWith("cafe-cup-")) {
    void rateFromNotification(id, Number(buttonIndex) || 0);
  } else if (id.startsWith("cafe-team-")) {
    void quickDrink();
  } else if (/^cafe-(reminder|first)/.test(id)) {
    void quickRegister();
  }
  try {
    api.notifications.clear(id);
  } catch {
    /* ignora */
  }
});

api.notifications.onClicked.addListener(async (notificationId) => {
  const config = await Cafe.getConfig();
  if (String(notificationId).startsWith("cafe-") && config.baseUrl) {
    api.tabs.create({ url: config.baseUrl });
  }
  try {
    api.notifications.clear(notificationId);
  } catch {
    /* ignora */
  }
});

api.contextMenus?.onClicked.addListener((info) => {
  if (info.menuItemId === "cafe-register") void quickRegister();
  if (info.menuItemId === "cafe-drink") void quickDrink();
  if (info.menuItemId === "cafe-panel") openPanel();
  if (info.menuItemId === "cafe-options") api.runtime.openOptionsPage?.();
});

api.commands?.onCommand.addListener((command) => {
  if (command === "registrar-cafe") void quickRegister();
  if (command === "tomei-cafe") void quickDrink();
  if (command === "abrir-painel") openPanel();
});

// só dispara com o popup desligado (clique no ícone = registrar)
api.action?.onClicked.addListener(() => {
  void (async () => {
    const config = await Cafe.getConfig();
    if (config.clickAction === "register") await quickRegister();
    else openPanel();
  })();
});

api.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const reply = (promise) => {
    Promise.resolve(promise)
      .then((value) => sendResponse(value === undefined ? { ok: true } : value))
      .catch((error) => sendResponse({ ok: false, error: String(error) }));
    return true;
  };

  switch (message?.type) {
    // popup e opções
    case "cafe:sync":
    case "cafe:refresh":
      return reply(syncData({ force: message.force !== false }));
    case "cafe:drink":
      return reply(quickDrink());
    case "cafe:config":
      return reply(Promise.all([syncActionBehavior(), reconnect({ forcePush: true })]));
    case "cafe:live":
      return reply(ensurePush({ force: true }).then(getLive));

    // ponte (bridge.js) nas abas do site
    case "cafe:site-hello":
      return reply(fromSite(sender).then((ok) => (ok ? siteHello(message.name) : null)));
    case "cafe:site-changed":
      return reply(
        fromSite(sender).then((ok) =>
          ok ? syncData({ force: true, excludeTab: sender.tab.id }) : null,
        ),
      );
    case "cafe:site-name":
      return reply(
        fromSite(sender).then(async (ok) => {
          const name = String(message.name || "").trim().slice(0, 20);
          if (ok && name) await api.storage.local.set({ name });
          return { ok };
        }),
      );
    default:
      return undefined;
  }
});

// cada vez que o worker acorda: garante alarme, ponte, push e ícone
void boot();
