import "server-only";

import { requireUser } from "@/lib/auth";
import { classificarErroBanco, type ErroBancoEntrada } from "@/lib/db/erro";
import { formatKm } from "@/lib/domain/format";
import { erroFechamento, erroInstante, paraCampoLocal } from "@/lib/domain/testemunho/extracao";
import { logger } from "@/lib/logger";
import type { SyncErrorCode, SyncErrorResponse, SyncOkResponse } from "@/lib/offline/envelope";
import { BUCKET_SONDAGEM_ANEXOS, validarArquivoAnexo } from "@/lib/sondagem/anexo";
import { garantirUnidadesPadrao, montarPayload, resolverPosicao, translatePgError } from "@/lib/sondagem/queries";
import { SONDAGEM_FORM_SCHEMA } from "@/lib/sondagem/schema";
import { createServerClient } from "@/lib/supabase-server";
import type { CampoOp, FotoCampo } from "./protocolo";

/**
 * Gravação do que o aplicativo de campo registrou sem sinal: janela de pavimento, testemunho e fotos. Tudo pelo cliente
 * com RLS, e tudo repetível: o aparelho reenvia quando não soube se a resposta chegou. Recusa definitiva volta com código
 * permanente (`isPermanentErrorCode`); falha passageira volta 503, e o aparelho tenta de novo sem perder o registro.
 */

export type RespostaCampo = { status: number; corpo: SyncOkResponse | SyncErrorResponse };

const STATUS = { validation: 400, forbidden: 403, stale: 409, aguardando: 409, server_error: 503 } as const;
const recusa = (code: keyof typeof STATUS & SyncErrorCode, error: string): RespostaCampo => ({ status: STATUS[code], corpo: { ok: false, code, error } });
const aceito = (corpo: Omit<SyncOkResponse, "ok">): RespostaCampo => ({ status: 200, corpo: { ok: true, ...corpo } });

const SEM_PERMISSAO = "Seu papel nesta concessão não permite gravar este registro.";
const SEM_REGISTRO = "O registro ainda não chegou ao servidor.";
const FALHOU = "O servidor não conseguiu gravar agora. O registro continua no aparelho.";

function recusaDoBanco(err: ErroBancoEntrada, onde: string): RespostaCampo {
  logger.warn({ err }, `[campo.${onde}]`);
  switch (classificarErroBanco(err)) {
    case "rls":
      return recusa("forbidden", SEM_PERMISSAO);
    case "duplicado":
      return recusa("stale", translatePgError(err as { message?: string; code?: string }));
    case "checagem":
    case "exclusao":
    case "referencia":
      return recusa("validation", translatePgError(err as { message?: string; code?: string }));
    default:
      return recusa("server_error", FALHOU);
  }
}

type Dados = Extract<CampoOp, { kind: "janela_dados" | "testemunho_dados" }>;

/** Espessuras de cima para baixo → profundidades em metros, com a resolução de 1 cm do banco. */
function linhasDeCamada(camadas: Dados["camadas"]) {
  let fundoCm = 0;
  return [...camadas]
    .sort((a, b) => a.ordem - b.ordem)
    .map((c) => {
      const topoCm = fundoCm;
      fundoCm += c.espessuraCm;
      return {
        id: c.id,
        prof_de_m: topoCm / 100,
        prof_ate_m: fundoCm / 100,
        descricao: c.descricao,
        funcao_pavimento: c.funcao,
        material_pavimento_cod: c.materialCod,
        material_pavimento: c.materialTexto ?? null,
        tipo_camada_outro: c.tipoCamadaOutro ?? null,
        estados_pavimento: c.estados.length ? c.estados : null,
        estado_outro_texto: c.estadoOutroTexto ?? null,
        estados_visuais: c.estadosVisuais.length ? c.estadosVisuais : null,
      };
    });
}

