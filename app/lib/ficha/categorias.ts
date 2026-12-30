/**
 * Categorias da lista de fichas de ensaio (decisão do dono): Asfalto, Concreto e Solos e Agregados.
 * Fonte única da ordem e dos rótulos: a lista `/fichas` e o assistente "Nova ficha" leem daqui.
 * É só uma visão da família gravada no banco; as famílias gravadas não mudam.
 */

export const CATEGORIAS = ["asfalto", "concreto", "solos"] as const;
export type Categoria = (typeof CATEGORIAS)[number];

export const CATEGORIA_LABEL: Readonly<Record<Categoria, string>> = {
  asfalto: "Asfalto",
  concreto: "Concreto",
  solos: "Solos e Agregados",
};

export const SUBGRUPOS_ASFALTO = ["ligantes", "misturas", "pista"] as const;
export type SubgrupoAsfalto = (typeof SUBGRUPOS_ASFALTO)[number];

export const SUBGRUPO_LABEL: Readonly<Record<SubgrupoAsfalto, string>> = {
  ligantes: "Ligantes",
  misturas: "Misturas",
  pista: "Pista",
};

const CATEGORIA_DA_FAMILIA: Readonly<Record<string, Categoria>> = {
  ligantes: "asfalto",
  misturas_asfalticas: "asfalto",
  concreto_portland: "concreto",
  solos_agregados: "solos",
};

/** Ensaios de asfalto feitos na pista (a família gravada é "misturas_asfalticas"). */
const FES_PISTA: ReadonlySet<string> = new Set(["FE21", "FE22", "FE24", "FE33", "FE38"]);

export function categoriaDaFamilia(familia: string): Categoria | null {
  return CATEGORIA_DA_FAMILIA[familia] ?? null;
}

/** Subgrupo de uma ficha de asfalto: Ligantes (família), Pista (lista fixa) ou Misturas (o resto). */
export function subgrupoDeAsfalto(familia: string, feCode: string): SubgrupoAsfalto {
  if (familia === "ligantes") return "ligantes";
  return FES_PISTA.has(feCode.toUpperCase()) ? "pista" : "misturas";
}

export function parseCategoria(valor: string | null | undefined): Categoria | null {
  return CATEGORIAS.find((c) => c === valor) ?? null;
}

/**
 * Filtro que a URL pede. `?categoria=` vale; valor inválido cai em Todas (null). Sem ele, o `?familia=` antigo leva
 * à categoria da família (e a Ligantes, quando é a família ligantes), sem esconder ficha de outro subgrupo.
 */
export function categoriaDaUrl(
  categoria: string | null,
  familiaLegada: string | null
): { categoria: Categoria | null; subgrupo: SubgrupoAsfalto | null } {
  const valida = parseCategoria(categoria);
  if (valida) return { categoria: valida, subgrupo: null };
  if (!familiaLegada) return { categoria: null, subgrupo: null };
  return {
    categoria: categoriaDaFamilia(familiaLegada),
    subgrupo: familiaLegada === "ligantes" ? "ligantes" : null,
  };
}
