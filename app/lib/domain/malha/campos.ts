/**
 * Padrão de campos do KMZ de marcos da malha (T-169).
 *
 * Spec — SPECS-Pavicycle.studio.md §T-169-Malha §2. Extraído do
 * `MarcosKM_100m_PerfilPER_…kmz` de uma concessão (atributos em `ExtendedData/Data`).
 * Code-as-config, mesmo padrão de `fe_code`/`item_key`: o banco guarda os
 * reconhecidos em `malha_marco.atributos` sob `chave`, e qualquer outro rótulo
 * vai verbatim para `malha_marco.extras`.
 *
 * `tipo` diz ao parser (f2) como normalizar: `numero` aceita vírgula decimal e
 * unidade embutida ("614,7 m"); `sim_nao` vira boolean; `texto` só apara.
 */

export type TipoCampo = "texto" | "numero" | "sim_nao";

export interface CampoMalha {
  rotulo: string;
  chave: string;
  tipo: TipoCampo;
}

/**
 * `Km coincidente` só é obrigatório quando `Rodovia` vem como "A+B/UF"
 * (leito coincidente, §2.1) — a regra condicional mora no parser.
 */
export const CAMPOS_OBRIGATORIOS: readonly CampoMalha[] = [
  { rotulo: "Rodovia", chave: "rodovia", tipo: "texto" },
  { rotulo: "UF", chave: "uf", tipo: "texto" },
  { rotulo: "Km", chave: "km", tipo: "numero" },
  { rotulo: "Km coincidente", chave: "km_coincidente", tipo: "numero" },
];

/** Ordem = ordem das colunas no export xlsx (§7). */
export const CAMPOS_RECONHECIDOS: readonly CampoMalha[] = [
  { rotulo: "Estado", chave: "estado", tipo: "texto" },
  { rotulo: "Trecho de origem", chave: "trecho_origem", tipo: "texto" },
  { rotulo: "Pista Atual", chave: "pista_atual", tipo: "texto" },
  { rotulo: "Pista Pós-PER", chave: "pista_pos_per", tipo: "texto" },
  { rotulo: "Acostamento Atual (TH)", chave: "acostamento_atual", tipo: "sim_nao" },
  { rotulo: "Zona", chave: "zona", tipo: "texto" },
  { rotulo: "Sobre Ponte (OAE)", chave: "sobre_ponte", tipo: "texto" },
  { rotulo: "TH", chave: "th", tipo: "texto" },
  { rotulo: "Zona de projeto", chave: "zona_projeto", tipo: "texto" },
  { rotulo: "Município", chave: "municipio", tipo: "texto" },
  { rotulo: "Km SNV (DNIT)", chave: "km_snv", tipo: "numero" },
  { rotulo: "Trecho SNV", chave: "trecho_snv", tipo: "texto" },
  { rotulo: "Obra PER Prevista", chave: "obra_per_prevista", tipo: "texto" },
  { rotulo: "Obra PER - Sentido", chave: "obra_per_sentido", tipo: "texto" },
  { rotulo: "Ano Previsto (Obra PER)", chave: "obra_per_ano", tipo: "texto" },
  { rotulo: "Prazo de Execução", chave: "obra_per_prazo", tipo: "texto" },
];

const POR_ROTULO = new Map(
  [...CAMPOS_OBRIGATORIOS, ...CAMPOS_RECONHECIDOS].map((c) => [c.rotulo, c])
);

/** `undefined` = rótulo fora do padrão → vai para `extras`. */
export function campoPorRotulo(rotulo: string): CampoMalha | undefined {
  return POR_ROTULO.get(rotulo);
}
