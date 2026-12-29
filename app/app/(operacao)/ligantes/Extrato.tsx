"use client";

import { useRouter } from "next/navigation";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { DateRangePicker } from "@/components/ui/DateRangePicker";
import { ErrorState } from "@/components/ui/ErrorState";
import { Pagination } from "@/components/ui/Pagination";
import { formatDate } from "@/lib/domain/format";
import { paraCampoLocal } from "@/lib/domain/testemunho/extracao";
import { EXTRATO_POR_PAGINA, type ConsumoObraVista, type ContaVista, type MovimentoVista, type PeriodoExtrato, type SaldoVista } from "@/lib/ligante_conta/schema";
import { descricaoMovimento, mudouDepoisDoAjuste, textoT, textoTComSinal } from "@/lib/ligante_conta/status";
import { AnularMedicaoPanel, AnularSaidaPanel } from "./PaineisSaldo";

type Leitura<T> = ({ ok: true } & T) | { ok: false; error: string };

export interface ExtratoVista {
  periodo: PeriodoExtrato;
  pagina: number;
  leitura: Leitura<{ movimentos: MovimentoVista[]; total: number }>;
  consumo: Leitura<{ obras: ConsumoObraVista[] }>;
}

export interface ExtratoProps {
  conta: ContaVista;
  extrato: ExtratoVista;
  podeGerir: boolean;
  /** Dia de hoje em Brasília (AAAA-MM-DD): limite do período. */
  hoje: string;
}

const CARD = "rounded-card bg-section-registry elev-lattice";
const Apoio = ({ children }: { children: React.ReactNode }) => <span className="block text-app-label text-lichen wrap-break-word">{children}</span>;

function pelaReceita(m: MovimentoVista): string {
  if (m.t === null || (m.tipo === "medicao" && m.t === 0)) return "Sem ajuste";
  return m.tipo === "abertura" ? textoT(m.t) : textoTComSinal(m.t);
}

function peloLaboratorio(m: MovimentoVista): string | null {
  if (m.tipo !== "consumo") return null;
  if (m.laboratorioT !== null) return textoTComSinal(m.laboratorioT);
  return m.laboratorio === "restrito" ? "Não disponível" : "Sem ensaio";
}

function colunas(movimentos: MovimentoVista[], podeGerir: boolean, ultima: SaldoVista["ultima"]): DataTableColumn<MovimentoVista>[] {
  // Quem não vê os ensaios de nenhuma das obras (o fiscal da usina) não ganha uma coluna vazia.
  const comLaboratorio = movimentos.some((m) => m.tipo === "consumo" && m.laboratorio !== "restrito");
  return [
    { key: "data", header: "Data", accessor: (m) => formatDate(paraCampoLocal(m.quando)) },
    {
      key: "movimento",
      header: "Movimento",
      render: (m) => {
        const { titulo, detalhe } = descricaoMovimento(m);
        return (
          <>
            <span className="block">{titulo}</span>
            {detalhe && <Apoio>{detalhe}</Apoio>}
            {mudouDepoisDoAjuste(m) && <span className="block text-app-label text-status-warn-text">Os lançamentos mudaram depois do ajuste.</span>}
            {/* Só a última medição se anula: mexer em uma antiga mudaria o que as seguintes compararam. */}
            {podeGerir && ultima && m.refId === ultima.id && (
              <div className="mt-2">
                <AnularMedicaoPanel medicao={ultima} />
              </div>
            )}
            {podeGerir && m.tipo === "saida_direta" && (
              <div className="mt-2">
                <AnularSaidaPanel saidaId={m.refId} rotulo={`${m.t === null ? "" : `${textoT(-m.t)} `}em ${formatDate(paraCampoLocal(m.quando))}`} />
              </div>
            )}
          </>
        );
      },
    },
    {
      key: "obra",
      header: "Obra",
      render: (m) =>
        m.obraNome && (
          <>
            <span className="block">{m.obraNome}</span>
            {m.outraConcessao && <Apoio>Outra concessão</Apoio>}
          </>
        ),
    },
    { key: "receita", header: "Pela receita", align: "right", accessor: pelaReceita },
    ...(comLaboratorio ? [{ key: "laboratorio", header: "Pelo laboratório", align: "right" as const, accessor: peloLaboratorio }] : []),
    { key: "saldo", header: "Saldo", align: "right", accessor: (m) => textoT(m.saldoT) },
  ];
}

