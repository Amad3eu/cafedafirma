/* Café da Firma — configurações. Tudo é salvo na hora (sem botão "Salvar"). */
const api = Cafe.api;
const el = (id) => document.getElementById(id);

/* ------------------------------- retorno ------------------------------- */

let savedTimer = null;
function flashSaved() {
  const badge = el("saved");
  badge.hidden = false;
  clearTimeout(savedTimer);
  savedTimer = setTimeout(() => {
    badge.hidden = true;
  }, 1800);
}

async function save(patch) {
  await api.storage.local.set(patch);
  flashSaved();
}

let toastTimer = null;
function toast(text, kind = "ok") {
  const box = el("toast");
  box.textContent = text;
  box.dataset.kind = kind;
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    box.hidden = true;
  }, 5000);
}

/* --------------------------- controles segmentados --------------------------- */

function paintSeg(id, value) {
  for (const button of el(id).querySelectorAll("button[data-value]")) {
    button.setAttribute("role", "radio");
    button.setAttribute("aria-checked", String(button.dataset.value === String(value)));
  }
}

function onSeg(id, handler) {
  el(id).addEventListener("click", (event) => {
    const button = event.target.closest("button[data-value]");
    if (!button) return;
    paintSeg(id, button.dataset.value);
    handler(button.dataset.value);
  });
}

/* -------------------------------- conexão -------------------------------- */

function setConn(state, text, detail) {
  el("conn").dataset.state = state;
  el("conn-text").textContent = text;
  el("conn-detail").textContent = detail || " ";
}

let checkSeq = 0;

