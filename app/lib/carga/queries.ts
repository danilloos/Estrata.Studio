import "server-only";

import { logger } from "@/lib/logger";
import { mensagemErroBanco, type MensagensErroBanco } from "@/lib/db/erro";
import { createServerClient } from "@/lib/supabase-server";
import { createAdminClient } from "@/lib/supabase-admin";
import { ipDoCliente, tentativaBloqueada } from "@/lib/neon/tentativas";
import { resolveTenantId } from "@/lib/tenant";
import { requireUser } from "@/lib/auth";
import { conferirCodigoCarga, gerarCodigoCarga } from "@/lib/domain/carga/codigo";
import { hojeLocal } from "@/lib/domain/format";
import { escolherLogo, type LogoEstampa } from "@/lib/domain/carga/estampa";
import { carregarMarca } from "@/lib/obra/marca_queries";
import {
  CANDIDATOS_CODIGO,
  isConferenciaMotivo,
  isConferenciaStatus,
  isLocalizacaoStatus,
  isSaidaStatus,
  type ConferenciaDecisao,
  type LocalizacaoStatus,
  type SaidaStatus,
} from "./status";
import type { GpsSaida, RegistrarSaidaValues, SaidaRow, TicketCargaDados } from "./schema";

/**
 * Saída de carga (T-250 fatia 4a, DECISÃO-78/79). Toda escrita pelas funções da
 * migration 0138, que conferem papel, lote aberto, termômetro vigente, ticket único
 * e temperatura (carga retida + NC). Erros pelo SQLSTATE (`mensagemErroBanco`).
 * Fotos (leitura do termômetro, destino da retida) no bucket `campo-fotos`, em
 * `<cliente>/saida/<uuid>/...`; a URL só sai depois de ler a linha sob RLS.
 */

const BUCKET = "campo-fotos";
const EXT_POR_MIME: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const MSG_SESSAO = "Não foi possível confirmar sua sessão. Atualize a página; se continuar, saia e entre novamente.";

const MSG_REGISTRAR: MensagensErroBanco = {
  duplicado: "Ticket da balança já usado em outra saída desta usina. Confira o número.",
  referencia: "Termômetro sem calibração vigente, caminhão inativo ou obra que a usina não atende. Confira e tente de novo.",
  checagem:
    "Saída recusada: confira se o lote está aberto, o caminhão tem as 3 fotos e motorista, a foto do caminhão foi tirada, a rodovia é da obra e as justificativas exigidas (peso acima da capacidade, empreiteira não habilitada).",
  rls: "Você não tem permissão para registrar saída neste lote.",
  sessao: MSG_SESSAO,
  // Inclui a colisão do código da carga (40001, classe "outro"): basta gravar de novo.
  padrao: "Falha ao registrar a saída. Tente de novo.",
};
const MSG_CANCELAR: MensagensErroBanco = {
  checagem:
    "Não dá para cancelar: a carga está retida, já foi cancelada ou já tem descarga — ou o lote está fechado (reabra o lote antes).",
  rls: "Você não tem permissão para cancelar esta saída.",
  sessao: MSG_SESSAO,
  padrao: "Falha ao cancelar a saída.",
};
const MSG_DESTINO: MensagensErroBanco = {
  checagem: "Só carga retida sem destino informado recebe destino (foto e observação obrigatórias).",
  rls: "Você não tem permissão para indicar o destino desta carga.",
  sessao: MSG_SESSAO,
  padrao: "Falha ao informar o destino.",
};
const MSG_ENCERRAR: MensagensErroBanco = {
  checagem: "A retenção só se encerra depois que o fiscal informa o destino (e uma vez só).",
  rls: "Só o gestor ou o administrador encerra a retenção.",
  sessao: MSG_SESSAO,
  padrao: "Falha ao encerrar a retenção.",
};

export type Resultado = { ok: true; error?: undefined } | { ok: false; error: string };
export interface FotoValidada {
  file: File;
  mime: string;
}

type Cliente = Awaited<ReturnType<typeof createServerClient>>;
const MSG_UPLOAD = "Falha no upload da foto. Confira a conexão e tente de novo.";

