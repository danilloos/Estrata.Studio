import "server-only";
import type { z } from "zod";
import { createAdminClient } from "@/lib/supabase-admin";
import { logger } from "@/lib/logger";
import { autorizarConcessao, falhaMalha, type FalhaMalha } from "./_autorizacao";
import { importarObrasSchema, type CandidataImportada } from "./schema_obras";
import { TIPOS_OBRA } from "@/lib/domain/malha/tipos_obra";
import { atualizarHierarquia } from "./_renomear";

/**
 * Gravação das obras importadas do KMZ PER (T-169 f6) — chamada pela rota
 * `POST /api/malha/[projetoId]/importar-obras`.
 *
 * Mesmo invariante de `importar.ts`: contexto resolvido com RLS, alvo
 * conferido, escrita com service_role. Diferente da malha, NÃO é idempotente
 * (obra não tem chave natural) — o cliente manda TUDO de um arquivo numa
 * chamada só e, se falhar no meio, o reenvio DUPLICA o que já entrou; a UI
 * avisa e o log registra.
 *
 * Devolve status HTTP em vez de lançar: a rota só traduz.
 */

/**
 * `divididas` = obras criadas que atravessavam trechos homogêneos e foram
 * divididas; `pedacos` = quantas obras elas viraram (T-281). `aviso` = parte do
 * pós-processamento que falhou (a importação em si já foi gravada).
 */
export type ResultadoImportarObras =
  | { ok: true; gravadas: number; divididas: number; pedacos: number; aviso?: string }
  | FalhaMalha;

const AVISO_DIVISAO =
  'Obras importadas, mas não foi possível dividir as que atravessam trechos homogêneos agora. Use "Dividir" em Trechos homogêneos.';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function importarObras(projetoId: string, corpo: unknown): Promise<ResultadoImportarObras> {
  const auth = await autorizarConcessao(projetoId);
  if (!auth.ok) return auth;

  const parsed = importarObrasSchema.safeParse(corpo);
  if (!parsed.success) return falhaMalha(400, descreverErro(parsed.error, corpo));

  const candidatas = parsed.data.obras;

  // --- lote_id: todo lote citado tem de existir nesta concessão (a FK não
  // cobre projeto — lote_concessao.id é uuid global).
  const loteIds = [...new Set(candidatas.map((c) => c.lote_id).filter((l): l is string => l !== null))];
  if (loteIds.length > 0) {
    const { count, error } = await createAdminClient()
      .from("lote_concessao")
      .select("id", { count: "exact", head: true })
      .eq("projeto_id", projetoId)
      .in("id", loteIds);
    if (error) {
      logger.error({ err: error, projetoId }, "[malha.importarObras] lote_concessao");
      return falhaMalha(500, "Falha ao conferir os lotes informados.");
    }
    if ((count ?? 0) !== loteIds.length) {
      return falhaMalha(400, "Alguma candidata cita um lote que não existe nesta concessão.");
    }
  }

  // --- tipo: chave do catálogo fixo OU id de tipo_obra_cliente do tenant.
  const chavesFixas = new Set(TIPOS_OBRA.map((t) => t.chave));
  const tiposClienteIds = [
    ...new Set(candidatas.map((c) => c.tipo).filter((t) => UUID_RE.test(t))),
  ];
  const chavesDesconhecidas = [
    ...new Set(candidatas.map((c) => c.tipo).filter((t) => !UUID_RE.test(t) && !chavesFixas.has(t))),
  ];
  if (chavesDesconhecidas.length > 0) {
    return falhaMalha(400, `Tipo de obra desconhecido: ${chavesDesconhecidas[0]}.`);
  }
  const tiposClienteValidos = new Set<string>();
  if (tiposClienteIds.length > 0) {
    const { data: tipos, error } = await createAdminClient()
      .from("tipo_obra_cliente")
      .select("id")
      .eq("tenant_id", auth.tenantId)
      .is("excluido_em", null)
      .in("id", tiposClienteIds);
    if (error) {
      logger.error({ err: error, projetoId }, "[malha.importarObras] tipo_obra_cliente");
      return falhaMalha(500, "Falha ao conferir os tipos de obra do cliente.");
    }
    for (const t of tipos ?? []) tiposClienteValidos.add(t.id);
    const faltando = tiposClienteIds.find((id) => !tiposClienteValidos.has(id));
    if (faltando) {
      return falhaMalha(400, "Alguma candidata cita um tipo de obra do cliente inexistente ou arquivado.");
    }
  }

  // --- agrupamento: candidatas do mesmo `grupo` viram UMA obra, na ordem em
  // que aparecem pela primeira vez; `ordem` da faixa é a posição no grupo.
  const grupos = new Map<number, CandidataImportada[]>();
  for (const c of candidatas) {
    const lista = grupos.get(c.grupo);
    if (lista) lista.push(c);
    else grupos.set(c.grupo, [c]);
  }

  const admin = createAdminClient();
  const { data: criadas, error: erroObra } = await admin
    .from("obra")
    .insert([...grupos.values()].map((grupo) => paraObra(grupo, projetoId, auth.tenantId, chavesFixas, tiposClienteValidos)))
    .select("id");

  if (erroObra || !criadas) {
    logger.error({ err: erroObra, projetoId }, "[malha.importarObras] obra");
    return falhaMalha(500, "Falha ao gravar as obras. Parte pode ter ficado fora — confira a listagem antes de reenviar (o reenvio duplica).");
  }

  const faixas = [...grupos.values()].flatMap((grupo, i) =>
    grupo.map((c, ordem) => paraFaixa(c, criadas[i].id, projetoId, auth.tenantId, ordem + 1))
  );
  if (faixas.length > 0) {
    const { error: erroFaixa } = await admin.from("obra_faixa").insert(faixas);
    if (erroFaixa) {
      logger.error({ err: erroFaixa, projetoId }, "[malha.importarObras] obra_faixa");
      return falhaMalha(500, `Obras criadas, mas falhou ao gravar ${faixas.length} faixa(s). Complete à mão na etapa Obras.`);
    }
  }

  const pos = await dividirEAtualizar(
    projetoId,
    criadas.map((c: { id: string }) => c.id)
  );
  return { ok: true, gravadas: criadas.length, ...pos };
}

