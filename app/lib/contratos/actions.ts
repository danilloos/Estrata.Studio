"use server";

import { revalidatePath } from "next/cache";
import { autorizar, getActiveObraContext, podeAdministrarCliente, podeVerPreco, requireUser } from "@/lib/auth";
import { formatDate } from "@/lib/domain/format";
import { fieldErrorsOf } from "@/lib/form/field-errors";
import { parseFormNumber } from "@/lib/form/parse-form-value";
import { logger } from "@/lib/logger";
import { IMPORTACAO_MAX_BYTES } from "@/lib/sondagem/planilha_xlsx";
import { MSG_IMPORTACAO_GRANDE } from "@/lib/sondagem/schema";
import { lerPlanilhaServicos } from "./planilha";
import {
  CONTRATO_SCHEMA,
  DATA_BASE_SCHEMA,
  ENCERRAR_SCHEMA,
  ID_SCHEMA,
  PRECO_SCHEMA,
  SERVICO_SCHEMA,
  lerEmpresa,
  type ProblemaPlanilha,
} from "./schema";
import {
  encerrarContrato,
  getContrato,
  gravarContrato,
  gravarPreco,
  importarServicos,
  ligarEmpresa,
  obterContrato,
  type ContratoLinha,
} from "./queries";

/**
 * Ações de contrato, serviço e preço. A concessão de cada ação vem do banco (contrato) ou da obra ativa no servidor, nunca do
 * formulário. Escrever vale pela função compartilhada `podeVerPreco(concessão)`; o banco confere de novo (RLS).
 */

export type ErroAcao = { ok: false; error?: string; fieldErrors?: Record<string, string> };
export type SalvarContratoState = { ok: true; id: string } | ErroAcao;
/** `aviso`: deu certo, mas há algo que a pessoa precisa saber (ex.: o serviço já existia e só o preço entrou). */
export type SimplesState = { ok: true; aviso?: string } | ErroAcao;
export type AnaliseServicosState = { ok: true; novos: number; precos: number; problemas: ProblemaPlanilha[] } | { ok: false; error: string };
export type ImportarServicosState = { ok: true; criados: number; precos: number } | { ok: false; error: string; problemas?: ProblemaPlanilha[] };
export type LigarEmpresaState = { ok: true } | { ok: false; error: string };

const SEM_PERMISSAO = "Só quem administra o cliente ou gere a concessão altera contratos e preços.";
const SEM_CONCESSAO = "Selecione uma obra com concessão para continuar.";
const SEM_CONSULTA = "Não foi possível consultar o banco. Nada foi alterado; tente de novo.";
const NAO_ACHEI = "Contrato não encontrado. Atualize a página.";
const ENCERRADO = "O contrato está encerrado e não recebe mais serviço nem preço.";

const campo = (f: FormData, nome: string): string | undefined => {
  const v = f.get(nome);
  return typeof v === "string" ? v : undefined;
};

type Achado = { contrato: ContratoLinha } | { error: string };

/** Contrato lido do banco e permissão de escrever na concessão DELE. Nada do formulário decide a concessão. */
async function contratoEditavel(contratoId: string | undefined, { aceitaEncerrado = false } = {}): Promise<Achado> {
  if (!ID_SCHEMA.safeParse(contratoId).success) return { error: NAO_ACHEI };
  let contrato: ContratoLinha | null;
  try {
    contrato = await getContrato(contratoId as string);
  } catch (e) {
    logger.warn({ err: e, contratoId }, "[contratos.actions] getContrato");
    return { error: SEM_CONSULTA };
  }
  if (!contrato) return { error: NAO_ACHEI };
  if (!(await podeVerPreco(contrato.projeto_id))) return { error: SEM_PERMISSAO };
  if (contrato.encerrado_em && !aceitaEncerrado) return { error: ENCERRADO };
  return { contrato };
}

function revalidar(contratoId?: string) {
  revalidatePath("/contratos");
  if (contratoId) revalidatePath(`/contratos/${contratoId}`);
}

export async function salvarContratoAction(formData: FormData): Promise<SalvarContratoState> {
  await requireUser();
  const id = campo(formData, "id")?.trim() || undefined;

  // Concessão: a do contrato que existe; para contrato novo, a da obra ativa.
  let projetoId: string | null;
  if (id) {
    const achado = await contratoEditavel(id);
    if ("error" in achado) return { ok: false, error: achado.error };
    projetoId = achado.contrato.projeto_id;
  } else {
    projetoId = (await getActiveObraContext()).projetoId;
    if (!projetoId) return { ok: false, error: SEM_CONCESSAO };
    if (!(await podeVerPreco(projetoId))) return { ok: false, error: SEM_PERMISSAO };
  }

  const parsed = CONTRATO_SCHEMA.safeParse({
    numero: campo(formData, "numero") ?? "",
    objeto: campo(formData, "objeto"),
    empresa: campo(formData, "empresa") ?? "",
    vig_ini: campo(formData, "vig_ini") ?? "",
    vig_fim: campo(formData, "vig_fim") ?? "",
    data_base: campo(formData, "data_base"),
  });
  if (!parsed.success) return { ok: false, error: "Verifique os campos.", fieldErrors: fieldErrorsOf(parsed.error) };
  const empresa = lerEmpresa(parsed.data.empresa)!;
  const r = await gravarContrato(
    projetoId,
    {
      numero: parsed.data.numero,
      objeto: parsed.data.objeto ?? null,
      empreiteira_id: empresa.tipo === "empreiteira" ? empresa.id : null,
      usina_id: empresa.tipo === "usina" ? empresa.id : null,
      vig_ini: parsed.data.vig_ini,
      vig_fim: parsed.data.vig_fim,
      data_base: parsed.data.data_base ?? null,
    },
    id
  );
  if (!r.ok) return { ok: false, error: r.error };
  revalidar(r.id);
  return { ok: true, id: r.id };
}