/** Cliente e pasta do cliente, resolvidos UMA vez por envio (DECISÃO-84). */
async function pastaDoCliente(): Promise<{ supabase: Cliente; tenantId: string } | null> {
  const supabase = await createServerClient();
  const user = await requireUser();
  const tenantId = await resolveTenantId(supabase, user.id);
  return tenantId ? { supabase, tenantId } : null;
}

/** Pasta das fotos no bucket, por fluxo: saída (4a/4b) e descarga (T-250 6); o banco confere o prefixo. */
export type PastaFoto = "saida" | "descarga";

/**
 * Sobe a foto em `<cliente>/<pasta>/<uuid>/<nome>-<ts>.<ext>`; devolve a chave. `upsert: true` porque a
 * chave tem UUID novo: o HEAD de conferência antes do PUT nunca acharia nada (DECISÃO-84, −1 ida e volta).
 */
async function putFoto(c: { supabase: Cliente; tenantId: string }, nome: string, foto: FotoValidada, pasta: PastaFoto = "saida") {
  const ext = EXT_POR_MIME[foto.mime] ?? "jpg";
  const key = `${c.tenantId}/${pasta}/${crypto.randomUUID()}/${nome}-${Date.now()}.${ext}`;
  const { error } = await c.supabase.storage
    .from(BUCKET)
    .upload(key, foto.file, { cacheControl: "3600", upsert: true, contentType: foto.mime });
  if (error) logger.warn({ err: error }, "[carga.subirFoto]");
  return { key, ok: !error };
}

export async function subirFoto(nome: string, foto: FotoValidada, pasta: PastaFoto = "saida"): Promise<{ key?: string; error?: string }> {
  const c = await pastaDoCliente();
  if (!c) return { error: MSG_SESSAO };
  const up = await putFoto(c, nome, foto, pasta);
  return up.ok ? { key: up.key } : { error: MSG_UPLOAD };
}

/**
 * Sobe várias fotos EM PARALELO numa pasta (cliente resolvido uma vez); se alguma falhar, apaga as que
 * subiram. Devolve as chaves na ordem pedida. Usado pela saída e pela descarga (T-250 6, SEC-2).
 */
export async function subirFotosEm(pasta: PastaFoto, fotos: readonly (readonly [string, FotoValidada])[]): Promise<{ keys?: string[]; error?: string }> {
  const c = await pastaDoCliente();
  if (!c) return { error: MSG_SESSAO };
  const ups = await Promise.all(fotos.map(([nome, foto]) => putFoto(c, nome, foto, pasta)));
  if (ups.some((u) => !u.ok)) {
    await apagarFoto(...ups.filter((u) => u.ok).map((u) => u.key));
    return { error: MSG_UPLOAD };
  }
  return { keys: ups.map((u) => u.key) };
}

export async function apagarFoto(...keys: string[]): Promise<void> {
  if (keys.length === 0) return;
  const supabase = await createServerClient();
  const { error } = await supabase.storage.from(BUCKET).remove(keys);
  if (error) logger.warn({ err: error }, "[carga.apagarFoto] objeto órfão");
}

/**
 * Fotos da saída: leitura do termômetro (4a) e caminhão COM estampa (4b). T-260 (DECISÃO-87 D14): a original
 * sem estampa não é mais enviada nem guardada.
 */
export interface FotosSaida {
  termometro: FotoValidada;
  caminhao: FotoValidada;
}

export interface NcLocalizacao {
  id: string;
  numero: string | null;
  /** true = esta carga abriu a NC do lote; false = entrou como ocorrência. */
  nova: boolean;
}

export type RegistrarResultado =
  | {
      ok: true; id: string; codigo: string; status: SaidaStatus; ncId: string | null; ncNumero: string | null;
      localizacao: LocalizacaoStatus | null; ncLocalizacao: NcLocalizacao | null;
    }
  | { ok: false; error: string };

/**
 * Sobe as 2 fotos EM PARALELO (DECISÃO-84: em série custava 6–8 s); se alguma falhar, apaga as que
 * subiram. Usado também pelo envio das fotos da saída feita sem internet (fatia 5).
 */
export async function subirFotos(fotos: FotosSaida): Promise<{ keys?: [string, string]; error?: string }> {
  const up = await subirFotosEm("saida", [
    ["termometro", fotos.termometro],
    ["caminhao-estampa", fotos.caminhao],
  ]);
  return up.keys ? { keys: up.keys as [string, string] } : { error: up.error };
}

