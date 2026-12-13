/**
 * Ícones originais da home de obras (T-212, SPECS §Home-Obras §15).
 * Grade 24×24, só traço (1,75 px, ponta e junta redondas), até 4 traçados por ícone.
 * Chave = tipo do catálogo `TIPOS_OBRA`, camada de material ou o genérico "obra".
 */

export const ICONE_CAMADAS = ["furo", "jazida", "pedreira", "usina"] as const;

const CIRCULO = (cx: number, cy: number, r: number) =>
  `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
const TRACEJADO_CENTRAL = (x: number) => `M${x} 3v3M${x} 10.5v3M${x} 18v3`;

export const ICONES: Readonly<Record<string, readonly string[]>> = {
  // tipos do catálogo PER
  duplicacao: ["M3 3v18M21 3v18", "M12 3v18", "M7.5 18V6M5 8.5 7.5 6 10 8.5", "M16.5 6v12M14 15.5l2.5 2.5 2.5-2.5"],
  faixa_adicional: ["M3 3v18M13 3v18", TRACEJADO_CENTRAL(8), "M18 8v8M14 12h8"],
  acostamento: ["M3 3v18M15 3v18", TRACEJADO_CENTRAL(9), "M21 3v18", "M15 6l6 3M15 11l6 3M15 16l6 3"],
  vias_marginais: ["M3 3v18M11 3v18", TRACEJADO_CENTRAL(7), "M11 5c5 1 8 3 8 7s-3 6-8 7"],
  contorno: ["M3 21C3 6 21 6 21 21", "M9.5 14.5h5v5h-5z"],
  correcao_tracado: ["M5 20L19 4", "M4 15c0-4 2-7 5-9", "M13 4.5c2-.8 4-1 6-.5"],
  acessos: ["M8 3v18", "M14 3v7M14 15v6", "M14 10l6-6M14 15l7-7"],
  intersecao: ["M9 3v6H3", "M15 3v6h6", "M9 21v-6H3", "M15 21v-6h6"],
  retorno: ["M7 21V10a5 5 0 0 1 10 0v6", "M14 13l3 3 3-3"],
  oae: ["M2 8h20", "M3 20v-4a4.5 4.5 0 0 1 9 0v4", "M12 20v-4a4.5 4.5 0 0 1 9 0v4"],
  passarela: ["M10 13h12M20 13v8", "M2 21h2v-2h2v-2h2v-2h2v-2", CIRCULO(15, 7, 1.5), "M15 8.5v2.5"],
  parada_onibus: ["M3 7l9-4 9 4", "M5 7v14", "M10 11h9v8h-9z", "M10 15h9M12 21v-2M17 21v-2"],
  restauracao_pavimento: ["M3 19h18", "M3 15h18", "M5 11h14", "M7 7h10"],
  praca_pedagio: ["M3 6l2-3h14l2 3", "M2 7h20", "M5 7v14M19 7v14", "M5 14h9"],
  posto_pesagem: ["M2 21h20", "M3 18h18", "M4 14V7h9v7", "M13 10h4l3 4H4"],
  uop_prf: ["M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z", "M9 12l2 2 4-4"],
  // camadas de material
  furo: ["M12 3L7 15M12 3l5 12", "M9 10h6", "M3 15h18", "M12 15v6"],
  jazida: ["M2 6h5v4h3v4h4v-4h3V6h5", "M4 18h16"],
  pedreira: ["M2 21l4-8 3 2 3-6 3 4 2-2 5 10z", "M15 3c2 0 4 1 5 3", "M17.5 4l-3 5"],
  usina: ["M2 21h20", "M3 11h9v6H3z", "M5 17v4M10 17v4", "M16 3h4v10l-2 3-2-3z"],
  // genérico: cone de obra
  obra: ["M9 4h6l4 15H5z", "M8 9h8", "M6.5 14h11", "M3 20h18"],
};

/** Chave conhecida → ela mesma; tipo do cliente, sem tipo ou desconhecido → "obra". */
export function iconeDe(chave: string | null | undefined): string {
  return chave && Object.hasOwn(ICONES, chave) ? chave : "obra";
}
