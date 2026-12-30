import { contrastRatio, hexToRgb, type Rgb } from "./contraste";

/** Leitura dos pontos (RGBA) de uma logo: serve para a versão pedida? que cores a marca tem? Módulo puro. */
export type LeituraLogo = {
  /** Tem fundo transparente. */
  transparente: boolean;
  /** Quase toda clara: lê-se sobre a barra escura. */
  clara: boolean;
  /** Cores da marca em #RRGGBB, da mais usada para a menos usada; preto, branco e cinza ficam de fora. */
  cores: string[];
};

const ASFALTO = hexToRgb("#262b2f");
/** Tons a menos disto (0 a 441) contam como a mesma cor: borda suavizada e degradê curto. */
const PERTO = 60;

const hex = ({ r, g, b }: Rgb) => `#${[r, g, b].map((c) => c.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
const distancia = (a: Rgb, b: Rgb) => Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b);

/** Cor de marca: nem cinza, nem quase preta (letra escura com um fundo de cor). */
function temCor({ r, g, b }: Rgb): boolean {
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  return max >= 64 && d >= 30 && d / max >= 0.25;
}

export function lerPontos(rgba: Uint8ClampedArray): LeituraLogo {
  const vezes = new Map<number, number>();
  let vazios = 0;
  let cheios = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] < 16) vazios++;
    // Ponto meio transparente é borda: a cor dele não é a da marca.
    else if (rgba[i + 3] >= 200) {
      cheios++;
      const cor = (rgba[i] << 16) | (rgba[i + 1] << 8) | rgba[i + 2];
      vezes.set(cor, (vezes.get(cor) ?? 0) + 1);
    }
  }

  let claros = 0;
  let coloridos = 0;
  const grupos: { cor: Rgb; n: number }[] = [];
  for (const [cor, n] of [...vezes].sort((a, b) => b[1] - a[1])) {
    const rgb = { r: cor >> 16, g: (cor >> 8) & 255, b: cor & 255 };
    if (contrastRatio(rgb, ASFALTO) >= 4.5) claros += n;
    if (!temCor(rgb)) continue;
    coloridos += n;
    const grupo = grupos.find((g) => distancia(g.cor, rgb) < PERTO);
    if (grupo) grupo.n += n;
    // Foto tem milhares de tons; a partir daqui um tom novo não muda o resultado.
    else if (grupos.length < 24) grupos.push({ cor: rgb, n });
  }

  return {
    transparente: vazios >= (rgba.length / 4) * 0.02,
    clara: cheios > 0 && claros >= cheios * 0.9,
    cores: grupos
      .filter((g) => g.n >= coloridos * 0.02)
      .sort((a, b) => b.n - a.n)
      .slice(0, 4)
      .map((g) => hex(g.cor)),
  };
}

/** Só no navegador: desenha a imagem reduzida e lê os pontos. */
export async function lerLogo(imagem: Blob): Promise<LeituraLogo> {
  const mapa = await createImageBitmap(imagem);
  const escala = Math.min(1, 512 / Math.max(mapa.width, mapa.height));
  const tela = document.createElement("canvas");
  tela.width = Math.max(1, Math.round(mapa.width * escala));
  tela.height = Math.max(1, Math.round(mapa.height * escala));
  const ctx = tela.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(mapa, 0, 0, tela.width, tela.height);
  mapa.close();
  return lerPontos(ctx.getImageData(0, 0, tela.width, tela.height).data);
}
