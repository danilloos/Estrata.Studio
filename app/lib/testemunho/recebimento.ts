import "server-only";
import { classificarErroBanco, mensagemErroBanco, type ErroBancoEntrada, type MensagensErroBanco } from "@/lib/db/erro";
import { lerPaginado, type ConsultaPaginavel, type LeituraPaginada } from "@/lib/db/paginar";
import { nomeSeguro } from "@/lib/domain/format";
import { localDoTestemunho } from "@/lib/domain/testemunho/envio";
import { marcasNaoEnsaiar, type DecisaoPeca } from "@/lib/domain/testemunho/laudo";
import { exigeFoto, type SituacaoPeca } from "@/lib/domain/testemunho/recebimento";
import { logger } from "@/lib/logger";
import { BUCKET_SONDAGEM_ANEXOS, validarArquivoAnexo } from "@/lib/sondagem/anexo";
import { createServerClient } from "@/lib/supabase-server";
import { resolveTenantId } from "@/lib/tenant";
import { lerEventos } from "./eventos";
import type { RecebimentoValores } from "./schema";

/**
 * Recebimento de testemunhos no laboratório (migration 0245). O laboratório não lê sondagem, concessão nem usuário: a peça
 * vem de `vw_laboratorio_peca`, que só devolve envio que a sessão pode receber. Gravar é a função `testemunho_receber`, que
 * confere tudo de novo; o registro só acrescenta.
 */

const URL_ASSINADA_S = 600;

const MSG_RECEBER: MensagensErroBanco = {
  sessao: "Entre de novo no sistema para continuar.",
  funcao_inexistente: "O recebimento de testemunhos ainda não está disponível neste banco. Peça a atualização do banco.",
  rls: "Seu papel nesta concessão só consulta o recebimento.",
  duplicado: "Este testemunho já foi conferido. Atualize a página; para mudar, use Corrigir e escreva o motivo.",
  checagem: "Os dados da conferência são inválidos. Confira e tente de novo.",
  padrao: "Não foi possível registrar. Atualize a página e confira se a peça já foi registrada antes de tentar de novo.",
};
const MSG_CIENCIA: MensagensErroBanco = {
  ...MSG_RECEBER,
  rls: "Só o gestor ou o administrador dá ciência do aviso.",
  padrao: "Não foi possível registrar a ciência. Tente de novo.",
};
const MSG_PECA = "Este testemunho não está mais neste envio. Atualize a página e confira.";
const MSG_LEITURA = "Não foi possível carregar o envio. Atualize a página.";

/** Recusas com o mesmo SQLSTATE (23514): o início da frase do banco separa. */
export const FRASES_RECEBIMENTO: readonly (readonly [string, string])[] = [
  ["Este envio foi cancelado", "Este envio foi cancelado. Atualize a página."],
  ["Escolha como a peça chegou", "Escolha como a peça chegou."],
  ["Tire a foto da peça", "Tire a foto da peça. Ela é obrigatória quando a peça não chega íntegra."],
];

type Cliente = Awaited<ReturnType<typeof createServerClient>>;
type Resultado = { ok: true } | { ok: false; error: string };

function recusa(error: ErroBancoEntrada, mensagens: MensagensErroBanco): Resultado {
  if (error.code === "P0002") return { ok: false, error: MSG_PECA };
  const frase = classificarErroBanco(error) === "checagem" ? FRASES_RECEBIMENTO.find(([inicio]) => (error.message ?? "").startsWith(inicio)) : undefined;
  return { ok: false, error: frase ? frase[1] : mensagemErroBanco(error, mensagens) };
}

/** Guarda a foto no caminho que o banco aceita, só depois de confirmar que a sessão pode receber a peça. */
async function guardarFoto(supabase: Cliente, userId: string, v: RecebimentoValores, foto: File): Promise<{ ok: true; caminho: string } | { ok: false; error: string }> {
  const { data: peca, error } = await supabase
    .from("vw_laboratorio_peca")
    .select("sondagem_id")
    .eq("remessa_id", v.envioId)
    .eq("sondagem_id", v.sondagemId)
    .limit(1)
    .maybeSingle();
  if (error) {
    logger.warn({ err: error }, "[testemunho.recebimento] peça");
    return { ok: false, error: MSG_RECEBER.padrao };
  }
  if (!peca) return { ok: false, error: MSG_PECA };

  const valido = await validarArquivoAnexo(foto);
  if (!valido.ok) return valido;
  if (!valido.mime.startsWith("image/")) return { ok: false, error: "A foto precisa ser uma imagem (PNG, JPEG ou WEBP)." };
  const tenantId = await resolveTenantId(supabase, userId);
  if (!tenantId) return { ok: false, error: "Não foi possível confirmar sua sessão. Atualize a página." };

  const caminho = `${tenantId}/${v.sondagemId}/recebimento-${crypto.randomUUID()}-${nomeSeguro(foto.name)}`;
  const { error: upErr } = await supabase.storage.from(BUCKET_SONDAGEM_ANEXOS).upload(caminho, foto, { cacheControl: "3600", upsert: false, contentType: valido.mime });
  if (upErr) {
    logger.warn({ err: upErr }, "[testemunho.recebimento] upload");
    return { ok: false, error: "A foto não foi enviada. Tente de novo." };
  }
  return { ok: true, caminho };
}

