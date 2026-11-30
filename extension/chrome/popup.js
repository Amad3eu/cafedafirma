/* Café da Firma — popup (Chrome/Edge e Firefox)
 *
 * Abre na hora com o último snapshot salvo pelo background e se atualiza
 * sozinho: quando o background grava um snapshot novo (push do site, alarme
 * ou ação), `storage.onChanged` redesenha o painel. */
const api = Cafe.api;
const el = (id) => document.getElementById(id);

const LIST_ROWS = 4;
const TEAM_ROWS = 4;
const RING = 2 * Math.PI * 36;
/** Snapshot mais novo que isso não é buscado de novo ao abrir. */
const FRESH_ON_OPEN_MS = 15_000;
/** Sem push, com o painel aberto, confere a revisão a cada 10 s (uma leitura). */
const OPEN_POLL_MS = 10_000;

const ICON_BREW =
  '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 10h12v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5v-5Z"/><path d="M16 11h2.2a2.8 2.8 0 0 1 0 5.6H16"/></svg>';
const ICON_CUP =
  '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 8h11v8.5A3.5 3.5 0 0 1 12.5 20h-4A3.5 3.5 0 0 1 5 16.5V8Z"/><path d="M16 10h1.8a2.6 2.6 0 0 1 0 5.2H16"/></svg>';

let config = { ...Cafe.DEFAULTS };
let snapshot = null;
let live = null;
let syncError = null;
let pendingRate = null;
let tab = "today";
let expanded = false;
/** ids já desenhados na lista (para animar só os que chegaram agora) */
let seenIds = null;

/* ------------------------------ utilidades ------------------------------ */

function node(tag, className, text) {
  const item = document.createElement(tag);
  if (className) item.className = className;
  if (text !== undefined) item.textContent = text;
  return item;
}

function icon(svg) {
  const holder = document.createElement("span");
  holder.innerHTML = svg;
  return holder.firstChild;
}

/** Matiz estável por nome, para o avatar. */
function hueFor(name) {
  let hash = 0;
  for (const char of String(name).toLowerCase()) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return hash % 360;
}

let toastTimer = null;
function toast(text, kind = "ok") {
  const box = el("toast");
  box.textContent = text;
  box.dataset.kind = kind;
  box.hidden = false;
  requestAnimationFrame(() => box.classList.add("show"));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    box.classList.remove("show");
    setTimeout(() => {
      box.hidden = true;
    }, 220);
  }, 3800);
}

function showError(message) {
  el("error").textContent = message || "";
  el("error").hidden = !message;
}

function setBusy(id, busy) {
  const button = el(id);
  button.setAttribute("aria-busy", busy ? "true" : "false");
  button.disabled = busy;
}

function showScreen(name) {
  el("setup").hidden = name !== "setup";
  el("grant").hidden = name !== "grant";
  el("content").hidden = name !== "content";
  el("footer").hidden = name !== "content";
}

/* --------------------------------- topo --------------------------------- */

function renderDate() {
  const text = new Date().toLocaleDateString("pt-BR", {
    weekday: "long",
    day: "2-digit",
    month: "2-digit",
  });
  el("today-date").textContent = text.charAt(0).toUpperCase() + text.slice(1);
}

function renderLive() {
  const chip = el("live");
  let state = "connecting";
  let text = "conectando…";
  let title = "";
  if (!config.baseUrl) {
    state = "off";
    text = "desconectado";
  } else if (syncError) {
    state = "error";
    text = "sem conexão";
    title = syncError.message;
  } else if (live?.mode === "push" && live.ok) {
    state = "push";
    text = "ao vivo";
    title = "Atualiza na hora em que alguém registra café, de qualquer lugar.";
  } else if (live?.mode === "poll") {
    state = "poll";
    text = `a cada ${config.watchMin} min`;
    title = live.detail
      ? `Sem modo ao vivo (${live.detail}). Confere novidades a cada ${config.watchMin} min.`
      : "";
  }
  chip.dataset.state = state;
  el("live-text").textContent = text;
  chip.title = title;

  const synced = el("synced");
  synced.textContent =
    state === "push" || !snapshot ? "atualizar" : `atualizado ${Cafe.timeLabel(snapshot.at)}`;
}

