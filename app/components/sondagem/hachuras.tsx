import type { ReactNode } from "react";
import { NOMES_HACHURA, type NomeHachura } from "@/lib/domain/sondagem/hachuras";

export { NOMES_HACHURA };

/**
 * Hachuras do catálogo de unidades (lib/domain/sondagem/unidades.ts) em
 * `<pattern>` SVG, por cima da cor da unidade. Usadas pelo perfil individual
 * e pelo longitudinal: o desenho impresso em P&B ainda distingue unidades de
 * cor parecida (DS §9.5). Nome desconhecido (ou chave do protótipo) = sólido.
 * Os ids saem do prefixo de cada instância (`useId`), então dois desenhos na
 * mesma página não colidem.
 */

const HACHURAS: Record<NomeHachura, { w: number; h: number; d: string; pontos?: boolean }> = {
  pontos: { w: 8, h: 8, d: "", pontos: true },
  cruzado: { w: 8, h: 8, d: "M0,0 L8,8 M8,0 L0,8" },
  ondas: { w: 8, h: 6, d: "M0,3 Q2,1 4,3 T8,3" },
  tracos: { w: 8, h: 8, d: "M1,2 H5 M5,6 H9 M-3,6 H1" },
  diagonal: { w: 8, h: 8, d: "M-2,2 L2,-2 M0,8 L8,0 M6,10 L10,6" },
  diagonal_dupla: { w: 8, h: 8, d: "M0,8 L8,0 M-2,2 L2,-2 M6,10 L10,6 M0,5 L5,0 M3,8 L8,3" },
  tijolo: { w: 12, h: 8, d: "M0,0.5 H12 M0,4.5 H12 M3,0.5 V4.5 M9,4.5 V8" },
};


export interface UnidadeHachura {
  id: string;
  cor_hex: string;
  hachura?: string | null;
}

function luminancia(hex: string): number {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return 1;
  const v = parseInt(m[1], 16);
  return (0.299 * ((v >> 16) & 255) + 0.587 * ((v >> 8) & 255) + 0.114 * (v & 255)) / 255;
}

export interface Hachuras {
  /** `url(#…)` da hachura da unidade, ou a cor sólida dela. */
  preenchimento: (u: UnidadeHachura) => string;
  /** Os `<pattern>` para dentro do `<defs>`. */
  defs: ReactNode;
}

/** Padrões das unidades informadas (na ordem dada; repetidas contam uma vez). */
export function hachurasDe(unidades: readonly UnidadeHachura[], prefixo: string): Hachuras {
  const padroes = new Map<string, { pid: string; u: UnidadeHachura }>();
  for (const u of unidades) {
    if (u.hachura && Object.hasOwn(HACHURAS, u.hachura) && !padroes.has(u.id)) {
      padroes.set(u.id, { pid: `${prefixo}-hachura-${padroes.size}`, u });
    }
  }
  const defs = Array.from(padroes.values()).map(({ pid, u }) => {
    const h = HACHURAS[u.hachura as NomeHachura];
    const traco = luminancia(u.cor_hex) < 0.5 ? "rgba(255,255,255,0.6)" : "rgba(38,43,47,0.55)";
    return (
      <pattern key={pid} id={pid} width={h.w} height={h.h} patternUnits="userSpaceOnUse">
        <rect width={h.w} height={h.h} fill={u.cor_hex} />
        {h.pontos ? (
          <>
            <circle cx={2} cy={2} r={0.9} fill={traco} />
            <circle cx={6} cy={6} r={0.9} fill={traco} />
          </>
        ) : (
          <path d={h.d} stroke={traco} strokeWidth={0.8} fill="none" />
        )}
      </pattern>
    );
  });
  return {
    preenchimento: (u) => {
      const p = padroes.get(u.id);
      return p ? `url(#${p.pid})` : u.cor_hex;
    },
    defs,
  };
}
