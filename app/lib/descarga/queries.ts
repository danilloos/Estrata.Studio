import "server-only";

import { logger } from "@/lib/logger";
import { mensagemErroBanco, type MensagensErroBanco } from "@/lib/db/erro";
import { createServerClient } from "@/lib/supabase-server";
import { conferirCodigoCarga } from "@/lib/domain/carga/codigo";
import { formatKm } from "@/lib/domain/format";
import { unirFaixas } from "@/lib/domain/carga/faixas_aplicacao";
import { escolherLogo, type LogoEstampa } from "@/lib/domain/carga/estampa";
import { carregarMarca } from "@/lib/obra/marca_queries";
import { apagarFoto, subirFoto, subirFotosEm, urlFoto, type FotoValidada } from "@/lib/carga/queries";
import type { GpsSaida } from "@/lib/carga/schema";
import {
  isDescargaLocalizacao,
  isDescargaStatus,
  type DescargaConferenciaDecisao,
  type AplicacaoPendenteDecisao,
  type DescargaLocalizacao,
  type DescargaStatus,
} from "./status";
import type { AplicacaoAberta, CargaParaDescarga, DescargaRow, RegistrarDescargaValues, TrechoOpcao, UltimoUsoAplicacao } from "./schema";

/**
 * Descarga pela carga (T-250 fatia 6, DECISÃO-90). Toda escrita pelas funções da migration 0143, que
 * conferem papel (`pode_apontar` / `pode_conferir_descarga`), bloqueios, faixa da chegada (recusa + NC),
 * GPS × malha e a aplicação do dia. Erros pelo SQLSTATE (`mensagemErroBanco`). Fotos no bucket
 * `campo-fotos`, em `<cliente>/descarga/<uuid>/...` (só a estampada, DECISÃO-87 D14).
 */

const MSG_SESSAO = "Não foi possível confirmar sua sessão. Atualize a página; se continuar, saia e entre novamente.";

/** T-272 F8: PM001 em fechar/cancelar/resolver (a aplicação está em período de medição não aberto). */
const MSG_PERIODO_NAO_ABERTO =
  "O período de medição desta aplicação não está aberto. É preciso reabrir o período em Produção; depois tente de novo.";

const MSG_REGISTRAR: MensagensErroBanco = {
  periodo_nao_aberto:
    "O período de medição deste mês não está aberto, então a descarga não foi registrada. Peça ao gestor para reabrir o período.",
  periodo_a_escolher: "Este mês tem mais de um período de medição. Escolha o período da nova aplicação.",
  checagem:
    "Descarga recusada: a carga está retida, cancelada ou já descarregada — ou falta foto, justificativa (outra obra, km fora do trecho) ou a aplicação aberta hoje.",
  referencia: "Carga não encontrada ou termômetro sem calibração vigente. Confira e tente de novo.",
  rls: "Você não tem permissão para registrar descarga nesta obra (apontador, gestor ou administrador).",
  sessao: MSG_SESSAO,
  // 40001: outra descarga da mesma carga gravada agora — basta tentar de novo (vira "já descarregada").
  padrao: "Falha ao registrar a descarga. Tente de novo.",
};
const MSG_CONSULTA: MensagensErroBanco = {
  rls: "Você não tem permissão para registrar descarga nesta obra.",
  sessao: MSG_SESSAO,
  padrao: "Falha ao consultar a carga. Tente de novo.",
};
const MSG_CONFERENCIA: MensagensErroBanco = {
  periodo_nao_aberto: MSG_PERIODO_NAO_ABERTO,
  checagem: "Não dá para resolver: sem pendência aberta, sem justificativa, ou carga retida/cancelada/já descarregada (só cancelar).",
  rls: "Só o gestor ou o administrador resolve a pendência de conferência.",
  sessao: MSG_SESSAO,
  padrao: "Falha ao resolver a pendência.",
};
const MSG_CANCELAR: MensagensErroBanco = {
  periodo_nao_aberto: MSG_PERIODO_NAO_ABERTO,
  checagem: "Não dá para cancelar: a descarga já está cancelada ou a carga foi recusada na pista (trate a recusa).",
  rls: "Só o gestor ou o administrador cancela a descarga.",
  sessao: MSG_SESSAO,
  padrao: "Falha ao cancelar a descarga.",
};
const MSG_DESTINO: MensagensErroBanco = {
  checagem: "Só carga recusada na pista sem destino informado recebe destino (foto e observação obrigatórias).",
  rls: "Você não tem permissão para indicar o destino desta carga.",
  sessao: MSG_SESSAO,
  padrao: "Falha ao informar o destino.",
};
const MSG_ENCERRAR: MensagensErroBanco = {
  checagem: "A recusa só se encerra depois que o apontador informa o destino (e uma vez só).",
  rls: "Só o gestor ou o administrador encerra a recusa.",
  sessao: MSG_SESSAO,
  padrao: "Falha ao encerrar a recusa.",
};

