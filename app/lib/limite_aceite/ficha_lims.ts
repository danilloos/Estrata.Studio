import { LIMITE_PARAMETROS } from "./schema";

function limsDoFe(feCode: string): readonly string[] {
  return LIMITE_PARAMETROS.filter((p) => p.fe_code === feCode && p.lim !== null).map((p) => p.lim as string);
}

/** S3a.8: teto de GC (`grau_compactacao`) e absorção do CP (`marshall_cp`) são de FE20; FE22 e FE33 reusam. */
const CAMPO_ASFALTO_COMPARTILHADO = ["lim_vol_gc_max", "lim_ms_absorcao_max_pct"] as const;

/** Variáveis `lim_*` que cada ficha lê (T-227 S1.2, S3a.1). FE33 reusa os limites de campo da FE22
 * (`fe_code` em `LIMITE_PARAMETROS` guarda um só), por isso o alias explícito. FE18 e FE21 dividem
 * `temperatura_mistura` (tolerância na FE18; piso de compactação na FE21): cada uma recebe as duas. */
export const LIM_POR_FICHA: Readonly<Record<string, readonly string[]>> = Object.freeze({
  FE20: limsDoFe("FE20"),
  FE19: limsDoFe("FE19"),
  FE02: limsDoFe("FE02"),
  FE04: limsDoFe("FE04"),
  FE22: [...limsDoFe("FE22"), ...CAMPO_ASFALTO_COMPARTILHADO],
  // T-252: o Vv de campo (lim_vvcampo_*) é só da FE22 (decisão do dono); a FE33 não o lê.
  FE33: [...limsDoFe("FE22").filter((l) => !l.startsWith("lim_vvcampo_")), ...CAMPO_ASFALTO_COMPARTILHADO, ...limsDoFe("FE33")],
  FE18: [...limsDoFe("FE18"), "lim_temp_mistura_min_c"],
  FE21: [...limsDoFe("FE21"), "lim_temp_mistura_tol_c"],
  FE24: limsDoFe("FE24"),
  FE34: limsDoFe("FE34"),
  // T-227 S3d.1 (DECISÃO-60): ligantes; lim_cap5070_*, lim_cap6085_*, lim_ab_*.
  FE14: limsDoFe("FE14"),
  FE15: limsDoFe("FE15"),
  FE17: limsDoFe("FE17"),
  // T-252: agregados (umidade e equivalente de areia).
  FE36: limsDoFe("FE36"),
  FE06: limsDoFe("FE06"),
  // T-252: textura do pavimento (HS e VDR).
  FE38: limsDoFe("FE38"),
  FE12: limsDoFe("FE12"),
});

/** Variante da ficha que troca o conjunto de limites lido (T-251: FE17 em CAP 30/45 lê `lim_cap3045_*`). */
const PREFIXO_POR_VARIANTE: Readonly<Record<string, Readonly<{ de: string; para: string }>>> = {
  "FE17:cap_30_45": { de: "lim_cap5070_", para: "lim_cap3045_" },
};

/** `lim_*` que a ficha lê, já considerando a variante. Variante desconhecida usa o conjunto da ficha base. */
export function limsDaFicha(feCode: string, variante?: string | null): readonly string[] {
  const fe = feCode.trim().toUpperCase();
  const base = LIM_POR_FICHA[fe] ?? [];
  const troca = variante ? PREFIXO_POR_VARIANTE[`${fe}:${variante.trim()}`] : undefined;
  if (!troca) return base.filter((l) => !Object.values(PREFIXO_POR_VARIANTE).some((t) => t.para === l.slice(0, t.para.length)));
  return base.filter((l) => l.startsWith(troca.para));
}