type LinhaRegistro = {
  saida_id?: string; saida_codigo?: string; saida_status?: string; saida_nc?: string | null; saida_nc_numero?: string | null;
  saida_localizacao?: string | null; saida_nc_localizacao?: string | null; saida_nc_localizacao_numero?: string | null;
  saida_nc_localizacao_nova?: boolean | null;
};

export async function registrarSaida(values: RegistrarSaidaValues, fotos: FotosSaida, gps: GpsSaida | null): Promise<RegistrarResultado> {
  const up = await subirFotos(fotos);
  if (!up.keys) return { ok: false, error: up.error ?? MSG_REGISTRAR.padrao };
  const [keyTermometro, keyCaminhao] = up.keys;
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("registrar_saida", {
    p_lote: values.lote_id,
    p_caminhao: values.caminhao_id,
    p_obra: values.obra_id,
    p_rodovia: values.rodovia,
    p_km: values.km,
    p_sentido: values.sentido,
    p_faixa: values.faixa,
    p_peso_t: values.peso_t,
    p_temperatura_c: values.temperatura_c,
    p_termometro: values.termometro_id,
    p_foto_termometro_key: keyTermometro,
    p_foto_termometro_mime: fotos.termometro.mime,
    p_ticket_balanca: values.ticket_balanca,
    // 5b: o código do celular vem 1º (é o que a fila reusaria); os demais são reserva gerada aqui.
    p_codigos: [
      ...(values.codigo ? [values.codigo] : []),
      ...Array.from({ length: CANDIDATOS_CODIGO - (values.codigo ? 1 : 0) }, () => gerarCodigoCarga()),
    ],
    p_id: values.saida_id ?? null,
    p_motorista_nome: values.motorista_nome ?? null,
    p_motorista_whatsapp: values.motorista_whatsapp ?? null,
    p_justificativa_peso: values.justificativa_peso ?? null,
    p_justificativa_empreiteira: values.justificativa_empreiteira ?? null,
    // 4b: leitura crua do celular; o banco calcula a distância até a usina.
    p_gps_lat: gps?.lat ?? null,
    p_gps_lng: gps?.lng ?? null,
    p_gps_precisao_m: gps?.precisaoM ?? null,
    // DECISÃO-84: horário da leitura (a tela reaproveita a leitura de até 2 min).
    p_gps_lido_em: gps?.lidoEm ?? null,
    p_foto_caminhao_key: keyCaminhao,
    p_foto_caminhao_mime: fotos.caminhao.mime,
  });
  const linha = (Array.isArray(data) ? data[0] : data) as LinhaRegistro | null | undefined;
  if (error || !linha?.saida_id || !linha.saida_codigo || !isSaidaStatus(linha.saida_status ?? "")) {
    if (error) logger.warn({ err: error }, "[carga.registrarSaida]");
    await apagarFoto(...up.keys);
    return { ok: false, error: mensagemErroBanco(error, MSG_REGISTRAR) };
  }
  return {
    ok: true,
    id: linha.saida_id,
    codigo: linha.saida_codigo,
    status: linha.saida_status as SaidaStatus,
    ncId: linha.saida_nc ?? null,
    ncNumero: linha.saida_nc_numero ?? null,
    localizacao: isLocalizacaoStatus(linha.saida_localizacao) ? linha.saida_localizacao : null,
    ncLocalizacao: linha.saida_nc_localizacao
      ? { id: linha.saida_nc_localizacao, numero: linha.saida_nc_localizacao_numero ?? null, nova: linha.saida_nc_localizacao_nova === true }
      : null,
  };
}

async function rpcSimples(nome: string, args: Record<string, unknown>, msgs: MensagensErroBanco): Promise<Resultado> {
  const supabase = await createServerClient();
  const { error } = await supabase.rpc(nome, args);
  if (error) {
    logger.warn({ err: error }, `[carga.${nome}]`);
    return { ok: false, error: mensagemErroBanco(error, msgs) };
  }
  return { ok: true };
}

export async function cancelarSaida(saidaId: string, motivo: string): Promise<Resultado> {
  return rpcSimples("cancelar_saida", { p_saida: saidaId, p_motivo: motivo }, MSG_CANCELAR);
}

