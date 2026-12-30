"use server";

import { revalidatePath } from "next/cache";
import { requireUser, requireObraDaFicha, podePreencherFicha, podeLigarEquipamentoLote, SO_CONSULTA } from "@/lib/auth";
import { z } from "@/lib/zod";
import { getFichaById, updateFichaAmostra, updateFichaBody, updateFichaLote } from "@/lib/ficha/queries";
import { validarChavesFicha, validarFaixasFicha } from "@/lib/ficha/validar_faixas";
import { brutoDeProjetoDaFicha, valoresDeProjetoDaFicha } from "@/lib/ficha/valores_projeto";
import { calcularFicha } from "@/lib/ficha/calculo";
import { contextoGmm } from "@/lib/ficha/gmm_leitura";
import { prepararGmm } from "@/lib/ficha/gmm_ref";
import { updateFichaTraco } from "@/lib/ficha/traco";
import {
  getSpec,
  buildZodSchema,
  isCampoTravado,
  semCamposVazios,
  validarMaxLinhasLog,
} from "@/lib/domain/ficha_catalogo/_helpers";
import { avaliarDataColeta } from "@/lib/domain/ficha_catalogo/_data_coleta";
import { hojeLocal } from "@/lib/domain/format";
import { isFichaStatusTerminal } from "@/lib/ficha/status";
import { parseFormJsonField } from "@/lib/form/parse-form-value";

/**
 * Server Actions — Grade Ficha (T-40.B Phase 1).
 *
 * `updateFichaBodyAction` — auto-save do body jsonb (atributos + resultado_bruto)
 * com recálculo server-side de `resultado_calc` + `inconsistencias`.
 *
 * **Single source of truth:** cliente envia apenas inputs (`atributos` +
 * `resultado_bruto`); servidor recalcula outputs via `calcular(spec, valores)`
 * e validações via `validar(spec, valores)`. Risco de desync entre Pratt
 * parser client-side (live recalc) e servidor é eliminado — garantia de
 * que o snapshot no DB passou pelo mesmo `_safe_eval` que os testes validam.
 *
 * **Defense in depth:**
 *   1. `isFichaStatusTerminal(status)` (UI gate) — desabilita inputs.
 *   2. `isCampoTravado(campo, valores)` (T-80) — campo travado rejeitado
 *      no servidor, não só desabilitado na grade.
 *   3. `buildZodSchema(spec).partial()` — valida field-level (min/max/enum/
 *      pattern) só do que veio preenchido; obrigatoriedade fica para a
 *      transição a `validado` (T-204).
 *   4. RLS `ficha_write` (mig 0017) — bloqueia estados terminais no DB.
 *   5. `updateFichaBody` (T-196) — relê o estado terminal no banco e só grava
 *      se a `versao` enviada ainda for a atual; senão devolve `conflito`.
 *
 * Retorna `{ ok: true, versao }` em sucesso ou `{ ok: false, error }`.
 *
 * `null` = estado inicial (nunca submetido).
 */
export type UpdateFichaBodyState =
  | { ok: true; versao: number }
  | { ok: false; error?: string; conflito?: true }
  | null;

/**
 * T-227 S4.8 (DECISÃO-66): liga a ficha FE20/FE22 a um lote da mesma obra
 * (`null` desliga). Mesma permissão do cadastro (`podeEscrever`); a regra de
 * obra, de FE e de ficha terminal é de `updateFichaLote`.
 */
export async function updateFichaLoteAction(
  fichaId: string,
  loteId: string | null
): Promise<{ ok: true } | { ok: false; error: string }> {
  const user = await requireUser();
  const obraId = await requireObraDaFicha(fichaId);
  if (!(await podePreencherFicha(obraId))) return { ok: false, error: SO_CONSULTA };
  const uuid = z.string().guid();
  if (!uuid.safeParse(fichaId).success || (loteId !== null && !uuid.safeParse(loteId).success)) {
    return { ok: false, error: "Ficha ou lote inválido." };
  }
  // DECISÃO-373: o laboratório escolhe o lote só na ficha que ele abriu (o banco confere de novo).
  const alvo = await getFichaById(fichaId, obraId);
  if (!alvo || !(await podeLigarEquipamentoLote(obraId, alvo, user.id))) {
    return { ok: false, error: "O laboratório escolhe o lote só na ficha que ele abriu." };
  }
  const r = await updateFichaLote(fichaId, obraId, loteId);
  if (r.error) return { ok: false, error: r.error };
  // A média de cada lote muda: o novo ganha a ficha, o anterior a perde.
  revalidatePath("/fichas");
  revalidatePath(`/fichas/${fichaId}`);
  for (const id of new Set([loteId, r.anterior])) {
    if (id) revalidatePath(`/lotes/${id}`);
  }
  return { ok: true };
}

