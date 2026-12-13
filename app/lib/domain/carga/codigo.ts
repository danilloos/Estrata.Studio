/**
 * T-250 — código único da carga (DECISÃO-69; SPECS §Lote-Usina).
 *
 * `XXXX-XXXX`: 7 sinais sorteados + 1 de conferência (Luhn mod N, N = 30).
 * Alfabeto sem sinais que se confundem ao ditar ou ler (0/O, 1/I/L, U).
 * 30^7 ≈ 21,9 bilhões de códigos; não é sequencial, então não se adivinha a
 * carga vizinha. A unicidade no sistema é do banco (índice único + novo
 * sorteio na colisão); aqui só gera e confere.
 */

export const ALFABETO_CARGA = "23456789ABCDEFGHJKMNPQRSTVWXYZ";
const N = ALFABETO_CARGA.length;
const SORTEADOS = 7;

/** Fonte de aleatoriedade: CSPRNG por padrão; teste injeta uma determinística. */
export type Sorteio = () => Uint32Array;
const sorteioSeguro: Sorteio = () => crypto.getRandomValues(new Uint32Array(SORTEADOS));

/** Sinal de conferência Luhn mod N do corpo (7 sinais do alfabeto). */
export function digitoConferencia(corpo: string): string {
  let fator = 2;
  let soma = 0;
  for (let i = corpo.length - 1; i >= 0; i--) {
    const v = fator * ALFABETO_CARGA.indexOf(corpo[i]);
    fator = fator === 2 ? 1 : 2;
    soma += Math.floor(v / N) + (v % N);
  }
  return ALFABETO_CARGA[(N - (soma % N)) % N];
}

/** Maiúsculas, sem hífen nem espaços: o que o apontador digitar. */
export function normalizarCodigoCarga(texto: string): string {
  return texto.toUpperCase().replace(/[\s-]/g, "");
}

function formatar(c: string): string {
  return `${c.slice(0, 4)}-${c.slice(4)}`;
}

export function gerarCodigoCarga(sorteio: Sorteio = sorteioSeguro): string {
  // ponytail: módulo 30 sobre uint32 tem viés de ~7e-9 por sinal — irrelevante aqui.
  const corpo = Array.from(sorteio().slice(0, SORTEADOS), (x) => ALFABETO_CARGA[x % N]).join("");
  return formatar(corpo + digitoConferencia(corpo));
}

export type ConferenciaCodigo =
  | { ok: true; codigo: string }
  | { ok: false; motivo: "tamanho" }
  | { ok: false; motivo: "sinal"; sinal: string }
  | { ok: false; motivo: "conferencia" };

/** Confere o código digitado; devolve formatado quando vale. */
export function conferirCodigoCarga(texto: string): ConferenciaCodigo {
  const c = normalizarCodigoCarga(texto);
  if (c.length !== SORTEADOS + 1) return { ok: false, motivo: "tamanho" };
  const fora = [...c].find((ch) => !ALFABETO_CARGA.includes(ch));
  if (fora) return { ok: false, motivo: "sinal", sinal: fora };
  if (digitoConferencia(c.slice(0, SORTEADOS)) !== c[SORTEADOS]) return { ok: false, motivo: "conferencia" };
  return { ok: true, codigo: formatar(c) };
}
