import "server-only";
import { logger } from "@/lib/logger";
import { createServerClient } from "@/lib/supabase-server";
import { FICHA_CATALOG } from "@/lib/domain/ficha_catalogo";
import { FICHA_INSERT_SCHEMA, buildFichaInsert } from "@/lib/ficha/schema";
import { createFicha } from "@/lib/ficha/queries";
import { feLigaLote, MSG_SO_FE_COM_LOTE } from "@/lib/ficha/status";
import { criarCardSaidaLote } from "@/lib/tarefa/card_lote/queries";
import { hojeLocal } from "@/lib/domain/format";
import { filtroLotesDaObra } from "../escopo";

/**
 * Saída de lote automática — funil control-usina (2026-08-24). Extraído do
 * núcleo na fatia 5 do T-53.
 *
 * Sub-domínio bem delimitado: as 5 dependências acima (`FICHA_CATALOG`,
 * `FICHA_INSERT_SCHEMA`, `buildFichaInsert`, `createFicha`,
 * `criarCardSaidaLote`) eram usadas **só** por este bloco dentro do
 * `lote/queries.ts` original.
 *
 * Chamado por `../detalhe/queries.ts` (`updateLoteStatus`) ao liberar o lote.
 */

// ----------------------------------------------------------------------------
// Saída de lote automática (funil control-usina, 2026-08-24)
// ----------------------------------------------------------------------------

const FE_CODES_SAIDA_LOTE = ["FE18", "FE20"] as const;

type FichaDoLote = { ok: true; fichaId: string } | { ok: false; error: string };

/** Ficha rascunho de uma FE ligada ao lote (cabeçalho preenchido com os dados do lote). */
async function criarFichaRascunhoDoLote(args: {
  feCode: string;
  loteId: string;
  obraId: string;
  obraNome: string;
  rodovia: string | null;
  km: string | null;
}): Promise<FichaDoLote> {
  const spec = FICHA_CATALOG[args.feCode];
  if (!spec) return { ok: false, error: `FE ${args.feCode} não está no catálogo.` };
  const hoje = hojeLocal();
  const parsedValues = FICHA_INSERT_SCHEMA.safeParse({
    fe_code: args.feCode,
    familia: spec.familia,
    unidade: "A definir",
    obra: args.obraNome,
    rodovia: args.rodovia ?? undefined,
    estaca_km: args.km ?? "A definir",
    contrato: "A definir",
    data_coleta: hoje,
    data_ensaio: hoje,
    atributos: {},
    resultado_bruto: {},
    lote_usinagem_id: args.loteId,
  });
  if (!parsedValues.success) {
    logger.warn({ issues: parsedValues.error.issues, loteId: args.loteId, feCode: args.feCode }, "[lote.criarFichaRascunhoDoLote] ficha inválida");
    return { ok: false, error: "Dados do lote inválidos para criar a ficha." };
  }
  const payload = buildFichaInsert(parsedValues.data, { tenantId: "", obraId: args.obraId, userId: null });
  const criada = await createFicha(args.obraId, payload);
  return criada.id ? { ok: true, fichaId: criada.id } : { ok: false, error: criada.error ?? "Falha ao criar a ficha." };
}

/**
 * Botão "+ Ficha FE20/FE22" do detalhe do lote (T-227 S4.8, DECISÃO-66): cria a
 * ficha rascunho já ligada ao lote e à obra do lote. Só FE que liga lote.
 */
export async function criarFichaDoLote(loteId: string, obraId: string, feCode: string): Promise<FichaDoLote> {
  if (!feLigaLote(feCode)) return { ok: false, error: MSG_SO_FE_COM_LOTE };
  const supabase = await createServerClient();
  const { data: lote, error: loteErr } = await supabase
    .from("lote_usinagem")
    .select("id, rodovia, km")
    .eq("id", loteId)
    // T-250 fatia 3: lote antigo da obra OU lote novo de usina que atende a obra.
    .or(await filtroLotesDaObra(supabase, obraId))
    .maybeSingle();
  if (loteErr) {
    logger.warn({ err: loteErr, loteId, obraId }, "[lote.criarFichaDoLote] lote");
    return { ok: false, error: "Não foi possível ler o lote; tente de novo." };
  }
  if (!lote) return { ok: false, error: "Lote não encontrado nesta obra." };
  const { data: obra } = await supabase.from("obra").select("nome").eq("id", obraId).maybeSingle();
  return criarFichaRascunhoDoLote({
    feCode: feCode.trim().toUpperCase(),
    loteId,
    obraId,
    obraNome: (obra?.nome as string | undefined) ?? "Obra",
    rodovia: (lote.rodovia as string | null) ?? null,
    km: (lote.km as string | null) ?? null,
  });
}

