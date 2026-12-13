/**
 * T-85 — Acento visual por tenant (DS §3 + TenantAccentValidator do #admin).
 *
 * Entrada: UMA cor-semente por tenant (`tenant.cor_acento`).
 * Saída: a rampa de 5 passos que o CSS consome (`--accent-50/300/500/700/900`),
 * já CALIBRADA para passar nos 3 pontos de contraste que a DS exige:
 *
 *   | passo | sobre        | mínimo | papel                        |
 *   |-------|--------------|--------|------------------------------|
 *   | 300   | Forest Ink   | 4,5:1  | item de nav ativo no drawer  |
 *   | 500   | —            | 3,0:1  | borda / anel de foco         |
 *   | 700   | parchment    | 4,5:1  | link / texto de ação         |
 *
 * A calibragem é o ponto não-óbvio: o verde do tema antigo (#52AE32) tem 2,6:1
 * sobre parchment — usado cru como cor de link seria ilegível. Em vez de
 * rejeitar a cor do cliente, o passo 700 é ESCURECIDO até atingir 4,5:1,
 * preservando matiz e saturação. É o que a prova viva da DS mostra:
 * "#52AE32 → #33771f para atingir 4,5:1".
 *
 * ─── Divergência deliberada da tabela da DS (2026-08-19) ───────────────────
 * A prova viva do #admin lista o passo 500 como a semente crua e anota
 * "3,4:1 ✓" para o verde do tema antigo. O número não se sustenta: medido contra
 * parchment (#f7f6f2), #52AE32 dá 2,60:1 e o ciano VDC #22B8B5 dá 2,26:1 —
 * ou seja, os DOIS acentos oficiais reprovariam na regra de ≥3:1 que a
 * própria DS escreve para borda/foco, e o anel de foco do produto inteiro
 * ficaria abaixo de WCAG 1.4.11.
 *
 * Resolução: a REGRA vence a AMOSTRA. O passo 500 também é calibrado — só o
 * necessário para 3:1. A semente crua continua disponível em `ramp.seed`
 * para superfícies preenchidas, onde contraste de borda não se aplica.
 * Registrado aqui porque contraria a leitura literal do artefato de design.
 *
 * Módulo puro — sem React, sem I/O. Usado pelo provider de tema (server) e
 * pelo validador do /admin (T-88), que mostra os 3 pontos ao editar a cor.
 */

/** Canvas de referência para o contraste do passo 700. */
const PARCHMENT: Rgb = { r: 247, g: 246, b: 242 };
/** Fundo do drawer, referência para o contraste do passo 300. */
const FOREST_INK: Rgb = { r: 0, g: 31, b: 31 };

const AA_TEXT = 4.5;
const AA_NON_TEXT = 3;

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export interface AccentRamp {
  50: string;
  300: string;
  500: string;
  700: string;
  900: string;
  /** A cor-semente crua, sem calibragem — para superfície preenchida. */
  seed: string;
}

/** Um passo que precisou ser ajustado para passar no contraste. */
export interface AccentCalibracao {
  passo: 300 | 500 | 700;
  de: string;
  para: string;
  motivo: string;
}

export interface ContrastCheck {
  /** Rótulo do ponto, como aparece no validador do /admin. */
  ponto: string;
  /** Razão medida da cor JÁ CALIBRADA — o que o usuário vai ver na tela. */
  ratio: number;
  minimo: number;
  passa: boolean;
}

export interface AccentValidation {
  ramp: AccentRamp;
  checks: ContrastCheck[];
  /**
   * Passos que o sistema derivou/ajustou sozinho — o "de → para" que o
   * validador do /admin lista.
   *
   * Pelo menos um entre 300 e 700 aparece SEMPRE, e isso não é defeito: os
   * dois alvos são mutuamente exclusivos. Para render 4,5:1 sobre Forest Ink
   * a cor precisa de luminância ≥ 0,25; para render 4,5:1 sobre parchment
   * precisa de ≤ 0,17. Nenhuma cor satisfaz as duas, então nav-ativa e
   * link-sobre-canvas nunca podem ser o mesmo tom — a rampa existe por isso.
   * Um acento de tom médio (o caso comum) costuma servir cru como 300, e só
   * o 700 é escurecido.
   *
   * O 500 é o passo informativo: só entra na lista quando a semente do
   * cliente é clara demais para servir de borda/foco.
   */
  calibracoes: AccentCalibracao[];
  /** O passo 500 precisou desviar da semente? É o sinal que interessa ao UI. */
  seedServeComoBorda: boolean;
  /**
   * Todos os pontos passam depois da calibragem? O /admin só bloqueia o
   * salvamento se false — o que só acontece com sementes degeneradas
   * (quase-branco), onde nem escurecer resolve a borda sem virar outra cor.
   */
  valido: boolean;
}

