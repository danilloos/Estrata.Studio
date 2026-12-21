import { z } from "@/lib/zod";
import { CENARIOS_GREIDE, type CenarioGreide } from "@/lib/cadastro/status";
import type { TipoCurvaVertical } from "@/lib/domain/cadastro/greide";
import type { ObraDeArte } from "@/lib/domain/cadastro/perfil_obras";

export const carregarPerfilEntrada = z.object({ eixoId: z.string().guid() });

// ---------------------------------------------------------------------------
// Perfil da rodovia (0206): leitura por trecho e escrita só pelas funções do banco.
// ---------------------------------------------------------------------------

export const JUSTIFICATIVA_MIN = 5;
export const JUSTIFICATIVA_MAX = 500;
/** Teto de pontos por gravação: um lote enorme só travaria a tela; o banco continua conferindo tudo. */
export const PONTOS_POR_GRAVACAO_MAX = 2000;

const justificativa = z
  .string()
  .trim()
  .min(JUSTIFICATIVA_MIN, "Escreva por que esta alteração (de 5 a 500 caracteres).")
  .max(JUSTIFICATIVA_MAX, "A justificativa passa de 500 caracteres. Resuma.");

const base = {
  eixoId: z.string().guid(),
  trecho: z.string().trim().min(1).max(40),
  cenario: z.enum(CENARIOS_GREIDE),
  justificativa,
};

/** Um ponto a gravar: só km, cota e comprimento da curva. A rampa nunca vai: o banco a calcula dos vizinhos. */
export const pontoEntrada = z.object({
  km: z.number().finite(),
  cota: z.number().finite(),
  comp_curva_m: z.number().finite().min(0).default(0),
});

export const gravarGreideEntrada = z.object({
  ...base,
  pontos: z.array(pontoEntrada).min(1, "Informe ao menos um ponto.").max(PONTOS_POR_GRAVACAO_MAX),
});

export const removerPontoEntrada = z.object({ ...base, km: z.number().finite() });

/** Um ponto do greide como `cadastro_greide_gravar` o devolve (rampas e curva já calculadas pelo banco). */
export interface PontoGreide {
  km: number;
  cota: number;
  comp_curva_m: number;
  rampa_entrada_pct: number | null;
  rampa_saida_pct: number | null;
  km_pcv: number | null;
  km_ptv: number | null;
  tipo_curva: TipoCurvaVertical | null;
  valor_k: number | null;
}

export interface PontoTerreno {
  km: number;
  cota: number;
}

/** Fontes de cota do terreno que a tela do perfil desenha, na ordem da legenda: marcos e topografia (0207). */
export const FONTES_TERRENO = ["malha_cota", "topografia"] as const;
export type FonteTerreno = (typeof FONTES_TERRENO)[number];

/** Trecho SNV do eixo, na ordem. */
export interface TrechoSnv {
  trecho_snv: string;
  km_snv_ini: number;
  km_snv_fim: number;
}

/** Marco da concessão que ficou fora do perfil porque outro marco, de menor km, ocupa o mesmo ponto do SNV (`cadastro_perfil_marcos_fora`). */
export interface MarcoFora {
  kmSnv: number;
  kmMarcoUsado: number;
  kmMarcoFora: number;
  cotaFora: number;
}

/** O que a tela carrega de um trecho: o terreno levantado, o greide vigente de cada cenário e os marcos deixados de fora. */
export interface DadosTrecho {
  trecho: string;
  terreno: PontoTerreno[];
  greide: Record<CenarioGreide, PontoGreide[]>;
  /** Vazio ou ausente = sem aviso. A falha dessa leitura também deixa vazio. */
  marcosFora?: MarcoFora[];
  /** Terreno da topografia (só pontos em dia). Vazio ou ausente = o trecho não tem topografia. */
  topografia?: PontoTerreno[];
  /** Datum vertical gravado nos pontos de topografia mostrados (em dia), sem repetir nem vazio. */
  datumsTopografia?: string[];
  /** Pontos de topografia marcados `desatualizado`: ficam fora da linha e aguardam recálculo. */
  topografiaDesatualizados?: number;
  /** Obras de arte do trecho, em km SNV (`cadastro_perfil_obras`). Vazio ou ausente = sem barra. A falha dessa leitura também deixa vazio. */
  obras?: ObraDoTrecho[];
}

/** Obra do trecho como a tela a recebe: a da barra mais a extensão do inventário (`extensao_m`, a da obra inteira; vazia na passarela sem inventário). */
export type ObraDoTrecho = ObraDeArte & { extensaoM?: number | null };

export type ResultadoTrecho = { ok: true; dados: DadosTrecho } | { ok: false; error: string };

/** Uma linha que o banco recusou, com o motivo (a numeração é a da linha enviada). */
export interface LinhaRecusada {
  linha: number;
  motivo: string;
}

export type ResultadoGreide =
  | { ok: true; mensagem: string; pontos: PontoGreide[] }
  | { ok: false; error: string; linhas?: LinhaRecusada[] };

export type ResultadoCarregarPerfil = { ok: true; pontos: number } | { ok: false; error: string };

/** Um PIV do greide, como o banco o devolve (derivados já calculados pelo gatilho). */
export interface PivLinha {
  id: string;
  /** Trecho SNV; o `km_piv` e os km da curva são km SNV desse trecho. */
  trecho_snv: string;
  km_piv: number;
  cota_piv: number;
  rampa_entrada_pct: number | null;
  rampa_saida_pct: number | null;
  comp_curva_m: number;
  km_pcv: number | null;
  km_ptv: number | null;
  tipo_curva: TipoCurvaVertical | null;
  valor_k: number | null;
  cenario: CenarioGreide;
  vig_ini: string;
  vig_fim: string | null;
}
