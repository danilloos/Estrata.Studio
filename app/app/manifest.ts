import type { MetadataRoute } from "next";
import { DESCRICAO_PWA, ENDOSSO_FABRICANTE, NOME_PRODUTO, SUBTITULO_PWA } from "@/lib/brand";

/**
 * Manifesto do PWA em `/manifest.webmanifest`, gerado a partir de `lib/brand.ts` (arquivo único da marca).
 * Substitui o JSON estático de `public/`. Ícones continuam arquivos em `public/brand/icons/`.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: `${NOME_PRODUTO} — ${SUBTITULO_PWA}`,
    short_name: NOME_PRODUTO,
    description: `${DESCRICAO_PWA} ${ENDOSSO_FABRICANTE}.`,
    id: "/",
    start_url: "/home",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#f7f6f2",
    theme_color: "#001f1f",
    lang: "pt-BR",
    icons: [
      { src: "/brand/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/brand/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/brand/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
