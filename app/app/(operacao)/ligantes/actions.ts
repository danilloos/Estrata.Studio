"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ZodType } from "zod";
import { podeGerirLigante, podeMarcarLigante, podeReceberLigante, requireUser } from "@/lib/auth";
import { fieldErrorsFrom } from "@/lib/form/field-errors";
import {
  abrirConta,
  anularChegada,
  anularMedicao,
  anularSaidaDireta,
  calcularMedicao,
  cancelarEntrega,
  confirmarChegada,
  corrigirChegada,
  criarPedido,
  decidirMedicao,
  definirMinimo,
  encerrarPedido,
  marcarACaminho,
  medirTanque,
  registrarSaidaDireta,
  usinaDoAlvo,
} from "@/lib/ligante_conta/queries";
import {
  ABRIR_CONTA_SCHEMA,
  ANULACAO_SCHEMA,
  ANULAR_MEDICAO_SCHEMA,
  ANULAR_SAIDA_SCHEMA,
  A_CAMINHO_SCHEMA,
  CALCULO_SCHEMA,
  CANCELAMENTO_SCHEMA,
  CHEGADA_SCHEMA,
  CORRECAO_SCHEMA,
  DECIDIR_MEDICAO_SCHEMA,
  ENCERRAMENTO_SCHEMA,
  MEDICAO_SCHEMA,
  MINIMO_SCHEMA,
  PEDIDO_SCHEMA,
  SAIDA_DIRETA_SCHEMA,
  type TanqueCalculado,
} from "@/lib/ligante_conta/schema";

/**
 * Conta de ligante (0249 a 0253, 0255). Cada ação: sessão, validação, usina do alvo, papel na usina (a mesma função do botão), gravar.
 * O banco confere tudo de novo; aqui a frase de papel sai antes de ir ao banco.
 */

export type AcaoLigante = { ok: true } | { ok: false; error: string; fieldErrors?: Record<string, string> };
type Entrada = Record<string, unknown>;

const NAO_ENCONTRADO = "Registro não encontrado ou sem permissão. Atualize a página.";
const SO_GESTOR = "Seu papel nesta usina não permite esta ação. Fale com o gestor da obra.";
const SO_GESTOR_OU_OPERADOR = "Só o gestor ou o operador marca o caminhão a caminho.";
const SO_CONSULTA_LIGANTE = "Seu papel nesta usina só consulta a conta de ligante.";

async function executar<T>(
  entrada: Entrada,
  schema: ZodType<T>,
  usinaDe: (v: T) => Promise<string | null> | string,
  pode: (usinaId: string) => Promise<boolean>,
  negado: string,
  gravar: (v: T) => Promise<{ ok: true } | { ok: false; error: string }>
): Promise<AcaoLigante> {
  const parsed = schema.safeParse(entrada);
  if (!parsed.success) return { ok: false, error: "Verifique os campos.", fieldErrors: fieldErrorsFrom(parsed.error.issues) };
  const usinaId = await usinaDe(parsed.data);
  if (!usinaId) return { ok: false, error: NAO_ENCONTRADO };
  if (!(await pode(usinaId))) return { ok: false, error: negado };
  const r = await gravar(parsed.data);
  if (r.ok) revalidatePath("/ligantes", "layout");
  return r;
}

export async function criarPedidoAction(entrada: Entrada): Promise<AcaoLigante> {
  await requireUser();
  return executar(entrada, PEDIDO_SCHEMA, (v) => v.usinaId, (u) => podeGerirLigante(u), SO_GESTOR, criarPedido);
}

/** Conta sem pedido. Aberta, a sessão vai para ela: é lá que o gestor registra a primeira medição do tanque. */
export async function abrirContaAction(entrada: Entrada): Promise<AcaoLigante> {
  await requireUser();
  let contaId = "";
  const r = await executar(entrada, ABRIR_CONTA_SCHEMA, (v) => v.usinaId, (u) => podeGerirLigante(u), SO_GESTOR, async (v) => {
    const aberta = await abrirConta(v);
    if (aberta.ok) contaId = aberta.id;
    return aberta;
  });
  if (r.ok) redirect(`/ligantes/${contaId}`);
  return r;
}

export async function marcarACaminhoAction(entrada: Entrada): Promise<AcaoLigante> {
  await requireUser();
  return executar(entrada, A_CAMINHO_SCHEMA, (v) => usinaDoAlvo({ pedidoId: v.pedidoId }), (u) => podeMarcarLigante(u), SO_GESTOR_OU_OPERADOR, marcarACaminho);
}

