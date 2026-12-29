"use client";

import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { EmptyState } from "@/components/ui/EmptyState";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { formatDate, formatDecimalAte } from "@/lib/domain/format";
import { paraCampoLocal } from "@/lib/domain/testemunho/extracao";
import type { ContaVista, EntregaVista, OpcoesPedido, PedidoVista, PodeLigante } from "@/lib/ligante_conta/schema";
import { ROTULO_ENTREGA, ROTULO_PEDIDO, STATUS_ENTREGA, STATUS_PEDIDO, type OpcaoDeChegada } from "@/lib/ligante_conta/status";
import {
  AnularChegadaPanel,
  CancelarEntregaPanel,
  ConfirmarChegadaPanel,
  CorrigirChegadaPanel,
  EncerrarPedidoPanel,
  MarcarACaminhoPanel,
  MinimoPanel,
  NovoPedidoPanel,
} from "./Paineis";

export interface ContaDetalheProps {
  conta: ContaVista;
  pode: PodeLigante;
  /** Novo pedido só desta conta; nulo quando a sessão não pede. */
  opcoesPedido: OpcoesPedido | null;
  opcoesChegada: OpcaoDeChegada[];
}

/** Instante do banco → dia em Brasília (à noite, o dia em UTC já é o seguinte). */
const dia = (instante: string) => formatDate(paraCampoLocal(instante));
const t = (n: number) => `${formatDecimalAte(n, 3)} t`;
const card = "rounded-card bg-section-registry elev-lattice p-4 lg:p-5";

function situacaoDaEntrega(e: EntregaVista) {
  if (e.recebimento?.anulado && e.situacao === "a_caminho") return <StatusBadge status="atencao" label="Chegada anulada" />;
  return <StatusBadge status={STATUS_ENTREGA[e.situacao]} label={ROTULO_ENTREGA[e.situacao]} />;
}

function Pedido({ conta, pedido, pode }: { conta: ContaVista; pedido: PedidoVista; pode: PodeLigante }) {
  const aberto = pedido.situacao !== "encerrado";
  const rotuloDe = (i: number) => `caminhão ${i + 1} do pedido ${pedido.numero}`;
  const colunas: DataTableColumn<EntregaVista>[] = [
    { key: "n", header: "Caminhão", accessor: (e) => pedido.entregas.indexOf(e) + 1 },
    { key: "t", header: "Toneladas", align: "right", accessor: (e) => <span className="tnum">{t(e.recebimento && !e.recebimento.anulado ? e.recebimento.pesoT : e.previstaT)}</span> },
    { key: "nota", header: "Nota", accessor: (e) => e.recebimento?.notaNumero ?? "Sem nota" },
    { key: "sit", header: "Situação", render: situacaoDaEntrega },
    {
      key: "acoes",
      header: "Ações",
      render: (e) => {
        const i = pedido.entregas.indexOf(e);
        return (
          <div className="flex flex-wrap gap-2">
            {pode.gerir && e.recebimento && e.situacao !== "cancelada" && <CorrigirChegadaPanel conta={conta} entrega={e} rotulo={rotuloDe(i)} />}
            {pode.gerir && e.situacao === "recebida" && <AnularChegadaPanel entrega={e} rotulo={rotuloDe(i)} />}
            {pode.gerir && e.situacao === "a_caminho" && <CancelarEntregaPanel entrega={e} rotulo={rotuloDe(i)} />}
          </div>
        );
      },
    },
  ];
  return (
    <section className={card} aria-label={`Pedido ${pedido.numero}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-display text-app-card text-forest-ink">
            Pedido {pedido.numero}, <span className="tnum">{t(pedido.quantidadeT)}</span> de {conta.liganteNome}
          </h3>
          <p className="text-app-label text-lichen wrap-break-word">
            {pedido.fornecedorNome}. Pedido {pedido.obraNome ? `pela ${pedido.obraNome}` : "por outra obra da usina"} em {dia(pedido.criadoEm)}.
            {pedido.previstoPara && ` Previsto para ${formatDate(pedido.previstoPara)}.`}
          </p>
          {pedido.observacao && <p className="text-app-label text-lichen wrap-break-word">{pedido.observacao}</p>}
        </div>
        <StatusBadge status={STATUS_PEDIDO[pedido.situacao]} label={ROTULO_PEDIDO[pedido.situacao]} />
      </div>
      {pedido.entregas.length > 0 && (
        <DataTable className="mt-3" columns={colunas} rows={pedido.entregas} rowKey={(e) => e.id} ariaLabel={`Entregas do pedido ${pedido.numero}`} />
      )}
      <p className="mt-3 text-app-body text-forest-ink tnum">
        Recebido: {t(pedido.recebidoT)}. A caminho: {t(pedido.aCaminhoT)}. Falta embarcar: {t(pedido.faltaT)}.
      </p>
      {pedido.encerradoEm && (
        <p className="text-app-label text-lichen wrap-break-word">
          Encerrado em {dia(pedido.encerradoEm)}. Motivo: {pedido.encerradoMotivo}
        </p>
      )}
      {aberto && (pode.marcar || pode.gerir) && (
        <div className="mt-3 flex flex-wrap gap-3">
          {pode.marcar && <MarcarACaminhoPanel pedido={pedido} />}
          {pode.gerir && <EncerrarPedidoPanel pedido={pedido} />}
        </div>
      )}
    </section>
  );
}

/** Uma conta: só "Pedidos e entregas" nesta fatia. O extrato, a medição e a diferença vêm depois. */
export function ContaDetalhe({ conta, pode, opcoesPedido, opcoesChegada }: ContaDetalheProps) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <p className="text-app-body text-forest-ink tnum">A caminho: {t(conta.aCaminhoT)}</p>
        <p className="text-app-body text-forest-ink tnum">Mínimo: {conta.minimoT === null ? "Não definido" : t(conta.minimoT)}</p>
        {pode.gerir && <MinimoPanel conta={conta} />}
        {pode.receber && <ConfirmarChegadaPanel opcoes={opcoesChegada} />}
        {opcoesPedido && <NovoPedidoPanel opcoes={opcoesPedido} liganteId={conta.liganteId} />}
      </div>
      <h2 className="font-display text-app-h2 text-forest-ink">Pedidos e entregas</h2>
      {conta.pedidos.length === 0 ? (
        <div className={card}>
          <EmptyState titulo="Nenhum pedido nesta conta" descricao="Os pedidos e as entregas dele aparecem aqui." />
        </div>
      ) : (
        conta.pedidos.map((p) => <Pedido key={p.id} conta={conta} pedido={p} pode={pode} />)
      )}
    </div>
  );
}