/** Primeira conferência, chegada tardia e correção (com motivo). */
export async function registrarRecebimento(userId: string, v: RecebimentoValores, foto: File | null): Promise<Resultado> {
  const supabase = await createServerClient();
  let caminho: string | null = null;
  if (foto) {
    const f = await guardarFoto(supabase, userId, v, foto);
    if (!f.ok) return f;
    caminho = f.caminho;
  }
  const { error } = await supabase.rpc("testemunho_receber", {
    p_remessa: v.envioId,
    p_sondagem: v.sondagemId,
    p_situacao: v.situacao,
    p_por_qr: v.porQr,
    p_observacao: v.observacao,
    p_foto: caminho,
    p_motivo: v.motivo,
  });
  if (!error) return { ok: true };
  logger.warn({ err: error }, "[testemunho.registrarRecebimento]");
  // Só com a recusa do banco (tem código) é certo que nada aponta para a foto. Sem resposta, o registro pode ter sido gravado.
  if (caminho && error.code) {
    const { error: rmErr } = await supabase.storage.from(BUCKET_SONDAGEM_ANEXOS).remove([caminho]);
    if (rmErr) logger.warn({ err: rmErr }, "[testemunho.recebimento] limpeza da foto órfã");
  }
  return recusa(error, MSG_RECEBER);
}

/** O gestor viu o aviso de peça danificada ou que não chegou. */
export async function darCiencia(recebimentoId: string): Promise<Resultado> {
  const supabase = await createServerClient();
  const { error } = await supabase.rpc("testemunho_recebimento_ciente", { p_recebimento: recebimentoId });
  if (!error) return { ok: true };
  logger.warn({ err: error }, "[testemunho.darCiencia]");
  if (error.code === "P0002") return { ok: false, error: "Registro não encontrado. Atualize a página." };
  return { ok: false, error: mensagemErroBanco(error, MSG_CIENCIA) };
}

export interface RegistroPeca {
  id: string;
  situacao: SituacaoPeca;
  /** Conferida pelo QR ou à mão; null na peça que não chegou. */
  porQr: boolean | null;
  observacao: string | null;
  fotoUrl: string | null;
  motivoCorrecao: string | null;
  /** Nome de quem registrou; null quando a sessão não lê nomes (laboratório). */
  por: string | null;
  em: string;
  visto: { por: string | null; em: string } | null;
  /** Última decisão do gestor sobre este registro (peça danificada). */
  decisao: { tipo: DecisaoPeca; motivo: string; por: string | null; em: string } | null;
}

type RegistroBanco = {
  id: string;
  numero: number;
  remessa_id: string;
  sondagem_id: string;
  situacao: SituacaoPeca;
  por_qr: boolean | null;
  observacao: string | null;
  foto_key: string | null;
  motivo_correcao: string | null;
  registrado_por: string | null;
  registrado_em: string;
  visto_por: string | null;
  visto_em: string | null;
};

/**
 * Registros de um envio ou de um testemunho, do mais novo ao mais antigo, com a decisão do gestor e os nomes que a sessão lê.
 * A foto é assinada (10 min) só quando a tela a mostra.
 */
