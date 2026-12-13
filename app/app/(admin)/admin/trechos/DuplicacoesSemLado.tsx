import Link from "next/link";
import type { DuplicacaoSemLado } from "@/lib/admin/trecho/schema";

/** Seção "Duplicações sem lado informado" (T-281, DECISÃO-129): no mapa, aparecem centradas no eixo. */
export function DuplicacoesSemLado({ itens }: { itens: DuplicacaoSemLado[] }) {
  return (
    <section aria-labelledby="duplicacoes-titulo" className="rounded-card bg-paper elev-lattice p-4">
      <h2 id="duplicacoes-titulo" className="font-display text-app-h2 text-forest-ink">
        Duplicações sem lado informado
      </h2>
      <p className="mt-1 text-app-body text-lichen max-w-2xl">
        Sem o lado da pista nova, a duplicação aparece no mapa com as duas linhas centradas no eixo.
      </p>
      {itens.length === 0 ? (
        <p className="mt-3 text-app-body text-lichen">Todas as duplicações têm o lado da pista nova informado.</p>
      ) : (
        <ul className="mt-3 divide-y divide-[rgba(0,31,31,0.08)]">
          {itens.map((d) => (
            <li key={d.id} className="flex items-center justify-between gap-3 py-2">
              <span className="text-app-body text-forest-ink">
                {d.nome}
                {d.codigo && <span className="ml-2 font-mono text-app-cell text-mist">{d.codigo}</span>}
              </span>
              <Link href={`/admin/obras/${d.id}`} className="text-app-label underline text-forest-ink">
                Informar o lado
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
