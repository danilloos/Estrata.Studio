"use server";

import { revalidatePath } from "next/cache";
import { z } from "@/lib/zod";

import { requireUser, listAccessibleObras, podeEscrever, podePreencherFicha, SO_CONSULTA } from "@/lib/auth";
import { listEquipamentosLaboratorio, listObrasLaboratorio, ligarEquipamentoFicha } from "@/lib/ficha/laboratorio";
import { createServerClient } from "@/lib/supabase-server";
import { logger } from "@/lib/logger";
import { FICHA_CATALOG } from "@/lib/domain/ficha_catalogo";
import { createFicha } from "@/lib/ficha/queries";
import { feLigaTraco } from "@/lib/ficha/status";
import {
  FICHA_INSERT_SCHEMA,
  buildFichaInsert,
} from "@/lib/ficha/schema";
import {
  getEquipamentoById,
  getEquipamentoByIdentifier,
  linkEquipamentosToFicha,
} from "@/lib/equipamento/queries";
import { hojeLocal } from "@/lib/domain/format";

/**
 * Server Actions do funil "Novo ensaio" (Control S2, 2026-08-24):
 * trecho + etapa → classe → ensaio → abre a ficha RASCUNHO. Equipamento é
 * OPCIONAL (identificado via QR/código quando o técnico entra pelo scanner
 * de campo — dispatcher em /campo); o funil geral (menu Control) não exige.
 * Padrão T-61.3: SEM useActionState — estado manual no wizard, aqui só o
 * contrato.
 */

export interface EquipamentoResumo {
  id: string;
  codigo: string;
  descricao: string;
  marca: string | null;
  data_calibracao: string | null;
  data_validade: string | null;
  ativo: boolean;
  tipos_ensaio: readonly string[];
}

export type ConsultaEquipamentoResult =
  | { ok: true; equipamento: EquipamentoResumo | null }
  | { ok: false; error: string };

/**
 * Resolve o equipamento pelo valor lido do QR (URL) ou digitado
 * (EQ-XXXXXX / UUID). `equipamento: null` = não encontrado no tenant
 * (mensagem normal do wizard, não erro de sistema).
 */
export async function consultarEquipamentoAction(
  valor: string
): Promise<ConsultaEquipamentoResult> {
  await requireUser();
  const eq = await getEquipamentoByIdentifier(valor);
  if (!eq) return { ok: true, equipamento: null };
  return {
    ok: true,
    equipamento: {
      id: eq.id,
      codigo: eq.codigo,
      descricao: eq.descricao,
      marca: eq.marca ?? null,
      data_calibracao: eq.data_calibracao ?? null,
      data_validade: eq.data_validade ?? null,
      ativo: eq.ativo,
      tipos_ensaio: eq.tipos_ensaio as readonly string[],
    },
  };
}

/** Mistura (traço de projeto), opcional; só vale nas fichas de mistura asfáltica (DECISÃO-474). */
const TRACO_ID = z
  .string()
  .guid("Mistura inválida")
  .optional()
  .or(z.literal("").transform(() => undefined));

const ABRIR_FICHA_SCHEMA = z.object({
  obraId: z.string().guid("Obra inválida"),
  trechoId: z.string().guid("Trecho inválido"),
  etapaObraId: z.string().guid("Etapa inválida"),
  comentarioEtapa: z
    .string()
    .trim()
    .max(2000, "Máximo 2000 caracteres")
    .optional()
    .or(z.literal("").transform(() => undefined)),
  feCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^FE\d{2}$/, "Tipo de ensaio (FE##) inválido"),
  equipamentoId: z
    .string()
    .guid("Equipamento inválido")
    .optional()
    .or(z.literal("").transform(() => undefined)),
  tracoId: TRACO_ID,
});

export type AbrirFichaResult =
  | { ok: true; fichaId: string; uniqueId: string | null }
  | { ok: false; error: string };

interface TrechoInfo {
  tipo: string;
  rodovia: string | null;
  km_inicial: number | null;
  km_final: number | null;
  pista: string | null;
  faixa: string | null;
}

/**
 * Abre a ficha RASCUNHO do funil: valida (zod antes de qualquer IO),
 * confirma que trecho e etapa pertencem à obra, resolve o cabeçalho a
 * partir do trecho, cria via `createFicha` (status default rascunho) e,
 * se um equipamento foi identificado, vincula em `ficha_equipamento`
 * (mig 0045). O form completo (campos da FE) segue em /fichas/[id].
 */
