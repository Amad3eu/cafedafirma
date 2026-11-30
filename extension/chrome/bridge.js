/* Café da Firma — ponte entre a aba do site e a extensão (content script).
 *
 * Só roda nas páginas do site configurado. Conversa com a página por
 * window.postMessage (mesma origem) e com a extensão por runtime messages:
 *
 *   site → extensão: "hello" (nome do site), "changed" (gravou algo), "name"
 *   extensão → site: "hello" (nome, ao vivo, versão), "changed" (rev), "name"
 */
(() => {
  if (globalThis.__cafeBridge) return;
  globalThis.__cafeBridge = true;

  const api = globalThis.browser ?? globalThis.chrome;
  const FROM_SITE = "cafe-da-firma:site";
  const FROM_EXT = "cafe-da-firma:ext";

  const toPage = (message) =>
    window.postMessage({ source: FROM_EXT, ...message }, window.location.origin);

  const toExtension = async (message) => {
    try {
      return (await api.runtime.sendMessage(message)) ?? null;
    } catch {
      return null; // extensão recarregada: esta ponte ficou órfã
    }
  };

  const hello = async (name) => {
    const reply = await toExtension({ type: "cafe:site-hello", name: name || "" });
    // sem `version` = a extensão recusou (aba de outro site) ou está recarregando
    if (reply?.version) {
      toPage({ type: "hello", name: reply.name || "", live: Boolean(reply.live), version: reply.version });
    }
  };

  window.addEventListener("message", (event) => {
    if (event.source !== window || event.origin !== window.location.origin) return;
    const data = event.data;
    if (!data || typeof data !== "object" || data.source !== FROM_SITE) return;
    if (data.type === "hello") void hello(data.name);
    if (data.type === "changed") void toExtension({ type: "cafe:site-changed", rev: data.rev ?? null });
    if (data.type === "name" && data.name) void toExtension({ type: "cafe:site-name", name: data.name });
  });

  api.runtime.onMessage.addListener((message) => {
    if (message?.type === "cafe:changed") toPage({ type: "changed", rev: message.rev ?? null });
    if (message?.type === "cafe:name") toPage({ type: "name", name: message.name || "" });
  });

  // avisa a página que a ponte existe; ela responde com "hello" e o próprio nome
  toPage({ type: "ready" });
})();