function ConsumoPorObra({ obras }: { obras: ConsumoObraVista[] }) {
  const celula = "px-4 py-2.5 text-app-body text-forest-ink";
  return (
    <section className="space-y-2">
      <h3 id="consumo-por-obra" className="font-display text-app-card text-forest-ink">
        Consumo por obra no período
      </h3>
      <table aria-labelledby="consumo-por-obra" className="w-full max-w-md border-collapse bg-paper data-border rounded-card">
        <tbody>
          {obras.map((o) => (
            <tr key={o.obraId} className="border-b border-subtle">
              <th scope="row" className={`${celula} text-left font-normal`}>
                {o.obraNome}
              </th>
              <td className={`${celula} text-right tnum`}>{textoT(o.t)}</td>
            </tr>
          ))}
          <tr>
            <th scope="row" className={`${celula} text-left font-bold`}>
              Total
            </th>
            <td className={`${celula} text-right font-bold tnum`}>{textoT(obras.reduce((s, o) => s + o.t, 0))}</td>
          </tr>
        </tbody>
      </table>
    </section>
  );
}

/** Extrato da conta aberta, do mais novo para o mais velho. O período e a página ficam no endereço. */
export function Extrato({ conta, extrato, podeGerir, hoje }: ExtratoProps) {
  const router = useRouter();
  const { periodo, pagina, leitura, consumo } = extrato;
  const ir = ({ de, ate }: PeriodoExtrato, novaPagina = 1) => {
    const q = new URLSearchParams();
    if (de) q.set("de", de);
    if (ate) q.set("ate", ate);
    if (novaPagina > 1) q.set("pagina", String(novaPagina));
    router.push(`/ligantes/${conta.id}${q.size ? `?${q}` : ""}`, { scroll: false });
  };
  const semDesconto = conta.saldo?.massaSemDescontoT ?? 0;

  return (
    <div className="space-y-4">
      <DateRangePicker
        value={{ inicio: periodo.de, fim: periodo.ate }}
        onChange={({ inicio, fim }) => ir({ de: inicio, ate: fim })}
        max={hoje}
        ariaLabel="Período do extrato"
        startLabel="De"
        endLabel="Até"
      />
      {semDesconto > 0 && (
        <p className="text-app-body text-status-warn-text">
          {textoT(semDesconto)} de massa saíram com receita sem ligante e não descontaram. Confira a receita.
        </p>
      )}
      {leitura.ok ? (
        <>
          <DataTable
            columns={colunas(leitura.movimentos, podeGerir, conta.saldo?.ultima ?? null)}
            rows={leitura.movimentos}
            rowKey={(m) => `${m.tipo}-${m.refId}-${m.obraId}-${m.quando}`}
            ariaLabel="Extrato da conta"
            emptyMessage="Nenhum movimento no período"
            testId="extrato-ligante"
          />
          {leitura.total > EXTRATO_POR_PAGINA && (
            <Pagination pagina={pagina} porPagina={EXTRATO_POR_PAGINA} total={leitura.total} onPaginaChange={(p) => ir(periodo, p)} />
          )}
        </>
      ) : (
        <div className={CARD}>
          <ErrorState titulo="Extrato fora do ar" descricao={leitura.error} />
        </div>
      )}
      {/* A falha do consumo só aparece sozinha quando o extrato abriu: a frase é a mesma. */}
      {consumo.ok
        ? consumo.obras.length > 0 && <ConsumoPorObra obras={consumo.obras} />
        : leitura.ok && <p className="text-app-body text-status-block-text">Não foi possível carregar o consumo por obra. Atualize a página.</p>}
      <ul className="list-disc space-y-1 pl-5 text-app-body text-lichen max-w-2xl">
        <li>O saldo usa o teor da receita. O consumo pelo laboratório fica ao lado e não muda o saldo.</li>
        <li>Carga cancelada não desconta. Lote bloqueado desconta, porque a massa foi produzida.</li>
      </ul>
    </div>
  );
}
