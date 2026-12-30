/**
 * Ícones originais da home de obras (T-212, SPECS §Home-Obras §15).
 * Grade 24×24, traço em canto vivo e uma parte cheia: o que a obra cria ou o material registrado.
 * Chave = tipo do catálogo `TIPOS_OBRA`, camada de material ou o genérico "obra".
 */

export const ICONE_CAMADAS = ["furo", "jazida", "pedreira", "usina"] as const;

export interface DesenhoObra {
  traco: string;
  cheio: string;
}

export const ICONES: Readonly<Record<string, DesenhoObra>> = {
  duplicacao: {
    traco: "M2.5 3v18M9.5 3v18M6 3.5V6M6 10.8v2.5M6 18v2.5M21.5 3v18",
    cheio: "M12.2 3H19v18h-6.8z",
  },
  faixa_adicional: {
    traco: "M2.5 3v18M12 3v18M7.2 3.5V6M7.2 10.8v2.5M7.2 18v2.5",
    cheio: "M16.4 7.8h2.6v3h3v2.6h-3v3h-2.6v-3h-3v-2.6h3z",
  },
  acostamento: {
    traco: "M2.5 3v18M12.5 3v18M7.5 3.5V6M7.5 10.8v2.5M7.5 18v2.5",
    cheio: "M15 3h6.5v3.2L15 9.4zM15 11.6l6.5-3.2v4.4L15 16zM15 18.2l6.5-3.2v6H15z",
  },
  vias_marginais: {
    traco: "M2.5 3v18M10.5 3v18M6.5 3.5V6M6.5 10.8v2.5M6.5 18v2.5",
    cheio: "M13 3.5c5.6 1 8.7 4.2 8.7 8.5S18.6 19.5 13 20.5v-3.3c3.6-.8 5.4-2.5 5.4-5.2S16.6 7.6 13 6.8z",
  },
  contorno: {
    traco: "M3 20.5C3 4.5 21 4.5 21 20.5",
    cheio: "M8 14.5h3V11h5v9.5H8z",
  },
  correcao_tracado: {
    traco: "M3 20.5c-.5-7 1.5-9.3 5-10.3s4.5-3 4.5-6.7",
    cheio: "M8.5 20.5 18 3.5h3.8l-9.5 17z",
  },
  acessos: {
    traco: "M4.5 3v18M11.5 3v5.5M11.5 17v4",
    cheio: "M10.6 11 18.6 3h4L10.6 15z",
  },
  intersecao: {
    traco: "M9 3v6H3M15 3v6h6M9 21v-6H3M15 21v-6h6",
    cheio: "M10.6 10.6h2.8v2.8h-2.8z",
  },
  retorno: {
    traco: "M6 20.5V9.5a5.5 5.5 0 0 1 11 0V14",
    cheio: "M12.6 13.5h8.8L17 20.5z",
  },
  oae: {
    traco: "M7 10v10.5M17 10v10.5M4.5 20.5h5M14.5 20.5h5M2.5 3.5v3M7.25 3.5v3M12 3.5v3M16.75 3.5v3M21.5 3.5v3M2.5 3.5h19",
    cheio: "M1.5 6.5h21V10h-21z",
  },
  passarela: {
    traco: "M8.5 13h13M20 13v7.5M2 20.5h2.2v-2.5h2.2v-2.5h2.1V13",
    cheio: "M14.5 2.8a1.9 1.9 0 1 0 .01 0zM13.1 7.2h2.8v5h-2.8z",
  },
  parada_onibus: {
    traco: "M3 8.5l9-5 9 5M5 8v12.5",
    cheio: "M9.3 11h11v8.4h-1.2V21h-2v-1.6h-4.6V21h-2v-1.6H9.3zM11.2 12.7v2.8h7.2v-2.8z",
  },
  restauracao_pavimento: {
    traco: "M3 11.5h18v4H3zM3 15.5h18v5H3zM18 7.5h3",
    cheio: "M2.1 5.2h13.4v4.4H2.1z",
  },
  praca_pedagio: {
    traco: "M3.5 20.5v-16h17v16M3.5 8h17M1.5 20.5h4M18.5 20.5h4",
    cheio: "M7 8h3v4.5H7zM14 8h3v4.5h-3z",
  },
  posto_pesagem: {
    traco: "M4 12.5V5.5h9v7M13 8.5h4l3 4M2 20.5h20",
    cheio: "M2 14.6h20V18H2z",
  },
  uop_prf: {
    traco: "M12 3l8 3v6c0 5-4 7.8-8 9-4-1.2-8-4-8-9V6z",
    cheio: "M7.2 12l1.6-1.6 2.4 2.4 4.1-4.1 1.6 1.6-5.7 5.7z",
  },
  furo: {
    traco: "M12 3 5 14.5M12 3l7 11.5M12 3v9M1.5 14.5h7M15.5 14.5h7",
    cheio: "M10.3 14.5h3.4v7h-3.4z",
  },
  jazida: {
    traco: "M2 4h5v5h4.5v5.5H15v6h7.5",
    cheio: "M15.7 18.6 19 13.8l3.3 4.8z",
  },
  pedreira: {
    traco: "M2 20.5l4-8 3 2 3-7 3 4.5 2-2 5 10.5zM16 3c2.3.2 4 1.2 5 3M18.5 4l-2 3.5",
    cheio: "M7.5 20.5l4-5 5 5z",
  },
  usina: {
    traco: "M12.5 3.5h5.5v10h-5.5zM13.5 13.5v7M17 13.5v7M21 3.5v17M5 16 12.5 6.5M10.5 20.5h11",
    cheio: "M1.5 20.5 5.2 15.5 9 20.5z",
  },
  obra: {
    traco: "M10.5 3.5h3L18 19H6zM3 20h18",
    cheio: "M8.3 11h7.4l1.2 4H7.1z",
  },
};

/** Chave conhecida → ela mesma; tipo do cliente, sem tipo ou desconhecido → "obra". */
export function iconeDe(chave: string | null | undefined): string {
  return chave && Object.hasOwn(ICONES, chave) ? chave : "obra";
}