export async function lerRegistros(
  supabase: Cliente,
  coluna: "remessa_id" | "sondagem_id",
  valor: string,
  { fotos: comFotos }: { fotos: boolean },
): Promise<{ ok: true; registros: (RegistroPeca & { envioId: string; sondagemId: string })[] } | { ok: false; error: unknown }> {
  const lidos: LeituraPaginada<RegistroBanco> = await lerPaginado<RegistroBanco>(
    () =>
      supabase
        .from("testemunho_recebimento")
        .select("id, numero, remessa_id, sondagem_id, situacao, por_qr, observacao, foto_key, motivo_correcao, registrado_por, registrado_em, visto_por, visto_em")
        .eq(coluna, valor) as unknown as ConsultaPaginavel,
    ["id"],
  );
  if (!lidos.ok) return { ok: false, error: lidos.error };

  const eventos = await lerEventos(supabase, [...new Set(lidos.rows.filter((r) => exigeFoto(r.situacao)).map((r) => r.sondagem_id))]);
  if (!eventos.ok) return { ok: false, error: eventos.error };
  // Na ordem de gravação: fica a última decisão de cada registro.
  const decisaoDe = new Map(eventos.eventos.flatMap((e) => (e.tipo === "ensaiar" || e.tipo === "nova_extracao" ? [[e.recebimentoId, { ...e, tipo: e.tipo }] as const] : [])));

  const chaves = comFotos ? [...new Set(lidos.rows.map((r) => r.foto_key).filter((k): k is string => Boolean(k)))] : [];
  const usuarios = [...new Set([...lidos.rows.flatMap((r) => [r.registrado_por, r.visto_por]), ...[...decisaoDe.values()].map((d) => d.por)].filter((u): u is string => Boolean(u)))];
  const [fotos, pessoas] = await Promise.all([
    chaves.length > 0 ? supabase.storage.from(BUCKET_SONDAGEM_ANEXOS).createSignedUrls(chaves, URL_ASSINADA_S) : { data: [], error: null },
    usuarios.length > 0 ? supabase.from("app_user").select("id, nome").in("id", usuarios) : { data: [], error: null },
  ]);
  if (fotos.error) logger.warn({ err: fotos.error }, "[testemunho.lerRegistros] fotos");
  if (pessoas.error) logger.warn({ err: pessoas.error }, "[testemunho.lerRegistros] nomes");
  const urlDe = new Map((fotos.data ?? []).map((f) => [f.path, f.signedUrl]));
  const nomeDe = new Map(((pessoas.data ?? []) as { id: string; nome: string | null }[]).map((p) => [p.id, p.nome]));
  const nome = (id: string | null) => (id ? (nomeDe.get(id) ?? null) : null);

  return {
    ok: true,
    registros: lidos.rows
      .sort((a, b) => b.numero - a.numero)
      .map((r) => {
        const d = decisaoDe.get(r.id);
        return {
          id: r.id,
          envioId: r.remessa_id,
          sondagemId: r.sondagem_id,
          situacao: r.situacao,
          porQr: r.por_qr,
          observacao: r.observacao,
          fotoUrl: (r.foto_key && urlDe.get(r.foto_key)) || null,
          motivoCorrecao: r.motivo_correcao,
          por: nome(r.registrado_por),
          em: r.registrado_em,
          visto: r.visto_em ? { por: nome(r.visto_por), em: r.visto_em } : null,
          decisao: d ? { tipo: d.tipo, motivo: d.motivo ?? "", por: nome(d.por), em: d.em } : null,
        };
      }),
  };
}

/** Registros do envio por testemunho, com as fotos. */
export async function registrosDoEnvio(supabase: Cliente, envioId: string): Promise<{ ok: true; porPeca: Map<string, RegistroPeca[]> } | { ok: false; error: unknown }> {
  const lidos = await lerRegistros(supabase, "remessa_id", envioId, { fotos: true });
  if (!lidos.ok) return lidos;
  const porPeca = new Map<string, RegistroPeca[]>();
  for (const { envioId: _envio, sondagemId, ...registro } of lidos.registros) porPeca.set(sondagemId, [...(porPeca.get(sondagemId) ?? []), registro]);
  return { ok: true, porPeca };
}

export interface PecaRecebimento {
  sondagemId: string;
  codigo: string;
  /** Código dado pelo celular, que pode ser o da etiqueta colada na peça. Nulo quando não há ou é igual ao definitivo. */
  codigoProvisorio: string | null;
  caixa: string;
  letras: string[];
  local: string;
  registros: RegistroPeca[];
  /** Camadas marcadas para não ensaiar, com o motivo. */
  naoEnsaiar: { letra: string; motivo: string }[];
}

export interface EnvioRecebimento {
  id: string;
  projetoId: string;
  codigo: string;
  dataEnvio: string;
  transportadoPor: string;
  observacao: string | null;
  cancelado: boolean;
  pecas: PecaRecebimento[];
}