/* -------------------------------- herói -------------------------------- */

function renderHero(entries, cups, hasCups, brewStats, now) {
  const hero = el("hero");
  const last = entries.reduce((acc, entry) => (!acc || entry.ts > acc.ts ? entry : acc), null);
  const lastToday = last && Cafe.sameDay(last.ts, now) ? last : null;
  const interval = Cafe.intervalFor(config, now);

  let state = "none";
  let progress = 0;
  if (lastToday) {
    progress = Math.min(1, (now - lastToday.ts) / (interval * 60_000));
    state = progress >= 1 ? "due" : progress >= 0.5 ? "aging" : "fresh";
  }
  hero.dataset.state = state;
  el("ring-fill").style.strokeDashoffset = String(
    RING * (1 - (state === "none" ? 0 : Math.max(progress, 0.03))),
  );

  const age = el("age");
  if (lastToday) {
    const parts = Cafe.ageParts(now - lastToday.ts);
    age.textContent = parts.value;
    age.classList.toggle("small", parts.value.length > 4);
    el("age-unit").textContent = parts.unit;
  } else {
    age.textContent = "0";
    age.classList.remove("small");
    el("age-unit").textContent = "hoje";
  }

  const status = {
    none: "Nenhum café hoje",
    fresh: "Café fresquinho",
    aging: "Esfriando",
    due: "Hora de passar outro",
  }[state];
  el("hero-status").textContent = status;

  const meta = el("hero-meta");
  meta.textContent = "";
  if (lastToday) {
    el("hero-title").textContent = `Café das ${Cafe.timeLabel(lastToday.ts)}`;
    meta.append(lastToday.who ? `por ${lastToday.who}` : "sem nome");
    const stats = brewStats.get(lastToday.id);
    if (stats && stats.avg !== null) {
      meta.append(" · ");
      meta.append(node("span", "star", "★"));
      meta.append(` ${Cafe.ratingText(stats.avg)} (${stats.ratings})`);
    } else if (stats && stats.cups > 0) {
      meta.append(` · ${stats.cups} ${stats.cups === 1 ? "xícara" : "xícaras"}`);
    }
    hero.title = `Lembrete depois de ${Cafe.duration(interval)}`;
  } else {
    el("hero-title").textContent = last ? "Que tal o primeiro?" : "Bora começar?";
    meta.textContent = last
      ? `Último: ${Cafe.relative(last.ts, now)} às ${Cafe.timeLabel(last.ts)}${last.who ? ` · ${last.who}` : ""}`
      : "Ninguém registrou café ainda.";
    hero.title = "";
  }

  // rodízio dos últimos 30 dias
  const next = hasCups ? Cafe.nextBrewer(entries, cups) : null;
  const pill = el("hero-next");
  pill.textContent = "";
  pill.classList.remove("me");
  if (next) {
    const me = Cafe.sameName(next.who, config.name);
    pill.classList.toggle("me", me);
    if (me) {
      pill.textContent = "É a sua vez de passar ☝";
    } else {
      pill.append("Próximo a passar: ", node("strong", "", next.who));
    }
    pill.title = `${next.who} tomou ${next.cups} e fez ${next.brews} nos últimos 30 dias`;
    pill.hidden = false;
  } else {
    pill.hidden = true;
  }
}

function bumpHero() {
  const hero = el("hero");
  hero.classList.remove("bump");
  void hero.offsetWidth; // reinicia a animação
  hero.classList.add("bump");
}

/* ------------------------------- números ------------------------------- */

