/**
 * Exportação de desenho SVG no cliente (perfil individual e longitudinal,
 * SPECS §Sondagens §5/§6): o arquivo SVG como está e o PNG rasterizado num
 * canvas de fundo branco. O lado do canvas é limitado (navegadores recusam
 * canvas gigantes), então perfis muito largos saem em escala menor.
 */

const ESCALA_PNG = 2;
const LADO_MAX_CANVAS = 16000;
export const ERRO_PNG = "Não foi possível gerar o PNG neste navegador. Exporte em SVG.";
const TIPO_SVG = "image/svg+xml;charset=utf-8";

export function serializarSvg(svg: SVGSVGElement): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(svg)}`;
}

function baixar(blob: Blob, nome: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Baixa `<base>.svg`. */
export function exportarSvg(svg: SVGSVGElement, base: string): void {
  baixar(new Blob([serializarSvg(svg)], { type: TIPO_SVG }), `${base}.svg`);
}

/** Baixa `<base>.png`; rejeita quando o navegador não consegue rasterizar. */
export function exportarPng(svg: SVGSVGElement, base: string): Promise<void> {
  const { width, height } = svg.viewBox.baseVal;
  const escala = Math.min(ESCALA_PNG, LADO_MAX_CANVAS / Math.max(width, height, 1));
  const url = URL.createObjectURL(new Blob([serializarSvg(svg)], { type: TIPO_SVG }));
  return new Promise<void>((resolve, reject) => {
    const falhar = () => {
      URL.revokeObjectURL(url);
      reject(new Error("png"));
    };
    const img = new Image();
    img.onerror = falhar;
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(width * escala);
      canvas.height = Math.round(height * escala);
      const ctx = canvas.getContext("2d");
      if (!ctx) return falhar();
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      canvas.toBlob((blob) => {
        if (!blob) return reject(new Error("png"));
        baixar(blob, `${base}.png`);
        resolve();
      }, "image/png");
    };
    img.src = url;
  });
}