/** Liga a ficha à amostra ensaiada (0254) ou solta (`null`). O laboratório, só na ficha que ele abriu, como no lote. */
export async function updateFichaAmostraAction(
  fichaId: string,
  amostraId: string | null
): Promise<{ ok: true } | { ok: false; error: string }> {
  const user = await requireUser();
  const obraId = await requireObraDaFicha(fichaId);
  if (!(await podePreencherFicha(obraId))) return { ok: false, error: SO_CONSULTA };
  const uuid = z.string().guid();
  if (!uuid.safeParse(fichaId).success || (amostraId !== null && !uuid.safeParse(amostraId).success)) {
    return { ok: false, error: "Ficha ou amostra inválida." };
  }
  const alvo = await getFichaById(fichaId, obraId);
  if (!alvo || !(await podeLigarEquipamentoLote(obraId, alvo, user.id))) {
    return { ok: false, error: "O laboratório escolhe a amostra só na ficha que ele abriu." };
  }
  const r = await updateFichaAmostra(fichaId, obraId, amostraId);
  if (r.error) return { ok: false, error: r.error };
  revalidatePath("/fichas");
  revalidatePath(`/fichas/${fichaId}`);
  revalidatePath("/amostras", "layout");
  return { ok: true };
}

/**
 * DECISÃO-474: diz qual é a mistura (traço) da ficha, ou tira (`null`). O laboratório escolhe só na ficha que ele abriu,
 * como no lote; concessão, tipo de ficha e ficha finalizada são conferidos em `updateFichaTraco` e no banco.
 */
export async function updateFichaTracoAction(
  fichaId: string,
  tracoId: string | null
): Promise<{ ok: true } | { ok: false; error: string }> {
  const user = await requireUser();
  const obraId = await requireObraDaFicha(fichaId);
  if (!(await podePreencherFicha(obraId))) return { ok: false, error: SO_CONSULTA };
  const uuid = z.string().guid();
  if (!uuid.safeParse(fichaId).success || (tracoId !== null && !uuid.safeParse(tracoId).success)) {
    return { ok: false, error: "Ficha ou mistura inválida." };
  }
  const alvo = await getFichaById(fichaId, obraId);
  if (!alvo || !(await podeLigarEquipamentoLote(obraId, alvo, user.id))) {
    return { ok: false, error: "O laboratório escolhe a mistura só na ficha que ele abriu." };
  }
  const r = await updateFichaTraco(fichaId, obraId, tracoId);
  if (r.error) return { ok: false, error: r.error };
  revalidatePath("/fichas");
  revalidatePath(`/fichas/${fichaId}`);
  if (r.loteId) revalidatePath(`/lotes/${r.loteId}`);
  return { ok: true };
}