export async function abrirFichaAction(input: {
  obraId: string;
  trechoId: string;
  etapaObraId: string;
  comentarioEtapa?: string;
  feCode: string;
  equipamentoId?: string;
  tracoId?: string;
}): Promise<AbrirFichaResult> {
  const parsed = ABRIR_FICHA_SCHEMA.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  }
  const { obraId, trechoId, etapaObraId, comentarioEtapa, feCode, equipamentoId, tracoId } = parsed.data;
  if (!(await podeEscrever(obraId))) return { ok: false, error: SO_CONSULTA };

  await requireUser();

  // FE catalogada (o select do wizard só lista catalogadas; zod reforça).
  const spec = FICHA_CATALOG[feCode];
  if (!spec) return { ok: false, error: `Ficha ${feCode} não catalogada.` };

  // Obra: precisa estar entre as acessíveis do user (mesma fonte do picker).
  const obras = (await listAccessibleObras()) ?? [];
  const obra = obras.find((o) => o.id === obraId);
  if (!obra) return { ok: false, error: "Obra não disponível para o seu usuário." };

  const supabase = await createServerClient();

  // Trecho: precisa pertencer à obra.
  const { data: trechoData, error: trechoErr } = await supabase
    .from("trecho")
    .select("id, tipo, rodovia, km_inicial, km_final, pista, faixa, obra_id")
    .eq("id", trechoId)
    .is("excluido_em", null)
    .maybeSingle();
  if (trechoErr || !trechoData) {
    if (trechoErr) logger.warn({ err: trechoErr }, "[ficha-nova.abrirFicha.trecho]");
    return { ok: false, error: "Trecho não encontrado nesta obra." };
  }
  if ((trechoData as { obra_id: string }).obra_id !== obraId) {
    return { ok: false, error: "Trecho não pertence à obra selecionada." };
  }
  const trecho = trechoData as unknown as TrechoInfo;

  // Etapa: precisa pertencer à mesma obra.
  const { data: etapaData, error: etapaErr } = await supabase
    .from("etapa_obra")
    .select("id, nome, obra_id")
    .eq("id", etapaObraId)
    .maybeSingle();
  if (etapaErr || !etapaData) {
    if (etapaErr) logger.warn({ err: etapaErr }, "[ficha-nova.abrirFicha.etapa]");
    return { ok: false, error: "Etapa não encontrada nesta obra." };
  }
  if ((etapaData as { obra_id: string }).obra_id !== obraId) {
    return { ok: false, error: "Etapa não pertence à obra selecionada." };
  }

  // Equipamento (opcional): se identificado, precisa existir e estar ativo.
  if (equipamentoId) {
    const eq = await getEquipamentoById(equipamentoId);
    if (!eq) return { ok: false, error: "Equipamento não encontrado." };
    if (!eq.ativo) {
      return { ok: false, error: `Equipamento ${eq.codigo} está inativo — reative o cadastro antes de usá-lo.` };
    }
  }

  const hoje = hojeLocal();
  // Contrato da obra (mig 0198): nasce na ficha quando existe; vazio ou só espaços conta como ausente.
  const contratoObra = obra.contrato?.trim() || null;
  const kmLabel =
    trecho.tipo === "pontual"
      ? `km ${trecho.km_inicial} (pontual)`
      : trecho.km_inicial != null && trecho.km_final != null
        ? `km ${trecho.km_inicial} a ${trecho.km_final}`
        : "A definir";

  // Valida pelo MESMO schema do form completo e monta o payload com o
  // builder do domínio — o rascunho nasce dentro das regras da ficha.
  // ("A definir" marca o que o form completo vai preencher.)
  const formValues = {
    fe_code: feCode,
    familia: spec.familia,
    unidade: "A definir",
    obra: obra.nome,
    rodovia: trecho.rodovia ?? "",
    pista: trecho.pista ?? "",
    faixa: trecho.faixa ?? "",
    estaca_km: kmLabel,
    contrato: contratoObra ?? "A definir",
    data_coleta: hoje,
    data_ensaio: hoje,
    // A grade lê o campo "Obra" de atributos (não da coluna `obra`): sem isto ele abria vazio.
    // Data de coleta: mesmo caminho, com "hoje" no fuso da operação (hojeLocal).
    atributos: {
      ...(spec.atributos.some((c) => c.name === "obra") ? { obra: obra.nome } : {}),
      ...(spec.atributos.some((c) => c.name === "data_coleta") ? { data_coleta: hoje } : {}),
      // Contrato: só com contrato cadastrado na obra (sem ele o campo fica vazio, nunca "A definir").
      ...(contratoObra && spec.atributos.some((c) => c.name === "contrato") ? { contrato: contratoObra } : {}),
    },
    resultado_bruto: {},
    etapa_obra_id: etapaObraId,
    comentario_etapa: comentarioEtapa,
    projeto_dosagem_id: feLigaTraco(feCode) ? tracoId : undefined,
  };
  const parsedValues = FICHA_INSERT_SCHEMA.safeParse(formValues);
  if (!parsedValues.success) {
    return {
      ok: false,
      error: parsedValues.error.issues[0]?.message ?? "Dados da ficha inválidos.",
    };
  }
  // tenant/obra/criado_por são (re)injetados pelo createFicha — o ctx aqui
  // só satisfaz o contrato do builder.
  const payload = buildFichaInsert(parsedValues.data, {
    tenantId: "",
    obraId: obraId,
    userId: null,
  });

  const criada = await createFicha(obraId, payload);
  if (!criada.id) {
    return { ok: false, error: criada.error ?? "Falha ao abrir a ficha." };
  }

  if (equipamentoId) {
    await linkEquipamentosToFicha(criada.id, [equipamentoId]);
  }

  revalidatePath("/fichas");
  return { ok: true, fichaId: criada.id, uniqueId: criada.unique_id ?? null };
}