export type Resultado = { ok: true; error?: undefined } | { ok: false; error: string };

export interface FotosDescarga {
  termometro: FotoValidada;
  /** Só a foto ESTAMPADA (DECISÃO-87 D14: sem original). */
  descarga: FotoValidada;
}

export interface NcRef {
  id: string;
  numero: string | null;
}

export type RegistrarDescargaResultado =
  | {
      ok: true; id: string; codigo: string; status: DescargaStatus; nc: NcRef | null;
      localizacao: DescargaLocalizacao | null; ncLocalizacao: (NcRef & { nova: boolean }) | null;
      aplicacaoId: string | null; conferencia: string[]; replay: boolean;
    }
  | { ok: false; error: string };

/** Linha devolvida por `registrar_descarga` / `fn_sync_descarga`. */
export type LinhaDescarga = {
  descarga_id?: string; descarga_status?: string; descarga_codigo?: string; descarga_nc?: string | null;
  descarga_nc_numero?: string | null; descarga_localizacao?: string | null; descarga_nc_localizacao?: string | null;
  descarga_nc_localizacao_numero?: string | null; descarga_nc_localizacao_nova?: boolean | null;
  descarga_aplicacao?: string | null; descarga_conferencia?: string[] | null; descarga_replay?: boolean | null;
};

/** Monta o resultado a partir da linha do banco (online e fila); nulo = linha incompleta. */
export function resultadoDaLinha(linha: LinhaDescarga | null | undefined): Extract<RegistrarDescargaResultado, { ok: true }> | null {
  if (!linha?.descarga_id || !linha.descarga_codigo || !isDescargaStatus(linha.descarga_status)) return null;
  return {
    ok: true,
    id: linha.descarga_id,
    codigo: linha.descarga_codigo,
    status: linha.descarga_status,
    nc: linha.descarga_nc ? { id: linha.descarga_nc, numero: linha.descarga_nc_numero ?? null } : null,
    localizacao: isDescargaLocalizacao(linha.descarga_localizacao) ? linha.descarga_localizacao : null,
    ncLocalizacao: linha.descarga_nc_localizacao
      ? { id: linha.descarga_nc_localizacao, numero: linha.descarga_nc_localizacao_numero ?? null, nova: linha.descarga_nc_localizacao_nova === true }
      : null,
    aplicacaoId: linha.descarga_aplicacao ?? null,
    conferencia: linha.descarga_conferencia ?? [],
    replay: linha.descarga_replay === true,
  };
}

/** Parâmetros comuns ao online e à fila (sem fotos). */
export function argsDescarga(v: RegistrarDescargaValues, gps: GpsSaida | null): Record<string, unknown> {
  return {
    p_id: v.descarga_id,
    p_obra: v.obra_id,
    p_codigo: v.codigo,
    p_rodovia: v.rodovia,
    p_km: v.km,
    p_faixa: v.faixa,
    p_temperatura_c: v.temperatura_c,
    p_termometro: v.termometro_id,
    p_gps_lat: gps?.lat ?? null,
    p_gps_lng: gps?.lng ?? null,
    p_gps_precisao_m: gps?.precisaoM ?? null,
    p_gps_lido_em: gps?.lidoEm ?? null,
    p_aplicacao: v.aplicacao_id,
    p_aplicacao_trecho: v.aplicacao_nova?.trecho_id ?? null,
    p_aplicacao_motivo: v.aplicacao_nova?.motivo ?? null,
    p_aplicacao_espessura: v.aplicacao_nova?.espessura_mm ?? null,
    p_justificativa_obra: v.justificativa_obra ?? null,
    p_justificativa_km: v.justificativa_km ?? null,
    p_data_hora: v.data_hora ?? null,
    // T-272 F8 (0175): período escolhido quando o mês tem 2+; nulo = o banco decide.
    p_aplicacao_periodo: v.aplicacao_nova?.periodo_medicao_id ?? null,
    // Fatia 3 (0202): faixas da aplicação nova = as marcadas + a da descarga; aplicação existente não manda faixas.
    p_aplicacao_faixas: v.aplicacao_nova ? unirFaixas(v.aplicacao_nova.faixas ?? [], v.faixa) : null,
  };
}

/** Marca da estampa da foto da descarga (DECISÃO-81): logo da concessão da obra; sem ela, do cliente; sem as duas, o nome. */
export async function marcaDaObra(obraId: string): Promise<{ logo: LogoEstampa; concessao: string }> {
  const supabase = await createServerClient();
  const [{ data: obra }, marca] = await Promise.all([
    supabase.from("obra").select("nome, projeto_id").eq("id", obraId).maybeSingle(),
    carregarMarca(),
  ]);
  const o = obra as { nome: string; projeto_id: string } | null;
  const projeto = marca.concessoes.find((p) => p.id === o?.projeto_id);
  const concessao = projeto?.nome ?? marca.tenantNome;
  return { concessao, logo: escolherLogo({ projetoLogo: projeto?.logoUrl ?? null, clienteLogo: marca.tenantLogoUrl, concessao }) };
}

