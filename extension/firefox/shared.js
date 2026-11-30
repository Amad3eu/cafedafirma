/* Café da Firma — funções compartilhadas pelo background, popup e opções.
 * Carregado com <script> nas páginas, `importScripts` no service worker do
 * Chrome e pela lista `background.scripts` no Firefox. */
const Cafe = (() => {
  const api = globalThis.browser ?? globalThis.chrome;
  // o Chrome recente também expõe `browser`; só o Firefox tem getBrowserInfo
  const isFirefox = typeof globalThis.browser?.runtime?.getBrowserInfo === "function";

  /** Preferências (storage.local). */
  const DEFAULTS = {
    baseUrl: "",
    name: "",
    remindMin: 180, // lembrete da manhã (antes das 13h)
    afternoonMin: 240, // lembrete da tarde (a partir das 13h)
    firstAt: 8, // "primeiro café do dia" a partir desta hora (-1 = desligado)
    watchMin: 1, // sem push: confere a revisão a cada N minutos
    teamNotify: true,
    clickAction: "popup", // "popup" | "register"
    cupGoal: 4, // meta de xícaras por dia (0 = sem meta)
  };

  /** Quantos dias o painel e o background mantêm em cache. */
  const HISTORY_DAYS = 30;
  /** Por quanto tempo a pergunta "como estava o café?" fica disponível. */
  const RATE_WINDOW_MS = 30 * 60 * 1000;
  const RATING_LABELS = { 1: "ruim", 2: "fraco", 3: "ok", 4: "bom", 5: "ótimo" };

  /* ------------------------------ endereço ------------------------------ */

  function normalizeBase(url) {
    return String(url || "")
      .trim()
      .replace(/\/+$/, "");
  }

  function isHttpUrl(url) {
    try {
      const parsed = new URL(url);
      return parsed.protocol === "http:" || parsed.protocol === "https:";
    } catch {
      return false;
    }
  }

  /** "https://site.com/*" a partir da URL base configurada. */
  function originPattern(baseUrl) {
    try {
      const parsed = new URL(baseUrl);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
      return `${parsed.origin}/*`;
    } catch {
      return null;
    }
  }

  function originOf(url) {
    try {
      return new URL(url).origin;
    } catch {
      return "";
    }
  }

  /**
   * Firefox (MV3) não concede permissão de host na instalação; sem ela o
   * fetch para o site falha como erro de CORS.
   */
  async function hasHostAccess(baseUrl) {
    const pattern = originPattern(baseUrl);
    if (!pattern) return false;
    if (!api.permissions?.contains) return true;
    try {
      return await api.permissions.contains({ origins: [pattern] });
    } catch {
      return true;
    }
  }

  async function getConfig() {
    const stored = await api.storage.local.get(DEFAULTS);
    const num = (value, fallback) =>
      Number.isFinite(Number(value)) && value !== "" && value !== null ? Number(value) : fallback;
    return {
      baseUrl: normalizeBase(stored.baseUrl),
      name: String(stored.name || "").trim(),
      remindMin: num(stored.remindMin, DEFAULTS.remindMin) || DEFAULTS.remindMin,
      afternoonMin: num(stored.afternoonMin, DEFAULTS.afternoonMin) || DEFAULTS.afternoonMin,
      firstAt: num(stored.firstAt, DEFAULTS.firstAt),
      watchMin: Math.max(1, num(stored.watchMin, DEFAULTS.watchMin) || DEFAULTS.watchMin),
      teamNotify: stored.teamNotify !== false,
      clickAction: stored.clickAction === "register" ? "register" : "popup",
      cupGoal: Math.max(0, num(stored.cupGoal, DEFAULTS.cupGoal)),
    };
  }

  /* ------------------------------- tempo -------------------------------- */

  const pad = (n) => String(n).padStart(2, "0");

  function timeLabel(ts) {
    const d = new Date(ts);
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function sameDay(a, b) {
    const da = new Date(a);
    const db = new Date(b);
    return (
      da.getFullYear() === db.getFullYear() &&
      da.getMonth() === db.getMonth() &&
      da.getDate() === db.getDate()
    );
  }

  function dayKey(ts) {
    const d = new Date(ts);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  /** "agora", "há 12 min", "há 2 h 5 min", "ontem", "há 3 dias" */
  function relative(ts, now = Date.now()) {
    const minutes = Math.floor((now - ts) / 60000);
    if (minutes < 1) return "agora";
    if (minutes < 60) return `há ${minutes} min`;
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    if (hours < 24) return rest === 0 ? `há ${hours} h` : `há ${hours} h ${rest} min`;
    const days = Math.floor(hours / 24);
    return days === 1 ? "ontem" : `há ${days} dias`;
  }

  /** Idade compacta para o anel: { value: "42", unit: "min" } ou { value: "1h20", unit: "" }. */
  function ageParts(ms) {
    const minutes = Math.max(0, Math.floor(ms / 60000));
    if (minutes < 1) return { value: "agora", unit: "" };
    if (minutes < 60) return { value: String(minutes), unit: "min" };
    const hours = Math.floor(minutes / 60);
    if (hours >= 10) return { value: `${hours}h`, unit: "" };
    const rest = minutes % 60;
    return { value: rest ? `${hours}h${pad(rest)}` : `${hours}h`, unit: "" };
  }

  /** "45 min", "3h", "1h30" */
  function duration(minutes) {
    if (minutes < 60) return `${minutes} min`;
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return m === 0 ? `${h}h` : `${h}h${pad(m)}`;
  }

  /** Intervalo do lembrete que vale agora (manhã x tarde). */
  function intervalFor(config, now = Date.now()) {
    return new Date(now).getHours() >= 13 ? config.afternoonMin : config.remindMin;
  }

  /* ------------------------------- pessoas ------------------------------- */

  function sameName(a, b) {
    const na = String(a || "").trim().toLowerCase();
    return na.length > 0 && na === String(b || "").trim().toLowerCase();
  }

  function ratingText(avg) {
    return avg === null || avg === undefined ? "—" : avg.toFixed(1).replace(".", ",");
  }

  /** Nomes que aparecem no histórico, do mais frequente ao menos. */
  function knownNames(entries, cups) {
    const counts = new Map();
    for (const item of [...entries, ...(cups || [])]) {
      const who = String(item.who || "").trim();
      if (!who) continue;
      const key = who.toLowerCase();
      const slot = counts.get(key) || { who, n: 0 };
      slot.n += 1;
      counts.set(key, slot);
    }
    return [...counts.values()].sort((a, b) => b.n - a.n).map((slot) => slot.who);
  }

  /** xícaras + nota média por feita (chave = id da feita) */
  function statsByBrew(cups) {
    const map = new Map();
    for (const cup of cups || []) {
      if (!cup.brewId) continue;
      const slot = map.get(cup.brewId) || { cups: 0, sum: 0, ratings: 0 };
      slot.cups += 1;
      if (cup.rating) {
        slot.sum += cup.rating;
        slot.ratings += 1;
      }
      map.set(cup.brewId, slot);
    }
    for (const slot of map.values()) slot.avg = slot.ratings ? slot.sum / slot.ratings : null;
    return map;
  }

  /**
   * Rodízio justo (mesma conta do site, lib/stats.ts): quem tomou mais xícaras
   * do que as próprias feitas renderam vai para a frente da fila.
   */
  function nextBrewer(entries, cups) {
    if (entries.length === 0) return null;
    const ids = new Set(entries.map((entry) => entry.id));
    const linked = cups.filter((cup) => cup.brewId && ids.has(cup.brewId)).length;
    const perBrew = Math.max(1, linked / entries.length);

    const people = new Map();
    const slot = (who) => {
      const key = String(who || "").trim().toLowerCase();
      if (!key) return null;
      if (!people.has(key)) {
        people.set(key, { who: String(who).trim(), brews: 0, cups: 0, lastBrewTs: null });
      }
      return people.get(key);
    };
    for (const entry of entries) {
      const item = slot(entry.who);
      if (!item) continue;
      item.brews += 1;
      if (item.lastBrewTs === null || entry.ts > item.lastBrewTs) item.lastBrewTs = entry.ts;
    }
    for (const cup of cups) {
      const item = slot(cup.who);
      if (item) item.cups += 1;
    }
    const list = [...people.values()].map((item) => ({
      ...item,
      debt: item.cups - item.brews * perBrew,
    }));
    list.sort(
      (a, b) =>
        b.debt - a.debt ||
        (a.lastBrewTs ?? -Infinity) - (b.lastBrewTs ?? -Infinity) ||
        a.who.localeCompare(b.who),
    );
    return list.find((item) => item.debt > 0.5) || null;
  }

  /* -------------------------------- dados -------------------------------- */

  /**
   * Feitas e xícaras dos últimos 30 dias numa requisição só. `rev` é a
   * revisão do servidor (sobe a cada escrita); servidores antigos não mandam.
   */
  async function fetchSnapshot(baseUrl) {
    const res = await fetch(`${baseUrl}/api/entries?days=${HISTORY_DAYS}&cups=1`, {
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return {
      base: baseUrl,
      at: Date.now(),
      rev: Number.isFinite(Number(data.rev)) ? Number(data.rev) : null,
      storage: data.storage || "unknown",
      entries: Array.isArray(data.entries) ? data.entries : [],
      // servidor antigo (sem /api/cups) não manda `cups`: a parte de consumo some
      cups: Array.isArray(data.cups) ? data.cups : null,
    };
  }

  /** Só a revisão (uma leitura). `null` se o site não tem a rota. */
  async function fetchRevision(baseUrl) {
    const res = await fetch(`${baseUrl}/api/rev`, { cache: "no-store" });
    if (!res.ok) return null;
    const data = await res.json();
    return Number.isFinite(Number(data.rev)) ? Number(data.rev) : null;
  }

  async function readSnapshot(baseUrl) {
    const { snapshot } = await api.storage.local.get({ snapshot: null });
    if (!snapshot || typeof snapshot !== "object" || snapshot.base !== baseUrl) return null;
    if (!Array.isArray(snapshot.entries)) return null;
    return snapshot;
  }

  function saveSnapshot(snapshot) {
    return api.storage.local.set({ snapshot });
  }

  /** Erros de rede/CORS viram uma frase só. */
  function networkMessage(error, fallback) {
    const detail = error instanceof Error ? error.message : String(error);
    return /Failed to fetch|NetworkError|CORS|Load failed/i.test(detail)
      ? "Sem acesso ao site. Confira o endereço ou libere o acesso nas configurações."
      : `${fallback} (${detail}).`;
  }

  /** runtime.sendMessage que nunca rejeita (sem destinatário = `null`). */
  async function send(message) {
    try {
      return (await api.runtime.sendMessage(message)) ?? null;
    } catch {
      return null;
    }
  }

  async function post(baseUrl, path, body, method = "POST") {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  return {
    api,
    isFirefox,
    DEFAULTS,
    HISTORY_DAYS,
    RATE_WINDOW_MS,
    RATING_LABELS,
    normalizeBase,
    isHttpUrl,
    originPattern,
    originOf,
    hasHostAccess,
    getConfig,
    pad,
    timeLabel,
    sameDay,
    dayKey,
    relative,
    ageParts,
    duration,
    intervalFor,
    sameName,
    ratingText,
    knownNames,
    statsByBrew,
    nextBrewer,
    fetchSnapshot,
    fetchRevision,
    readSnapshot,
    saveSnapshot,
    networkMessage,
    send,
    post,
  };
})();
