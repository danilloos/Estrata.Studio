import Link from "next/link";
import { formatDate } from "@/lib/domain/format";
import type { FichaReprovadaSemNc } from "@/lib/tarefa/nc/queries";

/**
 * 0230: fichas reprovadas que não têm NC em aberto (nenhuma, ou só cancelada). Lista só de leitura para o gestor
 * e o administrador verem ficha que ficou sem tratamento; cada linha leva à ficha. Não abre NC por aqui.
 */
export function FichasSemNc({ fichas, mostrarObra }: { fichas: FichaReprovadaSemNc[]; mostrarObra: boolean }) {
  if (fichas.length === 0) return null;
  return (
    <section className="rounded-card border border-data bg-paper p-3" data-testid="nc-fichas-sem-nc">
      <h2 className="text-app-label font-semibold uppercase tracking-wide text-lichen">
        Fichas reprovadas sem NC em aberto ({fichas.length})
      </h2>
      <ul className="mt-2 divide-y divide-data text-app-body text-forest-ink">
        {fichas.map((f) => (
          <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
            <span>
              <span className="font-mono">{f.codigo}</span> · {f.feCode}
              {mostrarObra && f.obraNome ? ` · ${f.obraNome}` : ""} · reprovada em {formatDate(f.criadoEm.slice(0, 10))}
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