export async function registrarDescarga(
  values: RegistrarDescargaValues,
  fotos: FotosDescarga,
  gps: GpsSaida | null
): Promise<RegistrarDescargaResultado> {
  const up = await subirFotosEm("descarga", [
    ["termometro", fotos.termometro],
    ["descarga-estampa", fotos.descarga],
  ]);
  if (!up.keys) return { ok: false, error: up.error ?? MSG_REGISTRAR.padrao };
  const [keyTermometro, keyDescarga] = up.keys;
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("registrar_descarga", {
    ...argsDescarga(values, gps),
    p_foto_termometro_key: keyTermometro,
    p_foto_termometro_mime: fotos.termometro.mime,
    p_foto_descarga_key: keyDescarga,
    p_foto_descarga_mime: fotos.descarga.mime,
  });
  const r = resultadoDaLinha((Array.isArray(data) ? data[0] : data) as LinhaDescarga | null);
  if (error || !r) {
    if (error) logger.warn({ err: error }, "[descarga.registrar]");
    await apagarFoto(...up.keys);
    return { ok: false, error: mensagemErroBanco(error, MSG_REGISTRAR) };
  }
  // Replay (mesma chave já gravada): as fotos novas sobram.
  if (r.replay) await apagarFoto(...up.keys);
  return r;
}

type CargaBruta = Record<string, unknown>;
const num = (v: unknown): number => Number(v);

function paraCarga(r: CargaBruta): CargaParaDescarga {
  return {
    saidaId: String(r.saida_id),
    codigo: String(r.codigo),
    status: String(r.status),
    dataHora: String(r.data_hora),
    placa: String(r.placa),
    pesoT: num(r.peso_t),
    temperaturaSaidaC: num(r.temperatura_saida_c),
    lote: String(r.lote),
    usina: String(r.usina),
    traco: String(r.traco),
    obraId: String(r.obra_id),
    obra: String(r.obra),
    rodovia: String(r.rodovia),
    km: num(r.km),
    sentido: String(r.sentido),
    faixa: String(r.faixa),
    outraObra: r.outra_obra === true,
    jaDescarregada: r.ja_descarregada === true,
    faixaChegada: { min: num(r.faixa_min_c), max: num(r.faixa_max_c) },
  };
}

/** Consulta a carga pelo código (QR ou digitado); a conferência Luhn vem ANTES de ir ao banco. */
export async function consultarCarga(
  texto: string,
  obraId: string
): Promise<ConsultaCarga> {
  const c = conferirCodigoCarga(texto);
  if (!c.ok) return { ok: false, error: "Código inválido: confira os 8 sinais (XXXX-XXXX)." };
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("carga_para_descarga", { p_codigo: c.codigo, p_obra: obraId });
  if (error) {
    logger.warn({ err: error }, "[descarga.consultarCarga]");
    return { ok: false, error: mensagemErroBanco(error, MSG_CONSULTA) };
  }
  if (!data || typeof data !== "object") {
    // 6c (DECISÃO-92): a usina pode não ter sincronizado a saída; a tela registra como pendente (fila).
    return {
      ok: false,
      naoEncontrada: true,
      error: "A carga ainda não chegou ao servidor. A descarga fica pendente e espera a carga (até 24 h; depois o gestor confere).",
    };
  }
  return { ok: true, carga: paraCarga(data as CargaBruta) };
}

/** Resultado da consulta da carga; `naoEncontrada` = código válido sem carga no servidor (ainda). */
export type ConsultaCarga =
  | { ok: true; carga: CargaParaDescarga }
  | { ok: false; error: string; naoEncontrada?: true };

async function rpcSimples(nome: string, args: Record<string, unknown>, msgs: MensagensErroBanco): Promise<Resultado> {
  const supabase = await createServerClient();
  const { error } = await supabase.rpc(nome, args);
  if (error) {
    logger.warn({ err: error }, `[descarga.${nome}]`);
    return { ok: false, error: mensagemErroBanco(error, msgs) };
  }
  return { ok: true };
}

