/**
 * Catálogo fixo de tipos de obra do PER (T-169).
 *
 * Spec — SPECS-Pavicycle.studio.md §T-169-Malha §6.1. Os 15 tipos vêm dos KMZ
 * `per_obras/` de uma concessão (um arquivo por tipo); "Restauração de pavimento" entra
 * à mão porque é obrigação contínua do Tomo II e não tem KMZ.
 *
 * `obra.tipo_catalogo` guarda a `chave` (sem FK — code-as-config). Tipos
 * próprios do cliente ficam em `tipo_obra_cliente` (mig 0082) e não podem
 * reusar uma chave daqui (`colideComCatalogo`).
 *
 * `geometria`: forma esperada no KMZ PER — linha (km inicial→final) ou ponto
 * (km referencial).
 */

export type FamiliaObra = "ampliacao_capacidade" | "melhorias" | "restauracao" | "operacional";

/** Espelha o CHECK de `tipo_obra_cliente.familia` (mig 0082). */
export const FAMILIAS_OBRA: readonly { chave: FamiliaObra; rotulo: string }[] = [
  { chave: "ampliacao_capacidade", rotulo: "Ampliação de capacidade" },
  { chave: "melhorias", rotulo: "Melhorias" },
  { chave: "restauracao", rotulo: "Restauração" },
  { chave: "operacional", rotulo: "Operacional" },
];

export interface TipoObra {
  chave: string;
  rotulo: string;
  familia: FamiliaObra;
  geometria: "linha" | "ponto";
}

export const TIPOS_OBRA: readonly TipoObra[] = [
  { chave: "duplicacao", rotulo: "Duplicação", familia: "ampliacao_capacidade", geometria: "linha" },
  { chave: "faixa_adicional", rotulo: "Faixa adicional", familia: "ampliacao_capacidade", geometria: "linha" },
  { chave: "acostamento", rotulo: "Acostamento", familia: "ampliacao_capacidade", geometria: "linha" },
  { chave: "vias_marginais", rotulo: "Vias marginais", familia: "ampliacao_capacidade", geometria: "linha" },
  { chave: "contorno", rotulo: "Contorno", familia: "ampliacao_capacidade", geometria: "linha" },
  { chave: "correcao_tracado", rotulo: "Correção de traçado", familia: "melhorias", geometria: "linha" },
  { chave: "acessos", rotulo: "Acessos", familia: "melhorias", geometria: "linha" },
  { chave: "intersecao", rotulo: "Interseção", familia: "melhorias", geometria: "ponto" },
  { chave: "retorno", rotulo: "Retorno", familia: "melhorias", geometria: "ponto" },
  { chave: "oae", rotulo: "OAE (implantação)", familia: "melhorias", geometria: "ponto" },
  { chave: "passarela", rotulo: "Passarela", familia: "melhorias", geometria: "ponto" },
  { chave: "parada_onibus", rotulo: "Parada de ônibus", familia: "melhorias", geometria: "ponto" },
  { chave: "restauracao_pavimento", rotulo: "Restauração de pavimento", familia: "restauracao", geometria: "linha" },
  { chave: "praca_pedagio", rotulo: "Praça de pedágio", familia: "operacional", geometria: "ponto" },
  { chave: "posto_pesagem", rotulo: "Posto de pesagem", familia: "operacional", geometria: "ponto" },
  { chave: "uop_prf", rotulo: "UOP PRF", familia: "operacional", geometria: "ponto" },
];

/** Chave do tipo "Acessos": não é selecionável na escolha de obra (T-281). */
export const TIPO_ACESSOS = "acessos";

/**
 * Chaves de ampliação de capacidade (duplicação, contorno, faixa adicional,
 * acostamento, vias marginais). Paridade com `obra_tipo_peso_principal` (SQL).
 */
export const CHAVES_AMPLIACAO: readonly string[] = TIPOS_OBRA
  .filter((t) => t.familia === "ampliacao_capacidade")
  .map((t) => t.chave);

const POR_CHAVE =new Map(TIPOS_OBRA.map((t) => [t.chave, t]));

export function tipoObraPorChave(chave: string): TipoObra | undefined {
  return POR_CHAVE.get(chave);
}

export function colideComCatalogo(codigo: string): boolean {
  return POR_CHAVE.has(codigo);
}

/** Minúsculas, sem acento, sem separador — para casar chave com nome de arquivo. */
function normalizar(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[_\s-]/g, "");
}

/**
 * Tipo sugerido pelo nome do arquivo PER (§6.2): `ObrasPER_PraçaDePedágio_…`
 * → `praca_pedagio`. Compara sem acento/caixa/separador; depois de falhar a
 * igualdade, tenta prefixo e a elisão do plural português ("Intersecoes" →
 * "intersecao", "ParadasOnibus" → "paradaonibus") — os nomes das pastas PER
 * vêm no plural e com palavras compostas.
 */
export function tipoObraPorRotuloArquivo(nomeArquivo: string): TipoObra | undefined {
  const token = /obras?PER[_-]?([A-Za-z0-9]+)/i.exec(nomeArquivo)?.[1];
  if (!token) return undefined;
  const alvo = normalizar(token);
  const igual = (c: string) => TIPOS_OBRA.find((t) => normalizar(t.chave) === c);
  const prefixo = (c: string) =>
    TIPOS_OBRA.find((t) => {
      const k = normalizar(t.chave);
      return c.startsWith(k) || k.startsWith(c);
    });
  // "oes"→"ao" antes da elisão geral do 's' intervocálico ("intersecoes" →
  // "intersecao"; "paradasonibus" → "paradaonibus").
  const singular = alvo.replace(/oes(?=[a-z]|$)/g, "ao").replace(/([aeiou])s(?=[a-z])/g, "$1");
  return igual(alvo) ?? prefixo(alvo) ?? igual(singular) ?? prefixo(singular);
}
