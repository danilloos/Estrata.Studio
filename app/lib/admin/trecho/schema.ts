import { z, msgTipo } from "@/lib/zod";
import { formatDate, hojeLocal } from "@/lib/domain/format";
import type { LocalizacaoAcesso } from "@/lib/domain/obra/localizacao";

/**
 * Trechos homogêneos (T-281) — constantes, tipos e leitura em palavras do que o
 * banco devolve. Módulo puro (sem `server-only`): o cliente e o servidor usam.
 * Os valores abaixo têm teste de paridade com a migration 0166
 * (`lib/admin/trecho/__tests__/schema.test.ts`).
 */

// ---- Lado da pista nova (DECISÃO-129) ----------------------------------

export const LADOS_PISTA_NOVA = ["direito", "esquerdo"] as const;
export type LadoPistaNova = (typeof LADOS_PISTA_NOVA)[number];

export const LADO_PISTA_NOVA_LABEL: Record<LadoPistaNova, string> = {
  direito: "Direito",
  esquerdo: "Esquerdo",
};
export const LADO_NAO_INFORMADO = "Não informado";
export const DICA_LADO_PISTA_NOVA =
  "Lado em que fica a pista nova para quem segue no sentido crescente do quilômetro.";

/** "" e nulo (opção "Não informado") viram nulo; outro valor é recusado. */
export const ladoPistaNovaSchema = z
  .union([z.enum(LADOS_PISTA_NOVA), z.literal(""), z.null()])
  .transform((v) => (v === "" || v === null ? null : v));

// ---- Palavra que o cliente usa para o lote (DECISÃO-124) ---------------

export const ROTULO_LOTE_MIN = 2;
export const ROTULO_LOTE_MAX = 30;
export const ROTULO_LOTE_PADRAO = "Lote";
export const MSG_ROTULO_LOTE = `Use de ${ROTULO_LOTE_MIN} a ${ROTULO_LOTE_MAX} caracteres.`;

export const rotuloLoteSchema = z.string().trim().min(ROTULO_LOTE_MIN, MSG_ROTULO_LOTE).max(ROTULO_LOTE_MAX, MSG_ROTULO_LOTE);

// ---- Linhas lidas pelas telas ------------------------------------------

export interface FaixaTh {
  rodovia: string;
  km_inicial: number;
  km_final: number;
}

export interface ThLinha {
  id: string;
  codigo: string;
  lote_codigo: string | null;
  ordem: number;
  extensao_km: number | null;
  na_malha: boolean;
  faixas: FaixaTh[];
  n_obras: number;
}

export interface FaixaPedaco extends FaixaTh {
  sentido: string | null;
}
export interface PedacoDivisao {
  th_codigo: string;
  faixas: FaixaPedaco[];
}

export type SituacaoDivisao =
  | { tipo: "dividir"; pedacos: PedacoDivisao[] }
  | { tipo: "bloqueada"; motivos: string[] }
  | { tipo: "inteira_por_regra" }
  | { tipo: "nao_atravessa" };

export interface ObraPrevia {
  obra_id: string;
  nome: string;
  codigo: string | null;
  situacao: SituacaoDivisao;
}

/** Localização do acesso (T-282, DECISÃO-133/134). Quem e quando vêm do banco. */
export interface LocalizacaoLinha {
  estado: LocalizacaoAcesso;
  estudo_data: string | null;
  estudo_ref: string | null;
  confirmada_por_nome: string | null;
  confirmada_em: string | null;
}

export interface AcessoLinha {
  id: string;
  nome: string;
  codigo: string | null;
  km: FaixaTh[];
  th_codigo: string | null;
  principal_id: string | null;
  principal_nome: string | null;
  manual: boolean;
  criterio: CriterioAcesso | null;
  distancia_km: number | null;
  /** T-282: rótulo do pacote ("Acessos do TH20") quando o acesso não tem obra principal e tem trecho. */
  pacote: string | null;
  localizacao: LocalizacaoLinha;
  candidatas: { id: string; nome: string }[];
}

export interface DuplicacaoSemLado {
  id: string;
  nome: string;
  codigo: string | null;
}

