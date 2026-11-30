/**
 * Revisão e disparo de push em modo arquivo, numa pasta temporária (o modo
 * arquivo grava em ./data relativo ao diretório atual).
 */
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const cwd = process.cwd();
const dir = mkdtempSync(join(tmpdir(), "cafe-realtime-"));
let store: typeof import("../lib/store");
let realtime: typeof import("../lib/realtime");

describe("tempo real (modo arquivo)", () => {
  before(async () => {
    process.chdir(dir);
    for (const key of Object.keys(process.env)) {
      if (/REDIS|KV_|UPSTASH|STORAGE_|VAPID/.test(key)) delete process.env[key];
    }
    store = await import("../lib/store");
    realtime = await import("../lib/realtime");
    assert.equal(store.storageKind(), "file");
  });

  after(() => {
    process.chdir(cwd);
    rmSync(dir, { recursive: true, force: true });
  });

  it("a revisão sobe a cada escrita e vem junto da leitura", async () => {
    assert.equal(await store.readRevision(), 0);
    await store.addEntry({ id: "b1", ts: Date.now(), who: "Ana" });
    assert.equal(await store.readRevision(), 1);
    await store.addCup({ id: "c1", ts: Date.now(), who: "Rafa", brewId: "b1" });
    await store.updateCup("c1", { rating: 5 });
    await store.removeCup("c1");
    assert.equal(await store.removeEntry("nao-existe"), false);
    const snapshot = await store.listEntriesAndCups(0);
    assert.equal(snapshot.rev, 4, "remoção sem efeito não conta");
    assert.equal(snapshot.entries.length, 1);
  });

  it("gera as chaves VAPID uma vez e reaproveita", async () => {
    const first = await realtime.vapidKeys();
    const second = await realtime.vapidKeys();
    assert.ok(first?.publicKey);
    assert.deepEqual(second, first);
  });

  it("manda push vazio assinado e apaga inscrições vencidas", async () => {
    const ok = "https://fcm.googleapis.com/fcm/send/ok";
    const gone = "https://updates.push.services.mozilla.com/wpush/v2/gone";
    assert.equal(await realtime.saveSubscription({ endpoint: ok, who: "Ana", at: 1 }), true);
    assert.equal(await realtime.saveSubscription({ endpoint: gone, at: 1 }), true);

    const calls: { url: string; init?: RequestInit }[] = [];
    const fakeFetch = (async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return new Response(null, { status: url === gone ? 410 : 201 });
    }) as unknown as typeof fetch;

    const result = await realtime.fanOutPush(fakeFetch);
    assert.deepEqual(result, { sent: 1, removed: 1, failed: 0 });
    assert.equal(calls.length, 2);
    for (const call of calls) {
      assert.equal(call.init?.method, "POST");
      assert.equal(call.init?.body, undefined, "push vazio, sem conteúdo");
      const headers = call.init?.headers as Record<string, string>;
      assert.match(headers.Authorization, /^vapid t=/);
    }
    const left = await realtime.listSubscriptions();
    assert.deepEqual(left.map((record) => record.endpoint), [ok]);
  });
});
