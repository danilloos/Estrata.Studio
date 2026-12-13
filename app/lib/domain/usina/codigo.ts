/**
 * Código da usina (T-250, DECISÃO-71 P4): 3 a 6 letras/números, único no cliente.
 * O admin define; o sistema só sugere a partir do nome. Cálculo puro.
 */

/** Espelha o CHECK `usina_codigo_formato` da migration 0127. */
export const CODIGO_USINA_REGEX = /^[A-Z0-9]{3,6}$/;

const CODIGO_USINA_MAX = 6;
const LETRAS_POR_PALAVRA = 3;
const PALAVRAS_IGNORADAS = new Set([
  "USINA", "USINAS", "ASFALTO", "ASFALTICA", "ASFALTICAS", "DE", "DA", "DO", "DAS", "DOS", "E",
]);

/** Caixa alta, sem espaço nem símbolo. */
export function normalizarCodigoUsina(valor: string): string {
  return valor.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function codigoUsinaValido(valor: string): boolean {
  return CODIGO_USINA_REGEX.test(valor);
}

/**
 * Uma palavra: as 6 primeiras letras. Várias: 3 letras de cada, até 6.
 * Nome sem palavra útil devolve "". Resultado com menos de 3 letras
 * não passa em `codigoUsinaValido` — o formulário mostra o erro.
 */
export function sugerirCodigoUsina(nome: string): string {
  const palavras = nome
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter((p) => p && !PALAVRAS_IGNORADAS.has(p));
  if (palavras.length === 0) return "";
  if (palavras.length === 1) return palavras[0].slice(0, CODIGO_USINA_MAX);
  return palavras
    .map((p) => p.slice(0, LETRAS_POR_PALAVRA))
    .join("")
    .slice(0, CODIGO_USINA_MAX);
}