/** Ciano Técnico VDC — usado quando o tenant não tem cor própria. */
export const ACCENT_PADRAO_VDC = "#22B8B5";

const HEX_RE = /^#[0-9A-Fa-f]{6}$/;

export function isHex(value: string): boolean {
  return HEX_RE.test(value);
}

export function hexToRgb(hex: string): Rgb {
  if (!isHex(hex)) {
    throw new Error(`Cor de acento inválida: ${hex} (esperado #RRGGBB)`);
  }
  return {
    r: parseInt(hex.slice(1, 3), 16),
    g: parseInt(hex.slice(3, 5), 16),
    b: parseInt(hex.slice(5, 7), 16),
  };
}

export function rgbToHex({ r, g, b }: Rgb): string {
  const part = (n: number) =>
    Math.round(Math.min(255, Math.max(0, n)))
      .toString(16)
      .padStart(2, "0");
  return `#${part(r)}${part(g)}${part(b)}`;
}

/** Canais "R G B" — o formato que as CSS vars usam (habilita slash-alpha). */
export function rgbToChannels({ r, g, b }: Rgb): string {
  return `${Math.round(r)} ${Math.round(g)} ${Math.round(b)}`;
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

/** Mistura linear entre duas cores. `t` = 0 devolve `from`, 1 devolve `to`. */
function mix(from: Rgb, to: Rgb, t: number): Rgb {
  return {
    r: from.r + (to.r - from.r) * t,
    g: from.g + (to.g - from.g) * t,
    b: from.b + (to.b - from.b) * t,
  };
}

const BLACK: Rgb = { r: 0, g: 0, b: 0 };
const WHITE: Rgb = { r: 255, g: 255, b: 255 };

/** Arredonda para o grid de 8 bits por canal — o que o CSS realmente pinta. */
function roundRgb({ r, g, b }: Rgb): Rgb {
  return { r: Math.round(r), g: Math.round(g), b: Math.round(b) };
}

/**
 * Caminha de `seed` até `extremo` (preto ou branco) e devolve a primeira cor
 * que atinge `alvo` de contraste contra `fundo`.
 *
 * Busca binária de 24 passos, mas medindo SEMPRE a cor já ARREDONDADA para 8
 * bits — é a cor que o navegador vai pintar. Sem isso, o resultado passa em
 * ponto flutuante e reprova depois do `rgbToHex`: uma semente de ciano
 * chegava a 2,9915:1 contra um alvo de 3:1, ou seja, o produto entregaria um
 * anel de foco fora de conformidade que a validação jurava estar conforme.
 * O passo final sobe no grid inteiro até o arredondamento também passar.
 *
 * Devolve a semente inalterada se ela já passa, e o extremo se nem ele
 * atingir o alvo.
 */
function shiftUntilContrast(
  seed: Rgb,
  extremo: Rgb,
  fundo: Rgb,
  alvo: number
): Rgb {
  const seedArredondada = roundRgb(seed);
  if (contrastRatio(seedArredondada, fundo) >= alvo) return seedArredondada;
  if (contrastRatio(extremo, fundo) < alvo) return extremo;

  let lo = 0; // seed
  let hi = 1; // extremo
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (contrastRatio(roundRgb(mix(seed, extremo, mid)), fundo) >= alvo) {
      hi = mid;
    } else {
      lo = mid;
    }
  }

  // Rede de segurança contra o arredondamento: 256 passos cobrem o grid
  // inteiro de 8 bits, então o laço sempre termina com uma cor conforme.
  let t = hi;
  for (let i = 0; i <= 256 && t <= 1; i++) {
    const candidata = roundRgb(mix(seed, extremo, t));
    if (contrastRatio(candidata, fundo) >= alvo) return candidata;
    t += 1 / 256;
  }
  return extremo;
}

/** Escurece na direção do preto até bater `alvo` contra `fundo`. */
export function darkenUntilContrast(seed: Rgb, fundo: Rgb, alvo: number): Rgb {
  return shiftUntilContrast(seed, BLACK, fundo, alvo);
}

/** Simétrico, clareando na direção do branco. */
export function lightenUntilContrast(seed: Rgb, fundo: Rgb, alvo: number): Rgb {
  return shiftUntilContrast(seed, WHITE, fundo, alvo);
}

