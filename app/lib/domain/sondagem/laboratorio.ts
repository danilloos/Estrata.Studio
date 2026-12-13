/**
 * Laboratório por camada e DCP do acervo — SPECS-Pavicycle.studio.md §Sondagens §3.7 e §11 (T-195).
 * Puro, sem I/O. A linha da aba LAB vira ensaios comuns (`ensaio`, ref_tipo='sondagem_camada'),
 * um por grupo que tem o valor principal: granulometria, limites, compactação/ISC (FE02) e
 * densidade in situ/GC. Nada de coluna nova na camada.
 */
import { findEntryByTipo } from "@/lib/domain/ensaio_catalogo";
import { PENEIRAS, type LabForm } from "@/lib/sondagem/schema";

export interface EnsaioDaAmostra {
  tipo: "granulometria" | "limites_atterberg" | "compactacao_isc_cbr" | "densidade_in_situ";
  familia: "solos_agregados";
  etapa: "laboratorio";
  norma?: string;
  resultado: { valor: number | string; unidade: string; metadata: Record<string, unknown> };
}

/** Só as chaves com valor (o metadata não carrega `undefined`). */
function definidos(o: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
}

const ensaio = (
  tipo: EnsaioDaAmostra["tipo"],
  valor: number | string,
  unidade: string,
  metadata: Record<string, unknown>
): EnsaioDaAmostra => {
  const norma = findEntryByTipo(tipo)?.norma;
  return {
    tipo,
    familia: "solos_agregados",
    etapa: "laboratorio",
    ...(norma ? { norma } : {}),
    resultado: { valor, unidade, metadata: definidos(metadata) },
  };
};

export function ensaiosDaAmostra(lab: LabForm): EnsaioDaAmostra[] {
  const out: EnsaioDaAmostra[] = [];

  if (lab.p_n200 !== undefined) {
    const peneiras = Object.fromEntries(
      PENEIRAS.filter(([k]) => lab[k] !== undefined).map(([k, rotulo]) => [rotulo, lab[k]])
    );
    out.push(ensaio("granulometria", lab.p_n200, "% passante #200", { peneiras }));
  }

  if (lab.ip_pct !== undefined || lab.ll_pct !== undefined) {
    const porIp = lab.ip_pct !== undefined;
    out.push(
      ensaio("limites_atterberg", (porIp ? lab.ip_pct : lab.ll_pct)!, porIp ? "% (IP)" : "% (LL)", {
        ll_pct: porIp ? lab.ll_pct : undefined,
        ig: lab.ig,
        hrb: lab.hrb,
      })
    );
  }

  if (lab.isc_pct !== undefined) {
    out.push(
      ensaio("compactacao_isc_cbr", lab.isc_pct, "%", {
        energia: lab.energia,
        dens_max_g_cm3: lab.dens_max_g_cm3,
        umid_otima_pct: lab.umid_otima_pct,
        expansao_pct: lab.expansao_pct,
      })
    );
  }

  if (lab.gc_pct !== undefined || lab.dens_in_situ_g_cm3 !== undefined) {
    const porGc = lab.gc_pct !== undefined;
    out.push(
      ensaio("densidade_in_situ", (porGc ? lab.gc_pct : lab.dens_in_situ_g_cm3)!, porGc ? "% (GC)" : "g/cm³", {
        dens_in_situ_g_cm3: porGc ? lab.dens_in_situ_g_cm3 : undefined,
        umid_in_situ_pct: lab.umid_in_situ_pct,
      })
    );
  }
  return out;
}

export interface LeituraDcp {
  prof_mm: number;
  golpes: number;
}

export interface IntervaloDcp {
  de_mm: number;
  ate_mm: number;
  golpes: number;
  /** Índice de penetração DN (mm/golpe) do intervalo. */
  dn_mm_golpe: number;
}

/**
 * DN por intervalo entre leituras consecutivas (ordenadas por penetração). A primeira leitura
 * é a referência (normalmente 0 mm); os golpes de cada leitura são os da série que a levou até ali.
 */
export function indiceDcp(leituras: readonly LeituraDcp[]): IntervaloDcp[] {
  const ord = [...leituras].sort((a, b) => a.prof_mm - b.prof_mm);
  return ord.slice(1).map((l, i) => ({
    de_mm: ord[i].prof_mm,
    ate_mm: l.prof_mm,
    golpes: l.golpes,
    dn_mm_golpe: Math.round(((l.prof_mm - ord[i].prof_mm) / l.golpes) * 100) / 100,
  }));
}
