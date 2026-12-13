/**
 * Estampa da foto do caminhão no navegador (T-250 fatia 4b, DECISÃO-74/81). Canvas: a foto
 * original, a logo no canto superior esquerdo e a faixa de texto embaixo (`linhasEstampa`).
 *
 * Canvas "tainted": logo de outra origem sem CORS impede `toBlob`. Por isso só entra logo da
 * mesma origem (`logoDesenhavel`; as logos do app saem por `/api/arquivos/publico/...`) e, se a
 * exportação falhar mesmo assim, a estampa é refeita com o nome da concessão em texto.
 */
import { logoDesenhavel, type LogoEstampa } from "@/lib/domain/carga/estampa";

export const QUALIDADE_ESTAMPA = 0.85;
const FONTE = "sans-serif";

function carregarImagem(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

interface FotoCarregada {
  fonte: CanvasImageSource;
  width: number;
  height: number;
  fechar: () => void;
}

/**
 * Foto pronta para o canvas. Sem `createImageBitmap` (navegador antigo), plano B por `<img>` com
 * URL de objeto (4b-c): a saída não pode ficar sem gravar por falta da API.
 */
async function carregarFoto(original: Blob): Promise<FotoCarregada> {
  if (typeof createImageBitmap === "function") {
    const b = await createImageBitmap(original);
    return { fonte: b, width: b.width, height: b.height, fechar: () => b.close?.() };
  }
  const url = URL.createObjectURL(original);
  const img = await carregarImagem(url);
  if (!img) {
    URL.revokeObjectURL(url);
    throw new Error("Não foi possível abrir a foto do caminhão.");
  }
  return { fonte: img, width: img.naturalWidth, height: img.naturalHeight, fechar: () => URL.revokeObjectURL(url) };
}

function desenharLogo(ctx: CanvasRenderingContext2D, w: number, h: number, fs: number, logo: HTMLImageElement | string): void {
  const margem = Math.round(fs * 0.6);
  if (typeof logo === "string") {
    ctx.font = `700 ${Math.round(fs * 1.1)}px ${FONTE}`;
    const largura = ctx.measureText(logo).width;
    ctx.fillStyle = "rgba(255,255,255,0.88)";
    ctx.fillRect(margem, margem, largura + margem * 2, fs * 1.1 + margem * 2);
    ctx.fillStyle = "#10241f";
    ctx.textBaseline = "top";
    ctx.fillText(logo, margem * 2, margem * 2);
    return;
  }
  const alturaMax = Math.round(h * 0.12);
  const larguraMax = Math.round(w * 0.35);
  const escala = Math.min(alturaMax / logo.naturalHeight, larguraMax / logo.naturalWidth);
  const lw = Math.round(logo.naturalWidth * escala);
  const lh = Math.round(logo.naturalHeight * escala);
  ctx.fillStyle = "rgba(255,255,255,0.88)";
  ctx.fillRect(margem, margem, lw + margem, lh + margem);
  ctx.drawImage(logo, margem * 1.5, margem * 1.5, lw, lh);
}

function desenharTexto(ctx: CanvasRenderingContext2D, w: number, h: number, fs: number, linhas: string[]): void {
  const pad = Math.round(fs * 0.6);
  const entre = Math.round(fs * 1.3);
  const faixa = linhas.length * entre + pad * 2;
  ctx.fillStyle = "rgba(0,0,0,0.6)";
  ctx.fillRect(0, h - faixa, w, faixa);
  ctx.fillStyle = "#ffffff";
  ctx.font = `600 ${fs}px ${FONTE}`;
  ctx.textBaseline = "top";
  linhas.forEach((l, i) => ctx.fillText(l, pad, h - faixa + pad + i * entre));
}

async function desenhar(foto: FotoCarregada, linhas: string[], logo: HTMLImageElement | string): Promise<Blob | null> {
  const w = foto.width;
  const h = foto.height;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const fs = Math.max(16, Math.round(w / 45));
  ctx.drawImage(foto.fonte, 0, 0, w, h);
  desenharLogo(ctx, w, h, fs, logo);
  desenharTexto(ctx, w, h, fs, linhas);
  return new Promise<Blob | null>((resolve, reject) => {
    try {
      canvas.toBlob(resolve, "image/jpeg", QUALIDADE_ESTAMPA);
    } catch (e) {
      reject(e);
    }
  });
}

/**
 * Devolve a foto estampada (JPEG). `textoReserva` = nome da concessão, usado quando não há logo
 * desenhável ou quando a exportação com a logo falha. Lança erro se o navegador não tiver canvas.
 */
export async function estamparFoto(
  original: Blob,
  linhas: string[],
  logo: LogoEstampa,
  textoReserva: string,
  origem: string = window.location.origin
): Promise<File> {
  const foto = await carregarFoto(original);
  try {
    const img = logo.tipo === "imagem" && logoDesenhavel(logo.url, origem) ? await carregarImagem(logo.url) : null;
    const texto = logo.tipo === "texto" ? logo.texto : textoReserva;
    let blob: Blob | null = null;
    if (img) {
      blob = await desenhar(foto, linhas, img).catch(() => null);
    }
    blob ??= await desenhar(foto, linhas, texto);
    if (!blob) throw new Error("Não foi possível gerar a foto com a estampa.");
    return new File([blob], "caminhao-estampa.jpg", { type: "image/jpeg" });
  } finally {
    foto.fechar();
  }
}
