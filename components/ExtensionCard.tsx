"use client";

import type { ExtensionInfo } from "@/lib/live";
import { DownloadIcon, PuzzleIcon } from "./Icons";

/**
 * Downloads da extensão. Os links passam por /api/extension, que devolve o zip
 * com o endereço deste site dentro: a extensão já instala conectada. Quando a
 * extensão está neste navegador, a ponte avisa e o cartão mostra isso.
 */
export default function ExtensionCard({
  siteUrl,
  extension,
}: {
  siteUrl: string;
  extension: ExtensionInfo | null;
}) {
  return (
    <div className="rounded-2xl border border-latte/70 bg-card/80 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-espresso">
            <PuzzleIcon size={15} className="text-caramel" />
            Extensão para o navegador
            {extension ? (
              <span className="rounded-full border border-emerald-600/25 bg-emerald-600/10 px-2 py-0.5 text-[11px] font-medium text-emerald-800">
                {extension.live ? "conectada · ao vivo" : "conectada"}
              </span>
            ) : null}
          </h2>
          <p className="mt-1 max-w-lg text-xs text-muted">
            {extension
              ? extension.live
                ? `A extensão${extension.version ? ` ${extension.version}` : ""} deste navegador recebe os cafés da equipe na hora: ícone, avisos e esta página se atualizam sozinhos.`
                : `A extensão${extension.version ? ` ${extension.version}` : ""} está conectada a este site e confere novidades a cada minuto.`
              : "Registre o café e suas xícaras direto do ícone do Chrome, Edge ou Firefox. Ela avisa na hora em que alguém passa café e já vem conectada a este site."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a
            href="/api/extension?browser=chrome"
            download="cafe-da-firma-chrome.zip"
            className="inline-flex items-center gap-1.5 rounded-xl bg-espresso px-3.5 py-2 text-xs font-semibold text-cream transition hover:bg-espresso-soft"
          >
            <DownloadIcon size={14} /> Chrome / Edge
          </a>
          <a
            href="/api/extension?browser=firefox"
            download="cafe-da-firma-firefox.zip"
            className="inline-flex items-center gap-1.5 rounded-xl border border-espresso/20 bg-cream px-3.5 py-2 text-xs font-semibold text-espresso transition hover:bg-cream-deep"
          >
            <DownloadIcon size={14} /> Firefox
          </a>
        </div>
      </div>

      <details className="group mt-3">
        <summary className="cursor-pointer list-none text-xs font-medium text-caramel-deep hover:underline">
          Como instalar
        </summary>
        <div className="mt-2 grid gap-3 text-xs text-mocha sm:grid-cols-2">
          <div className="rounded-xl bg-cream/70 p-3">
            <p className="font-semibold text-espresso">Chrome / Edge</p>
            <ol className="mt-1 list-decimal space-y-0.5 pl-4">
              <li>Baixe e descompacte o .zip</li>
              <li>
                Abra <code>chrome://extensions</code>
              </li>
              <li>Ative o “Modo do desenvolvedor”</li>
              <li>Clique em “Carregar sem compactação” e escolha a pasta</li>
              <li>Pronto: ela já vem conectada a este site e no modo ao vivo</li>
            </ol>
          </div>
          <div className="rounded-xl bg-cream/70 p-3">
            <p className="font-semibold text-espresso">Firefox</p>
            <ol className="mt-1 list-decimal space-y-0.5 pl-4">
              <li>Baixe o .zip do Firefox e descompacte</li>
              <li>
                Abra <code>about:debugging#/runtime/this-firefox</code>
              </li>
              <li>“Carregar complemento temporário”</li>
              <li>
                Selecione o arquivo <code>manifest.json</code>
              </li>
              <li>No painel, clique em “Permitir acesso” (o Firefox pede uma vez)</li>
            </ol>
          </div>
        </div>
        <p className="mt-2 text-[11px] text-muted">
          Endereço deste site, se precisar colar à mão:{" "}
          <code className="rounded bg-cream-deep px-1 py-0.5">{siteUrl}</code>. O nome que você usa
          aqui passa para a extensão sozinho.
        </p>
      </details>
    </div>
  );
}