async function checkConnection(base) {
  const seq = ++checkSeq;
  el("baseUrl").classList.remove("invalid");
  if (!base) {
    el("grant").hidden = true;
    setConn("idle", "não configurado", "Cole o endereço do site, ex.: https://cafedafirma.vercel.app");
    return;
  }
  if (!Cafe.isHttpUrl(base)) {
    el("baseUrl").classList.add("invalid");
    setConn("bad", "endereço inválido", "Use um endereço começando com https:// (ou http://).");
    return;
  }
  const granted = await Cafe.hasHostAccess(base);
  if (seq !== checkSeq) return;
  el("grant").hidden = granted;
  if (!granted) {
    setConn("bad", "sem acesso", "Libere o acesso ao site no botão abaixo.");
    return;
  }

  setConn("checking", "verificando…", "");
  try {
    const res = await fetch(`${base}/api/entries?days=30&cups=1`, { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (!Array.isArray(data.entries)) throw new Error("não parece o Café da Firma");
    if (seq !== checkSeq) return;
    const today = data.entries.filter((entry) => Cafe.sameDay(entry.ts, Date.now())).length;
    const cups = Array.isArray(data.cups) ? ` · ${data.cups.length} xícaras` : "";
    if (data.storage === "none") {
      setConn(
        "bad",
        "site sem banco",
        "O site está sem Redis: cada navegador vê só o próprio histórico. Veja o README do projeto.",
      );
      return;
    }
    const where = data.storage === "redis" ? "histórico compartilhado" : "arquivo local (desenvolvimento)";
    setConn("ok", "conectado", `${data.entries.length} feitas em 30 dias${cups} · ${today} hoje · ${where}`);
  } catch (error) {
    if (seq !== checkSeq) return;
    const detail = error instanceof Error ? error.message : String(error);
    setConn("bad", "sem conexão", `Não encontrei o Café da Firma nesse endereço (${detail}).`);
  }
}

function renderLive(live, watchMin) {
  const box = el("live-box");
  const retry = el("live-retry");
  const mode = live?.mode || "off";
  box.dataset.state = mode === "push" && live?.ok ? "push" : mode;
  retry.hidden = true;

  if (mode === "push" && live?.ok) {
    el("live-title").textContent = "Ao vivo";
    el("live-detail").textContent =
      "O site avisa a extensão na hora em que alguém registra café, xícara ou nota. Ícone, avisos e painel se atualizam sozinhos.";
    el("watch-help").textContent =
      "Hoje está ao vivo: esta frequência só vale se o aviso do site falhar.";
    return;
  }
  if (mode === "poll") {
    el("live-title").textContent = `Atualiza a cada ${watchMin} min`;
    el("live-detail").textContent = live?.detail
      ? `Sem o modo ao vivo: ${live.detail}.`
      : "Sem o modo ao vivo neste navegador.";
    retry.hidden = Cafe.isFirefox;
  } else {
    el("live-title").textContent = "Modo ao vivo";
    el("live-detail").textContent = "Conecte um site para ativar.";
  }
  el("watch-help").textContent =
    "Cada conferência lê só um número do servidor; o histórico só é baixado quando algo mudou.";
}

/* --------------------------------- início --------------------------------- */

async function restore() {
  const config = await Cafe.getConfig();
  el("baseUrl").value = config.baseUrl;
  el("name").value = config.name;
  el("teamNotify").checked = config.teamNotify;
  el("firstAt").value = String(config.firstAt);
  el("remindMin").value = String(config.remindMin);
  el("afternoonMin").value = String(config.afternoonMin);
  paintSeg("cupGoal", config.cupGoal);
  paintSeg("clickAction", config.clickAction);
  paintSeg("watchMin", config.watchMin);
  el("open-site").href = config.baseUrl || "#";

  const { live } = await api.storage.local.get({ live: null });
  renderLive(live, config.watchMin);
  await checkConnection(config.baseUrl);
}

/* -------------------------------- eventos -------------------------------- */

let urlTimer = null;
async function commitUrl() {
  clearTimeout(urlTimer);
  const base = Cafe.normalizeBase(el("baseUrl").value);
  const { baseUrl: current } = await api.storage.local.get({ baseUrl: "" });
  if (base && !Cafe.isHttpUrl(base)) {
    await checkConnection(base);
    return;
  }
  if (base !== Cafe.normalizeBase(current)) await save({ baseUrl: base });
  el("open-site").href = base || "#";
  await checkConnection(base);
}

el("baseUrl").addEventListener("input", () => {
  clearTimeout(urlTimer);
  urlTimer = setTimeout(() => void commitUrl(), 800);
});
el("baseUrl").addEventListener("change", () => void commitUrl());

let nameTimer = null;
el("name").addEventListener("input", () => {
  clearTimeout(nameTimer);
  nameTimer = setTimeout(() => void save({ name: el("name").value.trim().slice(0, 20) }), 500);
});

el("teamNotify").addEventListener("change", () => void save({ teamNotify: el("teamNotify").checked }));
for (const id of ["firstAt", "remindMin", "afternoonMin"]) {
  el(id).addEventListener("change", () => void save({ [id]: Number(el(id).value) }));
}
onSeg("cupGoal", (value) => void save({ cupGoal: Number(value) }));
onSeg("clickAction", (value) => void save({ clickAction: value === "register" ? "register" : "popup" }));
onSeg("watchMin", (value) => void save({ watchMin: Number(value) }));

// Pedido de permissão tem de sair do clique, sem await antes.
el("grant-btn").addEventListener("click", () => {
  const pattern = Cafe.originPattern(Cafe.normalizeBase(el("baseUrl").value));
  if (!pattern || !api.permissions?.request) {
    toast("Abra about:addons → Café da Firma → Permissões e libere o acesso ao site.", "error");
    return;
  }
  api.permissions
    .request({ origins: [pattern] })
    .then(async (granted) => {
      if (!granted) {
        toast("Permissão não concedida — a extensão não vai conseguir acessar o site.", "error");
        return;
      }
      toast("Acesso liberado ☕");
      await Cafe.send({ type: "cafe:config" });
      await checkConnection(Cafe.normalizeBase(el("baseUrl").value));
    })
    .catch(() => toast("Não foi possível pedir a permissão. Use about:addons → Permissões.", "error"));
});

el("live-retry").addEventListener("click", async () => {
  el("live-retry").disabled = true;
  const live = await Cafe.send({ type: "cafe:live" });
  el("live-retry").disabled = false;
  const config = await Cafe.getConfig();
  renderLive(live, config.watchMin);
  if (live?.mode === "push") toast("Modo ao vivo ativado ⚡");
});

// notificação de teste: confere se o sistema/navegador deixa a extensão avisar
el("test-notify").addEventListener("click", () => {
  if (!api.notifications?.create) {
    toast("Este navegador não expõe a API de notificações.", "error");
    return;
  }
  try {
    const done = api.notifications.create(`cafe-test-${Date.now()}`, {
      type: "basic",
      iconUrl: "icons/icon-128.png",
      title: "Teste — Café da Firma ☕",
      message: "Se você está vendo isto, as notificações da extensão funcionam.",
      priority: 1,
    });
    if (done && typeof done.catch === "function") done.catch(() => {});
    toast("Notificação enviada. Se nada aparecer, confira as permissões do navegador e o “Não perturbe” do sistema.");
  } catch {
    toast("Não foi possível enviar a notificação de teste.", "error");
  }
});

// mudanças vindas de fora (popup, site pela ponte, background)
api.storage.onChanged.addListener(async (changes, area) => {
  if (area !== "local") return;
  if (changes.name && document.activeElement !== el("name")) {
    el("name").value = changes.name.newValue || "";
  }
  if (changes.live || changes.watchMin) {
    const config = await Cafe.getConfig();
    const { live } = await api.storage.local.get({ live: null });
    renderLive(live, config.watchMin);
  }
  if (changes.baseUrl && document.activeElement !== el("baseUrl")) {
    el("baseUrl").value = changes.baseUrl.newValue || "";
    await checkConnection(Cafe.normalizeBase(changes.baseUrl.newValue));
  }
});

void restore();
