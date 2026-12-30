/**
 * Ícones de interface da home de obras (T-216, SPECS §Home-Obras §16.4). Originais,
 * na mesma grade e no mesmo desenho dos ícones de obra: traço em canto vivo e uma parte cheia.
 * Ficam fora de `lib/domain/obra/icones.ts` porque aquele conjunto vira imagem do mapa.
 */
const ICONES_UI: Record<
  "seta" | "ruas" | "satelite" | "limpar" | "painel" | "cliente" | "carregando",
  { traco: string; cheio?: string }
> = {
  seta: { traco: "M3.5 12h17M14 5.5l6.5 6.5-6.5 6.5" },
  ruas: { traco: "M3 5.5l6-2 6 2 6-2v15l-6 2-6-2-6 2zM9 3.5v15M15 5.5v15", cheio: "M9 3.5l6 2v15l-6-2z" },
  satelite: { traco: "M12 3a9 9 0 1 0 .01 0M3 12h18", cheio: "M12 3c4 4 4 14 0 18-4-4-4-14 0-18z" },
  limpar: { traco: "M2.5 4.5h16l-6 7.5v7.5l-4-2.5v-5zM16 14.5l5 5M21 14.5l-5 5", cheio: "M2.5 4.5h16l-3.2 4H5.7z" },
  painel: { traco: "M3.5 3.5h7v8.5h-7zM13.5 12h7v8.5h-7zM3.5 15.5h7v5h-7z", cheio: "M12.6 2.6h8.8v6.3h-8.8z" },
  cliente: { traco: "M2 20.5h20M5 20.5V6.5l7-3v17M8.5 9v.01M8.5 13v.01M8.5 17v.01", cheio: "M12 9l7 2.2v9.3h-7z" },
  carregando: { traco: "M12 3a9 9 0 1 0 9 9" },
};

export type NomeIconeUi = keyof typeof ICONES_UI;

export interface IconeUiProps {
  nome: NomeIconeUi;
  size?: number;
  className?: string;
}

/** Sempre decorativo: o rótulo acessível vem do controle que o contém. */
export function IconeUi({ nome, size = 16, className }: IconeUiProps) {
  const { traco, cheio } = ICONES_UI[nome];
  return (
    <svg
      viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor"
      strokeWidth={1.75} strokeLinecap="square" strokeLinejoin="miter" className={className}
      aria-hidden="true" data-icone-ui={nome}
    >
      {cheio ? <path d={cheio} fill="currentColor" fillRule="evenodd" stroke="none" /> : null}
      <path d={traco} />
    </svg>
  );
}
