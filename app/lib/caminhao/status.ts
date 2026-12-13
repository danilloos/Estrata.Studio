/**
 * Caminhão do cliente (T-250 fatia 2, DECISÃO-68). Fonte única das listas:
 * ângulos das 3 fotos obrigatórias e limites. A lista de ângulos espelha o
 * CHECK de `caminhao_foto.angulo` na migration 0130 (teste de paridade).
 */

export const ANGULOS_FOTO = ["frontal", "traseira", "lateral"] as const;
export type AnguloFoto = (typeof ANGULOS_FOTO)[number];

export const ANGULO_LABEL: Record<AnguloFoto, string> = {
  frontal: "Frontal",
  traseira: "Traseira",
  lateral: "Lateral",
};

/** Mesmo limite das fotos de campo (aplicações, RAP). */
export const FOTO_MAX_BYTES = 8 * 1024 * 1024;

/** Capacidade máxima aceita (espelha os CHECKs de `caminhao`). */
export const CAPACIDADE_T_MAX = 80;
export const CAPACIDADE_M3_MAX = 60;

export function isAnguloFoto(valor: unknown): valor is AnguloFoto {
  return typeof valor === "string" && (ANGULOS_FOTO as readonly string[]).includes(valor);
}

export function angulosFaltando(presentes: readonly string[]): AnguloFoto[] {
  return ANGULOS_FOTO.filter((a) => !presentes.includes(a));
}

export interface ResumoFotos {
  completo: boolean;
  faltam: number;
  texto: string;
}

/** "completo" só com as 3 fotos; ângulo repetido ou desconhecido não conta. */
export function resumoFotos(presentes: readonly string[]): ResumoFotos {
  const faltam = angulosFaltando(presentes).length;
  if (faltam === 0) return { completo: true, faltam, texto: "completo" };
  return { completo: false, faltam, texto: faltam === 1 ? "falta 1 foto" : `faltam ${faltam} fotos` };
}