function renderStats(today, todayCups, mine, hasCups) {
  el("today-count").textContent = String(today.length);
  el("cups-count").textContent = hasCups ? String(todayCups.length) : "—";

  const goal = config.cupGoal;
  el("my-cups").textContent = hasCups ? (goal > 0 ? `${mine.length}/${goal}` : String(mine.length)) : "—";
  el("my-meter-box").hidden = !(hasCups && goal > 0);
  el("my-meter").style.width = goal > 0 ? `${Math.min(100, (mine.length / goal) * 100)}%` : "0";
  const over = hasCups && goal > 0 && mine.length > goal;
  el("stat-me").classList.toggle("stat--over", over);
  el("stat-me").title = over
    ? `Acima da meta de ${goal} xícaras`
    : goal > 0
      ? `Meta: ${goal} xícaras por dia`
      : "";

  const rated = todayCups.filter((cup) => cup.rating);
  const avg = rated.length ? rated.reduce((sum, cup) => sum + cup.rating, 0) / rated.length : null;
  el("today-rating").textContent = avg === null ? "—" : `${Cafe.ratingText(avg)}`;
  el("today-rating").parentElement.title = rated.length
    ? `${rated.length} ${rated.length === 1 ? "avaliação" : "avaliações"} hoje`
    : "sem avaliações hoje";
}

/* ------------------------------ hoje / equipe ------------------------------ */

function renderTimeline(today, brewStats, now) {
  const list = el("timeline");
  list.textContent = "";
  list.classList.toggle("all", expanded);
  const recent = [...today].sort((a, b) => b.ts - a.ts);

  el("today-badge").textContent = String(recent.length);
  el("today-badge").hidden = recent.length === 0;

  if (recent.length === 0) {
    list.append(node("li", "empty", "Ninguém passou café hoje. Seja o primeiro ☕"));
    el("list-more").hidden = true;
    return;
  }

  const visible = expanded ? recent.length : Math.min(LIST_ROWS, recent.length);
  recent.forEach((entry, index) => {
    const li = node("li", "tl");
    if (index >= LIST_ROWS) li.classList.add("extra");
    // a última linha visível fecha a linha do tempo
    if (index === visible - 1) li.classList.add("is-last");
    if (seenIds && !seenIds.has(entry.id)) li.classList.add("is-new");

    const body = node("span", "tl-body");
    body.append(node("span", "tl-who", entry.who || "sem nome"), " ");
    body.append(node("span", "tl-ago", `· ${Cafe.relative(entry.ts, now)}`));
    li.append(node("span", "tl-time", Cafe.timeLabel(entry.ts)), node("span", "tl-dot"), body);

    const stats = brewStats.get(entry.id);
    if (stats && stats.cups > 0) {
      const badge = node("span", "tl-badge", `${stats.cups} xíc.`);
      if (stats.avg !== null) {
        badge.append(" · ", node("span", "star", "★"), ` ${Cafe.ratingText(stats.avg)}`);
      }
      badge.title = `${stats.cups} xícara(s) desta feita · ${stats.ratings} avaliada(s)`;
      li.append(badge);
    }
    list.append(li);
  });
  seenIds = new Set(recent.map((entry) => entry.id));
  const more = el("list-more");
  more.hidden = recent.length <= LIST_ROWS;
  more.textContent = expanded ? "ver menos" : `ver todos (${recent.length})`;
}

function renderTeam(today, todayCups) {
  const people = new Map();
  const slot = (who) => {
    const name = String(who || "").trim() || "sem nome";
    const key = name.toLowerCase();
    if (!people.has(key)) people.set(key, { who: name, brews: 0, cups: 0 });
    return people.get(key);
  };
  for (const entry of today) slot(entry.who).brews += 1;
  for (const cup of todayCups) slot(cup.who).cups += 1;

  const rows = [...people.values()].sort(
    (a, b) => b.brews - a.brews || b.cups - a.cups || a.who.localeCompare(b.who),
  );
  const box = el("team");
  box.textContent = "";
  document.querySelector(".team-legend").hidden = rows.length === 0;
  if (rows.length === 0) {
    box.append(node("li", "empty", "Ninguém registrou nada hoje ainda."));
    return;
  }
  for (const row of rows.slice(0, TEAM_ROWS)) {
    const li = node("li");
    const avatar = node("span", "avatar", row.who.charAt(0).toUpperCase());
    avatar.style.setProperty("--h", String(hueFor(row.who)));
    const who = node("span", "who", row.who);
    if (Cafe.sameName(row.who, config.name)) who.append(" ", node("em", "", "(você)"));
    const brews = node("span", `count count--brew${row.brews === 0 ? " zero" : ""}`);
    brews.append(icon(ICON_BREW), String(row.brews));
    const cups = node("span", `count count--cup${row.cups === 0 ? " zero" : ""}`);
    cups.append(icon(ICON_CUP), String(row.cups));
    li.append(avatar, who, brews, cups);
    li.title = `${row.who}: fez ${row.brews}, tomou ${row.cups}`;
    box.append(li);
  }
  if (rows.length > TEAM_ROWS) {
    const rest = rows.length - TEAM_ROWS;
    box.append(node("li", "more-people", `+ ${rest} ${rest === 1 ? "pessoa" : "pessoas"} — veja no site`));
  }
}