const MSG_FECHAR: MensagensErroBanco = {
  periodo_nao_aberto: MSG_PERIODO_NAO_ABERTO,
  checagem: "Não dá para fechar: a aplicação já está fechada, não tem descarga válida ou a área não foi informada.",
  rls: "Você não tem permissão para fechar esta aplicação (quem a abriu, o gestor ou o administrador).",
  sessao: MSG_SESSAO,
  padrao: "Falha ao fechar a aplicação.",
};
/** 0204 (P5): reabrir com justificativa. 23P01 = o criador já tem outra aplicação aberta no mesmo trecho, camada e faixas. */
const MSG_REABRIR: MensagensErroBanco = {
  periodo_nao_aberto: MSG_PERIODO_NAO_ABERTO,
  checagem: "Não dá para reabrir: a aplicação não está fechada, não veio da descarga ou falta a justificativa.",
  exclusao:
    "Não dá para reabrir: quem abriu esta aplicação já tem outra aberta no mesmo trecho e camada com as mesmas faixas. Feche a outra antes.",
  rls: "Só o gestor ou o administrador reabre a aplicação fechada.",
  sessao: MSG_SESSAO,
  padrao: "Falha ao reabrir a aplicação.",
};
const MSG_PENDENTE: MensagensErroBanco = {
  periodo_nao_aberto: MSG_PERIODO_NAO_ABERTO,
  checagem: "Não dá para decidir: este cadastro já foi decidido ou falta a justificativa.",
  duplicado: "Esta aplicação já existe. Descarte o cadastro enviado.",
  rls: "Só o gestor ou o administrador decide o cadastro manual enviado pelo campo.",
  sessao: MSG_SESSAO,
  padrao: "Falha ao decidir o cadastro.",
};
const MSG_LIGAR: MensagensErroBanco = {
  checagem: "Não dá para ligar: a carga não é desta obra, está retida/cancelada, já foi descarregada, ou a descarga não está esperando carga.",
  referencia: "Carga não encontrada. Confira o código.",
  rls: "Só o gestor ou o administrador liga a descarga à carga.",
  sessao: MSG_SESSAO,
  padrao: "Falha ao ligar a descarga. Tente de novo.",
};

/** 6b (DECISÃO-91): fecha a aplicação do dia com a área; fechada não recebe descarga. */
export async function fecharAplicacao(aplicacaoId: string, areaM2: number): Promise<Resultado> {
  return rpcSimples("fechar_aplicacao_descarga", { p_aplicacao: aplicacaoId, p_area_m2: areaM2 }, MSG_FECHAR);
}

/** 0204 (P5): o gestor ou o administrador reabre a aplicação fechada; a justificativa vai para a trilha de auditoria. */
export async function reabrirAplicacao(aplicacaoId: string, justificativa: string): Promise<Resultado> {
  return rpcSimples("reabrir_aplicacao", { p_aplicacao: aplicacaoId, p_justificativa: justificativa }, MSG_REABRIR);
}

/** 0204 (fatia 6): o gestor aceita ou descarta o cadastro manual enviado por quem não cadastra direto. */
export async function resolverAplicacaoPendente(id: string, decisao: AplicacaoPendenteDecisao, justificativa: string): Promise<Resultado> {
  return rpcSimples("resolver_aplicacao_pendente", { p_id: id, p_decisao: decisao, p_justificativa: justificativa }, MSG_PENDENTE);
}

/** Obra do cadastro pendente (para a permissão da action); nulo = não visível. */
export async function obraDaAplicacaoPendente(id: string): Promise<string | null> {
  const supabase = await createServerClient();
  const { data } = await supabase.from("aplicacao_pendente").select("obra_id").eq("id", id).maybeSingle();
  return (data as { obra_id?: string } | null)?.obra_id ?? null;
}

/** 6b: liga a descarga "carga não encontrada" à carga certa; devolve o status resultante (pode virar recusada). */
export async function ligarDescargaCarga(
  descargaId: string,
  texto: string
): Promise<{ ok: true; status: DescargaStatus } | { ok: false; error: string }> {
  const c = conferirCodigoCarga(texto);
  if (!c.ok) return { ok: false, error: "Código inválido: confira os 8 sinais (XXXX-XXXX)." };
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("ligar_descarga_carga", { p_descarga: descargaId, p_codigo: c.codigo });
  if (error || !isDescargaStatus(data)) {
    if (error) logger.warn({ err: error }, "[descarga.ligar]");
    return { ok: false, error: mensagemErroBanco(error, MSG_LIGAR) };
  }
  return { ok: true, status: data };
}

/** Obra da aplicação (para a permissão de fechar); nulo = não visível. */
export async function obraDaAplicacao(id: string): Promise<string | null> {
  const supabase = await createServerClient();
  const { data } = await supabase.from("aplicacao_cbuq").select("obra_id").eq("id", id).maybeSingle();
  return (data as { obra_id?: string } | null)?.obra_id ?? null;
}

export async function resolverConferenciaDescarga(id: string, decisao: DescargaConferenciaDecisao, justificativa: string): Promise<Resultado> {
  return rpcSimples("resolver_conferencia_descarga", { p_descarga: id, p_decisao: decisao, p_justificativa: justificativa }, MSG_CONFERENCIA);
}