/**
 * T-281 (desenho §2.3) — as obras novas não têm dado lançado, então nada
 * bloqueia a divisão por trecho homogêneo. Falha aqui não desfaz a importação:
 * vira aviso para a tela.
 */
async function dividirEAtualizar(
  projetoId: string,
  obraIds: string[]
): Promise<{ divididas: number; pedacos: number; aviso?: string }> {
  const avisos: string[] = [];
  let divididas = 0;
  let pedacos = 0;
  try {
    const { data, error } = await createAdminClient().rpc("obra_dividir_por_th", { p_obras: obraIds });
    if (error) throw error;
    for (const l of (data ?? []) as { resultado: string; novas: string[] | null }[]) {
      if (l.resultado === "dividida") {
        divididas += 1;
        pedacos += l.novas?.length ?? 0;
      }
    }
  } catch (err) {
    logger.warn({ err, projetoId }, "[malha.importarObras] obra_dividir_por_th");
    avisos.push(AVISO_DIVISAO);
  }
  const hierarquia = await atualizarHierarquia(projetoId);
  if (!hierarquia.ok) avisos.push(hierarquia.aviso);
  return avisos.length > 0 ? { divididas, pedacos, aviso: avisos.join(" ") } : { divididas, pedacos };
}

function paraObra(
  grupo: CandidataImportada[],
  projetoId: string,
  tenantId: string,
  chavesFixas: Set<string>,
  tiposClienteValidos: Set<string>
) {
  const primeira = grupo[0];
  return {
    tenant_id: tenantId,
    projeto_id: projetoId,
    nome: grupo.length === 1 ? primeira.nome : `${primeira.nome} (+${grupo.length - 1})`,
    ...(UUID_RE.test(primeira.tipo) && tiposClienteValidos.has(primeira.tipo)
      ? { tipo_cliente_id: primeira.tipo }
      : chavesFixas.has(primeira.tipo)
        ? { tipo_catalogo: primeira.tipo }
        : {}),
    ano_concessao: grupo.find((c) => c.ano_concessao !== null)?.ano_concessao ?? null,
    // A UI escolhe o lote por grupo (todas as candidatas levam o mesmo); já
    // conferido contra a concessão acima.
    lote_concessao_id: primeira.lote_id,
    origem_per: origemPerDoGrupo(grupo),
    // T-208: o nome vem do placemark; a malha o troca pelo título padrão.
    nome_automatico: true,
  };
}

/**
 * `origem_per` é jsonb na obra, não na faixa: obra de 1 faixa guarda o objeto
 * verbatim da candidata; obra juntada guarda `{ nome do placemark: atributos }`
 * por candidata com algo a preservar (alternar entre as duas formas é pior do
 * que escolher uma por formato).
 */
function origemPerDoGrupo(grupo: CandidataImportada[]) {
  const comDados = grupo.filter((c) => Object.keys(c.origem_per).length > 0);
  if (grupo.length === 1) return grupo[0].origem_per;
  return Object.fromEntries(comDados.map((c) => [c.nome, c.origem_per]));
}

function paraFaixa(c: CandidataImportada, obraId: string, projetoId: string, tenantId: string, ordem: number) {
  return {
    tenant_id: tenantId,
    projeto_id: projetoId,
    obra_id: obraId,
    ordem,
    rodovia: c.rodovia,
    km_inicial: c.km_inicial,
    km_final: c.km_final,
    sentido: c.sentido,
  };
}

function descreverErro(erro: z.ZodError, corpo: unknown): string {
  const issue = erro.issues[0];
  const [raiz, indice] = issue.path;
  if (raiz === "obras" && typeof indice === "number") {
    const linha = (corpo as { obras?: { linha?: unknown }[] }).obras?.[indice]?.linha;
    return `Candidata inválida (linha ${typeof linha === "number" ? linha : indice + 1}): ${issue.message}.`;
  }
  return `Envio inválido: ${issue.message}.`;
}