async function gravarDados(op: Dados): Promise<RespostaCampo> {
  const futuro = erroInstante(op.registradoEm);
  if (futuro) return recusa("validation", futuro);
  const janela = op.kind === "janela_dados";
  const camadas = linhasDeCamada(op.camadas);
  const dia = paraCampoLocal(op.registradoEm).slice(0, 10);
  const local = { rodovia: op.rodovia, km: op.km, lado: op.lado };
  const form = SONDAGEM_FORM_SCHEMA.safeParse({
    codigo: janela ? op.codigoProvisorio : op.codigoReservado,
    tipo: janela ? "pavimento" : "testemunho",
    data_inicio: dia,
    data_fim: dia,
    prof_final_m: camadas.at(-1)!.prof_ate_m,
    posicao: op.latitude !== undefined ? { modo: "latlng", lat: op.latitude, lng: op.longitude, ...local } : { modo: "km", ...local },
    observacao: op.observacao,
    pav_pista: op.pavPista,
    pav_tipo_pista: op.pavTipoPista,
    pav_faixa: op.pavFaixa,
    pav_sentido: op.pavSentido,
    ...(janela ? { janela_comprimento_cm: op.comprimentoCm, janela_largura_cm: op.larguraCm, janela_defeitos: op.defeitos } : {}),
  });
  if (!form.success) return recusa("validation", form.error.issues[0]?.message ?? "Registro inválido.");

  let leituraFalhou = false;
  const pos = await resolverPosicao(op.projetoId, form.data.posicao, () => (leituraFalhou = true));
  if (leituraFalhou) return recusa("server_error", FALHOU);
  if (!pos.ok) return recusa("validation", pos.erro);
  await garantirUnidadesPadrao(op.projetoId);
  const payload = await montarPayload(op.projetoId, form.data, pos);
  // Sem malha no km, o site descarta rodovia e km. O que a pessoa informou na pista não se perde: vai para a observação.
  const observacao = pos.rodovia
    ? (op.observacao ?? null)
    : [op.observacao, `Local informado em campo: ${op.rodovia}, km ${formatKm(op.km)}.`].filter(Boolean).join("\n");

  const { data, error } = await (await createServerClient()).rpc("fn_sync_sondagem_campo", {
    p_sondagem: { ...payload, observacao, id: op.sondagemId, projeto_id: op.projetoId, codigo_provisorio: op.codigoProvisorio },
    p_camadas: camadas,
    p_dado: janela ? null : { data_camada: op.dataCamada ?? null, carga_nota_fiscal: op.cargaNotaFiscal || null, traco_dosagem: op.tracoDosagem || null },
  });
  if (error) return recusaDoBanco(error, "gravarDados");
  const r = data as { codigo: string; inserted: boolean };
  return aceito({ sondagemId: op.sondagemId, codigo: r.codigo, inserted: r.inserted, replay: !r.inserted, avisos: pos.avisos });
}

/** Marca a extração e, se veio, o fechamento do furo. Nada do que já está gravado é trocado. */
async function concluirTestemunho(op: Extract<CampoOp, { kind: "testemunho_concluir" }>): Promise<RespostaCampo> {
  const invalido = erroInstante(op.extraidoEm) ?? (op.tapadoEm ? (erroInstante(op.tapadoEm) ?? erroFechamento(op.extraidoEm, op.tapadoEm)) : null);
  if (invalido) return recusa("validation", invalido);
  const user = await requireUser();
  const db = await createServerClient();
  const fechamento = op.tapadoEm ? { tapado_em: op.tapadoEm, tapado_por: user.id, tapamento_material: op.tapamentoMaterial } : null;
  const gravar = (valores: object, vazia: "extraido_em" | "tapado_em") =>
    db.from("testemunho_dado").update(valores).eq("sondagem_id", op.sondagemId).is(vazia, null).select("id");

  const extracao = await gravar({ extraido_em: op.extraidoEm, extraido_por: user.id, ...fechamento }, "extraido_em");
  if (extracao.error) {
    // A foto da pista sobe antes. Se ainda não chegou, só esta operação espera: não é recusa.
    if (extracao.error.code === "23514" && extracao.error.message.startsWith("Para marcar como extraído")) {
      return recusa("aguardando", "Falta chegar a foto da pista deste testemunho.");
    }
    return recusaDoBanco(extracao.error, "concluirTestemunho");
  }
  if (extracao.data?.length) return aceito({ sondagemId: op.sondagemId, applied: true });

  const { data: linha, error } = await db.from("testemunho_dado").select("extraido_em, tapado_em").eq("sondagem_id", op.sondagemId).maybeSingle();
  if (error) return recusaDoBanco(error, "concluirTestemunho");
  if (!linha) return recusa("aguardando", SEM_REGISTRO);
  // Visível, ainda sem extração e nada gravado: a política de escrita escondeu a linha do update.
  if (!linha.extraido_em) return recusa("forbidden", SEM_PERMISSAO);
  if (fechamento && !linha.tapado_em) {
    const furo = await gravar(fechamento, "tapado_em");
    if (furo.error) return recusaDoBanco(furo.error, "concluirTestemunho");
  }
  return aceito({ sondagemId: op.sondagemId, replay: true });
}

