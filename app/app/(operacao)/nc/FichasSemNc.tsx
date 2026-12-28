import Link from "next/link";
import { formatDate } from "@/lib/domain/format";
import type { FichaReprovadaSemNc } from "@/lib/tarefa/nc/queries";

/**
 * 0230: fichas reprovadas, ou validadas com resultado Não conforme, que não têm NC em aberto (nenhuma, ou só cancelada). Lista só de leitura para o gestor
 * e o administrador verem ficha que ficou sem tratamento; cada linha leva à ficha. Não abre NC por aqui.
 * A data mostrada é a da criação da ficha: o sistema não guarda a data da reprovação num campo só dela.
 * Falha na leitura aparece como aviso; lista cortada pelo limite diz que mostra só as mais recentes.
 */
export function FichasSemNc({
  fichas,
  mostrarObra,
  erro = false,
  limitado = false,
}: {
  fichas: FichaReprovadaSemNc[];
  mostrarObra: boolean;
  erro?: boolean;
  limitado?: boolean;
}) {
  if (erro) {
    return (
      <p role="alert" className="rounded bg-status-warn-bg p-2 text-app-body text-status-warn-text" data-testid="nc-fichas-sem-nc-erro">
        Não foi possível carregar as fichas reprovadas ou não conformes sem NC. Recarregue a página; se continuar, avise o administrador.
      </p>
    );
  }
  if (fichas.length === 0) return null;
  return (
    <section className="rounded-card border border-data bg-paper p-3" data-testid="nc-fichas-sem-nc">
      <h2 className="text-app-label font-semibold text-lichen">
        Fichas reprovadas ou não conformes sem NC em aberto ({fichas.length})
      </h2>
      {limitado && (
        <p className="mt-1 text-app-label text-lichen">Mostrando só as fichas mais recentes; as mais antigas não entraram na lista.</p>
      )}
      <ul className="mt-2 divide-y divide-data text-app-body text-forest-ink">
        {fichas.map((f) => (
          <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
            <span>
              <span className="font-mono">{f.codigo}</span> · {f.feCode}
              {mostrarObra && f.obraNome ? ` · ${f.obraNome}` : ""} · criada em {formatDate(f.criadoEm.slice(0, 10))}
            </span>
            <Link href={`/fichas/${f.id}`} className="inline-flex min-h-11 items-center underline lg:min-h-0">
              Abrir ficha
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