function selectTab(next) {
  tab = next === "team" ? "team" : "today";
  el("tab-today").setAttribute("aria-selected", String(tab === "today"));
  el("tab-team").setAttribute("aria-selected", String(tab === "team"));
  el("panel-today").hidden = tab !== "today";
  el("panel-team").hidden = tab !== "team";
}

/* --------------------------------- nota --------------------------------- */

function pendingCup() {
  if (!pendingRate?.id || Date.now() > Number(pendingRate.until || 0)) return null;
  return pendingRate;
}

function renderRate(entries, cups) {
  const pending = pendingCup();
  const card = el("rate-card");
  if (!pending) {
    card.hidden = true;
    document.body.classList.remove("sheet-open");
    return;
  }
  const cup = cups.find((item) => item.id === pending.id);
  const brew = cup?.brewId ? entries.find((entry) => entry.id === cup.brewId) : null;
  el("rate-brew").textContent = brew
    ? `Feita das ${Cafe.timeLabel(brew.ts)}${brew.who ? ` por ${brew.who}` : ""}`
    : "A xícara que você acabou de tomar";
  paintStars(cup?.rating || 0);
  card.hidden = false;
  document.body.classList.add("sheet-open");
}

function paintStars(value) {
  for (const button of el("stars").querySelectorAll("button")) {
    const rating = Number(button.dataset.rating);
    button.classList.toggle("on", rating <= value);
    button.setAttribute("aria-checked", rating === value ? "true" : "false");
  }
  el("stars-label").textContent = value ? Cafe.RATING_LABELS[value] : "toque numa estrela";
}

/* --------------------------------- nome --------------------------------- */

function renderNameBox(entries, cups) {
  const box = el("namebox");
  // enquanto pede o nome, a lista sai de cena (o popup cabe nos 600 px do Chrome)
  el("feed").hidden = !config.name;
  if (config.name) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  const chips = el("name-chips");
  chips.textContent = "";
  for (const name of Cafe.knownNames(entries, cups).slice(0, 8)) {
    const chip = node("button", "chip", name);
    chip.type = "button";
    chip.addEventListener("click", () => void saveName(name));
    chips.append(chip);
  }
  el("name-input").placeholder = chips.childElementCount > 0 ? "Outro nome" : "Seu nome";
}

async function saveName(value) {
  const name = String(value || "").trim().slice(0, 20);
  if (!name) {
    el("name-input").focus();
    return;
  }
  await api.storage.local.set({ name });
  toast(`Pronto, ${name}! ☕`);
}

function requireName() {
  if (config.name) return true;
  el("namebox").hidden = false;
  el("name-input").focus();
  toast("Escolha seu nome antes — é ele que aparece para a equipe.", "error");
  return false;
}

/* -------------------------------- desenho -------------------------------- */

