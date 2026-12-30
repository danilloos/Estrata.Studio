"use server";

import { revalidatePath } from "next/cache";
import { requireUser, getActiveObraContext, podeEscrever, SO_CONSULTA } from "@/lib/auth";
import { logger } from "@/lib/logger";
import type { ProblemaImport } from "@/lib/domain/sondagem/planilha";
import { analisarArquivo, gravarArquivo, type ResultadoFuro, type ResumoAnalise } from "@/lib/sondagem/importar";
import { IMPORTACAO_MAX_BYTES } from "@/lib/sondagem/planilha_xlsx";
import { MSG_IMPORTACAO_GRANDE } from "@/lib/sondagem/schema";

/**
 * Importação de sondagens por planilha (T-193 Task 9) — SPECS §Sondagens §7.
 * Análise e gravação em duas actions; a gravação NÃO confia em nada devolvido pelo
 * cliente além do hash: o arquivo é reenviado e relido aqui (ver lib/sondagem/importar.ts).
 */

export type AnaliseImportacaoState =
  | { ok: false; error: string }
  | {
      ok: true;
      arquivo: string;
      resumo: ResumoAnalise;
      problemas: ProblemaImport[];
      problemasOmitidos: number;
      linhasSemFuro: number;
      conferidosAAtualizar: string[];
      hash: string;
    };

export type GravacaoImportacaoState =
  | { ok: false; error: string }
  | {
      ok: true;
      criados: number;
      atualizados: number;
      semAlteracoes: number;
      falhas: number;
      excluidos: number;
      resultados: ResultadoFuro[];
    };

type Entrada = { projetoId: string; obraId: string; bytes: Buffer; nome: string } | { error: string };

async function lerEntrada(formData: FormData): Promise<Entrada> {
  await requireUser();
  // A concessão vem do contexto da obra ativa no servidor, nunca do formulário.
  const { projetoId, obraId } = await getActiveObraContext();
  if (!projetoId) return { error: "Selecione uma obra com concessão para importar sondagens." };

  const arquivo = formData.get("arquivo");
  if (!(arquivo instanceof File) || arquivo.size === 0) return { error: "Escolha o arquivo .xlsx da planilha-modelo." };
  if (arquivo.size > IMPORTACAO_MAX_BYTES) return { error: MSG_IMPORTACAO_GRANDE };
  return { projetoId, obraId, bytes: Buffer.from(await arquivo.arrayBuffer()), nome: arquivo.name };
}

export async function analisarImportacaoAction(formData: FormData): Promise<AnaliseImportacaoState> {
  const e = await lerEntrada(formData);
  if ("error" in e) return { ok: false, error: e.error };

  const a = await analisarArquivo(e.projetoId, e.bytes, e.nome);
  if (!a.ok) return a;
  return {
    ok: true,
    arquivo: e.nome,
    resumo: a.resumo,
    problemas: a.problemas,
    problemasOmitidos: a.problemasOmitidos,
    linhasSemFuro: a.linhasSemFuro,
    conferidosAAtualizar: a.conferidosAAtualizar,
    hash: a.hash,
  };
}

export async function confirmarImportacaoAction(formData: FormData): Promise<GravacaoImportacaoState> {
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };
  const e = await lerEntrada(formData);
  if ("error" in e) return { ok: false, error: e.error };
  const hash = formData.get("hash");
  if (typeof hash !== "string" || hash === "") return { ok: false, error: "Analise o arquivo antes de gravar." };

  const g = await gravarArquivo(e.projetoId, e.bytes, e.nome, hash, e.obraId);
  if (!g.ok) return g;
  logger.info(
    {
      projetoId: e.projetoId,
      criados: g.criados,
      atualizados: g.atualizados,
      semAlteracoes: g.semAlteracoes,
      falhas: g.falhas,
      excluidos: g.excluidos,
    },
    "[sondagem.importar] importação concluída"
  );
  revalidatePath("/sondagens");
  return g;
}