export async function indicarDestinoRetida(saidaId: string, foto: FotoValidada, observacao: string): Promise<Resultado> {
  const up = await subirFoto("destino", foto);
  if (!up.key) return { ok: false, error: up.error ?? MSG_DESTINO.padrao };
  const r = await rpcSimples(
    "indicar_destino_retida",
    { p_saida: saidaId, p_foto_key: up.key, p_foto_mime: foto.mime, p_observacao: observacao },
    MSG_DESTINO
  );
  if (!r.ok) await apagarFoto(up.key);
  return r;
}

export async function encerrarRetencao(saidaId: string, observacao: string | null): Promise<Resultado> {
  return rpcSimples("encerrar_retencao", { p_saida: saidaId, p_observacao: observacao }, MSG_ENCERRAR);
}

const MSG_CONFERENCIA: MensagensErroBanco = {
  checagem: "Não dá para resolver: a saída não tem pendência aberta, falta a justificativa, ou a carga está retida/descarregada (não cancela).",
  rls: "Só o gestor ou o administrador resolve a pendência de conferência.",
  sessao: MSG_SESSAO,
  padrao: "Falha ao resolver a pendência.",
};

/** Pendência de conferência da saída feita sem internet (DECISÃO-83): aceitar com justificativa ou cancelar. */
export async function resolverConferencia(saidaId: string, decisao: ConferenciaDecisao, justificativa: string): Promise<Resultado> {
  return rpcSimples(
    "resolver_conferencia_saida",
    { p_saida: saidaId, p_decisao: decisao, p_justificativa: justificativa },
    MSG_CONFERENCIA
  );
}

export interface FaixaTemperatura {
  obraId: string;
  minC: number;
  maxC: number;
}

/** Faixa de temperatura por obra de destino do lote — vai para a cópia local do celular (fatia 5). */
export async function listFaixasTemperatura(loteId: string): Promise<FaixaTemperatura[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("faixas_temperatura_lote", { p_lote: loteId });
  if (error) {
    logger.warn({ err: error }, "[carga.listFaixasTemperatura]");
    return [];
  }
  return ((data ?? []) as { obra_id: string; min_c: number | string; max_c: number | string }[]).map((f) => ({
    obraId: f.obra_id, minC: Number(f.min_c), maxC: Number(f.max_c),
  }));
}

/** Saídas da usina com pendência de conferência aberta (aviso no /saidas para fiscal e gestor). */
export async function listPendenciasConferencia(usinaId: string): Promise<SaidaRow[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("saida_carga")
    .select(SAIDA_SELECT)
    .eq("usina_id", usinaId)
    .eq("conferencia_status", "pendente")
    .order("data_hora", { ascending: false })
    .limit(100);
  if (error) {
    logger.warn({ err: error }, "[carga.listPendenciasConferencia]");
    return [];
  }
  return ((data ?? []) as unknown as SaidaBruta[]).map(paraSaidaRow);
}

// ----------------------------------------------------------------------------
// Leituras (RLS)
// ----------------------------------------------------------------------------

type Um<T> = T | T[] | null;
const primeiro = <T>(v: Um<T> | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));

/** Usina do lote ou da saída (a action confere a permissão por usina). */
export async function usinaDe(tabela: "lote_usinagem" | "saida_carga", id: string): Promise<string | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.from(tabela).select("usina_id").eq("id", id).maybeSingle();
  if (error) logger.warn({ err: error }, "[carga.usinaDe]");
  return (data as { usina_id?: string } | null)?.usina_id ?? null;
}

export interface UsinaOpcao {
  id: string;
  nome: string;
  codigo: string;
}

/** Usinas com código que o usuário enxerga (a página filtra por `podeRegistrarSaida`). */
export async function listUsinasComCodigo(): Promise<UsinaOpcao[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("usina")
    .select("id, nome, codigo")
    .not("codigo", "is", null)
    .order("nome", { ascending: true });
  if (error) {
    logger.warn({ err: error }, "[carga.listUsinasComCodigo]");
    return [];
  }
  return (data ?? []) as UsinaOpcao[];
}

export interface LoteAberto {
  id: string;
  codigo: string;
  traco: string;
  quantidadeT: number;
}

