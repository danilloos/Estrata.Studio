import { faltasDoLaudo } from "@/lib/domain/testemunho/laudo";
import type { HistoricoTestemunho } from "./historico";

type EnsaioDoLaudo = { parecer: string | null; resultado_valor: number | string | null };

/** O que falta para o laudo sair. A página e a rota do PDF usam esta função: as duas dizem a mesma coisa. */
export function faltasDoTestemunho(
  camadas: readonly { id: string; sufixo: string | null }[],
  ensaios: ReadonlyMap<string, readonly EnsaioDoLaudo[]>,
  h: Pick<HistoricoTestemunho, "envio" | "recebimento" | "naoEnsaiar">,
): string[] {
  return faltasDoLaudo({
    envio: h.envio?.codigo ?? null,
    situacao: h.recebimento?.situacao,
    decisao: h.recebimento?.decisao?.tipo ?? null,
    camadas: camadas.map((c) => ({ letra: c.sufixo ?? "sem letra", dispensada: h.naoEnsaiar.has(c.id), ensaios: ensaios.get(c.id) ?? [] })),
  });
}
