/**
 * Web Push mínimo, sem dependências: só o necessário para mandar um "push
 * vazio" (sem conteúdo) assinado com VAPID (RFC 8292).
 *
 * Push vazio não precisa da criptografia de conteúdo (RFC 8291): ele só acorda
 * o service worker da extensão, que busca os dados pela API como sempre. Por
 * isso a inscrição guardada no servidor é apenas o `endpoint`.
 */
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from "node:crypto";

/** Par VAPID em base64url: chave pública "crua" (65 bytes) e o `d` privado (32 bytes). */
export type VapidKeys = { publicKey: string; privateKey: string };

export function toBase64Url(data: Uint8Array): string {
  return Buffer.from(data).toString("base64url");
}

export function fromBase64Url(text: string): Buffer {
  return Buffer.from(text, "base64url");
}

export function generateVapidKeys(): VapidKeys {
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const jwk = privateKey.export({ format: "jwk" });
  if (!jwk.x || !jwk.y || !jwk.d) throw new Error("Falha ao gerar as chaves VAPID.");
  const point = Buffer.concat([Buffer.from([4]), fromBase64Url(jwk.x), fromBase64Url(jwk.y)]);
  return { publicKey: toBase64Url(point), privateKey: jwk.d };
}

function publicJwk(publicKey: string) {
  const point = fromBase64Url(publicKey);
  return {
    kty: "EC",
    crv: "P-256",
    x: toBase64Url(point.subarray(1, 33)),
    y: toBase64Url(point.subarray(33, 65)),
  };
}

function privateKeyObject(keys: VapidKeys) {
  return createPrivateKey({ key: { ...publicJwk(keys.publicKey), d: keys.privateKey }, format: "jwk" });
}

/** Chave pública como objeto do Node (para verificar assinaturas). */
export function vapidPublicKeyObject(publicKey: string) {
  return createPublicKey({ key: publicJwk(publicKey), format: "jwk" });
}

/** Confere formato e se a chave privada corresponde à pública. */
export function isValidVapidKeys(value: unknown): value is VapidKeys {
  if (!value || typeof value !== "object") return false;
  const keys = value as Partial<VapidKeys>;
  if (typeof keys.publicKey !== "string" || typeof keys.privateKey !== "string") return false;
  const point = fromBase64Url(keys.publicKey);
  if (point.length !== 65 || point[0] !== 4) return false;
  if (fromBase64Url(keys.privateKey).length !== 32) return false;
  try {
    // o Node aceita um par trocado sem reclamar: assina e confere de verdade
    const probe = Buffer.from("cafe-da-firma");
    const signature = sign("sha256", probe, privateKeyObject(keys as VapidKeys));
    return verify("sha256", probe, vapidPublicKeyObject(keys.publicKey), signature);
  } catch {
    return false;
  }
}

/**
 * JWT ES256 do VAPID. `aud` é a origem do serviço de push (ex.:
 * https://fcm.googleapis.com); `sub` identifica quem envia (URL ou mailto).
 */
export function vapidJwt(
  audience: string,
  subject: string,
  keys: VapidKeys,
  nowSeconds = Math.floor(Date.now() / 1000),
  ttlSeconds = 12 * 60 * 60,
): string {
  const header = toBase64Url(Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = toBase64Url(
    Buffer.from(JSON.stringify({ aud: audience, exp: nowSeconds + ttlSeconds, sub: subject })),
  );
  const input = `${header}.${claims}`;
  const signature = sign("sha256", Buffer.from(input), {
    key: privateKeyObject(keys),
    dsaEncoding: "ieee-p1363",
  });
  return `${input}.${toBase64Url(signature)}`;
}

/** Cabeçalhos de um push vazio para `endpoint`. */
export function pushHeaders(
  endpoint: string,
  subject: string,
  keys: VapidKeys,
  nowSeconds?: number,
): Record<string, string> {
  const audience = new URL(endpoint).origin;
  return {
    Authorization: `vapid t=${vapidJwt(audience, subject, keys, nowSeconds)}, k=${keys.publicKey}`,
    // aviso de "mudou algo" perde o sentido rápido; quem estava offline
    // confere tudo ao abrir o navegador
    TTL: "60",
    Urgency: "high",
  };
}

/**
 * Serviços de push conhecidos (Chrome, Edge, Firefox, Safari). A API é aberta,
 * então o servidor só aceita inscrições que apontem para eles — assim ninguém
 * usa o site para disparar requisições a endereços arbitrários.
 */
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^android\.googleapis\.com$/,
  /(^|\.)push\.services\.mozilla\.com$/,
  /\.notify\.windows\.com$/,
  /(^|\.)push\.apple\.com$/,
];

export const MAX_ENDPOINT_LENGTH = 2048;

export function isPushEndpoint(value: unknown): value is string {
  if (typeof value !== "string" || value.length > MAX_ENDPOINT_LENGTH) return false;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return false;
    return PUSH_HOSTS.some((pattern) => pattern.test(url.hostname));
  } catch {
    return false;
  }
}