export async function listLotesAbertos(usinaId: string): Promise<LoteAberto[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("lote_usinagem")
    .select("id, codigo, quantidade_usinada_t, dosagem:projeto_dosagem(numero, tipo_ligante)")
    .eq("usina_id", usinaId)
    .is("obra_id", null)
    .is("fechado_em", null)
    .order("aberto_em", { ascending: false });
  if (error) {
    logger.warn({ err: error }, "[carga.listLotesAbertos]");
    return [];
  }
  type Bruto = { id: string; codigo: string; quantidade_usinada_t: number | string; dosagem: Um<{ numero: string; tipo_ligante: string }> };
  return ((data ?? []) as unknown as Bruto[]).map((r) => {
    const d = primeiro(r.dosagem);
    return { id: r.id, codigo: r.codigo, traco: d ? `${d.numero} · ${d.tipo_ligante}` : "—", quantidadeT: Number(r.quantidade_usinada_t) };
  });
}

export interface ObraDestino {
  id: string;
  nome: string;
  trechos: { rodovia: string; kmInicial: number; kmFinal: number }[];
  /** 4b (DECISÃO-81): logo da estampa = concessão (projeto) da obra > cliente > nome da concessão. */
  logo: LogoEstampa;
  /** Nome da concessão: texto da estampa quando a logo não puder ser desenhada. */
  concessao: string;
}

type ObraBruta = { id: string; nome: string; projeto_id: string };

/**
 * Obras atendidas pela usina, os trechos (rodovia, km) de cada uma e a logo da estampa.
 * Logo e nomes pela marca do cliente (`carregarMarca`, SEC-2: sem reler tenant/projeto aqui).
 */
export async function listObrasDestino(usinaId: string): Promise<ObraDestino[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("usina_obra")
    .select("obra:obra_id(id, nome, projeto_id)")
    .eq("usina_id", usinaId);
  if (error) {
    logger.warn({ err: error }, "[carga.listObrasDestino]");
    return [];
  }
  const obras = ((data ?? []) as unknown as { obra: Um<ObraBruta> }[])
    .map((v) => primeiro(v.obra))
    .filter((o): o is ObraBruta => !!o);
  if (obras.length === 0) return [];
  const [{ data: tr, error: trErr }, marca] = await Promise.all([
    supabase
      .from("trecho")
      .select("obra_id, rodovia, km_inicial, km_final")
      .in("obra_id", obras.map((o) => o.id))
      .is("excluido_em", null),
    carregarMarca(),
  ]);
  if (trErr) logger.warn({ err: trErr }, "[carga.listObrasDestino] trechos");
  type T = { obra_id: string; rodovia: string; km_inicial: number | string; km_final: number | string | null };
  const trechos = (tr ?? []) as T[];
  const concessoes = new Map(marca.concessoes.map((c) => [c.id, c]));
  return obras.map((o) => {
    const projeto = concessoes.get(o.projeto_id);
    const concessao = projeto?.nome ?? marca.tenantNome;
    return {
      id: o.id,
      nome: o.nome,
      concessao,
      logo: escolherLogo({ projetoLogo: projeto?.logoUrl ?? null, clienteLogo: marca.tenantLogoUrl, concessao }),
      trechos: trechos
        .filter((t) => t.obra_id === o.id)
        .map((t) => ({ rodovia: t.rodovia, kmInicial: Number(t.km_inicial), kmFinal: Number(t.km_final ?? t.km_inicial) })),
    };
  });
}

/**
 * Pares `obra:empreiteira` com habilitação vigente hoje (Brasília), para a tela pedir a
 * justificativa antes de gravar (DECISÃO-75); a função do banco confere de novo.
 */
export async function listHabilitacoesVigentes(obraIds: string[]): Promise<string[]> {
  if (obraIds.length === 0) return [];
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("obra_empreiteira")
    .select("obra_id, empreiteira_id, data_inicio, data_fim")
    .in("obra_id", obraIds)
    .eq("ativa", true)
    .is("excluido_em", null);
  if (error) {
    logger.warn({ err: error }, "[carga.listHabilitacoesVigentes]");
    return [];
  }
  const hoje = hojeLocal();
  type H = { obra_id: string; empreiteira_id: string; data_inicio: string | null; data_fim: string | null };
  return ((data ?? []) as H[])
    .filter((h) => (!h.data_inicio || h.data_inicio <= hoje) && (!h.data_fim || h.data_fim >= hoje))
    .map((h) => `${h.obra_id}:${h.empreiteira_id}`);
}

