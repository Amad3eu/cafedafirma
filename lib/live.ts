/**
 * Atualização na hora entre abas do site e a extensão do mesmo navegador.
 *
 * - Entre abas do site: `BroadcastChannel` (mesma origem).
 * - Com a extensão: `window.postMessage` com a ponte (`extension/.../bridge.js`),
 *   um content script que a extensão injeta só nas páginas deste site.
 *
 * A extensão, por sua vez, recebe push do servidor quando alguém de outro
 * lugar grava algo, e repassa às abas abertas por essa mesma ponte.
 */

/** Mensagens que a página manda para a ponte. */
export const FROM_SITE = "cafe-da-firma:site";
/** Mensagens que a ponte manda para a página. */
export const FROM_EXT = "cafe-da-firma:ext";
const CHANNEL = "cafe-da-firma";

export type ExtensionInfo = {
  /** nome configurado na extensão */
  name: string;
  /** a extensão recebe push do servidor (Chrome/Edge) */
  live: boolean;
  version: string;
};

export type LiveEvent =
  | { kind: "changed"; rev: number | null; from: "tab" | "extension" }
  | { kind: "extension"; info: ExtensionInfo }
  | { kind: "name"; name: string };

let channel: BroadcastChannel | null = null;

function getChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === "undefined") return null;
  channel ??= new BroadcastChannel(CHANNEL);
  return channel;
}

function toBridge(message: Record<string, unknown>) {
  if (typeof window === "undefined") return;
  window.postMessage({ source: FROM_SITE, ...message }, window.location.origin);
}

function toRev(value: unknown): number | null {
  const rev = Number(value);
  return value !== null && value !== undefined && Number.isFinite(rev) ? rev : null;
}

/** Algo foi gravado aqui: as outras abas e a extensão buscam na hora. */
export function announceLocalChange(): void {
  if (typeof window === "undefined") return;
  try {
    getChannel()?.postMessage({ type: "changed" });
  } catch {
    /* canal fechado */
  }
  toBridge({ type: "changed" });
}

/** Nome mudou no site: a extensão deste navegador acompanha. */
export function announceName(name: string): void {
  if (name.trim()) toBridge({ type: "name", name: name.trim() });
}

/**
 * Escuta outras abas e a extensão. `getName` informa o nome atual do site
 * no "olá" para a ponte (a extensão sem nome adota o do site).
 */
export function subscribeLive(
  handler: (event: LiveEvent) => void,
  getName: () => string,
): () => void {
  if (typeof window === "undefined") return () => undefined;

  const hello = () => toBridge({ type: "hello", name: getName() });

  const onMessage = (event: MessageEvent) => {
    if (event.source !== window || event.origin !== window.location.origin) return;
    const data = event.data as Record<string, unknown> | null;
    if (!data || typeof data !== "object" || data.source !== FROM_EXT) return;
    if (data.type === "ready") hello();
    else if (data.type === "hello") {
      handler({
        kind: "extension",
        info: {
          name: typeof data.name === "string" ? data.name : "",
          live: data.live === true,
          version: typeof data.version === "string" ? data.version : "",
        },
      });
    } else if (data.type === "changed") {
      handler({ kind: "changed", rev: toRev(data.rev), from: "extension" });
    } else if (data.type === "name" && typeof data.name === "string" && data.name.trim()) {
      handler({ kind: "name", name: data.name.trim() });
    }
  };

  const onChannel = (event: MessageEvent) => {
    if ((event.data as { type?: string } | null)?.type === "changed") {
      handler({ kind: "changed", rev: null, from: "tab" });
    }
  };

  window.addEventListener("message", onMessage);
  const ch = getChannel();
  ch?.addEventListener("message", onChannel);
  // a ponte pode ter carregado antes desta página montar
  hello();

  return () => {
    window.removeEventListener("message", onMessage);
    ch?.removeEventListener("message", onChannel);
  };
}