type PecaBanco = { sondagem_id: string; camada_id: string; codigo_testemunho: string; codigo_provisorio: string | null; sufixo: string; caixa: string; km: number | string | null; sentido: string | null; faixa: string | null };

/** Um envio para conferir. Envio que a sessão não vê: `envio: null`. */
export async function lerRecebimento(envioId: string): Promise<{ ok: true; envio: EnvioRecebimento | null } | { ok: false; error: string }> {
  const supabase = await createServerClient();
  const falha = (err: unknown) => {
    logger.warn({ err }, "[testemunho.lerRecebimento]");
    return { ok: false as const, error: MSG_LEITURA };
  };
  const { data, error } = await supabase
    .from("testemunho_remessa")
    .select("id, projeto_id, codigo, data_envio, transportado_por, observacao, cancelada_em")
    .eq("id", envioId)
    .maybeSingle();
  if (error) return falha(error);
  if (!data) return { ok: true, envio: null };
  const r = data as { id: string; projeto_id: string; codigo: string; data_envio: string; transportado_por: string; observacao: string | null; cancelada_em: string | null };

  const [itens, registros] = await Promise.all([
    lerPaginado<PecaBanco>(
      () =>
        supabase
          .from("vw_laboratorio_peca")
          .select("item_id, sondagem_id, camada_id, codigo_testemunho, codigo_provisorio, sufixo, caixa, km, sentido, faixa")
          .eq("remessa_id", envioId) as unknown as ConsultaPaginavel,
      ["item_id"],
    ),
    registrosDoEnvio(supabase, envioId),
  ]);
  if (!itens.ok) return falha(itens.error);
  if (!registros.ok) return falha(registros.error);

  const eventos = await lerEventos(supabase, [...new Set(itens.rows.map((i) => i.sondagem_id))]);
  if (!eventos.ok) return falha(eventos.error);
  const marcas = marcasNaoEnsaiar(eventos.eventos);

  const pecas = new Map<string, PecaRecebimento>();
  for (const i of itens.rows) {
    const p = pecas.get(i.sondagem_id) ?? {
      sondagemId: i.sondagem_id,
      codigo: i.codigo_testemunho,
      codigoProvisorio: i.codigo_provisorio === i.codigo_testemunho ? null : i.codigo_provisorio,
      caixa: i.caixa,
      letras: [],
      local: localDoTestemunho({ rodovia: null, km: i.km === null ? null : Number(i.km), sentido: i.sentido, faixa: i.faixa }),
      registros: registros.porPeca.get(i.sondagem_id) ?? [],
      naoEnsaiar: [],
    };
    p.letras = [...p.letras, i.sufixo].sort();
    // Pela camada, não pela letra: a letra de uma camada apagada pode voltar em outra.
    const marca = marcas.get(i.camada_id);
    if (marca) p.naoEnsaiar = [...p.naoEnsaiar, { letra: i.sufixo, motivo: marca.motivo ?? "" }].sort((a, b) => a.letra.localeCompare(b.letra));
    pecas.set(i.sondagem_id, p);
  }
  return {
    ok: true,
    envio: {
      id: r.id,
      projetoId: r.projeto_id,
      codigo: r.codigo,
      dataEnvio: r.data_envio,
      transportadoPor: r.transportado_por,
      observacao: r.observacao,
      cancelado: r.cancelada_em !== null,
      pecas: [...pecas.values()],
    },
  };
}

/** Peças danificadas ou que não chegaram, na concessão, sem a ciência do gestor. Falha não vira aviso falso: 0. */
export async function avisosDeRecebimento(projetoId: string): Promise<number> {
  const supabase = await createServerClient();
  const r = await lerPaginado<{ id: string }>(
    () => supabase.from("vw_testemunho_recebimento_atual").select("id").eq("projeto_id", projetoId).neq("situacao", "integra").is("visto_em", null) as unknown as ConsultaPaginavel,
    ["id"],
  );
  if (!r.ok) {
    logger.warn({ err: r.error }, "[testemunho.avisosDeRecebimento]");
    return 0;
  }
  return r.rows.length;
}

/** O administrador já ligou este usuário a um laboratório? Leitura que falha não acusa falta de ligação. */
export async function laboratorioLigado(userId: string): Promise<boolean> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.from("projeto_membership").select("laboratorio_id").eq("user_id", userId).eq("role", "laboratorio");
  if (error) {
    logger.warn({ err: error }, "[testemunho.laboratorioLigado]");
    return true;
  }
  return ((data ?? []) as { laboratorio_id: string | null }[]).some((v) => v.laboratorio_id !== null);
}
