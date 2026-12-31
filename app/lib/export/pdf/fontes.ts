/**
 * Fonte dos documentos em PDF: a mesma Overpass das telas (DESIGN.md). O react-pdf só lê arquivo estático, um por peso, e por isso
 * não usa o `Overpass-var.woff2`; os dois `.ttf` saem de `scripts/assets/gerar_fonte_laudo.py`, com algarismos de largura fixa.
 */
import { join } from "node:path";
import { Font } from "@react-pdf/renderer";

export const FONTE_LAUDO = "Overpass";

Font.register({
  family: FONTE_LAUDO,
  fonts: [
    { src: join(process.cwd(), "public", "fonts", "Overpass-Regular.ttf"), fontWeight: 400 },
    { src: join(process.cwd(), "public", "fonts", "Overpass-Bold.ttf"), fontWeight: 700 },
  ],
});

/** O padrão do react-pdf parte palavra pela regra do inglês ("recu-peracao"). Só um código sem espaço, maior que isto, é partido. */
const PALAVRA_SEM_PARTIR = 26;

export const partirPalavra = (palavra: string): string[] =>
  palavra.length <= PALAVRA_SEM_PARTIR ? [palavra] : (palavra.match(/.{1,13}/gsu) ?? [palavra]);

Font.registerHyphenationCallback(partirPalavra);
