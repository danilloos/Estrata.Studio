/**
 * Estrata.Studio — marca.
 *
 * Ícone "Strata Section": 4 barras horizontais empilhadas, alinhadas à
 * esquerda, cada uma mais curta e mais fina que a de cima (camadas do
 * pavimento: revestimento no topo). Marca desenhada pelo titular. SVG inline:
 * o ícone é reproduzível a partir da geometria abaixo.
 *
 * Três variantes, escolhidas pelo fundo (contraste não textual >= 3:1):
 *   - `multicolor` — sobre parchment/paper (padrão): barra de cima em açafrão
 *     (token existente, 5,3:1), as outras em Forest Ink (16:1).
 *   - `reverse`    — sobre Forest Ink (menu lateral): barra de cima no ouro da
 *     marca (6,5:1), as outras em parchment (16:1). O ouro NÃO tem 3:1 sobre
 *     parchment (2,5:1), por isso só aparece sobre fundo escuro.
 *   - `mono`       — uma cor só (laudo A4 impresso em P&B).
 *
 * Guardrails: ícone mínimo 16px; wordmark mínimo 96px de largura. Proibido:
 * seta, rodovia literal, engrenagem, cubo BIM, gradiente no ícone, distorção
 * de proporção, cor fora da paleta.
 *
 * Os PNGs de favicon/PWA/e-mail saem da mesma geometria via
 * `scripts/gen-brand-icons.mjs`.
 */
import { FABRICANTE, NOME_CURTO, NOME_PRODUTO, NOME_SUFIXO } from "@/lib/brand";

/** Largura e altura de cada barra, de cima para baixo, no quadro 100 x 100. */
export const BRAND_BARS = [
  [80, 22],
  [61.5, 15.7],
  [44.3, 12.6],
  [29.5, 9.4],
] as const;
const BAR_GAP = 6.2;
const BAR_X = 10;
/** Ouro da marca: único tom de marca fora dos tokens; só sobre fundo escuro. */
export const BRAND_GOLD = "#C5973A";
const CYAN_CORE = "#22B8B5";

export type BrandVariant = "multicolor" | "reverse" | "mono";

function barColor(variant: BrandVariant, index: number): string {
  if (variant === "mono") return "currentColor";
  if (variant === "reverse") return index === 0 ? BRAND_GOLD : "rgb(var(--parchment))";
  return index === 0 ? "rgb(var(--saffron))" : "rgb(var(--forest-ink))";
}

/** Barra com a ponta direita redonda e o canto esquerdo quase reto. */
function barPath(x: number, y: number, w: number, h: number): string {
  const r = h / 2;
  const c = 1.2;
  return (
    `M${x + c},${y} H${x + w - r} A${r},${r} 0 0 1 ${x + w - r},${y + h} H${x + c} ` +
    `Q${x},${y + h} ${x},${y + h - c} V${y + c} Q${x},${y} ${x + c},${y} Z`
  );
}

const BAR_PATHS = (() => {
  const total = BRAND_BARS.reduce((s, [, h]) => s + h, 0) + BAR_GAP * (BRAND_BARS.length - 1);
  let y = (100 - total) / 2;
  return BRAND_BARS.map(([w, h]) => {
    const d = barPath(BAR_X, y, w, h);
    y += h + BAR_GAP;
    return d;
  });
})();

export function BrandIcon({
  size = 28,
  variant = "multicolor",
  className,
  animated = false,
}: {
  size?: number;
  variant?: BrandVariant;
  className?: string;
  /**
   * Loader de marca (§6.3 do DS Brief, D23 — halo só no login e no loader).
   * Pulso viaja barra a barra, de cima pra baixo (keyframe `brand-loader-ring`
   * em globals.css, só opacidade; `prefers-reduced-motion` desliga) — mesma
   * geometria do ícone estático, sem duplicar o SVG.
   */
  animated?: boolean;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      className={className}
      role="img"
      aria-label={NOME_PRODUTO}
      data-brand-icon={variant}
      data-brand-icon-animated={animated || undefined}
    >
      {BAR_PATHS.map((d, i) => (
        <path
          key={i}
          d={d}
          fill={barColor(variant, i)}
          data-brand-bar
          className={animated ? "brand-loader-ring" : undefined}
          style={animated ? { animationDelay: `${i * 150}ms` } : undefined}
        />
      ))}
    </svg>
  );
}

/**
 * Wordmark `Estrata` + ponto ciano + `Studio`, Space Grotesk 500.
 * `short` usa a variação `E.S` (só a vitrine /dev/swatch a mostra hoje; o
 * ícone compacto de barras, `BrandIcon`, é a forma curta para espaço apertado).
 */
export function BrandWordmark({
  size = 20,
  short = false,
  className,
}: {
  size?: number;
  short?: boolean;
  className?: string;
}) {
  if (short) {
    return (
      <span
        className={className}
        style={{ fontSize: size, lineHeight: 1 }}
        data-brand-wordmark="short"
      >
        <span className="font-display font-medium tracking-tight">{NOME_CURTO.charAt(0).toUpperCase()}</span>
        <span style={{ color: CYAN_CORE }}>.</span>
        <span className="font-display font-medium tracking-tight">{NOME_SUFIXO.charAt(0).toUpperCase()}</span>
      </span>
    );
  }
  return (
    <span
      className={className}
      style={{ fontSize: size, lineHeight: 1 }}
      data-brand-wordmark="full"
    >
      <span className="font-display font-medium tracking-tight">{NOME_CURTO}</span>
      <span style={{ color: CYAN_CORE }}>.</span>
      <span className="font-display font-medium tracking-tight">{NOME_SUFIXO}</span>
    </span>
  );
}

/**
 * Endosso do fabricante: `by vdc.studio` (T-213, brandbook 2026-11-14).
 * "by" em mono, nome em Space Grotesk 500 com o ponto ciano, como o wordmark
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
      <span className="font-display font-medium tracking-tight">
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

/**
 * Lockup ícone + wordmark. Em `withEndorsement`, acrescenta a linha de
 * endosso `by vdc.studio` — o fabricante nunca domina: só assina.
 */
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
  /** Pulsa os anéis durante navegação (§6.3 DS Brief) — ver `BrandIcon`. */
  animated?: boolean;
  className?: string;
}) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className ?? ""}`}>
      <BrandIcon size={size * 1.4} variant={variant} animated={animated} />
      <span className="flex flex-col gap-[3px]">
        <BrandWordmark size={size} />
        {withEndorsement && (
          <ManufacturerEndorsement
            tone={variant === "reverse" ? "dark" : "light"}
            className="text-[11px] leading-none"
          />
        )}
      </span>
    </span>
  );
}
