/**
 * Endereço público do site a partir dos cabeçalhos da requisição (a Vercel e
 * proxies informam o host e o protocolo originais em `x-forwarded-*`).
 */
export function siteOriginFrom(headers: Headers): string {
  const host = headers.get("x-forwarded-host") ?? headers.get("host") ?? "localhost:3000";
  const proto = headers.get("x-forwarded-proto") ?? (/^(localhost|127\.)/.test(host) ? "http" : "https");
  return `${proto.split(",")[0].trim()}://${host.split(",")[0].trim()}`;
}