export async function updateFichaBodyAction(
  _prev: UpdateFichaBodyState,
  formData: FormData
): Promise<UpdateFichaBodyState> {
  // 1. Contexto server-side.
  await requireUser();
  const fichaId = String(formData.get("fichaId") ?? "").trim();
  // 0227: o laboratório não tem obra ativa; a obra vem da ficha. Quem preenche = quem escreve na obra ou o laboratório da concessão.
  const obraId = await requireObraDaFicha(fichaId);
  if (!(await podePreencherFicha(obraId))) return { ok: false, error: SO_CONSULTA };

  // 2. Extrai FormData.
  const feCode = String(formData.get("feCode") ?? "").trim().toUpperCase();
  const varianteRaw = String(formData.get("variante") ?? "").trim();
  const variante = varianteRaw || undefined;
  const status = String(formData.get("status") ?? "").trim();
  let atributosEnviados = parseFormJsonField(formData.get("atributos"));
  let resultadoBruto = parseFormJsonField(formData.get("resultado_bruto"));

  // T-196: versão em que o cliente baseou a edição (concorrência otimista).
  const versaoRaw = Number(formData.get("versao"));
  const versaoEsperada =
    formData.get("versao") !== null && Number.isInteger(versaoRaw) ? versaoRaw : undefined;

  if (!fichaId) return { ok: false, error: "Ficha inválida." };

  // 3. Estado terminal — early return (defense in depth além do RLS).
  if (isFichaStatusTerminal(status)) {
    return {
      ok: false,
      error: `Ficha em estado terminal (${status}) — somente leitura.`,
    };
  }

  let gmm: Awaited<ReturnType<typeof contextoGmm>>;

  // 4. Validação dinâmica field-level quando FE catalogada.
  const spec = getSpec(feCode, variante);
  // 4·0. Variante removida do catálogo (T-192b) — `getSpec` cai em silêncio na
  // spec base quando o código não existe (a spec resolvida mantém `variantes`
  // da base). Sem esta recusa, ficha antiga (ex.: FE20 `b_dnit`) recalcularia
  // contra a faixa base sem aviso.
  if (
    variante &&
    spec?.variantes?.length &&
    !spec.variantes.some((v) => v.code === variante)
  ) {
    return {
      ok: false,
      error: `Variante "${variante}" não existe mais no catálogo da ${feCode}. Escolha a faixa de novo.`,
    };
  }
  if (spec) {
    // 4a. Campo travado (T-80) — a UI desabilita o input, mas o gate real é
    // aqui: sem isso a trava seria decorativa (bastaria um POST direto).
    // Mesma lógica de defense in depth já aplicada a `isFichaStatusTerminal`.
    const valoresParaTrava = { ...atributosEnviados, ...resultadoBruto };
    const travadoViolado = [...spec.atributos, ...spec.resultado_bruto].find(
      (campo) =>
        campo.name in resultadoBruto && isCampoTravado(campo, valoresParaTrava)
    );
    if (travadoViolado) {
      return {
        ok: false,
        error: `Campo travado não pode ser editado: ${travadoViolado.label}.`,
      };
    }

    // 4a'. Linhas de registro: o servidor não grava mais que `maxLinhas` (DECISÃO-58).
    const erroLinhas = validarMaxLinhasLog(spec, resultadoBruto);
    if (erroLinhas) return { ok: false, error: erroLinhas };

    // 4b. Rascunho parcial (T-204): a ficha nasce vazia e a grade salva a
    // cada célula — aqui só se valida tipo/faixa do que veio preenchido.
    // Obrigatoriedade é cobrada na transição para `validado`
    // (`updateFichaStatus`).
    // 4b'. Só entra o que a spec declara PARA AQUELA PARTE: resultado dentro de `atributos`, chave
    // inventada, coluna ou célula inexistente são recusados (antes o esquema descartava em silêncio
    // e o servidor não conferia a faixa de campo contrabandeado). Chave antiga intocada é herdada.
    const salva = await getFichaById(fichaId, obraId);
    const chaves = validarChavesFicha(
      spec,
      { atributos: atributosEnviados, resultadoBruto },
      salva ? { atributos: salva.atributos, resultadoBruto: salva.resultado_bruto } : null
    );
    if (chaves.erros.length > 0) {
      const e = chaves.erros[0];
      return { ok: false, error: `Campo inválido: ${e.rotulo} — ${e.mensagem}` };
    }

    // A faixa (bloqueio) é conferida logo depois por `validarFaixasFicha`, que tolera valor
    // antigo ruim que o usuário não alterou; por isso o esquema vai sem faixa.
    const dynamicCheck = buildZodSchema(spec, { semFaixa: true })
      .partial()
      .safeParse(semCamposVazios(resultadoBruto));
    if (!dynamicCheck.success) {
      const firstIssue = dynamicCheck.error.issues[0];
      // P-16: mostra o rótulo do campo (a pessoa não conhece o código interno).
      const codigo = String(firstIssue.path[0] ?? "");
      const rotulo =
        [...spec.atributos, ...spec.resultado_bruto].find((c) => c.name === codigo)?.label ??
        (firstIssue.path.join(".") || "valor");
      return {
        ok: false,
        error: `Campo inválido: ${rotulo} — ${firstIssue.message}`,
      };
    }
    resultadoBruto = dynamicCheck.data as Record<string, unknown>;

    // 4c. Bloqueio de faixa em todo campo numérico digitável (atributo, bruto, registro, célula).
    // Valor impossível recusa; fora do usual grava (a tela avisa); valor antigo ruim que não
    // mudou em relação ao salvo não impede gravar o resto.
    const faixas = validarFaixasFicha(
      spec,
      { atributos: atributosEnviados, resultadoBruto },
      salva ? { atributos: salva.atributos, resultadoBruto: salva.resultado_bruto } : null
    );
    if (faixas.erros.length > 0) {
      const e = faixas.erros[0];
      return { ok: false, error: `Campo inválido: ${e.rotulo} — ${e.mensagem}` };
    }

    // 4d. Data da coleta: depois de hoje (fuso da operação) é recusada; data antiga só gera alerta
    // na tela e grava. Data futura que já estava salva e não mudou é tolerada (ficha antiga abre e salva).
    const campoData = spec.atributos.find((c) => c.name === "data_coleta" && c.tipo === "date");
    if (campoData) {
      const enviada = atributosEnviados.data_coleta;
      const av = avaliarDataColeta(enviada, hojeLocal());
      if (av.estado === "bloqueio" && salva?.atributos?.data_coleta !== enviada) {
        return { ok: false, error: `Campo inválido: ${campoData.label} — ${av.mensagem}` };
      }
    }

    // 4e. Densidade máxima que vem de um ensaio (DECISÃO-474): confere a escolha e o motivo da troca.
    gmm = await contextoGmm(feCode, obraId, salva?.projeto_dosagem_id);
    const escolha = prepararGmm(
      feCode,
      salva?.projeto_dosagem_id,
      salva ? { atributos: salva.atributos ?? {}, bruto: salva.resultado_bruto ?? {} } : null,
      { atributos: atributosEnviados, bruto: resultadoBruto },
      gmm?.opcoes
    );
    if ("erro" in escolha) return { ok: false, error: escolha.erro };
    atributosEnviados = escolha.atributos;
  }

  // 5. Recálculo server-side de outputs + inconsistências.
  //    Mesma lógica da grade client-side (live recalc), mas
  //    refeita no servidor para garantir snapshot único persistido.
  //    T-91/T-182: gates configuráveis da FE (FE20, FE19…) resolvidos AQUI,
  //    independente do client. `limitesConfig` entra POR ÚLTIMO no merge:
  //    um `lim_*` forjado em atributos/resultado_bruto do FormData nunca
  //    sobrescreve o limite configurado (nenhum campo de catálogo usa o
  //    prefixo `lim_`). FE sem gate configurável → {}.
  //    T-192b: defaults de select semeados também aqui (como na criação e no
  //    painel) — só no cálculo, o body persistido segue o que o cliente mandou.
  // S3a.4: ficha com traço usa o valor de projeto do traço no lugar do digitado e grava o mesmo.
  // S3b.3/DECISÃO-58: FE02 de referência e sua invalidação (regras em `calcularFicha`).
  const {
    atributos,
    resultadoBruto: resultadoBrutoFinal,
    resultadoCalc,
    inconsistencias,
    limites: limitesConfig,
  } = await calcularFicha({
    feCode,
    variante,
    obraId,
    atributos: atributosEnviados,
    resultadoBruto,
    valoresProjeto: await valoresDeProjetoDaFicha(fichaId, feCode),
    // T-245: a curva do traço vence a digitada (grava o valor forçado).
    brutoProjeto: await brutoDeProjetoDaFicha(fichaId, feCode),
    gmm,
  });

  // 6. Persiste.
  const result = await updateFichaBody(
    fichaId,
    obraId,
    {
      atributos,
      resultado_bruto: resultadoBrutoFinal,
      resultado_calc: resultadoCalc,
      inconsistencias,
      limites_aplicados: limitesConfig,
    },
    versaoEsperada
  );

  if (result.error || !result.id) {
    return {
      ok: false,
      error: result.error ?? "Falha ao salvar ficha.",
      ...(result.conflito ? { conflito: true as const } : {}),
    };
  }

  // 7. Revalidação — detalhe refaz a consulta.
  revalidatePath(`/fichas/${fichaId}`);
  revalidatePath(`/fichas/${fichaId}/grade`);
  // resultado_calc novo muda a média do lote da ficha.
  if (result.loteId) revalidatePath(`/lotes/${result.loteId}`);

  return { ok: true, versao: result.versao ?? 0 };
}
