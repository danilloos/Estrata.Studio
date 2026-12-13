import { KpiCard } from "@/components/ui/KpiCard";
import { contarPorTipo, totais, type LinhaConcessao } from "@/lib/domain/obra/painel";
import { CAMADAS, CAMADA_LABEL, type CamadaId } from "@/lib/domain/obra/pontos";
import type { ObraEscolha } from "@/lib/domain/obra/escolha";

/** Seções do dashboard geral (T-210/T-212): tabela por concessão, camadas de material, obras por tipo. */
export const fmt = (n: number) => n.toLocaleString("pt-BR");
const TH = "text-left px-2 py-2 text-app-eyebrow font-mono uppercase tracking-[0.06em] text-lichen";
const TD = "px-2 py-2 text-app-cell text-right tnum";

export function TabelaConcessoes({ linhas }: { linhas: LinhaConcessao[] }) {
  const t = totais(linhas);
  const linha = (l: Omit<LinhaConcessao, "projeto_id">, total = false) => (
    <>
      <th scope="row" className={`px-2 py-2 text-left text-app-cell text-forest-ink ${total ? "font-semibold" : "font-normal"}`}>{l.nome}</th>
      <td className={TD}>{fmt(l.obras)}</td>
      <td className={TD}>{fmt(l.porSituacao.ativo)}</td>
      <td className={TD}>{fmt(l.fichas)}</td>
      <td className={TD}>{fmt(l.naoConformidades)}</td>
      <td className={TD}>{fmt(l.pendencias)}</td>
    </>
  );
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse">
        <caption className="sr-only">Indicadores por concessão</caption>
        <thead>
          <tr className="border-b border-data">
            <th scope="col" className={TH}>Concessão</th>
            <th scope="col" className={`${TH} text-right`}>Obras</th>
            <th scope="col" className={`${TH} text-right`}>Ativas</th>
            <th scope="col" className={`${TH} text-right`}>Fichas</th>
            <th scope="col" className={`${TH} text-right`}><abbr title="Não conformidades" className="no-underline">NC</abbr></th>
            <th scope="col" className={`${TH} text-right`}><abbr title="Pendências" className="no-underline">Pend.</abbr></th>
          </tr>
        </thead>
        <tbody>
          {linhas.map((l) => <tr key={l.projeto_id} className="border-b border-data">{linha(l)}</tr>)}
          {linhas.length > 1 && <tr>{linha({ ...t, nome: "Total" }, true)}</tr>}
        </tbody>
      </table>
    </div>
  );
}

export function CamadasMateriais({ contagem }: { contagem: Record<CamadaId, number> | null }) {
  return (
    <section aria-labelledby="painel-camadas" className="space-y-2">
      <h2 id="painel-camadas" className="font-display font-semibold text-[15px] text-forest-ink">Investigação e materiais</h2>
      <div className="grid grid-cols-2 gap-3">
        {CAMADAS.map((c) => <KpiCard key={c} size="sm" label={CAMADA_LABEL[c]} value={contagem ? fmt(contagem[c]) : "—"} />)}
      </div>
      {!contagem && (
        <p role="status" className="text-app-label text-status-warn-text">Contagens de investigação e materiais indisponíveis agora.</p>
      )}
    </section>
  );
}

export function ObrasPorTipo({ obras }: { obras: ObraEscolha[] }) {
  const tipos = contarPorTipo(obras);
  const max = Math.max(1, ...tipos.map((t) => t.n));
  return (
    <ul className="space-y-1.5">
      {tipos.map((t) => (
        <li key={t.tipo} className="grid grid-cols-[minmax(0,10rem)_1fr_auto] items-center gap-3 text-app-cell">
          <span className="truncate text-forest-ink">{t.tipo}</span>
          <span aria-hidden className="h-2 rounded-full bg-parchment overflow-hidden">
            <span className="block h-full rounded-full bg-accent-500" style={{ width: `${(t.n / max) * 100}%` }} />
          </span>
          <span className="tnum text-lichen">{fmt(t.n)}</span>
        </li>
      ))}
    </ul>
  );
}
