/**
 * Ícones de interface da home de obras (T-216, SPECS §Home-Obras §16.4). Originais,
 * na mesma grade dos ícones de obra: 24×24, só traço, ponta e junta redondas.
 * Ficam fora de `lib/domain/obra/icones.ts` porque aquele conjunto vira imagem do mapa.
 */
const ICONES_UI = {
  seta: ["M5 12h14", "M13 6l6 6-6 6"],
  ruas: ["M9 4 3 6v14l6-2 6 2 6-2V4l-6 2z", "M9 4v14", "M15 6v14"],
  satelite: ["M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0", "M3 12h18", "M12 3c3.5 3 3.5 15 0 18", "M12 3c-3.5 3-3.5 15 0 18"],
  limpar: ["M3 5h18l-7 8v6l-4 2v-8z", "M17 16l4 4", "M21 16l-4 4"],
  painel: ["M4 4h7v9H4z", "M13 4h7v5h-7z", "M13 11h7v9h-7z", "M4 15h7v5H4z"],
  cliente: ["M2 21h20", "M5 21V6l7-3v18", "M12 9l7 2v10", "M8 9v.01M8 13v.01M8 17v.01"],
  carregando: ["M12 3a9 9 0 1 0 9 9"],
} as const;

export type NomeIconeUi = keyof typeof ICONES_UI;

export interface IconeUiProps {
  nome: NomeIconeUi;
  size?: number;
  className?: string;
}

/** Sempre decorativo: o rótulo acessível vem do controle que o contém. */
export function IconeUi({ nome, size = 16, className }: IconeUiProps) {
  return (
    <svg
      viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor"
      strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" className={className}
      aria-hidden="true" data-icone-ui={nome}
    >
      {ICONES_UI[nome].map((d) => <path key={d} d={d} />)}
    </svg>
  );
}
