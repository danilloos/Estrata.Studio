/**
 * Marca do fabricante da plataforma (T-213, brandbook vdc.studio 2026-11-14).
 *
 * `vdc.studio` sempre em minúsculas, nunca em caixa-alta; endosso de produto
 * é "by vdc.studio", sem travessão. Texto puro para onde a marca não pode ser
 * desenhada (e-mail, PDF, metadados); na tela use `ManufacturerEndorsement`.
 */
export const FABRICANTE = "vdc.studio";

/**
 * Fonte única do nome do produto que o cliente lê (fase 2: Estrata.Studio).
 * `NOME_PRODUTO` é o nome completo, com o ponto; `NOME_CURTO` é só a primeira
 * parte (marca neutra, mensagens curtas, wordmark). Todo texto visível lê daqui.
 * ARQUIVO ÚNICO DA MARCA: quem faz fork do produto troca a marca editando SÓ este arquivo (mais o HTML estático
 * `public/offline.html`, que não importa código, e os ícones PNG de `public/brand/`, regerados por
 * `scripts/gen-brand-icons.mjs`). Wordmark, endosso, manifesto do PWA (`app/manifest.ts`), metadados e rodapé do
 * e-mail leem daqui. O teste `lib/__tests__/nome_produto_guard.test.ts` cobre os literais do HTML estático.
 * O nome do produto é `<NOME_CURTO>.<NOME_SUFIXO>` ("Estrata" + "Studio").
 */
export const NOME_CURTO = "Estrata";
export const NOME_SUFIXO = "Studio";
export const NOME_PRODUTO = `${NOME_CURTO}.${NOME_SUFIXO}`;
export const ENDOSSO_FABRICANTE = `${NOME_PRODUTO} by ${FABRICANTE}`;

/** Textos do manifesto do PWA (`app/manifest.ts`): subtítulo do nome e descrição (sem o endosso, que se soma). */
export const SUBTITULO_PWA = "Rastreabilidade de Pavimentação";
export const DESCRICAO_PWA =
  "Rastreabilidade e controle tecnológico de pavimento asfáltico. Ensaios de campo e laboratório, lotes de CBUQ e qualidade, com operação offline em campo.";
