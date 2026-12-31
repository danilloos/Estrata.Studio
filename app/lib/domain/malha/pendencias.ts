/**
 * Pendências de configuração da concessão (T-168b).
 *
 * Spec — SPECS-Pavicycle.studio.md §T-168b. Motor puro: recebe malha, lotes e
 * obras já lidos e devolve o que ainda falta configurar, em ordem de etapa do
 * wizard. Como o aviso "fora do lote" (§6.3) e a etapa corrente (T-169 §9), é
 * DERIVADO na leitura — nunca gravado (padrão T-24).
 *
 * A Revisão do wizard consome `pendenciasDasObras`/`descreverPendencia`: os
 * textos dela vêm daqui, para a visão geral do /admin e a Revisão contarem a
 * mesma história.
 *
 * Tipos estruturais próprios (sem importar de `lib/malha/queries`): o módulo
 * de domínio não depende da camada de I/O.
 */
import { verificarParticao, type MarcoEndereco, type FaixaLote } from "./particao";
import { foraDaFatia, segmentoForaDaObra } from "./obras";

export interface FaixaKm {
  rodovia: string;
  km_inicial: number;
  km_final: number;
}

export interface LoteParaPendencia {
  id: string;
  codigo: string;
  faixas: FaixaKm[];
}

export interface ObraParaPendencia {
  id: string;
  nome: string;
  lote_concessao_id: string | null;
  faixas: FaixaKm[];
  trechos: { rodovia: string; km_inicial: number; km_final: number | null }[];
}

export interface EntradaPendencias {
  marcos: MarcoEndereco[];
  lotes: LoteParaPendencia[];
  obras: ObraParaPendencia[];
}

export type Pendencia =
  | { tipo: "sem_malha"; etapa: "malha" }
  | { tipo: "malha_descoberta"; etapa: "lotes"; coberturaPct: number; lacunas: number }
  | { tipo: "lote_sem_faixa"; etapa: "lotes"; lotes: string[] } // códigos, ordem de entrada
  | { tipo: "sem_obras"; etapa: "obras" }
  | { tipo: "obra_sem_lote"; etapa: "obras"; obras: string[] } // nomes, ordem de entrada
  | { tipo: "faixa_fora_do_lote"; etapa: "obras"; faixas: number }
  | { tipo: "obra_sem_segmento"; etapa: "segmentos"; obras: string[] } // nomes
  | { tipo: "segmento_fora_da_obra"; etapa: "segmentos"; segmentos: number }
  // 0259: sem laboratório ou sem responsável marcado, a ficha não valida. Resolve-se em Laboratórios, não no wizard.
  | { tipo: "obra_sem_laboratorio"; etapa: null; quantidade: number }
  | { tipo: "laboratorio_sem_responsavel"; etapa: null; laboratorios: { id: string; nome: string }[] };

/** Linha de `assinatura_pendencias` (0259), uma por concessão. */
export interface AssinaturaPendencias {
  projeto_id: string;
  obras_sem_laboratorio: number;
  laboratorios_sem_responsavel: { id: string; nome: string }[];
}

/** O que falta para o laudo poder ser assinado nesta concessão. */
export function pendenciasDaAssinatura(l: AssinaturaPendencias | undefined): Pendencia[] {
  const pendencias: Pendencia[] = [];
  if (l && l.obras_sem_laboratorio > 0) {
    pendencias.push({ tipo: "obra_sem_laboratorio", etapa: null, quantidade: l.obras_sem_laboratorio });
  }
  if (l && l.laboratorios_sem_responsavel.length > 0) {
    pendencias.push({ tipo: "laboratorio_sem_responsavel", etapa: null, laboratorios: l.laboratorios_sem_responsavel });
  }
  return pendencias;
}

/**
 * Faixas de obra fora das fatias do lote da própria obra (§6.3). Obra sem lote
 * — ou com lote que não está em `lotes` — não tem fatia contra a qual medir:
 * conta 0, sem aviso.
 */
export function contarFaixasForaDoLote(lotes: LoteParaPendencia[], obras: ObraParaPendencia[]): number {
  return obras.reduce((soma, o) => {
    const lote = lotes.find((l) => l.id === o.lote_concessao_id);
    if (!lote) return soma;
    const faixasDoLote: FaixaLote[] = lote.faixas.map((f) => ({ ...f, lote: lote.codigo }));
    return soma + o.faixas.filter((f) => foraDaFatia(f, faixasDoLote)).length;
  }, 0);
}

