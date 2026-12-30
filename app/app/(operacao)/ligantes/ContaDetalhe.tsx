"use client";

import { useState } from "react";
import { cartaoCls } from "@/components/ui/cartaoCls";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { EmptyState } from "@/components/ui/EmptyState";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { TabPanel, Tabs } from "@/components/ui/Tabs";
import { formatDate } from "@/lib/domain/format";
import { diferencaPct, situacaoConta } from "@/lib/domain/ligante/conta";
import { paraCampoLocal } from "@/lib/domain/testemunho/extracao";
import type { ContaVista, EntregaVista, OpcoesPedido, PedidoVista, PodeLigante } from "@/lib/ligante_conta/schema";
import {
  diaMes,
  ROTULO_CONTA,
  ROTULO_ENTREGA,
  ROTULO_PEDIDO,
  STATUS_CONTA,
  STATUS_ENTREGA,
  STATUS_PEDIDO,
  textoNota,
  textoPct,
  textoT,
  textoTComSinal,
  type OpcaoDeChegada,
} from "@/lib/ligante_conta/status";
import { AvisoLeitura } from "./AcaoPanel";
import { Extrato, type ExtratoVista } from "./Extrato";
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
import { DecidirDiferencaPanel, MedicaoPanel, SaidaDiretaPanel, type MedicaoComDiferenca } from "./PaineisSaldo";

export interface ContaDetalheProps {
  conta: ContaVista;
  pode: PodeLigante;
  /** Novo pedido só desta conta; nulo quando a sessão não pede; `falha` = não foi possível ler. */
  opcoesPedido: OpcoesPedido | "falha" | null;
  opcoesChegada: OpcaoDeChegada[];
  /** Obras da usina ao alcance da sessão: as que podem receber saída direta. Nulo = não foi possível ler. */
  obrasSaida: { id: string; nome: string }[] | null;
  /** Nulo enquanto a conta não abriu. */
  extrato: ExtratoVista | null;
  /** Dia de hoje em Brasília (AAAA-MM-DD). */
  hoje: string;
}

/** Instante do banco → dia em Brasília (à noite, o dia em UTC já é o seguinte). */
const dia = (instante: string) => formatDate(paraCampoLocal(instante));
const card = `${cartaoCls} p-4 lg:p-5`;

function situacaoDaEntrega(e: EntregaVista) {
  if (e.recebimento?.anulado && e.situacao === "a_caminho") return <StatusBadge status="atencao" label="Chegada anulada" />;
  return <StatusBadge status={STATUS_ENTREGA[e.situacao]} label={ROTULO_ENTREGA[e.situacao]} />;
}

