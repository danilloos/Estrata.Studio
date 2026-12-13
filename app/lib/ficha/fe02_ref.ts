/**
 * Referência da FE04 a uma FE02 validada (T-227 S3b, DECISÃO-57/58).
 * Módulo puro e seguro para o client: a grade e o servidor usam as mesmas regras.
 */

/** FE02 validada da obra, como o seletor da FE04 a mostra. */
export type Fe02Opcao = {
  id: string;
  codigo: string;
  densSecaMax: number | null;
  umidadeOtima: number | null;
};

/** Atributos de referência a partir de uma opção da FE02 (saída nula não trava). */
export function valoresDaOpcaoFe02(
  o: Readonly<Pick<Fe02Opcao, "densSecaMax" | "umidadeOtima">> | null | undefined
): Record<string, number> {
  const out: Record<string, number> = {};
  if (o?.densSecaMax != null) out.dens_seca_max_ref = o.densSecaMax;
  if (o?.umidadeOtima != null) out.umidade_otima_ref = o.umidadeOtima;
  return out;
}

/**
 * Efeito de escolher a FE02 de referência nos atributos (DECISÃO-58).
 * - FE02 escolhida: troca os DOIS valores juntos; saída ausente na FE02 limpa o campo
 *   (nunca fica metade de uma FE02 e metade de outra).
 * - `id` vazio ("Digitar manualmente"): solta a ligação e mantém os valores atuais para edição.
 */
export function aplicarFe02Ref(
  atributos: Readonly<Record<string, unknown>>,
  id: string,
  opcao: Readonly<Pick<Fe02Opcao, "densSecaMax" | "umidadeOtima">> | null | undefined
): Record<string, unknown> {
  if (!id) return { ...atributos, fe02_ref_id: null };
  return {
    ...atributos,
    fe02_ref_id: id,
    dens_seca_max_ref: opcao?.densSecaMax ?? null,
    umidade_otima_ref: opcao?.umidadeOtima ?? null,
  };
}
