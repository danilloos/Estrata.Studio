import { notFound } from "next/navigation";
import { podeVerLotes, quemCancela, requireActiveObra } from "@/lib/auth";
import {
  getPilha,
  listLevantamentosByPilha,
  listLotesByPilha,
  listPilhaFotos,
} from "@/lib/pilha/queries";
import {
  anexarPilhaFotoAction,
  criarLevantamentoAction,
  anexarLevantamentoFotoAction,
} from "../actions";
import { PilhaDetalhe } from "./PilhaDetalhe";

/**
 * Tela 9 — Detalhe da Pilha de RAP (T-20).
 *
 * Server Component que busca pilha + histórico de levantamentos + lotes que
 * reutilizaram (RLS filtra por tenant+obra automaticamente). Se a pilha não
 * existe ou não é acessível pelo usuário, `notFound()` devolve **404 real** —
 * espelhando T-12 (NF-e Detalhe) e T-16 (Lote Detalhe).
 *
 * Visual: tela de detalhe da pilha de RAP (ver `DESIGN.md`).
 *
 * Trilha de rastreabilidade:
 *   - Upstream: cadastro da pilha (T-19) + levantamentos históricos.
 *   - Downstream: lotes que reutilizaram o RAP (FK `lote_usinagem.pilha_id` —
 *     migration 0015).
 *
 * `Promise.all` paraleliza as 4 queries (típico: pilha 1, levantamentos ≤20,
 * lotes ≤50, fotos ≤10 — todas indexadas por pilha_id). Custo total aceitável
 * para tela de detalhe (latência dominada pelo round-trip Supabase, não pelo
 * volume). Fotos (T-110) via `anexo` polimórfico, mesmo padrão do T-66.
 */
export default async function PilhaDetalhePage(
  props: {
    params: Promise<{ id: string }>;
  }
) {
  const params = await props.params;
  const obraId = await requireActiveObra();
  const { id } = params;

  const [pilha, levantamentos, lotes, fotos, verLote, podeCancelar] = await Promise.all([
    getPilha(id, obraId),
    listLevantamentosByPilha(id, obraId),
    listLotesByPilha(id, obraId),
    listPilhaFotos(id),
    podeVerLotes(obraId),
    quemCancela(obraId),
  ]);

  // 404 real — RLS já filtrou; null significa "não existe OU não acessível".
  if (!pilha) {
    notFound();
  }

  return (
    <PilhaDetalhe
      pilha={pilha}
      levantamentos={levantamentos}
      lotes={lotes}
      fotos={fotos}
      podeVerLote={verLote}
      podeCancelar={!pilha.cancelado_em && podeCancelar(pilha.criado_por)}
      anexarFotoAction={anexarPilhaFotoAction}
      criarLevantamentoAction={criarLevantamentoAction}
      anexarLevantamentoFotoAction={anexarLevantamentoFotoAction}
    />
  );
}
