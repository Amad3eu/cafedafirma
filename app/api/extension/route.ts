import { readFile } from "node:fs/promises";
import path from "node:path";
import { siteOriginFrom } from "@/lib/site";
import { addFileToZip } from "@/lib/zip";

export const dynamic = "force-dynamic";

const FILES = {
  chrome: "extensao-cafe-chrome.zip",
  firefox: "extensao-cafe-firefox.zip",
} as const;

type Browser = keyof typeof FILES;

/** Lê o zip de `public/`; na Vercel, se não veio no pacote da função, busca pela URL. */
async function loadZip(browser: Browser, request: Request): Promise<Buffer | null> {
  try {
    return await readFile(path.join(process.cwd(), "public", FILES[browser]));
  } catch {
    const res = await fetch(new URL(`/${FILES[browser]}`, request.url), { cache: "no-store" });
    return res.ok ? Buffer.from(await res.arrayBuffer()) : null;
  }
}

/**
 * GET /api/extension?browser=chrome|firefox
 * A extensão já conectada a este site: o mesmo zip de `public/` com um
 * `config.json` contendo o endereço. Ao instalar, a extensão lê esse arquivo
 * e dispensa o passo de colar a URL nas opções.
 */
export async function GET(request: Request) {
  const browser: Browser =
    new URL(request.url).searchParams.get("browser") === "firefox" ? "firefox" : "chrome";
  const zip = await loadZip(browser, request);
  if (!zip) return new Response("Pacote da extensão não encontrado.", { status: 404 });

  const origin = siteOriginFrom(request.headers);
  const config = Buffer.from(`${JSON.stringify({ baseUrl: origin }, null, 2)}\n`, "utf8");
  const body = addFileToZip(zip, "config.json", config);

  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="cafe-da-firma-${browser}.zip"`,
      "Cache-Control": "no-store",
    },
  });
}
