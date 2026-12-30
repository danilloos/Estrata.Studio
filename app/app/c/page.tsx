/**
 * Busca do ticket da carga por código, sem login (T-250 fatia 4a, L7). O código é
 * conferido (sinal Luhn mod 30) ANTES de consultar: erro de digitação não gasta tentativa.
 */
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { conferirCodigoCarga } from "@/lib/domain/carga/codigo";
import { RodapeEstrata } from "@/components/brand/RodapeEstrata";
import { LinksLegais } from "@/components/legal/LinksLegais";
import { MENSAGEM_TICKET_PUBLICO } from "./mensagens";
import { NOME_PRODUTO } from "@/lib/brand";

export const metadata: Metadata = { title: `Consultar carga — ${NOME_PRODUTO}`, robots: { index: false, follow: false } };

export default async function BuscaCargaPage({ searchParams }: { searchParams: Promise<{ codigo?: string }> }) {
  const { codigo } = await searchParams;
  const digitado = (codigo ?? "").trim();
  const conf = digitado ? conferirCodigoCarga(digitado) : null;
  if (conf?.ok) redirect(`/c/${conf.codigo}`);

  return (
    <main className="min-h-screen bg-parchment px-4 py-8">
      <form method="get" action="/c" className="max-w-sm mx-auto bg-paper border border-subtle rounded-lg p-5 space-y-4">
        <h1 className="font-display text-app-h1 text-forest-ink">Consultar carga</h1>
        <label htmlFor="codigo-carga" className="block text-app-label font-semibold">Código da carga (XXXX-XXXX)</label>
        <input
          id="codigo-carga"
          name="codigo"
          defaultValue={digitado}
          autoCapitalize="characters"
          autoComplete="off"
          maxLength={12}
          className="w-full min-h-[48px] px-3 rounded-md border border-subtle font-mono text-xl"
        />
        {conf && !conf.ok && (
          <p role="alert" className="text-app-body text-status-block-text">{MENSAGEM_TICKET_PUBLICO.conferencia}</p>
        )}
        <button type="submit" className="w-full min-h-[48px] bg-accent-700 text-paper rounded-md font-semibold">
          Consultar
        </button>
      </form>
      <LinksLegais className="mt-4 text-forest-ink!" />
      <RodapeEstrata />
    </main>
  );
}