export interface TermometroOpcao {
  id: string;
  codigo: string;
  descricao: string;
  validade: string;
}

/** Equipamentos do cliente com calibração vigente hoje (Brasília); a função do banco confere de novo. */
export async function listTermometrosVigentes(): Promise<TermometroOpcao[]> {
  const supabase = await createServerClient();
  const hoje = hojeLocal();
  const { data, error } = await supabase
    .from("equipamento")
    .select("id, codigo, descricao, data_calibracao, data_validade")
    .eq("ativo", true)
    // DECISÃO-80: só termômetro (a função do banco recusa outro tipo).
    .eq("tipo", "termometro")
    .is("excluido_em", null)
    .gte("data_validade", hoje)
    .order("descricao", { ascending: true });
  if (error) {
    logger.warn({ err: error }, "[carga.listTermometrosVigentes]");
    return [];
  }
  type E = { id: string; codigo: string; descricao: string; data_calibracao: string | null; data_validade: string };
  return ((data ?? []) as E[])
    .filter((e) => !e.data_calibracao || e.data_calibracao <= hoje)
    .map((e) => ({ id: e.id, codigo: e.codigo, descricao: e.descricao, validade: e.data_validade }));
}

const SAIDA_SELECT = `id, codigo, status, data_hora, placa, peso_t, temperatura_c, ticket_balanca, obra_id, rodovia, km,
  sentido, faixa, termometro_id, km_fora_trecho, peso_acima_capacidade, empreiteira_nao_habilitada,
  temperatura_min_c, temperatura_max_c, retencao_destino, retencao_encerrada_em, localizacao, localizacao_imprecisa,
  origem, conferencia_status, conferencia_motivos, fotos_pendentes, obra:obra_id(nome)`;

type SaidaBruta = {
  id: string; codigo: string; status: string; data_hora: string; placa: string; peso_t: number | string;
  temperatura_c: number | string; ticket_balanca: string; obra_id: string; rodovia: string; km: number | string;
  sentido: string; faixa: string; termometro_id: string; km_fora_trecho: boolean; peso_acima_capacidade: boolean;
  empreiteira_nao_habilitada: boolean; temperatura_min_c: number | string; temperatura_max_c: number | string;
  retencao_destino: string | null; retencao_encerrada_em: string | null; obra: Um<{ nome: string }>;
  localizacao?: string | null; localizacao_imprecisa?: boolean | null;
  origem?: string | null; conferencia_status?: string | null; conferencia_motivos?: string[] | null; fotos_pendentes?: boolean | null;
};

function paraSaidaRow(r: SaidaBruta): SaidaRow {
  return {
    id: r.id, codigo: r.codigo, status: isSaidaStatus(r.status) ? r.status : "emitida", dataHora: r.data_hora,
    placa: r.placa, pesoT: Number(r.peso_t), temperaturaC: Number(r.temperatura_c), ticketBalanca: r.ticket_balanca,
    obraId: r.obra_id, obraNome: primeiro(r.obra)?.nome ?? "—", rodovia: r.rodovia, km: Number(r.km),
    sentido: r.sentido, faixa: r.faixa, termometroId: r.termometro_id, kmForaTrecho: r.km_fora_trecho,
    pesoAcimaCapacidade: r.peso_acima_capacidade, empreiteiraNaoHabilitada: r.empreiteira_nao_habilitada,
    temperaturaMinC: Number(r.temperatura_min_c), temperaturaMaxC: Number(r.temperatura_max_c),
    retencaoDestino: r.retencao_destino, retencaoEncerrada: !!r.retencao_encerrada_em,
    localizacao: isLocalizacaoStatus(r.localizacao) ? r.localizacao : null,
    localizacaoImprecisa: r.localizacao_imprecisa === true,
    origem: r.origem === "offline" ? "offline" : "online",
    conferenciaStatus: isConferenciaStatus(r.conferencia_status) ? r.conferencia_status : null,
    conferenciaMotivos: (r.conferencia_motivos ?? []).filter(isConferenciaMotivo),
    fotosPendentes: r.fotos_pendentes === true,
  };
}

