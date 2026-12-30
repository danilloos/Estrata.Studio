/**
 * Densidade máxima da mistura (Gmm) que passa da FE34 validada para as fichas que a usam (DECISÃO-474).
 * Módulo puro e seguro para o client: a grade e o servidor usam as mesmas regras.
 */

/** Campo de `resultado_bruto` que recebe a densidade máxima em cada ficha. */
export const CAMPO_GMM: Readonly<Record<string, string>> = {
  FE19: "gmm_referencia",
  FE20: "rice_gmm",
  FE22: "densidade_maxima_teorica_gmm",
  FE33: "densidade_maxima_teorica_gmm",
};

/** Valor de `gmm_ref_id` quando a pessoa decide digitar em vez de usar um ensaio. */
export const GMM_MANUAL = "manual";

/** Tamanho mínimo do motivo da troca (o mesmo das decisões da ficha). */
export const GMM_MOTIVO_MIN = 20;

/** FE34 validada da obra. `tracoId` nulo = ensaio sem traço (só entra pela lista). */
export type GmmOpcao = {
  id: string;
  codigo: string;
  gmm: number;
  validadoEm: string | null;
  tracoId: string | null;
};

export type ResolucaoGmm = {
  opcao: GmmOpcao | null;
  modo: "automatico" | "escolhido" | "digitado" | "livre";
  /** O ensaio escolhido não vale mais (em correção, excluído, de outra obra). */
  invalida: boolean;
};

const GMM_MIN = 1.5;
const GMM_MAX = 3;

/** Só valores possíveis, com 3 casas, do validado mais recente para o mais antigo. */
export function ordenarOpcoesGmm(opcoes: readonly GmmOpcao[]): GmmOpcao[] {
  return opcoes
    .filter((o) => typeof o.gmm === "number" && o.gmm >= GMM_MIN && o.gmm <= GMM_MAX)
    .map((o) => ({ ...o, gmm: Math.round(o.gmm * 1000) / 1000 }))
    .sort((a, b) => (Date.parse(b.validadoEm ?? "") || 0) - (Date.parse(a.validadoEm ?? "") || 0));
}

export function resolverGmm(refId: unknown, tracoId: string | null | undefined, opcoes: readonly GmmOpcao[]): ResolucaoGmm {
  if (refId === GMM_MANUAL) return { opcao: null, modo: "digitado", invalida: false };
  if (typeof refId === "string" && refId) {
    const opcao = opcoes.find((o) => o.id === refId) ?? null;
    return { opcao, modo: "escolhido", invalida: opcao === null };
  }
  const opcao = tracoId ? (ordenarOpcoesGmm(opcoes).find((o) => o.tracoId === tracoId) ?? null) : null;
  return { opcao, modo: opcao ? "automatico" : "livre", invalida: false };
}

/**
 * O que a resolução escreve na ficha. Sem opção, o valor fica como está; a origem só é limpa por quem digita
 * (na correção do ensaio ela fica, para o valor novo chegar quando ele for validado de novo).
 */
export function aplicarGmm(feCode: string, r: ResolucaoGmm): { bruto: Record<string, unknown>; atributos: Record<string, unknown> } {
  const campo = CAMPO_GMM[feCode];
  if (!campo) return { bruto: {}, atributos: {} };
  if (r.opcao) return { bruto: { [campo]: r.opcao.gmm }, atributos: { gmm_ref_origem_id: r.opcao.id } };
  return { bruto: {}, atributos: r.modo === "digitado" ? { gmm_ref_origem_id: null } : {} };
}

/** A troca pede motivo quando um ensaio que vale hoje deixa de ser usado por decisão da pessoa. */
export function exigeMotivoGmm(
  refSalva: unknown,
  refNova: unknown,
  tracoId: string | null | undefined,
  opcoes: readonly GmmOpcao[]
): boolean {
  if ((refSalva || null) === (refNova || null) || !refNova) return false;
  const atual = resolverGmm(refSalva, tracoId, opcoes).opcao;
  return atual !== null && atual.id !== refNova;
}

type CorpoGmm = { atributos: Record<string, unknown>; bruto: Record<string, unknown> };

export const MSG_GMM = {
  leitura: "Não foi possível ler os ensaios de densidade máxima. Tente de novo.",
  fora: "Ensaio de densidade máxima não encontrado entre os validados da obra.",
  motivo: `Diga o motivo da troca da densidade máxima (mínimo de ${GMM_MOTIVO_MIN} letras).`,
};

/**
 * Confere no servidor a escolha que veio da tela. A origem sai sempre do que está gravado (a tela não a inventa) e o
 * motivo só muda junto com a escolha. `opcoes` ausente = a lista não foi lida: nada que dependa dela muda.
 */
export function prepararGmm(
  feCode: string,
  tracoId: string | null | undefined,
  salva: CorpoGmm | null,
  enviados: CorpoGmm,
  opcoes: readonly GmmOpcao[] | undefined
): { erro: string } | { atributos: Record<string, unknown> } {
  const campo = CAMPO_GMM[feCode];
  if (!campo) return { atributos: enviados.atributos };
  const refSalva = salva?.atributos.gmm_ref_id || null;
  let ref = enviados.atributos.gmm_ref_id || null;
  let motivo = salva?.atributos.gmm_ref_motivo ?? null;
  let origem = salva?.atributos.gmm_ref_origem_id ?? null;

  if (ref !== refSalva) {
    if (!opcoes) return { erro: MSG_GMM.leitura };
    if (ref && ref !== GMM_MANUAL && !opcoes.some((o) => o.id === ref)) return { erro: MSG_GMM.fora };
    motivo = ref ? String(enviados.atributos.gmm_ref_motivo ?? "").trim() || null : null;
    if (exigeMotivoGmm(refSalva, ref, tracoId, opcoes) && String(motivo ?? "").length < GMM_MOTIVO_MIN) return { erro: MSG_GMM.motivo };
  }

  const numero = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));
  if (numero(enviados.bruto[campo]) !== numero(salva?.bruto[campo])) {
    if (!opcoes) {
      if (origem) return { erro: MSG_GMM.leitura };
    } else {
      const r = resolverGmm(ref, tracoId, opcoes);
      if (r.invalida) ref = GMM_MANUAL;
      if (!r.opcao) origem = null;
    }
  }
  return { atributos: { ...enviados.atributos, gmm_ref_id: ref, gmm_ref_motivo: motivo, gmm_ref_origem_id: origem } };
}

/** Ficha já validada não muda; esta comparação só serve para avisar o gestor. */
export function situacaoDaOrigem(origemId: unknown, valorGravado: unknown, opcoes: readonly GmmOpcao[]): "em_dia" | "valor_mudou" | "nao_vale" {
  if (typeof origemId !== "string" || !origemId) return "em_dia";
  const origem = ordenarOpcoesGmm(opcoes).find((o) => o.id === origemId);
  if (!origem) return "nao_vale";
  return origem.gmm === Number(valorGravado) ? "em_dia" : "valor_mudou";
}
