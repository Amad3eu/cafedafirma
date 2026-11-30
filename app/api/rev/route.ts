import { json, preflight } from "@/lib/api";
import { readRevision, storageKind } from "@/lib/store";
import type { RevisionResponse } from "@/lib/types";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function OPTIONS() {
  return preflight();
}

/**
 * GET /api/rev
 * Só o número da revisão (sobe a cada escrita). O site consulta isto a cada
 * poucos segundos e baixa o histórico apenas quando o número muda — uma
 * leitura de um valor em vez de duas leituras de conjunto.
 */
export async function GET() {
  const kind = storageKind();
  if (kind === "none") {
    const body: RevisionResponse = { storage: "none", rev: 0 };
    return json(body);
  }
  try {
    const body: RevisionResponse = { storage: kind, rev: await readRevision() };
    return json(body);
  } catch (error) {
    console.error("[api/rev] GET", error);
    return json({ error: "Falha ao ler a revisão." }, 500);
  }
}
