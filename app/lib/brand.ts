/**
 * Marca do fabricante da plataforma (T-213, brandbook vdc.studio 2026-11-14).
 *
 * `vdc.studio` sempre em minúsculas, nunca em caixa-alta; endosso de produto
 * é "by vdc.studio", sem travessão. Texto puro para onde a marca não pode ser
 * desenhada (e-mail, PDF, metadados); na tela use `ManufacturerEndorsement`.
 */
export const FABRICANTE = "vdc.studio";

/**
 * Fonte única do nome do produto que o cliente lê. Todo texto visível lê daqui. O nome é escrito sempre inteiro, com o ponto,
 * e só o primeiro S é maiúsculo: não há forma curta (DECISÃO-404/406).
 * Quem faz fork do produto troca a marca neste arquivo e no desenho (`lib/marca_desenho.ts`), mais o HTML estático
 * `public/offline.html`, que não importa código, e os ícones PNG de `public/brand/`, regerados por
 * `scripts/gen-brand-icons.mjs`. Endosso, manifesto do PWA (`app/manifest.ts`), metadados e rodapé do
 * e-mail leem daqui. O teste `lib/__tests__/nome_produto_guard.test.ts` cobre os literais do HTML estático.
 */
export const NOME_PRODUTO = "Stratto.studio";
export const ENDOSSO_FABRICANTE = `${NOME_PRODUTO} by ${FABRICANTE}`;

/** Textos do manifesto do PWA (`app/manifest.ts`): subtítulo do nome e descrição (sem o endosso, que se soma). */
export const SUBTITULO_PWA = "Rastreabilidade de Pavimentação";
export const DESCRICAO_PWA =
  "Rastreabilidade e controle tecnológico de pavimento asfáltico. Ensaios de campo e laboratório, lotes de CBUQ e qualidade, com operação offline em campo.";
