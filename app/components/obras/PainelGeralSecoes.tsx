import type { ReactNode } from "react";
import { SondagensIcon } from "@/components/icons/nav";
import { KpiCard } from "@/components/ui/KpiCard";
import { contarPorTipo, totais, type LinhaConcessao } from "@/lib/domain/obra/painel";
import { CAMADAS, CAMADA_ICONE, CAMADA_LABEL, type CamadaId } from "@/lib/domain/obra/pontos";
import type { ObraEscolha, SituacaoObra } from "@/lib/domain/obra/escolha";
import { IconeObra } from "./IconeObra";
import { COR_CAMADA, COR_SITUACAO } from "./mapa_icones";

/** Seções do dashboard geral (T-210/T-212): tabela por concessão, camadas de material, obras por tipo. */
export const fmt = (n: number) => n.toLocaleString("pt-BR");
const TH = "text-left px-2 py-2.5 text-app-label font-semibold text-forest-ink whitespace-nowrap";
const TD = "px-2 py-2 text-app-cell text-right tnum";

export function TituloSecao({ id, icone, children }: { id: string; icone: ReactNode; children: ReactNode }) {
  return <h2 id={id} className="flex items-center gap-2 font-display text-app-card text-forest-ink">{icone}{children}</h2>;
}

/** Quadro na cor que a situação tem no mapa ao lado. */
export function AmostraSituacao({ situacao }: { situacao: SituacaoObra }) {
  return <span aria-hidden className="amostra" style={{ backgroundColor: COR_SITUACAO[situacao] }} />;
}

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
    <div className="relative overflow-x-auto rounded-card border border-data">
      <table className="w-full border-collapse">
        <caption className="sr-only">Indicadores por concessão</caption>
        <thead>
          <tr className="bg-cabecalho">
            <th scope="col" className={TH}>Concessão</th>
            <th scope="col" className={`${TH} text-right`}>Obras</th>
            <th scope="col" className={`${TH} text-right`}>Ativas</th>
            <th scope="col" className={`${TH} text-right`}>Fichas</th>
            <th scope="col" className={`${TH} text-right`}><abbr title="Não conformidades" className="no-underline">NC</abbr></th>
            <th scope="col" className={`${TH} text-right`}><abbr title="Pendências" className="no-underline">Pend.</abbr></th>
          </tr>
        </thead>
        <tbody>
          {linhas.map((l) => <tr key={l.projeto_id} className="border-t border-data">{linha(l)}</tr>)}
          {linhas.length > 1 && <tr className="border-t border-data bg-parchment">{linha({ ...t, nome: "Total" }, true)}</tr>}
        </tbody>
      </table>
    </div>
  );
}

export function CamadasMateriais({ contagem }: { contagem: Record<CamadaId, number> | null }) {
  return (
    <section aria-labelledby="painel-camadas" className="space-y-2">
      <TituloSecao id="painel-camadas" icone={<SondagensIcon width={20} height={20} />}>Investigação e materiais</TituloSecao>
      <div className="grid grid-cols-2 gap-3">
        {CAMADAS.map((c) => (
          <KpiCard
            key={c} size="sm" label={CAMADA_LABEL[c]} value={contagem ? fmt(contagem[c]) : "—"}
            icone={<span className="flex-none" style={{ color: COR_CAMADA[c] }}><IconeObra chave={CAMADA_ICONE[c]} size={18} /></span>}
          />
        ))}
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
          <span className="flex min-w-0 items-center gap-2 text-forest-ink">
            <IconeObra chave={obras.find((o) => o.tipo_rotulo === t.tipo)?.tipo_chave ?? null} size={18} className="flex-none" />
            <span className="truncate" title={t.tipo}>{t.tipo}</span>
          </span>
          <span aria-hidden className="h-2 bg-parchment">
            <span className="block h-full bg-accent-500" style={{ width: `${(t.n / max) * 100}%` }} />
          </span>
          <span className="tnum text-lichen">{fmt(t.n)}</span>
        </li>
      ))}
    </ul>
  );
}
