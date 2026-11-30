import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addFileToZip, crc32, listZipEntries, readStoredEntry } from "../lib/zip";

const root = join(import.meta.dirname, "..");
const original = readFileSync(join(root, "public/extensao-cafe-chrome.zip"));
const hasUnzip = spawnSync("unzip", ["-v"]).status === 0;

describe("zip da extensão já conectada", () => {
  it("crc32 bate com o valor de referência", () => {
    assert.equal(crc32(Buffer.from("123456789")), 0xcbf43926);
  });

  it("acrescenta config.json mantendo todas as entradas originais", () => {
    const before = listZipEntries(original).map((entry) => entry.name);
    const config = Buffer.from('{"baseUrl":"https://cafe.exemplo.dev"}\n');
    const zip = addFileToZip(original, "config.json", config);
    const after = listZipEntries(zip).map((entry) => entry.name);
    assert.deepEqual(after, [...before, "config.json"]);
    assert.ok(before.includes("manifest.json"));
    assert.deepEqual(readStoredEntry(zip, "config.json"), config);
  });

  it("substitui a entrada se o nome já existir", () => {
    const once = addFileToZip(original, "config.json", Buffer.from("1"));
    const twice = addFileToZip(once, "config.json", Buffer.from("2"));
    const names = listZipEntries(twice).map((entry) => entry.name);
    assert.equal(names.filter((name) => name === "config.json").length, 1);
    assert.equal(readStoredEntry(twice, "config.json")?.toString(), "2");
  });

  it("o resultado abre no unzip e os arquivos originais continuam íntegros", { skip: !hasUnzip }, () => {
    const dir = mkdtempSync(join(tmpdir(), "cafe-zip-"));
    try {
      const file = join(dir, "ext.zip");
      writeFileSync(file, addFileToZip(original, "config.json", Buffer.from('{"baseUrl":"x"}')));
      execFileSync("unzip", ["-tq", file]);
      assert.equal(execFileSync("unzip", ["-p", file, "config.json"]).toString(), '{"baseUrl":"x"}');
      const manifest = JSON.parse(execFileSync("unzip", ["-p", file, "manifest.json"]).toString());
      assert.equal(manifest.manifest_version, 3);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
