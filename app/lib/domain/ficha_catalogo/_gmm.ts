import type { Campo } from "./_types";

/** Origem da densidade máxima (FE34) nas fichas que a usam: gravada pelo bloco da grade, não vira célula. */
export const ATRIBUTOS_GMM: readonly Campo[] = [
  {
    name: "gmm_ref_id",
    label: "Ensaio de densidade máxima escolhido (ID)",
    tipo: "text",
    required: false,
    oculto: true,
    tooltip: "Vazio: vale o ensaio validado mais recente do mesmo traço. \"manual\": valor digitado.",
  },
  {
    name: "gmm_ref_motivo",
    label: "Motivo da troca da densidade máxima",
    tipo: "text",
    required: false,
    oculto: true,
    tooltip: "Por que a ficha deixou de usar o ensaio que valia.",
  },
  {
    name: "gmm_ref_origem_id",
    label: "Ensaio de onde veio a densidade máxima gravada (ID)",
    tipo: "text",
    required: false,
    oculto: true,
    tooltip: "Gravado pelo servidor.",
  },
];
