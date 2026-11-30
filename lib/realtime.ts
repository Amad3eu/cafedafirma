/**
 * "Ao vivo": avisa as extensões inscritas sempre que algo muda.
 *
 * Fluxo: uma rota grava → chama `announceChange()` → depois que a resposta já
 * saiu (`after`), o servidor manda um push vazio para cada inscrição. O push
 * acorda o service worker da extensão, que busca os dados e atualiza o ícone,
 * as notificações e as abas abertas do site.
 *
 * Sem configuração: as chaves VAPID vêm de `VAPID_PUBLIC_KEY` /
 * `VAPID_PRIVATE_KEY` se existirem; senão são geradas uma vez e guardadas no
 * próprio banco (`cafe:vapid`).
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import { after } from "next/server";
import { REPO_URL } from "./constants";
import { redisBatch, redisCommand } from "./redis";
import { storageKind } from "./store";
import {
  type VapidKeys,
  generateVapidKeys,
  isPushEndpoint,
  isValidVapidKeys,
  pushHeaders,
} from "./webpush";

export const REALTIME_KEYS = {
  vapid: "cafe:vapid",
  push: "cafe:push",
} as const;

/** Teto de inscrições guardadas (uma por navegador com a extensão). */
export const MAX_SUBSCRIPTIONS = 200;

const DATA_DIR = path.join(process.cwd(), "data");
const VAPID_FILE = path.join(DATA_DIR, "vapid.json");
const PUSH_FILE = path.join(DATA_DIR, "push.json");

export type PushRecord = {
  endpoint: string;
  /** nome configurado na extensão, só para diagnóstico */
  who?: string;
  /** "chrome", "edge"... informado pela extensão */
  browser?: string;
  /** quando a extensão confirmou a inscrição pela última vez */
  at: number;
};

/* ------------------------------ chaves VAPID ------------------------------ */

let cachedKeys: VapidKeys | null = null;

