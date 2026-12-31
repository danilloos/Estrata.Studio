/**
 * PaviTrack.Studio — marca nas telas.
 *
 * A logomarca é o símbolo (o P em duas faixas de pista) e o nome inteiro em letras próprias, em linha. Desenho em
 * `lib/marca_desenho.ts`. As letras seguem a cor do texto em volta; o destaque (faixa de dentro e ponto) muda com o fundo:
 * `multicolor` no claro, `reverse` no escuro, `mono` em uma cor só.
 */
import { FABRICANTE, NOME_PRODUTO } from "@/lib/brand";
import { LOGO_GRANDE, LOGO_PEQUENA, MARCA_AZUL, MARCA_AZUL_CLARO } from "@/lib/marca_desenho";

const CYAN_CORE = "#22B8B5";

export type BrandVariant = "multicolor" | "reverse" | "mono";

const DESTAQUE: Record<BrandVariant, string> = { multicolor: MARCA_AZUL, reverse: MARCA_AZUL_CLARO, mono: "currentColor" };

/** Largura mínima, em px, para os cortes da letra continuarem abertos. */
const LARGURA_COM_CORTES = 200;
const PROPORCAO = 1094.5 / 120;

/** `size` é a altura em px; a largura sai da proporção (9,1 vezes a altura) e escolhe o desenho com ou sem cortes. */
export function BrandWordmark({
  size = 20,
  variant = "multicolor",
  animated = false,
  className,
}: {
  size?: number;
  variant?: BrandVariant;
  /** O destaque pulsa durante a navegação (`brand-loader-ring`; `prefers-reduced-motion` desliga). */
  animated?: boolean;
  className?: string;
}) {
  const desenho = size * PROPORCAO >= LARGURA_COM_CORTES ? LOGO_GRANDE : LOGO_PEQUENA;
  return (
    <svg
      viewBox={desenho.viewBox}
      height={size}
      className={`block w-auto flex-none overflow-visible ${className ?? ""}`}
      role="img"
      aria-label={NOME_PRODUTO}
      data-brand-wordmark={variant}
    >
      <path fill="currentColor" d={desenho.letras} />
      <path fill={DESTAQUE[variant]} d={desenho.destaque} className={animated ? "brand-loader-ring" : undefined} />
    </svg>
  );
}

/**
 * Endosso do fabricante: `by vdc.studio` (T-213, brandbook 2026-11-14).
 * "by" em texto secundário, nome em Overpass 700 com o ponto ciano, como o wordmark
 * do produto. Nunca em caixa-alta. A cor do nome herda do contexto (claro ou
 * escuro); `tone` só escolhe o cinza do "by" com contraste no fundo.
 * Só aparece no rodapé do drawer/painel, no rodapé do login e no laudo.
 */
export function ManufacturerEndorsement({
  tone = "light",
  className,
}: {
  tone?: "light" | "dark";
  className?: string;
}) {
  return (
    <span className={className} data-endosso-fabricante>
      <span className={`font-mono ${tone === "dark" ? "text-mist" : "text-lichen"}`}>by </span>
      <span className="font-display font-bold">
        {FABRICANTE.split(".").map((parte, i) => (
          <span key={i}>
            {i > 0 && <span style={{ color: CYAN_CORE }}>.</span>}
            {parte}
          </span>
        ))}
      </span>
    </span>
  );
}

/** Logomarca com a linha de endosso `by vdc.studio` opcional: o fabricante nunca domina, só assina. */
export function BrandLockup({
  size = 20,
  variant = "multicolor",
  withEndorsement = false,
  animated = false,
  className,
}: {
  size?: number;
  variant?: BrandVariant;
  withEndorsement?: boolean;
  animated?: boolean;
  className?: string;
}) {
  return (
    <span className={`inline-flex flex-col items-start gap-1.5 ${className ?? ""}`}>
      <BrandWordmark size={size} variant={variant} animated={animated} />
      {withEndorsement && (
        <ManufacturerEndorsement tone={variant === "reverse" ? "dark" : "light"} className="text-[12px] leading-none" />
      )}
    </span>
  );
}