function render() {
  if (!snapshot) return;
  const now = Date.now();
  const entries = snapshot.entries;
  const hasCups = Array.isArray(snapshot.cups);
  const cups = snapshot.cups || [];
  const today = entries.filter((entry) => Cafe.sameDay(entry.ts, now));
  const todayCups = cups.filter((cup) => Cafe.sameDay(cup.ts, now));
  const mine = todayCups.filter((cup) => Cafe.sameName(cup.who, config.name));
  const brewStats = Cafe.statsByBrew(cups);

  renderNameBox(entries, cups);
  renderHero(entries, cups, hasCups, brewStats, now);
  renderStats(today, todayCups, mine, hasCups);
  renderRate(entries, cups);
  renderTimeline(today, brewStats, now);
  renderTeam(today, todayCups);

  el("drink").hidden = !hasCups;
  el("actions").classList.toggle("single", !hasCups);

  if (snapshot.storage === "none") {
    showError("O site está em modo local, então a extensão não vê os mesmos dados. Configure o Redis no projeto (veja o README).");
  } else if (syncError) {
    showError(syncError.message);
  } else {
    showError("");
  }
  renderLive();
}

function skeleton() {
  for (const id of ["timeline", "team"]) {
    const box = el(id);
    box.textContent = "";
    for (let i = 0; i < 3; i++) {
      const li = node("li", "skeleton-row");
      li.append(node("span", "skeleton"));
      box.append(li);
    }
  }
}

/* ------------------------------ sincronização ------------------------------ */

async function requestSync(force = true) {
  const button = el("refresh");
  button.classList.add("spinning");
  try {
    const reply = await Cafe.send({ type: "cafe:sync", force });
    if (!reply) {
      // background indisponível (ex.: recarregando): busca direto
      try {
        const fresh = await Cafe.fetchSnapshot(config.baseUrl);
        await api.storage.local.set({ snapshot: fresh, syncError: null });
      } catch (error) {
        await api.storage.local.set({
          syncError: { message: Cafe.networkMessage(error, "Não foi possível falar com o site"), at: Date.now() },
        });
      }
    }
  } finally {
    button.classList.remove("spinning");
  }
}

/** Snapshot novo chegou: avisa de cafés de outras pessoas que acabaram de sair. */
function announceArrivals(previous, next) {
  if (!previous || !next) return;
  const known = new Set(previous.entries.map((entry) => entry.id));
  const arrived = next.entries.filter(
    (entry) =>
      !known.has(entry.id) &&
      Date.now() - entry.ts < 10 * 60_000 &&
      entry.who &&
      !Cafe.sameName(entry.who, config.name),
  );
  if (arrived.length > 0) {
    const last = arrived[arrived.length - 1];
    toast(`${last.who} acabou de passar café ☕`);
    bumpHero();
  }
}

/* --------------------------------- ações --------------------------------- */

async function register() {
  if (!requireName()) return;
  setBusy("register", true);
  try {
    const data = await Cafe.post(config.baseUrl, "/api/entries", { who: config.name });
    const entry = data?.entry;
    if (!entry) throw new Error("o site está sem banco compartilhado");
    // otimista: aparece antes da próxima busca
    snapshot = { ...snapshot, entries: [...snapshot.entries, entry] };
    render();
    bumpHero();
    toast(`Café das ${Cafe.timeLabel(entry.ts)} registrado. Valeu! ☕`);
    void requestSync(true);
  } catch (error) {
    toast(Cafe.networkMessage(error, "Não deu para registrar"), "error");
  } finally {
    setBusy("register", false);
  }
}

async function drink() {
  if (!requireName()) return;
  setBusy("drink", true);
  try {
    const data = await Cafe.post(config.baseUrl, "/api/cups", { who: config.name });
    const cup = data?.cup;
    if (!cup) throw new Error("o site está sem banco compartilhado");
    pendingRate = { id: cup.id, until: Date.now() + Cafe.RATE_WINDOW_MS };
    await api.storage.local.set({ pendingRate });
    snapshot = { ...snapshot, cups: [...(snapshot.cups || []), cup] };
    render();
    toast("Xícara contada. Como estava o café?");
    void requestSync(true);
  } catch (error) {
    toast(Cafe.networkMessage(error, "Não deu para registrar a xícara"), "error");
  } finally {
    setBusy("drink", false);
  }
}

