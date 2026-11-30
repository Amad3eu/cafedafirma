/**
 * Garante que a extensão está consistente:
 * - Firefox é uma cópia de Chrome (só o manifest difere);
 * - as versões (chrome, firefox e package.json) batem;
 * - os scripts têm sintaxe válida;
 * - as chaves que importam do manifest existem;
 * - site e extensão falam o mesmo protocolo (rotas e mensagens da ponte).
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const read = (rel: string) => readFileSync(join(root, rel), "utf8");
const manifest = (b: string) => JSON.parse(read(`extension/${b}/manifest.json`));

const SHARED = [
  "shared.js",
  "background.js",
  "bridge.js",
  "popup.html",
  "popup.css",
  "popup.js",
  "options.html",
  "options.css",
  "options.js",
];
const SCRIPTS = ["shared.js", "background.js", "bridge.js", "popup.js", "options.js"];

describe("extensão", () => {
  it("firefox espelha chrome nos arquivos compartilhados", () => {
    for (const file of SHARED) {
      assert.equal(
        read(`extension/firefox/${file}`),
        read(`extension/chrome/${file}`),
        `${file} divergiu — rode npm run build:ext`,
      );
    }
  });

  it("versões iguais em chrome, firefox e package.json", () => {
    const pkg = JSON.parse(read("package.json"));
    assert.equal(manifest("chrome").version, pkg.version);
    assert.equal(manifest("firefox").version, pkg.version);
  });

  it("scripts com sintaxe válida", () => {
    for (const b of ["chrome", "firefox"]) {
      for (const f of SCRIPTS) {
        assert.doesNotThrow(() => new Function(read(`extension/${b}/${f}`)), `${b}/${f}`);
      }
    }
  });

  it("manifests MV3 com permissões, comandos e background certos", () => {
    for (const b of ["chrome", "firefox"] as const) {
      const m = manifest(b);
      assert.equal(m.manifest_version, 3);
      assert.ok(m.action?.default_popup);
      for (const p of ["storage", "notifications", "alarms", "contextMenus", "scripting"]) {
        assert.ok(m.permissions.includes(p), `${b}: permissão ${p}`);
      }
      assert.deepEqual(Object.keys(m.commands), ["registrar-cafe", "tomei-cafe", "abrir-painel"]);
      assert.ok(m.icons?.["128"]);
      if (b === "chrome") assert.equal(m.background?.service_worker, "background.js");
      if (b === "firefox") {
        assert.deepEqual(m.background?.scripts, ["shared.js", "background.js"]);
        assert.ok(m.browser_specific_settings?.gecko?.id);
      }
    }
  });

  it("páginas carregam shared.js antes do próprio script", () => {
    for (const page of ["popup", "options"]) {
      const html = read(`extension/chrome/${page}.html`);
      const shared = html.indexOf('src="shared.js"');
      const own = html.indexOf(`src="${page}.js"`);
      assert.ok(shared > -1 && own > shared, `${page}.html`);
    }
    assert.match(read("extension/chrome/background.js"), /importScripts\("shared\.js"\)/);
  });

  it("popup e background usam as mesmas rotas do site", () => {
    const shared = read("extension/chrome/shared.js");
    const popup = read("extension/chrome/popup.js");
    const background = read("extension/chrome/background.js");
    assert.match(shared, /\/api\/entries\?days=\$\{HISTORY_DAYS\}&cups=1/, "lê feitas e xícaras numa requisição só");
    assert.match(shared, /\/api\/rev/);
    for (const src of [popup, background]) {
      assert.match(src, /\/api\/cups/);
      assert.match(src, /"PATCH"/);
    }
    assert.match(background, /\/api\/push/);
    for (const route of ["entries", "cups", "rev", "push", "extension"]) {
      assert.ok(existsSync(join(root, `app/api/${route}/route.ts`)), `rota /api/${route}`);
    }
  });

  it("site e ponte usam os mesmos nomes de mensagem", () => {
    const bridge = read("extension/chrome/bridge.js");
    const live = read("lib/live.ts");
    for (const tag of ["cafe-da-firma:site", "cafe-da-firma:ext"]) {
      assert.ok(bridge.includes(tag), `bridge.js: ${tag}`);
      assert.ok(live.includes(tag), `lib/live.ts: ${tag}`);
    }
    const background = read("extension/chrome/background.js");
    for (const type of ["cafe:site-hello", "cafe:site-changed", "cafe:site-name", "cafe:changed", "cafe:name"]) {
      assert.ok(bridge.includes(type), `bridge.js: ${type}`);
      assert.ok(background.includes(type), `background.js: ${type}`);
    }
  });

  it("o zip base não leva config.json (só a cópia entregue pelo site)", () => {
    assert.ok(!existsSync(join(root, "extension/chrome/config.json")));
    assert.ok(!existsSync(join(root, "extension/firefox/config.json")));
  });
});
