/**
 * Gera os PNGs de marca do Stratto.studio: favicon, apple-touch, ícones PWA (192, 512, maskable 512) e a logomarca do
 * cabeçalho dos e-mails. O desenho vem de `lib/marca_desenho.ts`, o mesmo das telas; o `sharp` já é dependência do Next.
 *
 * Roda sob demanda, da pasta `app/`:
 *     node scripts/gen-brand-icons.mjs
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { LOGO_DESTAQUE, LOGO_LETRAS, MARCA_AZUL, SIMBOLO_CORES } from "../lib/marca_desenho.ts";

const APP = join(dirname(fileURLToPath(import.meta.url)), "..");
const ICONS = join(APP, "public/brand/icons");

/** Fundo e tinta do cabeçalho do e-mail: concreto e asfalto das telas. */
const FUNDO_EMAIL = "#e9eceb";
const TINTA_EMAIL = "#262b2f";

/** Quadrado azul com o S. `raio` em % do lado; `escala` < 1 encolhe o S e o azul completa o quadrado (zona segura do maskable). */
function icone(lado, { raio = 0, escala = 1 } = {}) {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${lado}" height="${lado}" viewBox="0 0 100 100">` +
    `<clipPath id="q"><rect width="100" height="100" rx="${raio}"/></clipPath><g clip-path="url(#q)">` +
    `<rect width="100" height="100" fill="${MARCA_AZUL}"/>` +
    `<g transform="translate(50 50) scale(${escala}) translate(-50 -50)">${SIMBOLO_CORES}</g></g></svg>`
  );
}

/** 900 x 200, logomarca de 100 de altura encostada na esquerda (o e-mail já dá a margem). */
const emailSvg =
  `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="200"><rect width="900" height="200" fill="${FUNDO_EMAIL}"/>` +
  `<g transform="translate(0 50)"><path fill="${TINTA_EMAIL}" d="${LOGO_LETRAS}"/><path fill="${MARCA_AZUL}" d="${LOGO_DESTAQUE}"/></g></svg>`;

async function png(svg, destino) {
  writeFileSync(destino, await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toBuffer());
}

mkdirSync(ICONS, { recursive: true });
await png(icone(32, { raio: 12 }), join(ICONS, "favicon-32.png"));
await png(icone(180), join(ICONS, "apple-touch-icon.png"));
await png(icone(192, { raio: 12 }), join(ICONS, "icon-192.png"));
await png(icone(512, { raio: 12 }), join(ICONS, "icon-512.png"));
await png(icone(512, { escala: 0.62 }), join(ICONS, "icon-maskable-512.png"));
await png(emailSvg, join(APP, "public/brand/pavicycle-studio-lockup.png"));
console.log("ok: 5 ícones e a logomarca do e-mail");
