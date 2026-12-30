/**
 * Gera os PNGs de marca do PaviTrack.Studio: favicon, apple-touch, ícones PWA (192, 512, maskable 512), a logomarca do
 * cabeçalho dos e-mails, o grafismo do pé deles e as quatro amostras de situação que eles usam. Fundo sempre transparente, menos no
 * apple-touch e no maskable, que são o quadrado azul inteiro (o celular pinta de preto o transparente). O desenho vem de `lib/marca_desenho.ts`, o mesmo das telas; o `sharp` já é dependência do Next.
 *
 * Roda sob demanda, da pasta `app/`:
 *     node scripts/gen-brand-icons.mjs
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { CHART_COLORS } from "../lib/theme/chart-colors.ts";
import { GRAFISMO_TRECHOS, LOGO_GRANDE, MARCA_AZUL, SIMBOLO_CORES } from "../lib/marca_desenho.ts";

const APP = join(dirname(fileURLToPath(import.meta.url)), "..");
const ICONS = join(APP, "public/brand/icons");

const SITUACAO = join(APP, "public/brand/situacao");

/** Quadrado azul com o símbolo. `raio` em % do lado; `escala` aumenta o símbolo (ícone pequeno) ou o encolhe, e o azul completa o quadrado (zona segura do maskable). */
function icone(lado, { raio = 0, escala = 1 } = {}) {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${lado}" height="${lado}" viewBox="0 0 100 100">` +
    `<clipPath id="q"><rect width="100" height="100" rx="${raio}"/></clipPath><g clip-path="url(#q)">` +
    `<rect width="100" height="100" fill="${MARCA_AZUL}"/>` +
    `<g transform="translate(50 50) scale(${escala}) translate(-50 -50)">${SIMBOLO_CORES}</g></g></svg>`
  );
}

/**
 * 900 x 200, fundo transparente, logomarca de 875 de largura à esquerda (o e-mail já dá a margem). O contorno branco
 * não aparece sobre o branco do e-mail; se o leitor forçar tema escuro, é ele que mantém as letras legíveis.
 */
const emailSvg =
  `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="200"><g transform="translate(6 60) scale(.8)">` +
  `<path fill="none" stroke="#fff" stroke-width="12" stroke-linejoin="round" d="${LOGO_GRANDE.letras}${LOGO_GRANDE.destaque}"/>` +
  `<path fill="${CHART_COLORS.forestInk}" d="${LOGO_GRANDE.letras}"/><path fill="${MARCA_AZUL}" d="${LOGO_GRANDE.destaque}"/></g></svg>`;

/** Pé do e-mail: 598 x 56 mostrados, o dobro no arquivo. Neutro, para servir a qualquer cor de cliente; duas vezes o desenho a
 * meio tamanho, para os trechos se encontrarem numa faixa tão baixa. */
const grafismoEmailSvg =
  `<svg xmlns="http://www.w3.org/2000/svg" width="1196" height="112" viewBox="0 0 1600 150"><g fill="${CHART_COLORS.forestInk}" fill-opacity=".09">` +
  `${[-60, 780].map((x) => `<g transform="translate(${x} -96) scale(.5)">${GRAFISMO_TRECHOS.map((d) => `<path d="${d}"/>`).join("")}</g>`).join("")}</g></svg>`;

/** Amostra de situação das telas (`.amostra` em globals.css), 12 px mostrados, 48 no arquivo. */
function amostra(cor, { fundo = "", tracejada = false } = {}) {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 12 12"><clipPath id="q"><rect width="12" height="12" rx="1"/></clipPath>` +
    `<g clip-path="url(#q)" fill="none" stroke="${cor}">${fundo}<rect x=".75" y=".75" width="10.5" height="10.5" stroke-width="1.5"${tracejada ? ' stroke-dasharray="3 2.25" stroke-dashoffset="1.5"' : ""}/></g></svg>`
  );
}
const riscos = (passo, traco, sentido) =>
  Array.from({ length: 13 }, (_, i) => (i - 6) * passo * Math.SQRT2)
    .map((d) => `<path stroke-width="${traco}" d="${sentido > 0 ? `M${d} 12L${d + 12} 0` : `M${d} 0L${d + 12} 12`}"/>`)
    .join("");
const AMOSTRAS = {
  provado: amostra(CHART_COLORS.okText, { fundo: `<rect width="12" height="12" fill="${CHART_COLORS.okText}"/>` }),
  andamento: amostra(CHART_COLORS.warnText, { fundo: riscos(4, 1.5, -1) }),
  reprovado: amostra(CHART_COLORS.blockDark, { fundo: riscos(4.5, 3, 1) }),
  previsto: amostra(CHART_COLORS.lichen, { tracejada: true }),
};

async function png(svg, destino) {
  writeFileSync(destino, await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toBuffer());
}

mkdirSync(ICONS, { recursive: true });
mkdirSync(SITUACAO, { recursive: true });
await png(icone(32, { raio: 22, escala: 1.2 }), join(ICONS, "favicon-32.png"));
await png(icone(180), join(ICONS, "apple-touch-icon.png"));
await png(icone(192, { raio: 22 }), join(ICONS, "icon-192.png"));
await png(icone(512, { raio: 22 }), join(ICONS, "icon-512.png"));
await png(icone(512, { escala: 0.88 }), join(ICONS, "icon-maskable-512.png"));
await png(emailSvg, join(APP, "public/brand/pavicycle-studio-lockup.png"));
await png(grafismoEmailSvg, join(APP, "public/brand/grafismo-email.png"));
for (const [nome, svg] of Object.entries(AMOSTRAS)) await png(svg, join(SITUACAO, `${nome}.png`));
console.log("ok: 5 ícones, a logomarca e o grafismo do e-mail e 4 amostras de situação");