export async function salvarServicoAction(formData: FormData): Promise<SimplesState> {
  await requireUser();
  const achado = await contratoEditavel(campo(formData, "contratoId"));
  if ("error" in achado) return { ok: false, error: achado.error };
  const parsed = SERVICO_SCHEMA.safeParse({
    codigo: campo(formData, "codigo") ?? "",
    descricao: campo(formData, "descricao") ?? "",
    unidade: campo(formData, "unidade"),
    quantidade: parseFormNumber(formData.get("quantidade")),
    aditivo: campo(formData, "aditivo"),
    data_base: campo(formData, "data_base") ?? "",
    preco: parseFormNumber(formData.get("preco")),
  });
  if (!parsed.success) return { ok: false, error: "Verifique os campos.", fieldErrors: fieldErrorsOf(parsed.error) };
  const { contrato } = achado;
  const { codigo, descricao, unidade, quantidade, preco, aditivo } = parsed.data;
  // A função do banco, para serviço que já existe, só acrescenta um preço. Então a conferência vem ANTES, sem gravar nada.
  let atual;
  try {
    atual = await obterContrato(contrato.id);
  } catch (e) {
    logger.warn({ err: e, contratoId: contrato.id }, "[contratos.actions] obterContrato (serviço novo)");
    return { ok: false, error: SEM_CONSULTA };
  }
  if (!atual) return { ok: false, error: NAO_ACHEI };
  const chave = chaveServico(codigo, aditivo ?? null);
  if (atual.servicos.some((s) => chaveServico(s.codigo, s.aditivo) === chave)) {
    return { ok: false, error: "Já existe serviço com este código e aditivo neste contrato. Para outro preço, use Novo preço." };
  }
  // Serviço e primeiro preço saem na mesma transação do banco (mesma função da importação, com uma linha só).
  const r = await importarServicos(contrato.id, parsed.data.data_base, [{ codigo, descricao, unidade, quantidade, preco, aditivo: aditivo ?? null }]);
  if (!r.ok) return { ok: false, error: r.error };
  revalidar(contrato.id);
  // Corrida: outro cadastro criou o serviço entre a conferência e a gravação. O preço entrou; a pessoa precisa saber.
  if (r.criados === 0) {
    return { ok: true, aviso: `O serviço já existia. O preço da data-base ${formatDate(parsed.data.data_base)} foi acrescentado ao histórico.` };
  }
  return { ok: true };
}

export async function novoPrecoAction(formData: FormData): Promise<SimplesState> {
  await requireUser();
  const achado = await contratoEditavel(campo(formData, "contratoId"));
  if ("error" in achado) return { ok: false, error: achado.error };
  const parsed = PRECO_SCHEMA.safeParse({
    servicoId: campo(formData, "servicoId") ?? "",
    data_base: campo(formData, "data_base") ?? "",
    preco: parseFormNumber(formData.get("preco")),
  });
  if (!parsed.success) return { ok: false, error: "Verifique os campos.", fieldErrors: fieldErrorsOf(parsed.error) };
  const { contrato } = achado;
  const r = await gravarPreco(contrato.projeto_id, contrato.id, parsed.data.servicoId, parsed.data.data_base, parsed.data.preco);
  if (!r.ok) return { ok: false, error: r.error };
  revalidar(contrato.id);
  return { ok: true };
}

export async function encerrarContratoAction(formData: FormData): Promise<SimplesState> {
  await requireUser();
  const achado = await contratoEditavel(campo(formData, "contratoId"), { aceitaEncerrado: true });
  if ("error" in achado) return { ok: false, error: achado.error };
  if (achado.contrato.encerrado_em) return { ok: false, error: "O contrato já está encerrado." };
  const parsed = ENCERRAR_SCHEMA.safeParse({ motivo: campo(formData, "motivo") ?? "" });
  if (!parsed.success) return { ok: false, error: "Verifique os campos.", fieldErrors: fieldErrorsOf(parsed.error) };
  const r = await encerrarContrato(achado.contrato.id, parsed.data.motivo);
  if (!r.ok) return { ok: false, error: r.error };
  revalidar(achado.contrato.id);
  return { ok: true };
}