async function rate(value) {
  const pending = pendingCup();
  if (!pending) return;
  const current = (snapshot?.cups || []).find((cup) => cup.id === pending.id);
  // tocar de novo na mesma nota limpa a nota
  const next = current && current.rating === value ? null : value;
  paintStars(next || 0);
  try {
    await Cafe.post(
      config.baseUrl,
      `/api/cups?id=${encodeURIComponent(pending.id)}`,
      { rating: next },
      "PATCH",
    );
    if (snapshot?.cups) {
      snapshot = {
        ...snapshot,
        cups: snapshot.cups.map((cup) =>
          cup.id === pending.id ? { ...cup, rating: next || undefined } : cup,
        ),
      };
    }
    if (next) {
      pendingRate = null;
      await api.storage.local.set({ pendingRate: null });
      toast(`Nota ${next} (${Cafe.RATING_LABELS[next]}) registrada. Valeu!`);
    }
    render();
    void requestSync(true);
  } catch (error) {
    toast(Cafe.networkMessage(error, "Não deu para salvar a nota"), "error");
  }
}

/* ------------------------------ primeira vez ------------------------------ */

/** Se o zip veio do site, o endereço está em config.json. */
async function tryBakedConfig() {
  try {
    const res = await fetch(api.runtime.getURL("config.json"), { cache: "no-store" });
    if (!res.ok) return false;
    const base = Cafe.normalizeBase((await res.json())?.baseUrl);
    if (!Cafe.isHttpUrl(base)) return false;
    await api.storage.local.set({ baseUrl: base });
    return true;
  } catch {
    return false;
  }
}

/** Procura uma aba aberta com o site (pelo título da página). */
async function detectSiteTab() {
  try {
    const tabs = await api.tabs.query({});
    const found = tabs.find(
      (item) => /^https?:/.test(item.url || "") && /Café da Firma/i.test(item.title || ""),
    );
    if (!found) return;
    const origin = Cafe.originOf(found.url);
    el("setup-found-url").textContent = origin;
    el("setup-use").dataset.url = origin;
    el("setup-found").hidden = false;
    el("setup-url").value = origin;
  } catch {
    /* sem acesso às abas */
  }
}

/**
 * Conecta a um endereço. O pedido de permissão (Firefox) precisa sair dentro
 * do clique, sem `await` antes — por isso esta função não é async no início.
 */
function connect(raw) {
  const base = Cafe.normalizeBase(raw);
  const errorBox = el("setup-error");
  errorBox.hidden = true;
  if (!Cafe.isHttpUrl(base)) {
    errorBox.textContent = "Use um endereço começando com https:// (ou http://).";
    errorBox.hidden = false;
    return;
  }
  const pattern = Cafe.originPattern(base);
  const asked = api.permissions?.request
    ? Promise.resolve(api.permissions.request({ origins: [pattern] })).catch(() => true)
    : Promise.resolve(true);

  void asked.then(async (granted) => {
    if (!granted) {
      errorBox.textContent = "Sem a permissão a extensão não consegue falar com o site.";
      errorBox.hidden = false;
      return;
    }
    try {
      const res = await fetch(`${base}/api/entries?days=1`, { cache: "no-store" });
      const data = res.ok ? await res.json() : null;
      if (!Array.isArray(data?.entries)) throw new Error(res.ok ? "resposta inesperada" : `HTTP ${res.status}`);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      errorBox.textContent = `Não encontrei o Café da Firma em ${base} (${detail}).`;
      errorBox.hidden = false;
      return;
    }
    await api.storage.local.set({ baseUrl: base });
  });
}

/* --------------------------------- início --------------------------------- */