function parseKeys(raw: unknown): VapidKeys | null {
  if (typeof raw !== "string") return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return isValidVapidKeys(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export async function vapidKeys(): Promise<VapidKeys | null> {
  if (cachedKeys) return cachedKeys;

  const fromEnv = {
    publicKey: process.env.VAPID_PUBLIC_KEY ?? "",
    privateKey: process.env.VAPID_PRIVATE_KEY ?? "",
  };
  if (isValidVapidKeys(fromEnv)) return (cachedKeys = fromEnv);

  const kind = storageKind();
  if (kind === "redis") {
    const stored = parseKeys(await redisCommand<string | null>(["GET", REALTIME_KEYS.vapid]));
    if (stored) return (cachedKeys = stored);
    // NX: se duas instâncias gerarem ao mesmo tempo, vale a que gravou primeiro
    await redisCommand(["SET", REALTIME_KEYS.vapid, JSON.stringify(generateVapidKeys()), "NX"]);
    const winner = parseKeys(await redisCommand<string | null>(["GET", REALTIME_KEYS.vapid]));
    return (cachedKeys = winner);
  }

  if (kind === "file") {
    const stored = parseKeys(await fs.readFile(VAPID_FILE, "utf8").catch(() => null));
    if (stored) return (cachedKeys = stored);
    const fresh = generateVapidKeys();
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.writeFile(VAPID_FILE, JSON.stringify(fresh), "utf8");
    return (cachedKeys = fresh);
  }

  return null;
}

/* ------------------------------- inscrições ------------------------------- */

function parseRecord(raw: unknown): PushRecord | null {
  if (typeof raw !== "string") return null;
  try {
    const parsed = JSON.parse(raw) as Partial<PushRecord>;
    return isPushEndpoint(parsed.endpoint) ? (parsed as PushRecord) : null;
  } catch {
    return null;
  }
}

async function readFileRecords(): Promise<Record<string, PushRecord>> {
  try {
    const parsed = JSON.parse(await fs.readFile(PUSH_FILE, "utf8")) as Record<string, PushRecord>;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

async function writeFileRecords(records: Record<string, PushRecord>): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(PUSH_FILE, JSON.stringify(records, null, 2), "utf8");
}

export async function listSubscriptions(): Promise<PushRecord[]> {
  const kind = storageKind();
  if (kind === "redis") {
    // o REST do Upstash devolve HGETALL como lista [campo, valor, campo, valor...]
    const flat = (await redisCommand<string[] | null>(["HGETALL", REALTIME_KEYS.push])) ?? [];
    const records: PushRecord[] = [];
    for (let i = 1; i < flat.length; i += 2) {
      const record = parseRecord(flat[i]);
      if (record) records.push(record);
    }
    return records;
  }
  if (kind === "file") {
    return Object.values(await readFileRecords()).filter((record) =>
      isPushEndpoint(record?.endpoint),
    );
  }
  return [];
}

/** Grava (ou renova) uma inscrição. Devolve `false` se o teto foi atingido. */
export async function saveSubscription(record: PushRecord): Promise<boolean> {
  const kind = storageKind();
  if (kind === "redis") {
    const [exists, size] = (await redisBatch([
      ["HEXISTS", REALTIME_KEYS.push, record.endpoint],
      ["HLEN", REALTIME_KEYS.push],
    ])) as [number, number];
    if (!exists && Number(size) >= MAX_SUBSCRIPTIONS) return false;
    await redisCommand(["HSET", REALTIME_KEYS.push, record.endpoint, JSON.stringify(record)]);
    return true;
  }
  if (kind === "file") {
    const records = await readFileRecords();
    if (!records[record.endpoint] && Object.keys(records).length >= MAX_SUBSCRIPTIONS) return false;
    records[record.endpoint] = record;
    await writeFileRecords(records);
    return true;
  }
  return false;
}

export async function removeSubscription(endpoint: string): Promise<boolean> {
  const kind = storageKind();
  if (kind === "redis") {
    return Number(await redisCommand(["HDEL", REALTIME_KEYS.push, endpoint])) > 0;
  }
  if (kind === "file") {
    const records = await readFileRecords();
    if (!records[endpoint]) return false;
    delete records[endpoint];
    await writeFileRecords(records);
    return true;
  }
  return false;
}

/* -------------------------------- disparo -------------------------------- */

export type FanOutResult = { sent: number; removed: number; failed: number };

/**
 * Manda um push vazio para todas as inscrições. Inscrições que o serviço diz
 * não existirem mais (404/410) são apagadas.
 */
export async function fanOutPush(fetchImpl: typeof fetch = fetch): Promise<FanOutResult> {
  const result: FanOutResult = { sent: 0, removed: 0, failed: 0 };
  const records = await listSubscriptions();
  if (records.length === 0) return result;
  const keys = await vapidKeys();
  if (!keys) return result;

  await Promise.allSettled(
    records.map(async ({ endpoint }) => {
      try {
        const res = await fetchImpl(endpoint, {
          method: "POST",
          headers: pushHeaders(endpoint, REPO_URL, keys),
          signal: AbortSignal.timeout(8000),
        });
        if (res.status === 404 || res.status === 410) {
          await removeSubscription(endpoint);
          result.removed += 1;
        } else if (res.ok) {
          result.sent += 1;
        } else {
          result.failed += 1;
          console.warn("[push]", res.status, new URL(endpoint).host, await res.text().catch(() => ""));
        }
      } catch (error) {
        result.failed += 1;
        console.warn("[push] falha ao enviar para", new URL(endpoint).host, error);
      }
    }),
  );
  return result;
}

/**
 * Chame depois de qualquer escrita bem-sucedida. O envio acontece depois da
 * resposta, então quem registrou o café não espera pelos pushes.
 */
export function announceChange(): void {
  const run = () =>
    fanOutPush()
      .then(({ sent, removed, failed }) => {
        if (sent + removed + failed > 0) {
          console.info(`[push] enviados ${sent}, vencidos ${removed}, falhas ${failed}`);
        }
      })
      .catch((error: unknown) => console.warn("[push] disparo falhou:", error));
  try {
    after(run);
  } catch {
    // fora de uma requisição (testes, scripts): dispara na hora
    void run();
  }
}