interface EntradaImportacao {
  contratoId: string;
  dataBase: string;
  bytes: Buffer;
  nome: string;
}

/** Valida o formulário do arquivo, confere a permissão na concessão do contrato (lida do banco) e devolve os bytes. */
async function lerEntrada(formData: FormData): Promise<EntradaImportacao | { error: string }> {
  const achado = await contratoEditavel(campo(formData, "contratoId"));
  if ("error" in achado) return achado;
  const dataBase = DATA_BASE_SCHEMA.safeParse(campo(formData, "dataBase") ?? "");
  if (!dataBase.success) return { error: "Informe a data-base dos preços." };
  const arquivo = formData.get("arquivo");
  if (!(arquivo instanceof File) || arquivo.size === 0) return { error: "Escolha o arquivo .xlsx da planilha." };
  if (arquivo.size > IMPORTACAO_MAX_BYTES) return { error: MSG_IMPORTACAO_GRANDE };
  return { contratoId: achado.contrato.id, dataBase: dataBase.data, bytes: Buffer.from(await arquivo.arrayBuffer()), nome: arquivo.name };
}

const chaveServico = (codigo: string, aditivo: string | null) => JSON.stringify([codigo, aditivo ?? null]);

/** Confere a planilha contra o contrato: quantos serviços e preços entram e o que impede. Não grava nada. */
export async function analisarServicosAction(formData: FormData): Promise<AnaliseServicosState> {
  await requireUser();
  const entrada = await lerEntrada(formData);
  if ("error" in entrada) return { ok: false, error: entrada.error };
  const lida = await lerPlanilhaServicos(entrada.bytes, entrada.nome);
  if (lida.erro) return { ok: false, error: lida.erro };

  let atual;
  try {
    atual = await obterContrato(entrada.contratoId);
  } catch (e) {
    logger.warn({ err: e, contratoId: entrada.contratoId }, "[contratos.actions] obterContrato");
    return { ok: false, error: SEM_CONSULTA };
  }
  if (!atual) return { ok: false, error: NAO_ACHEI };

  const existentes = new Map(atual.servicos.map((s) => [chaveServico(s.codigo, s.aditivo), s]));
  const problemas = [...lida.problemas];
  let novos = 0;
  for (const l of lida.linhas) {
    const s = existentes.get(chaveServico(l.codigo, l.aditivo));
    if (!s) {
      novos += 1;
      continue;
    }
    if (s.unidade !== l.unidade) {
      problemas.push({ linha: l.linha, mensagem: `A unidade da planilha (${l.unidade}) é diferente da cadastrada (${s.unidade}) para o serviço ${l.codigo}.` });
    } else if (s.precos.some((p) => p.data_base === entrada.dataBase)) {
      problemas.push({ linha: l.linha, mensagem: `Já existe preço com esta data-base para o serviço ${l.codigo}.` });
    }
  }
  problemas.sort((a, b) => a.linha - b.linha);
  return { ok: true, novos, precos: lida.linhas.length, problemas };
}

/** O arquivo é lido e conferido de novo aqui; nada da conferência vale além do arquivo. Só grava sem nenhum problema. */
export async function importarServicosAction(formData: FormData): Promise<ImportarServicosState> {
  await requireUser();
  const entrada = await lerEntrada(formData);
  if ("error" in entrada) return { ok: false, error: entrada.error };
  const lida = await lerPlanilhaServicos(entrada.bytes, entrada.nome);
  if (lida.erro) return { ok: false, error: lida.erro };
  if (lida.problemas.length > 0) {
    return { ok: false, error: "A planilha tem linhas com problema. Corrija o arquivo e confira de novo.", problemas: lida.problemas };
  }
  const linhas = lida.linhas.map(({ linha: _linha, ...l }) => l);
  const r = await importarServicos(entrada.contratoId, entrada.dataBase, linhas);
  if (!r.ok) return { ok: false, error: r.error };
  revalidar(entrada.contratoId);
  return { ok: true, criados: r.criados, precos: r.precos };
}

/** `valor` é "empreiteira:<id>", "usina:<id>" ou vazio (sem empresa). Só o administrador do cliente liga. */
export async function ligarEmpresaAction(userId: string, valor: string): Promise<LigarEmpresaState> {
  await requireUser();
  // O banco confere `is_tenant_admin()`: botão e ação usam a mesma função, e o administrador da plataforma não liga.
  if (!podeAdministrarCliente(await autorizar())) return { ok: false, error: "Só o administrador do cliente liga a pessoa a uma empresa." };
  if (!ID_SCHEMA.safeParse(userId).success) return { ok: false, error: "Pessoa não encontrada. Atualize a página." };
  const empresa = valor.trim() === "" ? null : lerEmpresa(valor);
  if (valor.trim() !== "" && !empresa) return { ok: false, error: "Escolha a empresa da lista." };
  const r = await ligarEmpresa(userId, empresa);
  if (!r.ok) return { ok: false, error: r.error };
  revalidatePath("/admin/usuarios");
  return { ok: true };
}