/**
 * Ao liberar o lote: abre 1 ficha rascunho por FE de saída (FE18+FE20),
 * um card de tarefa pro técnico responsável da usina (dados de usinagem
 * auto-preenchidos), e correlaciona os 3 via `tarefa_ficha`. Sem usina
 * vinculada ao lote (`usina_id` null — lote antigo ou cadastro incompleto),
 * não há pra quem endereçar o card nem contexto suficiente — encerra
 * silenciosamente (não é erro, é lote fora do escopo do funil).
 */
export async function dispararSaidaLoteAutomatica(
  loteId: string,
  obraId: string,
  criadoPor: string
): Promise<void> {
  const supabase = await createServerClient();

  const { data: lote, error: loteErr } = await supabase
    .from("lote_usinagem")
    .select(
      "id, ticket, data_usinagem, rodovia, km, usina_id, dosagem:projeto_dosagem(numero), obra:obra(nome)"
    )
    .eq("id", loteId)
    .maybeSingle();
  if (loteErr || !lote?.usina_id) {
    if (loteErr) logger.warn({ err: loteErr, loteId }, "[lote.dispararSaidaLoteAutomatica] lote");
    return;
  }

  const { data: usina, error: usinaErr } = await supabase
    .from("usina")
    .select("id, nome, tecnico_responsavel_id")
    .eq("id", lote.usina_id as string)
    .maybeSingle();
  if (usinaErr || !usina) {
    if (usinaErr) logger.warn({ err: usinaErr, loteId }, "[lote.dispararSaidaLoteAutomatica] usina");
    return;
  }

  const dosagemRaw = lote.dosagem as unknown as { numero: string } | { numero: string }[] | null;
  const dosagemNumero = (Array.isArray(dosagemRaw) ? dosagemRaw[0]?.numero : dosagemRaw?.numero) ?? "—";
  const obraRaw = lote.obra as unknown as { nome: string } | { nome: string }[] | null;
  let obraNome = (Array.isArray(obraRaw) ? obraRaw[0]?.nome : obraRaw?.nome) ?? null;
  if (!obraNome) {
    // T-250 fatia 3b: lote novo da usina não tem obra; usa a obra em que ele está sendo liberado.
    const { data: obra } = await supabase.from("obra").select("nome").eq("id", obraId).maybeSingle();
    obraNome = (obra?.nome as string | undefined) ?? "Obra";
  }

  const fichaIds: string[] = [];
  for (const feCode of FE_CODES_SAIDA_LOTE) {
    const criada = await criarFichaRascunhoDoLote({
      feCode,
      loteId,
      obraId,
      obraNome,
      rodovia: (lote.rodovia as string | null) ?? null,
      km: (lote.km as string | null) ?? null,
    });
    if (criada.ok) fichaIds.push(criada.fichaId);
    else logger.warn({ err: criada.error, loteId, obraId, feCode }, "[lote.dispararSaidaLoteAutomatica] createFicha");
  }

  const titulo = `Ensaios de saída — Lote ${lote.ticket as string}`;
  // `lote.km` é texto livre e já vem com "km" embutido (ex.: "km 10") —
  // achado do passe visual: join com " km " duplicava a palavra.
  const destino = [lote.rodovia as string | null, lote.km as string | null].filter(Boolean).join(", ");
  const descricao = [
    `Usina ${usina.nome as string}.`,
    `Dosagem ${dosagemNumero}.`,
    `Usinado em ${lote.data_usinagem as string}.`,
    destino ? `Destino: ${destino}.` : null,
  ]
    .filter(Boolean)
    .join(" ");

  await criarCardSaidaLote({
    obraId,
    loteId,
    titulo,
    descricao,
    responsavelId: (usina.tecnico_responsavel_id as string | null) ?? null,
    fichaIds,
    criadoPor,
  });
}
