/**
 * O que NUNCA entra no rascunho: foto, arquivo, senha e localização (pesados, sensíveis ou capturados na hora).
 * Dupla trava: cada formulário lista os campos que guarda (lista branca) e esta regra barra o nome mesmo que
 * alguém o ponha na lista por engano. File e Blob também saem, em qualquer nível.
 */
export const CAMPO_PROIBIDO = /foto|arquivo|file|anexo|imagem|senha|password|token|gps|localiza|assinatura|(^|[_.])(lat|lng|latitude|longitude)($|[_.])/i;

function limpar(v: unknown): unknown {
  if (typeof Blob !== "undefined" && v instanceof Blob) return undefined; // File herda de Blob
  if (Array.isArray(v)) return v.map(limpar).filter((x) => x !== undefined);
  if (v && typeof v === "object") {
    const o: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) {
      if (CAMPO_PROIBIDO.test(k)) continue;
      const l = limpar(x);
      if (l !== undefined) o[k] = l;
    }
    return o;
  }
  return v;
}

/** Só os campos da lista e só dado simples (texto, número, data, hora, escolha). */
export function soCamposPermitidos(valores: Record<string, unknown>, permitidos: readonly string[]): Record<string, unknown> {
  const saida: Record<string, unknown> = {};
  for (const campo of permitidos) {
    if (CAMPO_PROIBIDO.test(campo) || !(campo in valores)) continue;
    const l = limpar(valores[campo]);
    if (l !== undefined) saida[campo] = l;
  }
  return saida;
}