export async function cancelarDescarga(id: string, motivo: string): Promise<Resultado> {
  return rpcSimples("cancelar_descarga", { p_descarga: id, p_motivo: motivo }, MSG_CANCELAR);
}

export async function encerrarRecusa(id: string, observacao: string | null): Promise<Resultado> {
  return rpcSimples("encerrar_recusa", { p_descarga: id, p_observacao: observacao }, MSG_ENCERRAR);
}

export async function indicarDestinoRecusada(id: string, foto: FotoValidada, observacao: string): Promise<Resultado> {
  const up = await subirFoto("retorno", foto, "descarga");
  if (!up.key) return { ok: false, error: up.error ?? MSG_DESTINO.padrao };
  const r = await rpcSimples(
    "indicar_destino_recusada",
    { p_descarga: id, p_foto_key: up.key, p_foto_mime: foto.mime, p_observacao: observacao },
    MSG_DESTINO
  );
  if (!r.ok) await apagarFoto(up.key);
  return r;
}

// ---------------------------------------------------------------------------- leituras da tela (RLS)

/** Obra da descarga (para a permissão da action); nulo = não visível. */
export async function obraDaDescarga(id: string): Promise<string | null> {
  const supabase = await createServerClient();
  const { data } = await supabase.from("descarga_carga").select("obra_id").eq("id", id).maybeSingle();
  return (data as { obra_id?: string } | null)?.obra_id ?? null;
}

export async function listTrechosDaObra(obraId: string): Promise<TrechoOpcao[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("trecho")
    .select("id, rodovia, km_inicial, km_final")
    .eq("obra_id", obraId)
    .is("excluido_em", null)
    .order("rodovia")
    .order("km_inicial");
  if (error) {
    logger.warn({ err: error }, "[descarga.listTrechosDaObra]");
    return [];
  }
  return ((data ?? []) as { id: string; rodovia: string; km_inicial: number | string; km_final: number | string | null }[]).map((t) => {
    const ini = Number(t.km_inicial);
    const fim = t.km_final === null ? null : Number(t.km_final);
    return {
      id: t.id,
      rodovia: t.rodovia,
      kmInicial: ini,
      kmFinal: fim,
      rotulo: `${t.rodovia} km ${formatKm(ini)}${fim === null ? "" : ` a ${formatKm(fim)}`}`,
    };
  });
}

type Um<T> = T | T[] | null;
const primeiro = <T>(v: Um<T> | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));

/** Aplicações abertas HOJE (dia de Brasília, passado pelo chamador) na obra, abertas pela descarga. */
/**
 * Aplicações por descarga ainda abertas na obra: do dia (`modo = "dia"`, recebem descarga) ou de dias
 * anteriores (`"anteriores"`, 6c/DECISÃO-92: não fecham sozinhas e aparecem em destaque para fechar).
 */
async function listAbertasPorDescarga(obraId: string, dia: string, modo: "dia" | "anteriores" | "todas"): Promise<AplicacaoAberta[]> {
  const supabase = await createServerClient();
  const base = supabase
    .from("aplicacao_cbuq")
    .select("id, data_aplicacao, criado_em, trecho_id, motivo_aplicacao, espessura_mm, quantidade_t, camada_pavimento, faixas, criado_por, trecho:trecho(rodovia, km_inicial, km_final)")
    .eq("obra_id", obraId)
    .eq("por_descarga", true)
    .is("fechada_em", null)
    .is("excluido_em", null)
    .in("status", ["rascunho", "em_execucao"]);
  const filtrada = modo === "todas" ? base : modo === "dia" ? base.eq("data_aplicacao", dia) : base.lt("data_aplicacao", dia);
  const { data, error } = await filtrada.order("data_aplicacao").order("criado_em");
  if (error) {
    logger.warn({ err: error }, `[descarga.listAbertasPorDescarga:${modo}]`);
    return [];
  }
  type Bruta = {
    id: string; data_aplicacao: string; criado_em: string; trecho_id: string; motivo_aplicacao: string; espessura_mm: number | string;
    quantidade_t: number | string; camada_pavimento: string | null; faixas: string[] | null; criado_por: string | null; trecho: Um<{ rodovia: string; km_inicial: number | string; km_final: number | string | null }>;
  };
  return ((data ?? []) as Bruta[]).map((a) => {
    const t = primeiro(a.trecho);
    return {
      id: a.id,
      trechoId: a.trecho_id,
      trecho: t ? `${t.rodovia} km ${formatKm(Number(t.km_inicial))}` : "—",
      motivo: a.motivo_aplicacao,
      espessuraMm: Number(a.espessura_mm),
      quantidadeT: Number(a.quantidade_t),
      camada: a.camada_pavimento,
      faixas: a.faixas ?? [],
      criadoPor: a.criado_por,
      data: a.data_aplicacao,
      abertaEm: a.criado_em,
    };
  });
}

