import { MATERIAIS_PAVIMENTO, MATERIAL_OUTRO, rotuloMaterial } from "@/lib/domain/sondagem/janela_pavimento";

/** Cor e hachura de cada material do pavimento: as mesmas na faixa do perfil da rodovia e no corte da janela. */

export const SUBLEITO = "subleito";
const COR: Record<string, string> = {
  concreto_asfaltico: "text-chart-forest",
  tratamento_superficial: "text-chart-teal",
  brita_graduada: "text-chart-olive",
  solo_cimento: "text-chart-plum",
  macadame: "text-chart-cyan",
  solo_estabilizado: "text-chart-saffron",
  paralelepipedo: "text-chart-iris",
  concreto_cimento: "text-chart-lichen",
  [MATERIAL_OUTRO]: "text-forest-ink",
  [SUBLEITO]: "text-lichen",
};
/** Hachura de cada material: a cor nunca é o único sinal. */
export const TRACO: Record<string, { l: number; a: number; d?: string; pontos?: [number, number, number][]; anel?: boolean; tracejado?: boolean }> = {
  concreto_asfaltico: { l: 6, a: 6, pontos: [[1.5, 1.5, 1], [4.5, 4.5, 1]] },
  tratamento_superficial: { l: 10, a: 8, d: "M0 5 q2.5 -4 5 0 t5 0" },
  brita_graduada: { l: 10, a: 10, d: "M1 9 L4 2 L7 9 Z", pontos: [[8.5, 3, 0.9]] },
  solo_cimento: { l: 10, a: 10, d: "M5 2v6 M2 5h6" },
  macadame: { l: 14, a: 14, pontos: [[4, 4, 3.3], [11, 11, 3.3]], anel: true },
  solo_estabilizado: { l: 8, a: 8, d: "M-1 9 L9 -1 M-1 1 L1 -1 M7 9 L9 7" },
  paralelepipedo: { l: 14, a: 10, d: "M0 0.5h14 M0 5.5h14 M3.5 0.5v5 M10.5 5.5v5" },
  concreto_cimento: { l: 8, a: 8, d: "M0 0L8 8 M8 0L0 8" },
  [MATERIAL_OUTRO]: { l: 8, a: 10, d: "M2 0V10 M6 0V10", tracejado: true },
  [SUBLEITO]: { l: 12, a: 9, d: "M0 4.5h5 M7 8h5", pontos: [[9, 2, 0.8]] },
};

export interface Material {
  funcao: string | null;
  materialCod: string | null;
  materialTexto: string | null;
}

export const hachuraDe = (c: Material) => (c.funcao === SUBLEITO ? SUBLEITO : MATERIAIS_PAVIMENTO.some((m) => m.codigo === c.materialCod) ? (c.materialCod as string) : MATERIAL_OUTRO);
export const nomeMaterial = (c: Material) => rotuloMaterial(c.materialCod, c.materialTexto) ?? "Não informado";

export function Hachura({ id, material }: { id: string; material: string }) {
  const t = TRACO[material];
  return (
    <pattern id={id} width={t.l} height={t.a} patternUnits="userSpaceOnUse" className={COR[material]}>
      <rect width={t.l} height={t.a} className="text-paper" fill="currentColor" />
      <rect width={t.l} height={t.a} fill="currentColor" fillOpacity="0.22" />
      {t.d && <path d={t.d} fill="none" stroke="currentColor" strokeWidth="1.1" strokeDasharray={t.tracejado ? "3 2" : undefined} />}
      {t.pontos?.map(([cx, cy, r]) => (
        <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={r} fill={t.anel ? "none" : "currentColor"} stroke={t.anel ? "currentColor" : "none"} strokeWidth="1.1" />
      ))}
    </pattern>
  );
}