/** Pendências das obras, na ordem em que a Revisão do wizard as exibe. */
export function pendenciasDasObras(lotes: LoteParaPendencia[], obras: ObraParaPendencia[]): Pendencia[] {
  const semLote = obras.filter((o) => o.lote_concessao_id === null).map((o) => o.nome);
  const faixasFora = contarFaixasForaDoLote(lotes, obras);
  const segmentosFora = obras.reduce(
    (soma, o) => soma + o.trechos.filter((t) => segmentoForaDaObra(t, o.faixas)).length,
    0
  );
  const semSegmento = obras.filter((o) => o.trechos.length === 0).map((o) => o.nome);

  const pendencias: Pendencia[] = [];
  if (semLote.length > 0) pendencias.push({ tipo: "obra_sem_lote", etapa: "obras", obras: semLote });
  if (faixasFora > 0) pendencias.push({ tipo: "faixa_fora_do_lote", etapa: "obras", faixas: faixasFora });
  if (segmentosFora > 0) {
    pendencias.push({ tipo: "segmento_fora_da_obra", etapa: "segmentos", segmentos: segmentosFora });
  }
  if (semSegmento.length > 0) pendencias.push({ tipo: "obra_sem_segmento", etapa: "segmentos", obras: semSegmento });
  return pendencias;
}

/** Pendências da concessão inteira, na ordem das etapas do wizard. */
export function pendenciasDaConcessao(e: EntradaPendencias): Pendencia[] {
  if (e.marcos.length === 0) return [{ tipo: "sem_malha", etapa: "malha" }];

  const pendencias: Pendencia[] = [];

  const particao = verificarParticao(
    e.marcos,
    e.lotes.flatMap((l) => l.faixas.map((f) => ({ ...f, lote: l.codigo })))
  );
  if (particao.coberturaPct < 100) {
    pendencias.push({
      tipo: "malha_descoberta",
      etapa: "lotes",
      coberturaPct: particao.coberturaPct,
      lacunas: particao.lacunas.length,
    });
  }

  const lotesSemFaixa = e.lotes.filter((l) => l.faixas.length === 0).map((l) => l.codigo);
  if (lotesSemFaixa.length > 0) pendencias.push({ tipo: "lote_sem_faixa", etapa: "lotes", lotes: lotesSemFaixa });

  if (e.obras.length === 0) pendencias.push({ tipo: "sem_obras", etapa: "obras" });
  else pendencias.push(...pendenciasDasObras(e.lotes, e.obras));

  return pendencias;
}

const plural = (n: number, singular: string, mais: string) => (n === 1 ? singular : mais);

export function descreverPendencia(p: Pendencia): string {
  switch (p.tipo) {
    case "sem_malha":
      return "Malha rodoviária não importada.";
    case "malha_descoberta": {
      // Trunca (não arredonda): 99,96% arredondado mostraria "100%" ao lado de uma lacuna.
      const pct = (Math.floor(p.coberturaPct * 10) / 10).toLocaleString("pt-BR", { maximumFractionDigits: 1 });
      return `Lotes cobrem ${pct}% da malha — ${p.lacunas === 1 ? "1 lacuna" : `${p.lacunas} lacunas`}.`;
    }
    case "lote_sem_faixa": {
      const n = p.lotes.length;
      return plural(n, "1 lote sem faixa de malha.", `${n} lotes sem faixa de malha.`);
    }
    case "sem_obras":
      return "Nenhuma obra cadastrada.";
    case "obra_sem_lote": {
      const n = p.obras.length;
      return plural(n, "1 obra sem lote.", `${n} obras sem lote.`);
    }
    case "faixa_fora_do_lote":
      return plural(
        p.faixas,
        "1 faixa de obra fora das fatias do lote da obra (§6.3).",
        `${p.faixas} faixas de obra fora das fatias dos seus lotes (§6.3).`
      );
    case "obra_sem_segmento": {
      const n = p.obras.length;
      return plural(n, "1 obra sem segmento.", `${n} obras sem segmento.`);
    }
    case "obra_sem_laboratorio":
      return plural(
        p.quantidade,
        "1 obra sem laboratório ligado: as fichas dela não podem ser assinadas nem validadas.",
        `${p.quantidade} obras sem laboratório ligado: as fichas delas não podem ser assinadas nem validadas.`
      );
    case "laboratorio_sem_responsavel":
      return plural(
        p.laboratorios.length,
        "1 laboratório sem laboratorista responsável marcado: ninguém assina os laudos dele.",
        `${p.laboratorios.length} laboratórios sem laboratorista responsável marcado: ninguém assina os laudos deles.`
      );
    case "segmento_fora_da_obra":
      return plural(
        p.segmentos,
        "1 segmento fora das faixas da sua obra (§6.3).",
        `${p.segmentos} segmentos fora das faixas das suas obras (§6.3).`
      );
  }
}