/**
 * Deriva a rampa de 5 passos a partir da semente.
 *
 *   seed — a cor crua do cliente, preservada para superfície preenchida
 *   50   — 92% em direção ao branco: realce muito diluído
 *   300  — a semente, CLAREADA se não atingir 4,5:1 sobre Forest Ink
 *   500  — a semente, ESCURECIDA se não atingir 3:1 sobre parchment
 *   700  — a semente, ESCURECIDA se não atingir 4,5:1 sobre parchment
 *   900  — 45% em direção ao preto a partir do 700
 *
 * Toda calibragem caminha em linha reta até preto ou branco, o que mexe na
 * luminosidade sem torcer o matiz — a cor continua reconhecível como a do
 * cliente.
 */
export function buildAccentRamp(seedHex: string): AccentRamp {
  const seed = hexToRgb(seedHex);
  const passo700 = darkenUntilContrast(seed, PARCHMENT, AA_TEXT);
  return {
    seed: rgbToHex(seed),
    50: rgbToHex(mix(seed, WHITE, 0.92)),
    300: rgbToHex(lightenUntilContrast(seed, FOREST_INK, AA_TEXT)),
    500: rgbToHex(darkenUntilContrast(seed, PARCHMENT, AA_NON_TEXT)),
    700: rgbToHex(passo700),
    900: rgbToHex(mix(passo700, BLACK, 0.45)),
  };
}

/**
 * Rampa + os 3 pontos de contraste da DS, já com o resultado DEPOIS da
 * calibragem. É o que a tela de Concessões do /admin renderiza ao lado do
 * seletor de cor (TenantAccentValidator), junto com a lista de "de → para".
 */
export function validateAccent(seedHex: string): AccentValidation {
  const ramp = buildAccentRamp(seedHex);
  const seedLower = ramp.seed.toLowerCase();

  const calibracoes: AccentCalibracao[] = [];
  if (ramp[300].toLowerCase() !== seedLower) {
    calibracoes.push({
      passo: 300,
      de: ramp.seed,
      para: ramp[300],
      motivo: "clareado para 4,5:1 sobre Forest Ink (nav ativa)",
    });
  }
  if (ramp[500].toLowerCase() !== seedLower) {
    calibracoes.push({
      passo: 500,
      de: ramp.seed,
      para: ramp[500],
      motivo: "escurecido para 3:1 sobre parchment (borda / anel de foco)",
    });
  }
  if (ramp[700].toLowerCase() !== seedLower) {
    calibracoes.push({
      passo: 700,
      de: ramp.seed,
      para: ramp[700],
      motivo: "escurecido para 4,5:1 sobre parchment (link / texto de ação)",
    });
  }

  const checks: ContrastCheck[] = [
    {
      ponto: "passo 300 sobre Forest Ink",
      ratio: contrastRatio(hexToRgb(ramp[300]), FOREST_INK),
      minimo: AA_TEXT,
    },
    {
      ponto: "passo 700 sobre parchment",
      ratio: contrastRatio(hexToRgb(ramp[700]), PARCHMENT),
      minimo: AA_TEXT,
    },
    {
      ponto: "passo 500 borda/foco sobre parchment",
      ratio: contrastRatio(hexToRgb(ramp[500]), PARCHMENT),
      minimo: AA_NON_TEXT,
    },
  ].map((c) => ({ ...c, passa: c.ratio >= c.minimo }));

  return {
    ramp,
    checks,
    calibracoes,
    seedServeComoBorda: !calibracoes.some((c) => c.passo === 500),
    valido: checks.every((c) => c.passa),
  };
}

/**
 * Rampa pronta para injeção inline no elemento raiz do shell.
 *
 * Server-side de propósito: as vars chegam no HTML da primeira resposta, sem
 * flash de cor errada e sem JS no caminho crítico. Cor inválida ou ausente
 * cai no padrão VDC em vez de explodir — um hex corrompido no banco não pode
 * derrubar a aplicação inteira.
 */
export function accentCssVars(
  seedHex: string | null | undefined
): Record<string, string> {
  const seguro = seedHex && isHex(seedHex) ? seedHex : ACCENT_PADRAO_VDC;
  const ramp = buildAccentRamp(seguro);
  return {
    "--accent-50": rgbToChannels(hexToRgb(ramp[50])),
    "--accent-300": rgbToChannels(hexToRgb(ramp[300])),
    "--accent-500": rgbToChannels(hexToRgb(ramp[500])),
    "--accent-700": rgbToChannels(hexToRgb(ramp[700])),
    "--accent-900": rgbToChannels(hexToRgb(ramp[900])),
  };
}