/** Saídas do lote, mais novas primeiro (a tela separa as do dia e sugere pela última). */
export async function listSaidasDoLote(loteId: string, limite = 200): Promise<SaidaRow[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("saida_carga")
    .select(SAIDA_SELECT)
    .eq("lote_id", loteId)
    .order("data_hora", { ascending: false })
    .limit(limite);
  if (error) {
    logger.warn({ err: error }, "[carga.listSaidasDoLote]");
    return [];
  }
  return ((data ?? []) as unknown as SaidaBruta[]).map(paraSaidaRow);
}

export interface SaidaDetalhe {
  saida: SaidaRow;
  usinaId: string;
  ticket: TicketCargaDados;
  /** Cópia do motorista na saída; nula para quem a RLS não deixa ver (DECISÃO-79). */
  motorista: { nome: string; whatsapp: string } | null;
  /** URL pré-assinada da foto da leitura do termômetro (DECISÃO-80). */
  fotoTermometroUrl: string | null;
  /** URL pré-assinada da foto do destino da carga retida, quando informada. */
  fotoDestinoUrl: string | null;
  /** 4b: URL pré-assinada da foto ESTAMPADA do caminhão (T-260: a original sem estampa não é guardada). */
  fotoCaminhaoUrl: string | null;
  /** 4b: leitura do celular e distância à usina (só quem vê a saída; o ticket público não tem). */
  gps: { lat: number; lng: number; precisaoM: number; distanciaM: number | null } | null;
  /** Localização e motorista apagados pelo prazo de guarda do cliente (0256). */
  anonimizadaEm: string | null;
}

/** Validade das URLs de foto do detalhe da saída (10 min). */
const URL_FOTO_S = 600;

export async function urlFoto(supabase: Awaited<ReturnType<typeof createServerClient>>, key: string | null): Promise<string | null> {
  if (!key) return null;
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(key, URL_FOTO_S);
  if (error) logger.warn({ err: error }, "[carga.urlFoto]");
  return data?.signedUrl ?? null;
}

export async function getSaida(saidaId: string): Promise<SaidaDetalhe | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("saida_carga")
    .select(
      `${SAIDA_SELECT}, usina_id, usina:usina_id(nome), lote:lote_id(codigo, dosagem:projeto_dosagem(numero)),
       cliente:tenant_id(nome), saida_carga_motorista(nome, whatsapp), foto_termometro_key, retencao_foto_key,
       foto_caminhao_key, gps_lat, gps_lng, gps_precisao_m, gps_distancia_m, anonimizada_em`
    )
    .eq("id", saidaId)
    .maybeSingle();
  if (error || !data) {
    if (error) logger.warn({ err: error }, "[carga.getSaida]");
    return null;
  }
  type Extra = SaidaBruta & {
    usina_id: string;
    usina: Um<{ nome: string }>;
    cliente: Um<{ nome: string }>;
    lote: Um<{ codigo: string; dosagem: Um<{ numero: string }> }>;
    saida_carga_motorista: Um<{ nome: string; whatsapp: string }>;
    foto_termometro_key: string | null;
    retencao_foto_key: string | null;
    foto_caminhao_key?: string | null;
    gps_lat?: number | string | null;
    gps_lng?: number | string | null;
    gps_precisao_m?: number | string | null;
    gps_distancia_m?: number | string | null;
    anonimizada_em?: string | null;
  };
  const r = data as unknown as Extra;
  const saida = paraSaidaRow(r);
  const lote = primeiro(r.lote);
  // A linha já passou pela RLS: só quem vê a saída chega aqui e recebe as URLs.
  const [fotoTermometroUrl, fotoDestinoUrl, fotoCaminhaoUrl] = await Promise.all([
    urlFoto(supabase, r.foto_termometro_key),
    urlFoto(supabase, r.retencao_foto_key),
    urlFoto(supabase, r.foto_caminhao_key ?? null),
  ]);
  const comGps = r.gps_lat != null && r.gps_lng != null && r.gps_precisao_m != null;
  return {
    saida,
    usinaId: r.usina_id,
    fotoTermometroUrl,
    fotoDestinoUrl,
    fotoCaminhaoUrl,
    gps: comGps
      ? {
          lat: Number(r.gps_lat), lng: Number(r.gps_lng), precisaoM: Number(r.gps_precisao_m),
          distanciaM: r.gps_distancia_m == null ? null : Number(r.gps_distancia_m),
        }
      : null,
    anonimizadaEm: r.anonimizada_em ?? null,
    motorista: primeiro(r.saida_carga_motorista),
    ticket: {
      codigo: saida.codigo, status: saida.status, dataHora: saida.dataHora, placa: saida.placa, pesoT: saida.pesoT,
      temperaturaC: saida.temperaturaC, ticketBalanca: saida.ticketBalanca, lote: lote?.codigo ?? "—",
      usina: primeiro(r.usina)?.nome ?? "—", traco: primeiro(lote?.dosagem)?.numero ?? "—", cliente: primeiro(r.cliente)?.nome ?? "",
      obra: saida.obraNome, rodovia: saida.rodovia, km: saida.km, sentido: saida.sentido, faixa: saida.faixa,
      retencaoDestino: saida.retencaoDestino, retencaoEncerrada: saida.retencaoEncerrada,
      localizacao: saida.localizacao, localizacaoImprecisa: saida.localizacaoImprecisa,
      fotosPendentes: saida.fotosPendentes,
    },
  };
}

