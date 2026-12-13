/**
 * Tipos e helpers puros do domínio BI (T-102 — gráfico produzida × aplicada).
 *
 * Domínio próprio (`lib/bi/`) porque cruza `lote_usinagem` + `aplicacao_cbuq`
 * — morar em `lib/lote/` ou `lib/trecho/` criaria import cruzado entre
 * módulos irmãos. Helpers são puros (sem Supabase) para teste direto.
 */

/**
 * Filtro CONSERVADOR de status (decisão T-102, 2026-09-02):
 * - Produzida = lotes com status real no fluxo (exclui `rascunho`).
 * - Aplicada = aplicações efetivamente no campo (exclui `rascunho` e `rejeitada`).
 */
export const LOTE_STATUS_BI = ["valido", "bloqueado", "liberado"] as const;
export const APLICACAO_STATUS_BI = ["em_execucao", "liberada"] as const;

/** Row mínima de `lote_usinagem` para o BI (Postgrest: numeric vem como string). */
export interface LoteBiRow {
  data_usinagem: string;
  quantidade_usinada_t: number | string | null;
}

/** Row mínima de `aplicacao_cbuq` para o BI (`quantidade_t` é nullable). */
export interface AplicacaoBiRow {
  data_aplicacao: string;
  quantidade_t: number | string | null;
}

/** Uma barra por mês — `mes` é a chave de agregação, `mesLabel` é display. */
export interface BiMensalRow {
  mes: string; // "yyyy-mm"
  mesLabel: string; // "set/26"
  produzidaT: number;
  aplicadaT: number;
}

const MESES_PT_BR = new Intl.DateTimeFormat("pt-BR", { month: "short" });

/** Rótulo de exibição de um mês "yyyy-mm" → "set/26". */
export function rotuloMesPtBr(mes: string): string {
  const ano = mes.slice(0, 4);
  const data = new Date(Number(ano), Number(mes.slice(5, 7)) - 1, 1);
  return `${MESES_PT_BR.format(data).replace(".", "")}/${ano.slice(2)}`;
}