/** Aplicações abertas HOJE (dia de Brasília, passado pelo chamador) na obra, abertas pela descarga. */
export async function listAplicacoesAbertas(obraId: string, dia: string): Promise<AplicacaoAberta[]> {
  return listAbertasPorDescarga(obraId, dia, "dia");
}

/** Fatia 4 (DECISÃO-223): TODAS as abertas pela descarga na obra, de qualquer dia (aviso de aplicação esquecida do gestor). */
export async function listAplicacoesAbertasDaObra(obraId: string): Promise<AplicacaoAberta[]> {
  return listAbertasPorDescarga(obraId, "", "todas");
}

/** Fatia 2: trecho, motivo e espessura da última aplicação que este apontador abriu pela descarga (aberta ou não). */
export async function ultimoUsoDoApontador(obraId: string, usuarioId: string): Promise<UltimoUsoAplicacao | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("aplicacao_cbuq")
    .select("trecho_id, motivo_aplicacao, espessura_mm")
    .eq("obra_id", obraId)
    .eq("por_descarga", true)
    .eq("criado_por", usuarioId)
    .is("excluido_em", null)
    .order("criado_em", { ascending: false })
    .limit(1);
  if (error) {
    logger.warn({ err: error }, "[descarga.ultimoUsoDoApontador]");
    return null;
  }
  const u = (data ?? [])[0] as { trecho_id: string; motivo_aplicacao: string; espessura_mm: number | string } | undefined;
  return u ? { trechoId: u.trecho_id, motivo: u.motivo_aplicacao, espessuraMm: Number(u.espessura_mm) } : null;
}

/** 6c (DECISÃO-92): abertas pela descarga em dias ANTERIORES a `dia` e ainda não fechadas. */
export async function listAplicacoesParaFechar(obraId: string, dia: string): Promise<AplicacaoAberta[]> {
  return listAbertasPorDescarga(obraId, dia, "anteriores");
}

const DESCARGA_SELECT = `id, codigo, status, data_hora, rodovia, km, faixa, temperatura_c, localizacao, outra_obra, km_fora_trecho,
  aplicacao_id, conferencia_motivos, conferencia_status, fotos_pendentes, recusa_destino, recusa_encerrada_em`;

type DescargaBruta = {
  id: string; codigo: string; status: string; data_hora: string; rodovia: string; km: number | string; faixa: string;
  temperatura_c: number | string; localizacao: string | null; outra_obra: boolean; km_fora_trecho: boolean;
  aplicacao_id: string | null; conferencia_motivos: string[] | null; conferencia_status: string | null;
  fotos_pendentes: boolean; recusa_destino: string | null; recusa_encerrada_em: string | null;
};

function paraRow(r: DescargaBruta): DescargaRow {
  return {
    id: r.id,
    codigo: r.codigo,
    status: isDescargaStatus(r.status) ? r.status : "registrada",
    dataHora: r.data_hora,
    rodovia: r.rodovia,
    km: Number(r.km),
    faixa: r.faixa,
    temperaturaC: Number(r.temperatura_c),
    localizacao: isDescargaLocalizacao(r.localizacao) ? r.localizacao : null,
    outraObra: r.outra_obra,
    kmForaTrecho: r.km_fora_trecho,
    aplicacaoId: r.aplicacao_id,
    conferenciaMotivos: r.conferencia_motivos ?? [],
    conferenciaStatus: r.conferencia_status === "pendente" || r.conferencia_status === "aceita" || r.conferencia_status === "cancelada" ? r.conferencia_status : null,
    fotosPendentes: r.fotos_pendentes,
    recusaDestino: r.recusa_destino,
    recusaEncerrada: r.recusa_encerrada_em !== null,
  };
}

/** Descargas da obra a partir de `desdeIso` (início do dia de Brasília, calculado pelo chamador). */
export async function listDescargasDesde(obraId: string, desdeIso: string, limite = 200): Promise<DescargaRow[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("descarga_carga")
    .select(DESCARGA_SELECT)
    .eq("obra_id", obraId)
    .gte("data_hora", desdeIso)
    .order("data_hora", { ascending: false })
    .limit(limite);
  if (error) {
    logger.warn({ err: error }, "[descarga.listDescargasDesde]");
    return [];
  }
  return ((data ?? []) as DescargaBruta[]).map(paraRow);
}

/** O que o gestor precisa tratar: pendência de conferência aberta ou recusa na pista ainda não encerrada. */
export async function listPendenciasDescarga(obraId: string): Promise<DescargaRow[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("descarga_carga")
    .select(DESCARGA_SELECT)
    .eq("obra_id", obraId)
    .or("conferencia_status.eq.pendente,and(status.eq.recusada_pista,recusa_encerrada_em.is.null)")
    .order("data_hora", { ascending: false })
    .limit(200);
  if (error) {
    logger.warn({ err: error }, "[descarga.listPendenciasDescarga]");
    return [];
  }
  return ((data ?? []) as DescargaBruta[]).map(paraRow);
}

