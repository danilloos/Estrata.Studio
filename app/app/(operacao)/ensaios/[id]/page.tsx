import { resolverRefCamada } from "@/lib/sondagem/ensaios";
import { notFound } from "next/navigation";
import { requireActiveObra } from "@/lib/auth";
import { getEnsaioById } from "@/lib/ensaio/queries";
import { EnsaioDetalhe } from "./EnsaioDetalhe";

/**
 * Tela — Detalhe do Ensaio (T-27).
 *
 * Server Component que busca ensaio por id (RLS filtra por tenant+obra
 * automaticamente via policy `ensaio_select` — migration 0006 + retrofit
 * 0011). Se o ensaio não existe ou não é acessível pelo usuário,
 * `notFound()` devolve **404 real** — espelhando T-12 (NF-e Detalhe),
 * T-16 (Lote Detalhe) e T-20 (Pilha Detalhe).
 *
 * Visual: layout canônico de detalhe (header breadcrumb + título h1 +
 * StatusBadge + grid 1.1fr 1fr com Dados do ensaio + Referência
 * polimórfica). Design System não tem `.dc.html` dedicado para
 * "Ensaios-Detalhe" (apenas lista) — o detalhe segue o template visual
 * de T-16/T-20, mantendo consistência visual entre todas as telas de
 * detalhe da plataforma.
 *
 * Trilha de rastreabilidade:
 *   - Upstream: lote/projeto_deosagem/rodovia_km/ficha referenciados
 *     por `ref_tipo`+`ref_id`+`ref_label` (FK lógica polimórfica —
 *     somente `lote` tem rota navegável hoje; demais ficam textuais).
 *
 * T-27 NÃO consome `?action=addEnsaio&familia&etapa&tipo` — esse
 * deep-link é emitido pelas amarração rows de T-24.B para o
 * **detalhe do LOTE** (`/lotes/[id]?action=addEnsaio&...`), não para
 * esta tela. Consumir `?action=addEnsaio` (inline form pré-preenchido
 * no detalhe do lote) é T-futuro (T-16.y ou task dedicada).
 */
export default async function EnsaioDetalhePage(
  props: {
    params: Promise<{ id: string }>;
  }
) {
  const params = await props.params;
  const obraId = await requireActiveObra();
  const { id } = params;

  const ensaio = await getEnsaioById(id, obraId);

  // 404 real — RLS já filtrou; null significa "não existe OU não acessível".
  if (!ensaio) {
    notFound();
  }

  // T-193: a camada de sondagem só guarda o id; o destino (furo) é resolvido aqui.
  const refLink =
    ensaio.ref_tipo === "sondagem_camada" && ensaio.ref_id ? await resolverRefCamada(ensaio.ref_id) : null;

  return <EnsaioDetalhe ensaio={ensaio} refLink={refLink} />;
}