export function aplicarOpCampo(op: CampoOp): Promise<RespostaCampo> {
  return op.kind === "testemunho_concluir" ? concluirTestemunho(op) : gravarDados(op);
}

/** Foto já estampada pelo aparelho. O caminho sai do id: reenviar grava por cima do mesmo arquivo, sem deixar sobra. */
export async function guardarFotoCampo(foto: FotoCampo, arquivo: File): Promise<RespostaCampo> {
  const valido = await validarArquivoAnexo(arquivo);
  if (!valido.ok) return recusa("validation", valido.error);
  if (!valido.mime.startsWith("image/")) return recusa("validation", "A foto precisa ser uma imagem (PNG, JPEG ou WEBP).");

  const user = await requireUser();
  const db = await createServerClient();
  const { data: s, error } = await db.from("sondagem").select("tenant_id, projeto_id, tipo").eq("id", foto.sondagemId).maybeSingle();
  if (error) return recusaDoBanco(error, "guardarFotoCampo");
  if (!s) return recusa("aguardando", SEM_REGISTRO);
  if (foto.tipo !== "foto" && s.tipo !== "testemunho") return recusa("validation", "Esta foto só vale para testemunho.");

  const { data: ja, error: erroJa } = await db.from("sondagem_anexo").select("id").eq("id", foto.id).eq("sondagem_id", foto.sondagemId).maybeSingle();
  if (erroJa) return recusaDoBanco(erroJa, "guardarFotoCampo");
  if (ja) return aceito({ sondagemId: foto.sondagemId, replay: true });

  // Antes de gastar armazenamento. `podeEscreverConcessao` devolve false também quando a leitura falha, e aqui isso
  // viraria recusa definitiva de um registro bom: a mesma função do banco é chamada direto para separar os dois casos.
  const permissao = await db.rpc("pode_escrever_projeto", { p_projeto: s.projeto_id });
  if (permissao.error) return recusaDoBanco(permissao.error, "guardarFotoCampo");
  if (!permissao.data) return recusa("forbidden", SEM_PERMISSAO);

  const caminho = `${s.tenant_id}/${foto.sondagemId}/${foto.id}-foto`;
  const envio = await db.storage.from(BUCKET_SONDAGEM_ANEXOS).upload(caminho, arquivo, { cacheControl: "3600", upsert: true, contentType: valido.mime });
  if (envio.error) {
    logger.warn({ err: envio.error }, "[campo.guardarFotoCampo] upload");
    return recusa("server_error", FALHOU);
  }
  const { error: erroLinha } = await db.from("sondagem_anexo").insert({
    id: foto.id,
    tenant_id: s.tenant_id,
    projeto_id: s.projeto_id,
    sondagem_id: foto.sondagemId,
    tipo: foto.tipo,
    storage_key: caminho,
    nome_arquivo: arquivo.name.slice(0, 255) || "foto",
    mime: valido.mime,
    tamanho_bytes: arquivo.size,
    criado_por: user.id,
  });
  // O arquivo fica: outro envio da mesma foto pode já ter gravado a linha que aponta para ele.
  if (erroLinha && classificarErroBanco(erroLinha) !== "duplicado") return recusaDoBanco(erroLinha, "guardarFotoCampo");
  return aceito({ sondagemId: foto.sondagemId, inserted: !erroLinha, replay: !!erroLinha });
}
