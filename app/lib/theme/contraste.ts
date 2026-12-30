/** Contraste WCAG 2.x entre cores #RRGGBB. Módulo puro, usado para conferir a paleta. */

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

const HEX_RE = /^#[0-9A-Fa-f]{6}$/;

export function hexToRgb(hex: string): Rgb {
  if (!HEX_RE.test(hex)) {
    throw new Error(`Cor inválida: ${hex} (esperado #RRGGBB)`);
  }
  return {
    r: parseInt(hex.slice(1, 3), 16),
    g: parseInt(hex.slice(3, 5), 16),
    b: parseInt(hex.slice(5, 7), 16),
  };
}

/** Luminância relativa WCAG 2.x. */
export function luminance({ r, g, b }: Rgb): number {
  const channel = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** Razão de contraste WCAG entre duas cores (1:1 a 21:1). */
export function contrastRatio(a: Rgb, b: Rgb): number {
  const la = luminance(a);
  const lb = luminance(b);
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}
