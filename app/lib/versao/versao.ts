/**
 * Versão nova publicada com a tela aberta (DECISÃO-230 B). Funções puras; o aviso na tela está em
 * `components/shell/AvisoVersaoNova.tsx`.
 */

/** Cabeçalho que o Next põe quando o servidor não conhece a Server Action chamada (tela de uma versão anterior). */
export const CABECALHO_ACAO_NAO_ENCONTRADA = "x-nextjs-action-not-found";

/**
 * Há versão nova quando o servidor diz um número de build diferente do desta tela. Em desenvolvimento local
 * (`dev`) nunca avisa; resposta vazia ou de tipo errado não conta (sem sinal não vira aviso falso).
 */
export function haVersaoNova(minha: string, doServidor: unknown): boolean {
  if (minha === "dev") return false;
  return typeof doServidor === "string" && doServidor.length > 0 && doServidor !== minha;
}

/**
 * A resposta de uma Server Action que o servidor novo não reconhece. Vale o cabeçalho, não o status: o Next 16.5
 * devolve 409 (medido contra a imagem de produção); outras versões já usaram 404.
 */
export function ehAcaoNaoEncontrada(r: Response): boolean {
  return r.headers.get(CABECALHO_ACAO_NAO_ENCONTRADA) === "1";
}
