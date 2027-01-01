import "server-only";

import { avaliarDataColeta } from "@/lib/domain/ficha_catalogo/_data_coleta";
import { buildZodSchema, getSpec, semCamposVazios, validarMaxLinhasLog } from "@/lib/domain/ficha_catalogo/_helpers";
import { hojeLocal } from "@/lib/domain/format";
import { erroInstante, paraCampoLocal } from "@/lib/domain/testemunho/extracao";
import { ligarEquipamentoFicha } from "@/lib/ficha/laboratorio";
import { createFicha } from "@/lib/ficha/queries";
import { buildFichaInsert, FICHA_INSERT_SCHEMA } from "@/lib/ficha/schema";
import { feLigaTraco } from "@/lib/ficha/status";
import { validarChavesFicha, validarFaixasFicha } from "@/lib/ficha/validar_faixas";
import { logger } from "@/lib/logger";
import { createServerClient } from "@/lib/supabase-server";
import type { CampoOp } from "./protocolo";
import { aceito, FALHOU, recusa, type RespostaCampo } from "./resposta";

/**
 * Ficha de ensaio preenchida na pista sem sinal. Entra em rascunho, mesmo com campo em branco (o frasco de areia pode vir
 * sem a umidade), e o servidor refaz o cálculo. O id nasce no aparelho: reenviar devolve a ficha já gravada, sem tocar no
 * que o escritório tenha mudado nela.
 */

type OpFicha = Extract<CampoOp, { kind: "ficha_dados" }>;
type Db = Awaited<ReturnType<typeof createServerClient>>;

const A_DEFINIR = "A definir";
/** Atributo de data de cada ficha: sempre o dia do registro. */
const DATAS = ["data_coleta", "data_ensaio", "data_execucao"];

function falhou(err: unknown, onde: string): RespostaCampo {
  logger.warn({ err }, `[campo.ficha.${onde}]`);
  return recusa("server_error", FALHOU);
}

const lerFicha = (db: Db, id: string) => db.from("ficha_en_saio").select("codigo_exibicao").eq("id", id).maybeSingle();
const jaGravada = (id: string, linha: { codigo_exibicao: string | null }) =>
  aceito({ fichaId: id, codigo: linha.codigo_exibicao ?? undefined, inserted: false, replay: true });

/** Nome e contrato da obra. O laboratório não lê `obra`: lê a visão mínima dele, sem o contrato. */
async function lerObra(db: Db, obraId: string): Promise<{ nome: string; contrato: string | null } | null | { err: unknown }> {
  const { data, error } = await db.from("obra").select("nome, contrato").eq("id", obraId).is("excluido_em", null).maybeSingle();
  if (error) return { err: error };
  if (data) return { nome: data.nome as string, contrato: (data.contrato as string | null)?.trim() || null };
  const lab = await db.from("vw_laboratorio_obra").select("nome").eq("id", obraId).maybeSingle();
  if (lab.error) return { err: lab.error };
  return lab.data ? { nome: lab.data.nome as string, contrato: null } : null;
}

/** Mesmas conferências do salvamento da grade no site: campo declarado, tipo, faixa e número de linhas. */
function erroDoCorpo(spec: NonNullable<ReturnType<typeof getSpec>>, corpo: { atributos: Record<string, unknown>; resultadoBruto: Record<string, unknown> }) {
  const linhas = validarMaxLinhasLog(spec, corpo.resultadoBruto);
  if (linhas) return linhas;
  const chave = validarChavesFicha(spec, corpo).erros[0] ?? validarFaixasFicha(spec, corpo).erros[0];
  if (chave) return `${chave.rotulo}: ${chave.mensagem}`;
  const tipo = buildZodSchema(spec, { semFaixa: true }).partial().safeParse(semCamposVazios(corpo.resultadoBruto));
  if (tipo.success) return null;
  const { path, message } = tipo.error.issues[0]!;
  return `${spec.resultado_bruto.find((c) => c.name === path[0])?.label ?? "Valor"}: ${message}`;
}