// ---- Como o acesso foi ligado ------------------------------------------

/** T-282 (0171): a função do banco só devolve 'ampliacao'; sem candidata o acesso vai para o pacote do trecho. */
export type CriterioAcesso = "ampliacao";

export function textoCriterio(criterio: CriterioAcesso | null, manual: boolean, temTrecho: boolean): string {
  if (manual) return "Correção manual";
  if (criterio === "ampliacao") return "Automática: ampliação a até 2 km";
  return temTrecho ? "Pacote de acessos do trecho" : "Sem trecho homogêneo";
}

// ---- Localização do acesso (T-282) -------------------------------------

export const ESTUDO_REF_MIN = 2;
export const ESTUDO_REF_MAX = 200;

/** Palavra da tela: "Provisória" ou "Confirmada · estudo de 12/03/2027 · RT-045 · por Ana Souza em 14/03/2027". */
export function textoLocalizacao(l: LocalizacaoLinha | null): string {
  if (!l || l.estado !== "confirmada") return "Provisória";
  const partes = ["Confirmada"];
  if (l.estudo_data) partes.push(`estudo de ${formatDate(l.estudo_data)}`);
  if (l.estudo_ref) partes.push(l.estudo_ref);
  const quando = l.confirmada_em ? formatDate(hojeLocal(new Date(l.confirmada_em))) : null;
  if (l.confirmada_por_nome && quando) partes.push(`por ${l.confirmada_por_nome} em ${quando}`);
  else if (l.confirmada_por_nome) partes.push(`por ${l.confirmada_por_nome}`);
  else if (quando) partes.push(`em ${quando}`);
  return partes.join(" · ");
}

export const MSG_ESTUDO_DATA = "Informe a data do estudo de tráfego.";
export const MSG_ESTUDO_DATA_FUTURA = "A data do estudo de tráfego não pode ser futura.";
export const MSG_ESTUDO_REF = `Use de ${ESTUDO_REF_MIN} a ${ESTUDO_REF_MAX} caracteres na referência do estudo.`;

/** Data (dia de São Paulo) não futura e referência aparada, 2–200. */
export const confirmarLocalizacaoSchema = z.object({
  estudo_data: z
    .string({ error: msgTipo(undefined, MSG_ESTUDO_DATA) })
    .regex(/^\d{4}-\d{2}-\d{2}$/, MSG_ESTUDO_DATA)
    .refine((v) => !Number.isNaN(Date.parse(v)), MSG_ESTUDO_DATA)
    .refine((v) => v <= hojeLocal(), MSG_ESTUDO_DATA_FUTURA),
  estudo_ref: z.string().trim().min(ESTUDO_REF_MIN, MSG_ESTUDO_REF).max(ESTUDO_REF_MAX, MSG_ESTUDO_REF),
});
export type ConfirmarLocalizacaoInput = z.infer<typeof confirmarLocalizacaoSchema>;

// ---- Prévia da divisão (obra_divisao_previa) ---------------------------

/** Uma linha de `obra_divisao_previa`: um registro por trecho homogêneo. */
export interface LinhaPrevia {
  obra_id: string;
  th_codigo: string | null;
  trecho_homogeneo_id: string | null;
  faixas: FaixaPedaco[] | null;
  bloqueio: string | null;
}

