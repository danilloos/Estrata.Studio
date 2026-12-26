/**
 * Gera os PNGs de marca do Estrata.Studio: favicon, apple-touch, ícones PWA
 * (192, 512, maskable 512) e o lockup do cabeçalho dos e-mails.
 *
 * Marca "Strata Section": 4 barras horizontais empilhadas. A geometria é a
 * mesma de `components/brand/BrandMark.tsx` (BRAND_BARS); um teste confere os
 * números. Cada PNG sai de um SVG renderizado pelo `sharp` (já dependência do
 * Next), sem Python nem Pillow. O TTF do Space Grotesk 500 (OFL) fica em
 * `scripts/assets/` para o lockup sair igual em qualquer máquina.
 *
 * Roda sob demanda, da pasta `app/`:
 *     node scripts/gen-brand-icons.mjs
 *
 * Cores (contraste não textual >= 3:1 em cada fundo):
 *   - ícones de aplicativo: tile Forest Ink #001f1f, barra de cima no ouro da
 *     marca #C5973A (6,5:1), as outras em parchment #f7f6f2 (16:1);
 *   - lockup do e-mail (fundo parchment): barra de cima em açafrão #8d5c11
 *     (5,3:1), as outras em Forest Ink (16:1). O ouro não passa de 2,5:1 sobre
 *     parchment, por isso não é usado ali.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const HERE = dirname(fileURLToPath(import.meta.url));
const APP = join(HERE, "..");
const ICONS = join(APP, "public/brand/icons");

const BARS = [
  [80, 22],
  [61.5, 15.7],
  [44.3, 12.6],
  [29.5, 9.4],
];
const GAP = 6.2;
const BAR_X = 10;

const GOLD = "#C5973A";
const INK = "#001f1f";
const PARCHMENT = "#f7f6f2";
const SAFFRON = "#8d5c11";
const CYAN = "#22B8B5";
// Lockup do e-mail: fundo e tinta das telas. Os ícones do aplicativo mantêm INK/PARCHMENT até a troca do logotipo.
const FUNDO_EMAIL = "#e9eceb";
const TINTA_EMAIL = "#262b2f";

function barPath(x, y, w, h) {
  const r = h / 2;
  const c = 1.2;
  return (
    `M${x + c},${y} H${x + w - r} A${r},${r} 0 0 1 ${x + w - r},${y + h} H${x + c} ` +
    `Q${x},${y + h} ${x},${y + h - c} V${y + c} Q${x},${y} ${x + c},${y} Z`
  );
}

/** As 4 barras no quadro 100 x 100, a de cima com `top` e as outras com `rest`. */
function marcaSvg(top, rest) {
  const total = BARS.reduce((s, [, h]) => s + h, 0) + GAP * (BARS.length - 1);
  let y = (100 - total) / 2;
  return BARS.map(([w, h], i) => {
    const d = barPath(BAR_X, y, w, h);
    y += h + GAP;
    return `<path d="${d}" fill="${i === 0 ? top : rest}"/>`;
  }).join("");
}

/**
 * Tile quadrado Forest Ink com a marca centrada. `escala` encolhe a marca
 * dentro do tile (a largura da marca é 80 * escala % do lado); `raio` em
 * % do lado (0 = sangrado, como a plataforma pede em apple-touch e maskable).
 */
function tileSvg(lado, { escala, raio }) {
  const c = lado / 2;
  const k = (lado / 100) * escala;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${lado}" height="${lado}" viewBox="0 0 ${lado} ${lado}">` +
    `<rect width="${lado}" height="${lado}" rx="${(lado * raio) / 100}" fill="${INK}"/>` +
    `<g transform="translate(${c} ${c}) scale(${k}) translate(-50 -50)">${marcaSvg(GOLD, PARCHMENT)}</g>` +
    `</svg>`
  );
}

async function png(svg, destino) {
  const buf = await sharp(Buffer.from(svg), { density: 72 }).png({ compressionLevel: 9 }).toBuffer();
  writeFileSync(destino, buf);
}

/** `escuro` = versão sobre Forest Ink (só para conferência visual; o app não usa PNG dela). */
async function lockup(destino, { largura = 900, altura = 200, escuro = false } = {}) {
  const caixa = 184; // lado do quadro 100 x 100 da marca, em px
  const k = caixa / 100;
  const mx = 28;
  const my = (altura - caixa) / 2;
  const fundo = escuro ? INK : FUNDO_EMAIL;
  const tinta = escuro ? PARCHMENT : TINTA_EMAIL;
  const base =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${largura}" height="${altura}" viewBox="0 0 ${largura} ${altura}">` +
    `<rect width="${largura}" height="${altura}" fill="${fundo}"/>` +
    `<g transform="translate(${mx} ${my}) scale(${k})">${escuro ? marcaSvg(GOLD, PARCHMENT) : marcaSvg(SAFFRON, TINTA_EMAIL)}</g>` +
    `</svg>`;
  const texto = await sharp({
    text: {
      text:
        `<span foreground="${tinta}">Estrata</span>` +
        `<span foreground="${CYAN}">.</span>` +
        `<span foreground="${tinta}">Studio</span>`,
      font: "Space Grotesk Medium 64",
      fontfile: join(HERE, "assets/SpaceGrotesk-500.ttf"),
      rgba: true,
      dpi: 96,
    },
  })
    .png()
    .toBuffer({ resolveWithObject: true });
  const xTexto = Math.round(mx + (BAR_X + 80) * k + 40);
  const yTexto = Math.round((altura - texto.info.height) / 2);
  const buf = await sharp(Buffer.from(base), { density: 72 })
    .composite([{ input: texto.data, left: xTexto, top: yTexto }])
    .png({ compressionLevel: 9 })
    .toBuffer();
  writeFileSync(destino, buf);
}

mkdirSync(ICONS, { recursive: true });
await png(tileSvg(32, { escala: 0.92, raio: 22 }), join(ICONS, "favicon-32.png"));
await png(tileSvg(180, { escala: 0.92, raio: 0 }), join(ICONS, "apple-touch-icon.png"));
await png(tileSvg(192, { escala: 0.92, raio: 22 }), join(ICONS, "icon-192.png"));
await png(tileSvg(512, { escala: 0.92, raio: 22 }), join(ICONS, "icon-512.png"));
// Maskable: a plataforma recorta até 20% de cada lado (zona segura = círculo de
// 40% do lado). Com escala 0,70 a marca ocupa 56% da largura; o canto mais
// distante do centro fica a ~39,2% do lado, dentro do círculo.
await png(tileSvg(512, { escala: 0.7, raio: 0 }), join(ICONS, "icon-maskable-512.png"));
await lockup(join(APP, "public/brand/pavicycle-studio-lockup.png"));
console.log("ok: 5 ícones + lockup gerados");

// Opcional: `node scripts/gen-brand-icons.mjs --previa <pasta>` grava cópias
// para olhar (logo-claro, logo-escuro, icone-512), fora do repositório.
const iPrevia = process.argv.indexOf("--previa");
if (iPrevia > 0 && process.argv[iPrevia + 1]) {
  const pasta = process.argv[iPrevia + 1];
  mkdirSync(pasta, { recursive: true });
  await lockup(join(pasta, "logo-claro.png"));
  await lockup(join(pasta, "logo-escuro.png"), { escuro: true });
  await png(tileSvg(512, { escala: 0.92, raio: 22 }), join(pasta, "icone-512.png"));
  console.log(`ok: prévia em ${pasta}`);
}