/** Chave "yyyy-mm" de uma data LOCAL (construtor local, sem UTC drift). */
function chaveMesLocal(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

/**
 * Agrega lotes + aplicações em buckets mensais dos últimos `meses` meses
 * (janela fecha no mês corrente, mais recente por último).
 *
 * Agrupa por `data.slice(0, 7)` STRING — nunca `new Date(iso)`, que em TZ
 * negativa desloca "2026-09-01" (meia-noite UTC) para o mês anterior
 * (lição registrada em §Licoes do SPECS). Rows fora da janela são ignoradas.
 */
export function agregarPorMes(
  lotes: readonly LoteBiRow[],
  aplicacoes: readonly AplicacaoBiRow[],
  meses = 12
): BiMensalRow[] {
  const hoje = new Date();
  const chaves: string[] = [];
  for (let i = meses - 1; i >= 0; i--) {
    chaves.push(chaveMesLocal(new Date(hoje.getFullYear(), hoje.getMonth() - i, 1)));
  }

  const produzida = new Map<string, number>(chaves.map((c) => [c, 0]));
  const aplicada = new Map<string, number>(chaves.map((c) => [c, 0]));

  for (const l of lotes) {
    const atual = produzida.get(l.data_usinagem.slice(0, 7));
    if (atual !== undefined) {
      produzida.set(l.data_usinagem.slice(0, 7), atual + Number(l.quantidade_usinada_t ?? 0));
    }
  }
  for (const a of aplicacoes) {
    const atual = aplicada.get(a.data_aplicacao.slice(0, 7));
    if (atual !== undefined) {
      aplicada.set(a.data_aplicacao.slice(0, 7), atual + Number(a.quantidade_t ?? 0));
    }
  }

  return chaves.map((c) => ({
    mes: c,
    mesLabel: rotuloMesPtBr(c),
    produzidaT: produzida.get(c) ?? 0,
    aplicadaT: aplicada.get(c) ?? 0,
  }));
}

// ----------------------------------------------------------------------------
// T-109 — relatório CAP recebido × consumido × medido, por período/fornecedor.
// ----------------------------------------------------------------------------

const SEM_FORNECEDOR = "Sem fornecedor";

/** Row mínima de `nota_fiscal` para o relatório (join `fornecedor:fornecedor(nome)`). */
export interface NfeCapRow {
  data_nf: string;
  quantidade_t: number | string | null;
  fornecedor_nome: string | null;
}

/** Row mínima de `lote_usinagem` + join `projeto_dosagem` para o relatório. */
export interface LoteCapRow {
  data_usinagem: string;
  quantidade_usinada_t: number | string | null;
  teor_ligante_alvo: number | string | null;
  teor_ligante_aferido: number | string | null;
}

/** Recebido de um mês, quebrado por fornecedor. */
export interface RecebidoFornecedorRow {
  fornecedorNome: string;
  quantidadeT: number;
}

/** Uma linha do relatório CAP — `mes` é a chave de agregação. */
export interface RelatorioCapMensalRow {
  mes: string; // "yyyy-mm"
  mesLabel: string; // "set/26"
  recebidoTotalT: number;
  recebidoPorFornecedor: RecebidoFornecedorRow[];
  /** Consumo teórico (lote × teor_ligante_alvo da dosagem) — mesma fórmula de `vw_estoque_ligante_saldo`. */
  consumidoT: number;
  /** Consumo medido (lote × teor_ligante_aferido) — `null` quando nenhum lote do mês tem aferição. */
  medidoT: number | null;
}

/**
 * Agrega NF-e (recebido) + lote/dosagem (consumido teórico + medido) em
 * buckets mensais dos últimos `meses` meses — mesmo padrão de `agregarPorMes`
 * (chave "yyyy-mm" por slice de string, janela pré-populada com zero).
 *
 * `medidoT` fica `null` no mês sem nenhum lote com `teor_ligante_aferido`
 * preenchido (distingue "não medido" de "medido zero" — mesmo padrão anti-
 * falso-positivo do T-106/T-108).
 */
export function agregarRelatorioCap(
  nfes: readonly NfeCapRow[],
  lotes: readonly LoteCapRow[],
  meses = 12
): RelatorioCapMensalRow[] {
  const hoje = new Date();
  const chaves: string[] = [];
  for (let i = meses - 1; i >= 0; i--) {
    chaves.push(chaveMesLocal(new Date(hoje.getFullYear(), hoje.getMonth() - i, 1)));
  }

  const recebidoPorMes = new Map<string, Map<string, number>>(chaves.map((c) => [c, new Map()]));
  const consumidoPorMes = new Map<string, number>(chaves.map((c) => [c, 0]));
  const medidoPorMes = new Map<string, number>(chaves.map((c) => [c, 0]));
  const temMedidoPorMes = new Map<string, boolean>(chaves.map((c) => [c, false]));

  for (const nf of nfes) {
    const mes = nf.data_nf.slice(0, 7);
    const porFornecedor = recebidoPorMes.get(mes);
    if (!porFornecedor) continue;
    const nome = nf.fornecedor_nome ?? SEM_FORNECEDOR;
    porFornecedor.set(nome, (porFornecedor.get(nome) ?? 0) + Number(nf.quantidade_t ?? 0));
  }

  for (const l of lotes) {
    const mes = l.data_usinagem.slice(0, 7);
    if (!consumidoPorMes.has(mes)) continue;
    const quantidade = Number(l.quantidade_usinada_t ?? 0);

    if (l.teor_ligante_alvo !== null) {
      consumidoPorMes.set(
        mes,
        consumidoPorMes.get(mes)! + (quantidade * Number(l.teor_ligante_alvo)) / 100
      );
    }
    if (l.teor_ligante_aferido !== null) {
      medidoPorMes.set(
        mes,
        medidoPorMes.get(mes)! + (quantidade * Number(l.teor_ligante_aferido)) / 100
      );
      temMedidoPorMes.set(mes, true);
    }
  }

  return chaves.map((c) => {
    const porFornecedor = [...recebidoPorMes.get(c)!.entries()]
      .map(([fornecedorNome, quantidadeT]) => ({ fornecedorNome, quantidadeT }))
      .sort((a, b) =>
        a.fornecedorNome === SEM_FORNECEDOR
          ? 1
          : b.fornecedorNome === SEM_FORNECEDOR
            ? -1
            : a.fornecedorNome.localeCompare(b.fornecedorNome)
      );

    return {
      mes: c,
      mesLabel: rotuloMesPtBr(c),
      recebidoTotalT: porFornecedor.reduce((acc, r) => acc + r.quantidadeT, 0),
      recebidoPorFornecedor: porFornecedor,
      consumidoT: consumidoPorMes.get(c) ?? 0,
      medidoT: temMedidoPorMes.get(c) ? medidoPorMes.get(c)! : null,
    };
  });
}