function Pedido({ conta, pedido, pode }: { conta: ContaVista; pedido: PedidoVista; pode: PodeLigante }) {
  const aberto = pedido.situacao !== "encerrado";
  const rotuloDe = (i: number) => `caminhão ${i + 1} do pedido ${pedido.numero}`;
  const colunas: DataTableColumn<EntregaVista>[] = [
    { key: "n", header: "Caminhão", accessor: (e) => pedido.entregas.indexOf(e) + 1 },
    { key: "t", header: "Toneladas", align: "right", accessor: (e) => <span className="tnum">{textoT(e.recebimento && !e.recebimento.anulado ? e.recebimento.pesoT : e.previstaT)}</span> },
    { key: "nota", header: "Nota", accessor: (e) => textoNota(e.recebimento) },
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
            Pedido {pedido.numero}, <span className="tnum">{textoT(pedido.quantidadeT)}</span> de {conta.liganteNome}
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
        Recebido: {textoT(pedido.recebidoT)}. A caminho: {textoT(pedido.aCaminhoT)}. Falta embarcar: {textoT(pedido.faltaT)}.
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

function Numero({ rotulo, valor, apoio, alerta }: { rotulo: string; valor: string; apoio: string; alerta?: boolean }) {
  return (
    <div className="px-4 py-3">
      <dt className="text-app-label text-lichen">{rotulo}</dt>
      <dd className={`font-display text-app-h2 tnum ${alerta ? "text-status-block-text" : "text-forest-ink"}`}>{valor}</dd>
      <dd className="text-app-label text-lichen tnum">{apoio}</dd>
    </div>
  );
}

function diferenca(conta: ContaVista): { valor: string; apoio: string } {
  const u = conta.saldo?.ultima;
  if (!u) return { valor: "Sem medição", apoio: "O gestor abre a conta com a primeira medição" };
  const em = diaMes(u.em);
  if (u.t === null) return { valor: "Sem toneladas", apoio: `Medida em ${em}, sem densidade ou fora da tabela` };
  if (u.diferencaT === null) return { valor: "Sem diferença", apoio: `Conta aberta em ${em}` };
  const pct = diferencaPct(u.diferencaT, u.teoricoT);
  const quando = u.decisao && u.decididoEm ? `${u.decisao === "ajustar" ? "ajustada" : "mantida"} em ${diaMes(u.decididoEm)}` : `medida em ${em}`;
  return { valor: textoTComSinal(u.diferencaT), apoio: pct === null ? quando : `${textoPct(pct)}, ${quando}` };
}

function Numeros({ conta }: { conta: ContaVista }) {
  const caminhoes = conta.pedidos.reduce((n, p) => n + p.entregas.filter((e) => e.situacao === "a_caminho").length, 0);
  const saldoT = conta.saldo?.saldoT ?? null;
  const dif = diferenca(conta);
  return (
    <dl data-testid="numeros-da-conta" className="grid overflow-hidden rounded-card data-border bg-paper divide-y divide-data sm:grid-cols-3 sm:divide-x sm:divide-y-0">
      <Numero
        rotulo="Saldo teórico"
        valor={saldoT === null ? "Sem saldo" : textoT(saldoT)}
        apoio={conta.minimoT === null ? "Mínimo não definido" : `Mínimo de ${textoT(conta.minimoT)}`}
        alerta={saldoT !== null && saldoT < 0}
      />
      <Numero rotulo="A caminho, fora do saldo" valor={textoT(conta.aCaminhoT)} apoio={caminhoes === 0 ? "Nenhum caminhão" : `${caminhoes} ${caminhoes === 1 ? "caminhão" : "caminhões"}`} />
      <Numero rotulo="Diferença na última medição" valor={dif.valor} apoio={dif.apoio} />
    </dl>
  );
}

/** Última medição que ainda espera a decisão do gestor; sem diferença não há o que decidir. */
function aDecidir(conta: ContaVista): MedicaoComDiferenca | null {
  const u = conta.saldo?.ultima;
  return u && !u.decisao && u.t !== null && u.teoricoT !== null && u.diferencaT ? { ...u, t: u.t, teoricoT: u.teoricoT, diferencaT: u.diferencaT } : null;
}

/** Uma conta: três números, as ações que a sessão pode e as abas Extrato e Pedidos. */
export function ContaDetalhe({ conta, pode, opcoesPedido, opcoesChegada, obrasSaida, extrato, hoje }: ContaDetalheProps) {
  const [escolhida, setAba] = useState<string | null>(null);
  // Sem escolha da pessoa, a aba segue a conta: gravar a primeira medição leva ao extrato.
  const aba = escolhida ?? (conta.saldo ? "extrato" : "pedidos");
  const situacao = situacaoConta({ saldoT: conta.saldo?.saldoT ?? null, minimoT: conta.minimoT });
  const pendente = pode.gerir ? aDecidir(conta) : null;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <StatusBadge status={STATUS_CONTA[situacao]} label={ROTULO_CONTA[situacao]} />
        {pode.gerir && <MinimoPanel conta={conta} />}
        {opcoesPedido && opcoesPedido !== "falha" && <NovoPedidoPanel opcoes={opcoesPedido} liganteId={conta.liganteId} ctaVariant="outline" />}
        {pode.receber && conta.saldo && obrasSaida && obrasSaida.length > 0 && <SaidaDiretaPanel conta={conta} saldoT={conta.saldo.saldoT} obras={obrasSaida} />}
        {pendente && conta.saldo && <DecidirDiferencaPanel conta={conta} saldoT={conta.saldo.saldoT} medicao={pendente} />}
        {/* A medição que abre a conta é só da gestão. */}
        {pode.receber && (conta.saldo || pode.gerir) && <MedicaoPanel conta={conta} />}
        {pode.receber && <ConfirmarChegadaPanel opcoes={opcoesChegada} ctaVariant="fill" />}
      </div>
      {pode.gerir && opcoesPedido === "falha" && <AvisoLeitura oQue="as opções de novo pedido" />}
      {pode.receber && obrasSaida === null && <AvisoLeitura oQue="as obras que recebem saída direta" />}
      <Numeros conta={conta} />
      <Tabs items={[{ value: "extrato", label: "Extrato" }, { value: "pedidos", label: "Pedidos" }]} value={aba} onValueChange={setAba}>
        <TabPanel value="extrato">
          {extrato ? (
            <Extrato conta={conta} extrato={extrato} podeGerir={pode.gerir} hoje={hoje} />
          ) : (
            <div className={card}>
              <EmptyState titulo="A conta ainda não abriu" descricao="O gestor abre a conta com a primeira medição do tanque. Depois disso, o extrato mostra chegadas, consumo e saídas." />
            </div>
          )}
        </TabPanel>
        <TabPanel value="pedidos">
          <div className="space-y-4">
            {conta.pedidos.length === 0 ? (
              <div className={card}>
                <EmptyState titulo="Nenhum pedido nesta conta" descricao="Os pedidos e as entregas dele aparecem aqui." />
              </div>
            ) : (
              conta.pedidos.map((p) => <Pedido key={p.id} conta={conta} pedido={p} pode={pode} />)
            )}
          </div>
        </TabPanel>
      </Tabs>
    </div>
  );
}