export async function confirmarChegadaAction(entrada: Entrada): Promise<AcaoLigante> {
  await requireUser();
  return executar(
    entrada,
    CHEGADA_SCHEMA,
    (v) => usinaDoAlvo(v.alvo === "pedido" ? { pedidoId: v.id } : { entregaId: v.id }),
    (u) => podeReceberLigante(u),
    SO_CONSULTA_LIGANTE,
    confirmarChegada
  );
}

/** Corrigir (todos os dados) ou anular (só o motivo); só o gestor. */
export async function corrigirChegadaAction(entrada: Entrada & { anular?: boolean }): Promise<AcaoLigante> {
  await requireUser();
  const porEntrega = (v: { entregaId: string }) => usinaDoAlvo({ entregaId: v.entregaId });
  const pode = (u: string) => podeGerirLigante(u);
  return entrada.anular === true
    ? executar(entrada, ANULACAO_SCHEMA, porEntrega, pode, SO_GESTOR, anularChegada)
    : executar(entrada, CORRECAO_SCHEMA, porEntrega, pode, SO_GESTOR, corrigirChegada);
}

export async function encerrarPedidoAction(entrada: Entrada): Promise<AcaoLigante> {
  await requireUser();
  return executar(entrada, ENCERRAMENTO_SCHEMA, (v) => usinaDoAlvo({ pedidoId: v.pedidoId }), (u) => podeGerirLigante(u), SO_GESTOR, encerrarPedido);
}

export async function cancelarEntregaAction(entrada: Entrada): Promise<AcaoLigante> {
  await requireUser();
  return executar(entrada, CANCELAMENTO_SCHEMA, (v) => usinaDoAlvo({ entregaId: v.entregaId }), (u) => podeGerirLigante(u), SO_GESTOR, cancelarEntrega);
}

export async function definirMinimoAction(entrada: Entrada): Promise<AcaoLigante> {
  await requireUser();
  return executar(entrada, MINIMO_SCHEMA, (v) => usinaDoAlvo({ contaId: v.contaId }), (u) => podeGerirLigante(u), SO_GESTOR, definirMinimo);
}

/** A primeira medição abre a conta e é só da gestão: essa parte quem confere é o banco, com a conta travada. */
export async function registrarMedicaoAction(entrada: Entrada): Promise<AcaoLigante> {
  await requireUser();
  return executar(entrada, MEDICAO_SCHEMA, (v) => usinaDoAlvo({ contaId: v.contaId }), (u) => podeReceberLigante(u), SO_CONSULTA_LIGANTE, medirTanque);
}

/** Prévia das toneladas enquanto a pessoa preenche; não grava nada. */
export async function calcularMedicaoAction(entrada: Entrada): Promise<{ ok: true; tanques: TanqueCalculado[] } | { ok: false; error: string }> {
  await requireUser();
  const parsed = CALCULO_SCHEMA.safeParse(entrada);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const usinaId = await usinaDoAlvo({ contaId: parsed.data.contaId });
  if (!usinaId) return { ok: false, error: NAO_ENCONTRADO };
  if (!(await podeReceberLigante(usinaId))) return { ok: false, error: SO_CONSULTA_LIGANTE };
  return calcularMedicao(parsed.data);
}

export async function registrarSaidaDiretaAction(entrada: Entrada): Promise<AcaoLigante> {
  await requireUser();
  return executar(entrada, SAIDA_DIRETA_SCHEMA, (v) => usinaDoAlvo({ contaId: v.contaId }), (u) => podeReceberLigante(u), SO_CONSULTA_LIGANTE, registrarSaidaDireta);
}

export async function anularSaidaDiretaAction(entrada: Entrada): Promise<AcaoLigante> {
  await requireUser();
  return executar(entrada, ANULAR_SAIDA_SCHEMA, (v) => usinaDoAlvo({ saidaId: v.saidaId }), (u) => podeGerirLigante(u), SO_GESTOR, anularSaidaDireta);
}

export async function decidirMedicaoAction(entrada: Entrada): Promise<AcaoLigante> {
  await requireUser();
  return executar(entrada, DECIDIR_MEDICAO_SCHEMA, (v) => usinaDoAlvo({ medicaoId: v.medicaoId }), (u) => podeGerirLigante(u), SO_GESTOR, decidirMedicao);
}

export async function anularMedicaoAction(entrada: Entrada): Promise<AcaoLigante> {
  await requireUser();
  return executar(entrada, ANULAR_MEDICAO_SCHEMA, (v) => usinaDoAlvo({ medicaoId: v.medicaoId }), (u) => podeGerirLigante(u), SO_GESTOR, anularMedicao);
}
