import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { verify } from "node:crypto";
import {
  fromBase64Url,
  generateVapidKeys,
  isPushEndpoint,
  isValidVapidKeys,
  pushHeaders,
  vapidJwt,
  vapidPublicKeyObject,
} from "../lib/webpush";

describe("web push (VAPID)", () => {
  it("gera um par válido no formato que o navegador espera", () => {
    const keys = generateVapidKeys();
    assert.equal(isValidVapidKeys(keys), true);
    const point = fromBase64Url(keys.publicKey);
    assert.equal(point.length, 65);
    assert.equal(point[0], 4);
    assert.equal(fromBase64Url(keys.privateKey).length, 32);
  });

  it("recusa par trocado, faltando campo ou com tamanho errado", () => {
    const a = generateVapidKeys();
    const b = generateVapidKeys();
    assert.equal(isValidVapidKeys({ publicKey: a.publicKey, privateKey: b.privateKey }), false);
    assert.equal(isValidVapidKeys({ publicKey: a.publicKey }), false);
    assert.equal(isValidVapidKeys({ publicKey: "abc", privateKey: a.privateKey }), false);
    assert.equal(isValidVapidKeys(null), false);
  });

  it("assina o JWT com ES256 e a chave pública confere", () => {
    const keys = generateVapidKeys();
    const now = 1_800_000_000;
    const jwt = vapidJwt("https://fcm.googleapis.com", "https://exemplo.dev", keys, now);
    const [header, claims, signature] = jwt.split(".");
    assert.deepEqual(JSON.parse(fromBase64Url(header).toString()), { typ: "JWT", alg: "ES256" });
    assert.deepEqual(JSON.parse(fromBase64Url(claims).toString()), {
      aud: "https://fcm.googleapis.com",
      exp: now + 12 * 60 * 60,
      sub: "https://exemplo.dev",
    });
    const ok = verify(
      "sha256",
      Buffer.from(`${header}.${claims}`),
      { key: vapidPublicKeyObject(keys.publicKey), dsaEncoding: "ieee-p1363" },
      fromBase64Url(signature),
    );
    assert.equal(ok, true);
  });

  it("monta os cabeçalhos com a origem do serviço como audiência", () => {
    const keys = generateVapidKeys();
    const headers = pushHeaders("https://fcm.googleapis.com/fcm/send/abc:123", "https://x.dev", keys);
    assert.match(headers.Authorization, /^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=[\w-]+$/);
    assert.ok(headers.Authorization.endsWith(`k=${keys.publicKey}`));
    const claims = JSON.parse(
      fromBase64Url(headers.Authorization.split("t=")[1].split(".")[1]).toString(),
    );
    assert.equal(claims.aud, "https://fcm.googleapis.com");
    assert.equal(headers.TTL, "60");
    assert.equal(headers.Urgency, "high");
  });

  it("só aceita endpoints dos serviços de push conhecidos", () => {
    for (const ok of [
      "https://fcm.googleapis.com/fcm/send/abc",
      "https://updates.push.services.mozilla.com/wpush/v2/abc",
      "https://wns2-par02p.notify.windows.com/w/?token=abc",
      "https://web.push.apple.com/abc",
    ]) {
      assert.equal(isPushEndpoint(ok), true, ok);
    }
    for (const bad of [
      "http://fcm.googleapis.com/fcm/send/abc",
      "https://fcm.googleapis.com.evil.dev/x",
      "https://evilfcm.googleapis.com/x",
      "https://fcm.googleapis.com:8443/x",
      "https://user:pw@fcm.googleapis.com/x",
      "https://localhost/x",
      "https://169.254.169.254/latest",
      `https://fcm.googleapis.com/${"a".repeat(3000)}`,
      42,
      null,
    ]) {
      assert.equal(isPushEndpoint(bad), false, String(bad));
    }
  });
});