const ABRIR_FICHA_LABORATORIO_SCHEMA = z.object({
  obraId: z.string().guid("Obra inválida"),
  feCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^FE\d{2}$/, "Tipo de ensaio (FE##) inválido"),
  equipamentoId: z
    .string()
    .guid("Equipamento inválido")
    .optional()
    .or(z.literal("").transform(() => undefined)),
  tracoId: TRACO_ID,
});

/**
 * Abre a ficha RASCUNHO pelo laboratório (0227): escolhe a obra pelo NOME (a lista vem da visão mínima dele) e o tipo
 * de ensaio; sem trecho nem etapa (o laboratório não lê o cadastro da obra). O cabeçalho que o escritório preenche
 * a partir do trecho nasce como "A definir", igual ao rascunho do funil. Equipamento é opcional e só o ativo da lista dele.
 */
export async function abrirFichaLaboratorioAction(input: {
  obraId: string;
  feCode: string;
  equipamentoId?: string;
  tracoId?: string;
}): Promise<AbrirFichaResult> {
  const parsed = ABRIR_FICHA_LABORATORIO_SCHEMA.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  }
  const { obraId, feCode, equipamentoId, tracoId } = parsed.data;
  await requireUser();
  if (!(await podePreencherFicha(obraId))) return { ok: false, error: SO_CONSULTA };

  const spec = FICHA_CATALOG[feCode];
  if (!spec) return { ok: false, error: `Ficha ${feCode} não catalogada.` };

  const obra = (await listObrasLaboratorio()).find((o) => o.id === obraId);
  if (!obra) return { ok: false, error: "Obra não disponível para o seu usuário." };

  if (equipamentoId) {
    const eq = (await listEquipamentosLaboratorio()).find((e) => e.id === equipamentoId);
    if (!eq) return { ok: false, error: "Equipamento não encontrado." };
    if (!eq.ativo) return { ok: false, error: `Equipamento ${eq.codigo} está inativo.` };
  }

  const hoje = hojeLocal();
  const parsedValues = FICHA_INSERT_SCHEMA.safeParse({
    fe_code: feCode,
    familia: spec.familia,
    unidade: "A definir",
    obra: obra.nome,
    rodovia: "",
    pista: "",
    faixa: "",
    estaca_km: "A definir",
    contrato: "A definir",
    data_coleta: hoje,
    data_ensaio: hoje,
    atributos: {
      ...(spec.atributos.some((c) => c.name === "obra") ? { obra: obra.nome } : {}),
      ...(spec.atributos.some((c) => c.name === "data_coleta") ? { data_coleta: hoje } : {}),
    },
    resultado_bruto: {},
    projeto_dosagem_id: feLigaTraco(feCode) ? tracoId : undefined,
  });
  if (!parsedValues.success) {
    return { ok: false, error: parsedValues.error.issues[0]?.message ?? "Dados da ficha inválidos." };
  }
  const payload = buildFichaInsert(parsedValues.data, { tenantId: "", obraId, userId: null });

  const criada = await createFicha(obraId, payload);
  if (!criada.id) return { ok: false, error: criada.error ?? "Falha ao abrir a ficha." };

  if (equipamentoId) {
    const r = await ligarEquipamentoFicha(criada.id, equipamentoId);
    // A ficha já existe: falha ao ligar não a desfaz; o laboratório liga de novo na tela da ficha.
    if (r.error) logger.warn({ fichaId: criada.id, erro: r.error }, "[ficha-nova.abrirFichaLaboratorio.equipamento]");
  }

  revalidatePath("/fichas");
  return { ok: true, fichaId: criada.id, uniqueId: criada.unique_id ?? null };
}
