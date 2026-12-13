/** Unidades geotécnicas padrão — SPECS §Sondagens §3.6. Ordem = topo → base. */
export type GrupoUnidade = "pavimento" | "aterro" | "transportado" | "residual" | "saprolito" | "rocha";
export interface UnidadePadrao { codigo: string; nome: string; ordem: number; grupo: GrupoUnidade; cor_hex: string; hachura: string }
export const UNIDADES_PADRAO: readonly UnidadePadrao[] = Object.freeze([
  { codigo: "revestimento", nome: "Revestimento asfáltico", ordem: 1, grupo: "pavimento", cor_hex: "#1f2937", hachura: "solido" },
  { codigo: "base", nome: "Base", ordem: 2, grupo: "pavimento", cor_hex: "#6b7280", hachura: "pontos" },
  { codigo: "sub_base", nome: "Sub-base", ordem: 3, grupo: "pavimento", cor_hex: "#9ca3af", hachura: "pontos" },
  { codigo: "aterro", nome: "Aterro", ordem: 4, grupo: "aterro", cor_hex: "#b45309", hachura: "cruzado" },
  { codigo: "aluviao", nome: "Solo aluvionar", ordem: 5, grupo: "transportado", cor_hex: "#0e7490", hachura: "ondas" },
  { codigo: "coluvio", nome: "Solo coluvionar", ordem: 6, grupo: "transportado", cor_hex: "#a16207", hachura: "tracos" },
  { codigo: "residual_maduro", nome: "Solo residual maduro", ordem: 7, grupo: "residual", cor_hex: "#c2410c", hachura: "diagonal" },
  { codigo: "residual_jovem", nome: "Solo residual jovem", ordem: 8, grupo: "residual", cor_hex: "#ea580c", hachura: "diagonal" },
  { codigo: "saprolito", nome: "Saprolito", ordem: 9, grupo: "saprolito", cor_hex: "#d97706", hachura: "diagonal_dupla" },
  { codigo: "rocha_alterada", nome: "Rocha alterada", ordem: 10, grupo: "rocha", cor_hex: "#57534e", hachura: "tijolo" },
  { codigo: "rocha_sa", nome: "Rocha sã", ordem: 11, grupo: "rocha", cor_hex: "#292524", hachura: "tijolo" },
]);