async function boot() {
  config = await Cafe.getConfig();
  ({ live, syncError, pendingRate } = await api.storage.local.get({
    live: null,
    syncError: null,
    pendingRate: null,
  }));
  const { popupTab } = await api.storage.local.get({ popupTab: "today" });
  selectTab(popupTab);
  renderDate();

  if (!config.baseUrl && (await tryBakedConfig())) config = await Cafe.getConfig();
  renderLive();

  if (!config.baseUrl) {
    showScreen("setup");
    void detectSiteTab();
    return;
  }
  el("open-site").href = config.baseUrl;

  if (!(await Cafe.hasHostAccess(config.baseUrl))) {
    showScreen("grant");
    return;
  }
  showScreen("content");

  snapshot = await Cafe.readSnapshot(config.baseUrl);
  if (snapshot) render();
  else skeleton();

  if (!snapshot || Date.now() - snapshot.at > FRESH_ON_OPEN_MS) void requestSync(true);
}

/* -------------------------------- eventos -------------------------------- */

api.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes.baseUrl) {
    snapshot = null;
    seenIds = null;
    void boot();
    return;
  }
  if (changes.live) live = changes.live.newValue || null;
  if (changes.syncError) syncError = changes.syncError.newValue || null;
  if (changes.pendingRate) pendingRate = changes.pendingRate.newValue || null;

  const configKeys = ["name", "cupGoal", "remindMin", "afternoonMin", "watchMin"];
  const reconfig = configKeys.some((key) => key in changes);

  const apply = () => {
    if (changes.snapshot?.newValue && changes.snapshot.newValue.base === config.baseUrl) {
      announceArrivals(snapshot, changes.snapshot.newValue);
      snapshot = changes.snapshot.newValue;
    }
    if (snapshot) render();
    else renderLive();
  };
  if (reconfig) {
    void Cafe.getConfig().then((next) => {
      config = next;
      apply();
    });
  } else {
    apply();
  }
});

el("register").addEventListener("click", () => void register());
el("drink").addEventListener("click", () => void drink());
el("stars").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-rating]");
  if (button) void rate(Number(button.dataset.rating));
});
el("rate-close").addEventListener("click", async () => {
  pendingRate = null;
  await api.storage.local.set({ pendingRate: null });
  el("rate-card").hidden = true;
  document.body.classList.remove("sheet-open");
});
el("refresh").addEventListener("click", () => void requestSync(true));
el("list-more").addEventListener("click", () => {
  expanded = !expanded;
  render();
});
el("tab-today").addEventListener("click", () => {
  selectTab("today");
  void api.storage.local.set({ popupTab: "today" });
});
el("tab-team").addEventListener("click", () => {
  selectTab("team");
  void api.storage.local.set({ popupTab: "team" });
});
el("open-options").addEventListener("click", () => api.runtime.openOptionsPage?.());

el("setup-form").addEventListener("submit", (event) => {
  event.preventDefault();
  connect(el("setup-url").value);
});
el("setup-use").addEventListener("click", (event) => connect(event.currentTarget.dataset.url));

el("name-form").addEventListener("submit", (event) => {
  event.preventDefault();
  void saveName(el("name-input").value);
});

el("grant-btn").addEventListener("click", () => {
  const pattern = Cafe.originPattern(config.baseUrl);
  if (!pattern || !api.permissions?.request) {
    showError("Abra about:addons → Café da Firma → Permissões e libere o acesso ao site.");
    return;
  }
  api.permissions
    .request({ origins: [pattern] })
    .then((granted) => {
      if (granted) return boot();
      showError("Permissão não concedida. Sem ela a extensão não consegue falar com o site.");
    })
    .catch(() => showError("Não foi possível pedir a permissão. Use about:addons → Permissões."));
});

// relógio: "há 12 min", anel e lembrete andam sozinhos com o painel aberto
setInterval(() => {
  renderDate();
  if (snapshot) render();
}, 30_000);

// sem push (Firefox, Chromium sem serviços do Google), o painel aberto confere sozinho
setInterval(async () => {
  if (!snapshot || !config.baseUrl || (live?.mode === "push" && live.ok)) return;
  try {
    const rev = await Cafe.fetchRevision(config.baseUrl);
    if (rev !== null && rev !== snapshot.rev) void requestSync(true);
  } catch {
    /* a próxima conferência tenta de novo */
  }
}, OPEN_POLL_MS);

void boot();