// ----------------------------------------------------------------------------
// Ticket público (sem login): conferência antes, limite de tentativas, função do dono
// ----------------------------------------------------------------------------

/** 30 consultas por minuto por IP e 3000 no total (mesma mecânica do login, 0113). */
export const LIMITE_TICKET_IP = 30;
export const LIMITE_TICKET_GLOBAL = 3000;
const JANELA_TICKET_S = 60;

export type TicketPublico =
  | { ok: true; ticket: TicketCargaDados }
  | { ok: false; motivo: "conferencia" | "limite" | "nao_encontrado" | "erro" };

export async function getTicketPublico(texto: string): Promise<TicketPublico> {
  const conf = conferirCodigoCarga(texto);
  if (!conf.ok) return { ok: false, motivo: "conferencia" };
  const ip = await ipDoCliente();
  const bloqueado = await tentativaBloqueada([
    { chave: `ticket_carga:ip:${ip}`, limite: LIMITE_TICKET_IP, janelaS: JANELA_TICKET_S },
    { chave: "ticket_carga:global", limite: LIMITE_TICKET_GLOBAL, janelaS: JANELA_TICKET_S },
  ]);
  if (bloqueado) return { ok: false, motivo: "limite" };
  const { data, error } = await createAdminClient().rpc("ticket_carga_publico", { p_codigo: conf.codigo });
  if (error) {
    logger.warn({ err: error }, "[carga.getTicketPublico]");
    return { ok: false, motivo: "erro" };
  }
  if (!data) return { ok: false, motivo: "nao_encontrado" };
  const j = data as Record<string, unknown>;
  const status = String(j.status ?? "");
  return {
    ok: true,
    ticket: {
      codigo: String(j.codigo), status: isSaidaStatus(status) ? status : "emitida", dataHora: String(j.data_hora),
      placa: String(j.placa), pesoT: Number(j.peso_t), temperaturaC: Number(j.temperatura_c),
      ticketBalanca: String(j.ticket_balanca), lote: String(j.lote), usina: String(j.usina), traco: String(j.traco),
      cliente: String(j.cliente), obra: String(j.obra), rodovia: String(j.rodovia), km: Number(j.km),
      sentido: String(j.sentido), faixa: String(j.faixa),
      retencaoDestino: (j.retencao_destino as string | null) ?? null, retencaoEncerrada: j.retencao_encerrada === true,
      localizacao: isLocalizacaoStatus(j.localizacao) ? j.localizacao : null,
      localizacaoImprecisa: j.localizacao_imprecisa === true,
      fotosPendentes: j.fotos_pendentes === true,
      descarga:
        j.descarga_status === "registrada" || j.descarga_status === "recusada_pista"
          ? { status: j.descarga_status, dataHora: String(j.descarga_data_hora) }
          : null,
    },
  };
}
