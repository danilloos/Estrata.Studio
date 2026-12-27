import { contrastRatio, hexToRgb, type Rgb } from "./contraste";

/**
 * Cor do cliente aplicada à plataforma (DECISÃO-390): de uma cor do cadastro saem os tons de botão,
 * link, foco, fundo do escolhido e item ativo do menu, sempre com contraste de leitura.
 * As cores de situação não passam por aqui. Módulo puro.
 */

/** Azul da placa de km: com ela a paleta do Estrata fica como está (azul e amarelo de `globals.css`). */
export const COR_PADRAO = "#0B4F86";
export const COR_HEX = /^#[0-9A-Fa-f]{6}$/;

const PRETO: Rgb = { r: 0, g: 0, b: 0 };
const BRANCO: Rgb = { r: 255, g: 255, b: 255 };
const CONCRETO = hexToRgb("#e9eceb");
const ASFALTO = hexToRgb("#262b2f");
/** Folga sobre o mínimo de 4,5:1, porque os canais são arredondados. */
const CONTRASTE = 4.8;

type Tom = 50 | 300 | 500 | 700 | 900;

function misturar(cor: Rgb, com: Rgb, parte: number): Rgb {
  const canal = (a: number, b: number) => Math.round(a + (b - a) * parte);
  return { r: canal(cor.r, com.r), g: canal(cor.g, com.g), b: canal(cor.b, com.b) };
}

/** Mistura o mínimo necessário para a cor se ler sobre `fundo`; cor que já se lê fica exata. */
function ateLer(cor: Rgb, com: Rgb, fundo: Rgb): Rgb {
  for (let parte = 0; parte < 1; parte += 0.02) {
    const tom = misturar(cor, com, parte);
    if (contrastRatio(tom, fundo) >= CONTRASTE) return tom;
  }
  return com;
}

/** Nulo = manter a paleta do Estrata (cor padrão, ausente ou inválida). */
export function paletaDoAcento(hex: string | null | undefined): Record<Tom, Rgb> | null {
  if (!hex || !COR_HEX.test(hex) || hex.toUpperCase() === COR_PADRAO) return null;
  const cor = hexToRgb(hex);
  const acao = ateLer(cor, PRETO, CONCRETO);
  return {
    50: misturar(acao, BRANCO, 0.88),
    300: ateLer(cor, BRANCO, ASFALTO),
    500: acao,
    700: acao,
    900: misturar(acao, PRETO, 0.28),
  };
}

/** Regra CSS com os tons do cliente. Só entram números calculados, nunca o texto recebido. */
export function cssDoAcento(hex: string | null | undefined): string | null {
  const paleta = paletaDoAcento(hex);
  if (!paleta) return null;
  const canais = ({ r, g, b }: Rgb) => `${r} ${g} ${b}`;
  const tons = ([50, 300, 500, 700, 900] as const).map((t) => `--accent-${t}:${canais(paleta[t])};`);
  return `:root:root{${tons.join("")}--section-overview:${canais(paleta[50])};}`;
}

/** Matiz em graus; nulo para cinza, que não se confunde com situação. */
function matiz({ r, g, b }: Rgb): number | null {
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  if (max === 0 || d / max < 0.25) return null;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

/** Matizes dos sinais `--status-*-dot` de `globals.css`. */
const SITUACOES = [
  { sinal: "#1c6b43", nome: "aprovado" },
  { sinal: "#a84a08", nome: "em andamento" },
  { sinal: "#a32d26", nome: "reprovado" },
];

/** Aviso (não bloqueia) quando a cor do cliente se parece com uma cor de situação. */
export function avisoDeSituacao(hex: string): string | null {
  if (!COR_HEX.test(hex)) return null;
  const h = matiz(hexToRgb(hex));
  if (h === null) return null;
  const [perto] = SITUACOES.map((s) => {
    const d = Math.abs(h - matiz(hexToRgb(s.sinal))!);
    return { nome: s.nome, d: Math.min(d, 360 - d) };
  }).sort((a, b) => a.d - b.d);
  return perto.d <= 18
    ? `Esta cor se parece com a de "${perto.nome}". Botões e links podem ser confundidos com a situação de um ensaio.`
    : null;
}
