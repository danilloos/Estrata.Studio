import Link from "next/link";

import type { EstudoJazidaRow } from "@/lib/jazida/schema";

/**
 * EstudosJazidaPanel — histórico de caracterização da jazida (server
 * component puro): estudos de solo vinculados via `estudo_solo.jazida_id`
 * (mig 0042). Cada estudo liga aos ensaios (ref_tipo='estudo_solo') no
 * detalhe dele — a cadeia jazida → estudo → ensaio → ficha FE.
 */

export interface EstudosJazidaPanelProps {
  jazidaId: string;
  estudos: EstudoJazidaRow[];
}

export function EstudosJazidaPanel({ jazidaId, estudos }: EstudosJazidaPanelProps) {
  return (
    <section className="space-y-3" aria-label="Estudos de caracterização" data-testid="estudos-jazida-panel">
      <h2 className="font-display text-app-card text-forest-ink">
        Histórico de caracterização{" "}
        <span className="text-lichen font-medium text-app-label ml-1">
          ({estudos.length} {estudos.length === 1 ? "estudo" : "estudos"})
        </span>
      </h2>
      {estudos.length === 0 ? (
        <div className="rounded-card bg-paper elev-lattice p-6 text-center">
          <p className="text-app-body text-forest-ink mb-1">
            Nenhum estudo de solo vinculado a esta jazida
          </p>
          <p className="text-app-label text-lichen">
            Vincule na tela{" "}
            <Link href="/estudos" className="text-forest-ink underline-offset-2 hover:underline">
              Estudos → Solo
            </Link>{" "}
            (campo &quot;Jazida cadastrada&quot;) — o estudo conecta os ensaios de
            caracterização e fichas FE.
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-subtle data-border rounded-card bg-paper" data-testid="estudos-jazida-lista">
          {estudos.map((e) => (
            <li key={e.id} className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <Link
                  href={`/estudos/solo/${e.id}`}
                  className="font-sans font-semibold text-forest-ink text-app-body underline-offset-2 hover:underline"
                  data-testid={`estudo-jazida-link-${e.numero}`}
                >
                  {e.numero}
                </Link>
                <span className="text-app-cell text-lichen ml-2 truncate">{e.nome_fonte}</span>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                {e.isc_alvo !== null && (
                  <span className="text-app-label text-lichen">ISC alvo {e.isc_alvo}%</span>
                )}
                <span
                  className={
                    e.ativo
                      ? "text-app-label text-status-ok-text font-semibold"
                      : "text-app-label text-lichen"
                  }
                >
                  {e.ativo ? "ativo" : "inativo"}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
      <p className="text-app-label text-lichen" data-testid="estudos-jazida-hint">
        Análise de viabilidade (nota, matriz de evidências, DMT) vive no{" "}
        <a
          href="https://estrata.studio"
          target="_blank"
          rel="noreferrer"
          className="text-forest-ink underline-offset-2 hover:underline"
        >
          estrata.studio
        </a>{" "}
        — use o botão &quot;Exportar Origens &amp; Destinos&quot; na listagem para alimentá-lo.
      </p>
    </section>
  );
}