const TABELAS: Record<string, [string, string]> = {
  anexo: ["anexo", "anexos"],
  aplicacao_cbuq: ["aplicação de CBUQ", "aplicações de CBUQ"],
  descarga_carga: ["descarga", "descargas"],
  ensaio: ["ensaio", "ensaios"],
  ensaio_campo: ["ensaio de campo", "ensaios de campo"],
  estoque_pilha: ["pilha de estoque", "pilhas de estoque"],
  etapa_obra: ["etapa da obra", "etapas da obra"],
  ficha_en_saio: ["ficha de ensaio", "fichas de ensaio"],
  fresagem_registro: ["registro de fresagem", "registros de fresagem"],
  levantamento_rap: ["levantamento de RAP", "levantamentos de RAP"],
  ligante_ajuste_estoque: ["ajuste de estoque de ligante", "ajustes de estoque de ligante"],
  local_entrega: ["local de entrega", "locais de entrega"],
  lote_usinagem: ["lote de usinagem", "lotes de usinagem"],
  nota_fiscal: ["nota fiscal", "notas fiscais"],
  pavimento_camada: ["camada de pavimento", "camadas de pavimento"],
  pavimento_dimensionamento: ["dimensionamento de pavimento", "dimensionamentos de pavimento"],
  periodo_medicao: ["período de medição", "períodos de medição"],
  plano_controle_tecnologico: ["plano de controle tecnológico", "planos de controle tecnológico"],
  plano_qualidade_meta: ["meta do plano de qualidade", "metas do plano de qualidade"],
  producao_etapa: ["produção de etapa", "produções de etapa"],
  rap_ajuste_estoque: ["ajuste de estoque de RAP", "ajustes de estoque de RAP"],
  recalculo_job: ["recálculo pendente", "recálculos pendentes"],
  rota_transporte: ["rota de transporte", "rotas de transporte"],
  saida_carga: ["saída de carga", "saídas de carga"],
  saida_carga_motorista: ["motorista de saída de carga", "motoristas de saída de carga"],
  spot_check_acesso: ["verificação de acesso", "verificações de acesso"],
  tanque_ligante: ["tanque de ligante", "tanques de ligante"],
  tarefa: ["tarefa", "tarefas"],
  tarefa_nc: ["não conformidade", "não conformidades"],
  transferencia_rap: ["transferência de RAP", "transferências de RAP"],
  usina: ["usina", "usinas"],
};

function contar(tabela: string, n: number): string {
  const par = TABELAS[tabela];
  if (par) return `${n} ${n === 1 ? par[0] : par[1]}`;
  return `${n} ${n === 1 ? "registro" : "registros"} de ${tabela.replace(/_/g, " ")}`;
}

/**
 * Traduz o motivo de recusa de `obra_divisao_previa` / `obra_dividir_por_th`
 * (`bloqueada:lancamentos:<tabela>=<n>,...;trecho_atravessa_limite:<n>`) para
 * frases que o administrador entende.
 */
export function descreverBloqueio(bloqueio: string): string[] {
  const corpo = bloqueio.replace(/^bloqueada:/, "");
  return corpo
    .split(";")
    .filter(Boolean)
    .map((parte) => {
      if (parte.startsWith("lancamentos:")) {
        const itens = parte
          .slice("lancamentos:".length)
          .split(",")
          .map((i) => i.split("="))
          .filter((p) => p.length === 2)
          .map(([tabela, n]) => contar(tabela, Number(n)));
        return `Tem dados lançados: ${itens.join(", ")}.`;
      }
      if (parte.startsWith("trecho_atravessa_limite:")) {
        const n = Number(parte.slice("trecho_atravessa_limite:".length));
        return n === 1
          ? "1 trecho cadastrado na obra atravessa o limite entre dois trechos homogêneos."
          : `${n} trechos cadastrados na obra atravessam o limite entre dois trechos homogêneos.`;
      }
      return `Motivo não reconhecido: ${parte}.`;
    });
}

/** Junta as linhas de uma obra (uma por trecho homogêneo) em uma situação. */
export function situacaoDaPrevia(linhas: LinhaPrevia[]): SituacaoDivisao {
  const bloqueadas = linhas.filter((l) => l.bloqueio?.startsWith("bloqueada:"));
  if (bloqueadas.length > 0) {
    // O motivo é da obra, repetido em cada trecho; sem duplicar.
    const motivos = [...new Set(bloqueadas.flatMap((l) => descreverBloqueio(l.bloqueio as string)))];
    return { tipo: "bloqueada", motivos };
  }
  if (linhas.some((l) => l.bloqueio === "excluida_da_regra")) return { tipo: "inteira_por_regra" };
  if (linhas.length === 0 || linhas.some((l) => l.bloqueio === "nao_atravessa")) return { tipo: "nao_atravessa" };
  return {
    tipo: "dividir",
    pedacos: linhas.map((l) => ({ th_codigo: l.th_codigo ?? "—", faixas: l.faixas ?? [] })),
  };
}