const DETALHE_SELECT = `${DESCARGA_SELECT}, temperatura_min_c, temperatura_max_c, localizacao_imprecisa, justificativa_obra,
  justificativa_km, gps_lat, gps_lng, gps_precisao_m, gps_distancia_m, anonimizada_em, conferencia_justificativa, recusa_observacao,
  motivo_cancelamento, obra_id, nc_id, nc_localizacao_id, foto_termometro_key, foto_descarga_key, recusa_foto_key`;

/** Detalhe da descarga (6b, DECISÃO-91): dados + fotos (termômetro, estampada, retorno). */
export interface DescargaDetalhe extends DescargaRow {
  obraId: string;
  faixaChegada: { min: number; max: number } | null;
  localizacaoImprecisa: boolean;
  justificativaObra: string | null;
  justificativaKm: string | null;
  gps: { lat: number; lng: number; precisaoM: number; distanciaM: number | null } | null;
  /** Localização apagada pelo prazo de guarda do cliente (0256). */
  anonimizadaEm: string | null;
  conferenciaJustificativa: string | null;
  recusaObservacao: string | null;
  motivoCancelamento: string | null;
  ncId: string | null;
  ncLocalizacaoId: string | null;
  fotos: { termometro: string | null; descarga: string | null; retorno: string | null };
}

type DetalheBruto = DescargaBruta & {
  temperatura_min_c: number | string | null; temperatura_max_c: number | string | null; localizacao_imprecisa: boolean;
  justificativa_obra: string | null; justificativa_km: string | null; gps_lat: number | string | null; gps_lng: number | string | null;
  gps_precisao_m: number | string | null; gps_distancia_m: number | string | null; anonimizada_em: string | null; conferencia_justificativa: string | null;
  recusa_observacao: string | null; motivo_cancelamento: string | null; obra_id: string; nc_id: string | null;
  nc_localizacao_id: string | null; foto_termometro_key: string | null; foto_descarga_key: string | null; recusa_foto_key: string | null;
};

const numOuNulo = (v: number | string | null): number | null => (v === null ? null : Number(v));

/**
 * Lê a descarga sob RLS e SÓ DEPOIS assina as fotos (URL pré-assinada de 10 min); quem não vê a descarga recebe
 * nulo e nenhuma URL. Sem original da foto (DECISÃO-87 D14).
 */
export async function getDescarga(id: string): Promise<DescargaDetalhe | null> {
  const supabase = await createServerClient();
  const { data } = await supabase.from("descarga_carga").select(DETALHE_SELECT).eq("id", id).maybeSingle();
  const r = data as DetalheBruto | null;
  if (!r) return null;
  const [termometro, descarga, retorno] = await Promise.all([
    urlFoto(supabase, r.foto_termometro_key),
    urlFoto(supabase, r.foto_descarga_key),
    urlFoto(supabase, r.recusa_foto_key),
  ]);
  const min = numOuNulo(r.temperatura_min_c);
  const max = numOuNulo(r.temperatura_max_c);
  const lat = numOuNulo(r.gps_lat);
  const lng = numOuNulo(r.gps_lng);
  const prec = numOuNulo(r.gps_precisao_m);
  return {
    ...paraRow(r),
    obraId: r.obra_id,
    faixaChegada: min === null || max === null ? null : { min, max },
    localizacaoImprecisa: r.localizacao_imprecisa,
    justificativaObra: r.justificativa_obra,
    justificativaKm: r.justificativa_km,
    gps: lat === null || lng === null || prec === null ? null : { lat, lng, precisaoM: prec, distanciaM: numOuNulo(r.gps_distancia_m) },
    anonimizadaEm: r.anonimizada_em,
    conferenciaJustificativa: r.conferencia_justificativa,
    recusaObservacao: r.recusa_observacao,
    motivoCancelamento: r.motivo_cancelamento,
    ncId: r.nc_id,
    ncLocalizacaoId: r.nc_localizacao_id,
    fotos: { termometro, descarga, retorno },
  };
}

// ---------------------------------------------------------------------------- 0204: cargas recusadas e cadastros pendentes

/**
 * P7 (dono): carga recusada na pista aparece na tela da aplicação SÓ para leitura, com o motivo e SEM somar tonelada.
 * A linha da recusada não tem `aplicacao_id`, então a leitura é derivada: mesma obra, mesma rodovia, km dentro do trecho,
 * faixa entre as da aplicação (se ela tem faixas) e chegada no dia da aplicação (dia de Brasília).
 */
