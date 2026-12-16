import type { AplicacaoAberta } from "@/lib/descarga/schema";
import { aplicacaoEsquecidaParaGestor, horasAbertas } from "@/lib/domain/carga/aplicacao_aberta";
import { formatDate, formatDecimal } from "@/lib/domain/format";
import type { PendenciaRow } from "./schema";

/**
 * 7ª fonte da lista de pendências (DECISÃO-223, fatia 4): aplicação aberta pela descarga e esquecida. Computada, sem
 * persistência: some quando o apontador fecha a aplicação informando a área. SÓ AVISO: nada fecha sozinho. Entra para o
 * gestor no dia seguinte à abertura, depois de 12 horas (`aplicacaoEsquecidaParaGestor`); o apontador vê o aviso antes,
 * na própria tela de descarga. "Agora" vem por parâmetro (cálculo puro).
 */
export function computeAplicacoesEsquecidas(abertas: readonly AplicacaoAberta[], agora: Date): PendenciaRow[] {
  const rows: PendenciaRow[] = [];
  for (const a of abertas) {
    if (!a.abertaEm || !aplicacaoEsquecidaParaGestor(a.abertaEm, agora)) continue;
    const desde = a.data ? ` (desde ${formatDate(a.data)})` : "";
    rows.push({
      id: a.id,
      origem_tipo: "aplicacao",
      titulo: a.trecho,
      motivo: `Aberta há ${horasAbertas(a.abertaEm, agora)} horas${desde}, ${formatDecimal(a.quantidadeT, 3)} t. Só fecha informando a área.`,
      status_origem: "aberta",
      badge_status: "atencao",
      criado_em: a.abertaEm,
      href: "/descarga",
    });
  }
  return rows;
}