export async function gravarFicha(op: OpFicha): Promise<RespostaCampo> {
  const futuro = erroInstante(op.registradoEm);
  if (futuro) return recusa("validation", futuro);
  const db = await createServerClient();

  const antes = await lerFicha(db, op.fichaId);
  if (antes.error) return falhou(antes.error, "repeticao");
  if (antes.data) return jaGravada(op.fichaId, antes.data);

  // A função do banco é chamada direto: `podePreencherFicha` devolve "não" também quando a leitura falha.
  const permissao = await db.rpc("pode_preencher_ficha", { p_obra: op.obraId });
  if (permissao.error) return falhou(permissao.error, "permissao");
  if (!permissao.data) return recusa("forbidden", "Seu papel nesta obra não permite gravar ficha de ensaio.");
  const obra = await lerObra(db, op.obraId);
  if (obra && "err" in obra) return falhou(obra.err, "obra");
  const spec = getSpec(op.feCode);
  if (!obra || !spec) return recusa("forbidden", "Obra não disponível para o seu usuário.");

  const [dia, hora] = paraCampoLocal(op.registradoEm).split("T") as [string, string];
  const data = avaliarDataColeta(dia, hojeLocal());
  if (data.estado === "bloqueio") return recusa("validation", data.mensagem);
  const tem = (nome: string) => spec.atributos.some((c) => c.name === nome);
  const atributos: Record<string, unknown> = {
    // A origem da densidade máxima é do servidor; o aparelho não a informa.
    ...Object.fromEntries(Object.entries(op.atributos).filter(([k]) => !k.startsWith("gmm_ref_"))),
    ...(tem("obra") ? { obra: obra.nome } : {}),
    ...(tem("contrato") && obra.contrato ? { contrato: obra.contrato } : {}),
    ...Object.fromEntries(DATAS.filter(tem).map((nome) => [nome, dia])),
  };
  const invalido = erroDoCorpo(spec, { atributos, resultadoBruto: op.resultadoBruto });
  if (invalido) return recusa("validation", invalido);

  const texto = (nome: string) => (typeof atributos[nome] === "string" ? (atributos[nome] as string).trim() : "");
  const valores = FICHA_INSERT_SCHEMA.safeParse({
    fe_code: op.feCode,
    familia: spec.familia,
    unidade: A_DEFINIR,
    obra: obra.nome,
    rodovia: texto("rodovia"),
    pista: texto("pista"),
    registro_num: op.codigoProvisorio,
    estaca_km: texto("estaca_referencia") || A_DEFINIR,
    contrato: obra.contrato ?? A_DEFINIR,
    data_coleta: dia,
    data_ensaio: dia,
    hora_ensaio: hora.slice(0, 5),
    atributos,
    resultado_bruto: op.resultadoBruto,
    projeto_dosagem_id: feLigaTraco(op.feCode) ? op.projetoDosagemId : undefined,
  });
  if (!valores.success) return recusa("validation", valores.error.issues[0]?.message ?? "Ficha inválida.");

  const criada = await createFicha(op.obraId, { ...buildFichaInsert(valores.data, { tenantId: "", obraId: op.obraId, userId: null }), id: op.fichaId });
  if (!criada.id && criada.falha === "duplicado") {
    // Outro envio da mesma ficha gravou primeiro.
    const outra = await lerFicha(db, op.fichaId);
    if (outra.error) return falhou(outra.error, "corrida");
    return outra.data ? jaGravada(op.fichaId, outra.data) : recusa("stale", "Esta ficha já existe e não está disponível para o seu usuário.");
  }
  if (!criada.id) {
    const frase = criada.error ?? "Ficha inválida.";
    if (criada.falha === "rls") return recusa("forbidden", frase);
    const definitiva =
      criada.falha === undefined || criada.falha === "checagem" || criada.falha === "referencia" || criada.falha === "exclusao" || criada.falha === "obra_parada";
    return definitiva ? recusa("validation", frase) : falhou(frase, "gravar");
  }

  const avisos: string[] = [];
  if (op.equipamentoId) {
    // A ficha já existe: falha ao ligar não a desfaz.
    const ligado = await ligarEquipamentoFicha(op.fichaId, op.equipamentoId);
    if (ligado.error) avisos.push("O equipamento não foi ligado à ficha. Ligue-o na tela da ficha, no site.");
  }
  const gravada = await lerFicha(db, op.fichaId);
  return aceito({
    fichaId: op.fichaId,
    codigo: gravada.data?.codigo_exibicao ?? criada.unique_id ?? undefined,
    inserted: true,
    replay: false,
    ...(avisos.length ? { avisos } : {}),
  });
}