export interface CargaRecusadaDaAplicacao {
  id: string;
  codigo: string;
  dataHora: string;
  km: number;
  faixa: string;
  temperaturaC: number;
  faixaChegada: { min: number; max: number } | null;
  observacao: string | null;
}

export async function listCargasRecusadasDaAplicacao(a: {
  obraId: string;
  rodovia: string;
  kmInicial: number;
  kmFinal: number;
  faixas: readonly string[];
  dia: string;
}): Promise<CargaRecusadaDaAplicacao[]> {
  const inicio = new Date(`${a.dia}T00:00:00-03:00`);
  if (Number.isNaN(inicio.getTime())) return [];
  const fim = new Date(inicio.getTime() + 24 * 3600 * 1000);
  const supabase = await createServerClient();
  let q = supabase
    .from("descarga_carga")
    .select("id, codigo, data_hora, km, faixa, temperatura_c, temperatura_min_c, temperatura_max_c, recusa_observacao")
    .eq("obra_id", a.obraId)
    .eq("status", "recusada_pista")
    .eq("rodovia", a.rodovia)
    .gte("km", a.kmInicial)
    .lte("km", a.kmFinal)
    .gte("data_hora", inicio.toISOString())
    .lt("data_hora", fim.toISOString());
  if (a.faixas.length > 0) q = q.in("faixa", [...a.faixas]);
  const { data, error } = await q.order("data_hora");
  if (error) {
    logger.warn({ err: error }, "[descarga.listCargasRecusadasDaAplicacao]");
    return [];
  }
  type Bruta = {
    id: string; codigo: string; data_hora: string; km: number | string; faixa: string; temperatura_c: number | string;
    temperatura_min_c: number | string | null; temperatura_max_c: number | string | null; recusa_observacao: string | null;
  };
  return ((data ?? []) as Bruta[]).map((r) => {
    const min = numOuNulo(r.temperatura_min_c);
    const max = numOuNulo(r.temperatura_max_c);
    return {
      id: r.id,
      codigo: r.codigo,
      dataHora: r.data_hora,
      km: Number(r.km),
      faixa: r.faixa,
      temperaturaC: Number(r.temperatura_c),
      faixaChegada: min === null || max === null ? null : { min, max },
      observacao: r.recusa_observacao,
    };
  });
}

/** Fatia 6: cadastro manual enviado por quem não cadastra direto, esperando a decisão do gestor (RLS: o gestor vê todos da obra; o autor, os seus). */
export interface AplicacaoPendente {
  id: string;
  criadoPor: string;
  criadoEm: string;
  status: "pendente" | "aceita" | "descartada";
  justificativa: string | null;
  rodovia: string | null;
  kmInicial: number | null;
  kmFinal: number | null;
  dataAplicacao: string | null;
  motivo: string | null;
  espessuraMm: number | null;
  areaM2: number | null;
  quantidadeT: number | null;
}

type PendenteBruto = {
  id: string; criado_por: string; criado_em: string; status: AplicacaoPendente["status"]; justificativa: string | null;
  payload: { trecho?: Record<string, unknown>; aplicacao?: Record<string, unknown> } | null;
};

const numOuNuloAny = (v: unknown): number | null => (v === null || v === undefined || v === "" || Number.isNaN(Number(v)) ? null : Number(v));
const textoOuNulo = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

export async function listAplicacoesPendentes(obraId: string, soAbertas: boolean): Promise<AplicacaoPendente[]> {
  const supabase = await createServerClient();
  let q = supabase.from("aplicacao_pendente").select("id, criado_por, criado_em, status, justificativa, payload").eq("obra_id", obraId);
  if (soAbertas) q = q.eq("status", "pendente");
  const { data, error } = await q.order("criado_em", { ascending: false }).limit(100);
  if (error) {
    logger.warn({ err: error }, "[descarga.listAplicacoesPendentes]");
    return [];
  }
  return ((data ?? []) as PendenteBruto[]).map((r) => ({
    id: r.id,
    criadoPor: r.criado_por,
    criadoEm: r.criado_em,
    status: r.status,
    justificativa: r.justificativa,
    rodovia: textoOuNulo(r.payload?.trecho?.rodovia),
    kmInicial: numOuNuloAny(r.payload?.trecho?.km_inicial),
    kmFinal: numOuNuloAny(r.payload?.trecho?.km_final),
    dataAplicacao: textoOuNulo(r.payload?.aplicacao?.data_aplicacao),
    motivo: textoOuNulo(r.payload?.aplicacao?.motivo_aplicacao),
    espessuraMm: numOuNuloAny(r.payload?.aplicacao?.espessura_mm),
    areaM2: numOuNuloAny(r.payload?.aplicacao?.area_m2),
    quantidadeT: numOuNuloAny(r.payload?.aplicacao?.quantidade_t),
  }));
}
