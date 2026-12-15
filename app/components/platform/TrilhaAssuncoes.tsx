import { FUSO_PADRAO, formatTimestamp } from "@/lib/domain/format";
import {
  FIM_EXIBIDO_LABEL,
  fimExibido,
  motivoLegivel,
  type AssuncaoLinha,
} from "@/lib/platform/schema";

export interface TrilhaAssuncoesProps {
  linhas: AssuncaoLinha[];
  /** Instante de referência (ms) para decidir "em andamento" × "expirou". */
  agoraMs: number;
  /** Coluna do cliente: só na visão do Master (todas as concessões). */
  mostrarCliente?: boolean;
  titulo: string;
  descricao: string;
}

/**
 * T-262 (DECISÃO-98) — trilha de quando a VDC (Master Admin) assumiu o cliente:
 * quem, quando começou, quando terminou e o motivo. Componente só de leitura.
 */
export function TrilhaAssuncoes({ linhas, agoraMs, mostrarCliente, titulo, descricao }: TrilhaAssuncoesProps) {
  return (
    <section aria-labelledby="trilha-assuncoes" className="mt-8">
      <h2 id="trilha-assuncoes" className="font-display text-app-card text-forest-ink">
        {titulo}
      </h2>
      <p className="mt-1 max-w-2xl text-app-body text-lichen">{descricao}</p>
      <div className="mt-3 flex flex-col gap-2">
        {linhas.length === 0 && <p className="text-app-body text-lichen">Nenhum acesso registrado.</p>}
        {linhas.map((l) => {
          const f = fimExibido(l, agoraMs);
          return (
            <div key={l.id} className="rounded-sm bg-paper data-border px-4 py-3" data-testid="assuncao-linha">
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-app-label font-medium text-forest-ink">{l.masterNome}</span>
                {mostrarCliente && <span className="text-app-label text-lichen">{l.tenantNome ?? "—"}</span>}
                <span className="font-mono text-app-eyebrow text-lichen">
                  {formatTimestamp(l.inicio, FUSO_PADRAO)} → {f.fim ? formatTimestamp(f.fim, FUSO_PADRAO) : "…"}
                </span>
                <span className="ml-auto font-mono text-app-eyebrow uppercase text-mist">{FIM_EXIBIDO_LABEL[f.tipo]}</span>
              </div>
              <p className="mt-1 text-app-cell text-forest-ink">{motivoLegivel(l.motivoTipo, l.motivoTexto)}</p>
            </div>
          );
        })}
      </div>
    </section>
  );
}
