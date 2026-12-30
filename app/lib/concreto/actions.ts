"use server";

import { revalidatePath } from "next/cache";
import {
  requireUser,
  getActiveObraContext,
  podeCancelarMoldagem,
  podeEscreverConcessao,
  podePreencherFicha,
  obraDaFicha,
  SO_CONSULTA,
} from "@/lib/auth";
import { fieldErrorsOf } from "@/lib/form/field-errors";
import { FICHA_CATALOG } from "@/lib/domain/ficha_catalogo";
import { hojeLocal } from "@/lib/domain/format";
import { createFicha } from "@/lib/ficha/queries";
import { FICHA_INSERT_SCHEMA, buildFichaInsert } from "@/lib/ficha/schema";
import { ABRIR_FICHA_SCHEMA, CANCELAMENTO_SCHEMA, CORRECAO_SCHEMA, LIGACAO_SCHEMA, MOLDAGEM_SCHEMA, SOLTAR_SCHEMA } from "./schema";
import {
  cancelarMoldagem,
  cilindroParaFicha,
  corrigirMoldagem,
  criarMoldagem,
  fichaDoCilindro,
  lerMoldagem,
  ligarCilindro,
  nomesDasObras,
  soltarCilindro,
  valoresDaFichaPeloCilindro,
} from "./queries";

export type MoldagemActionState =
  | { ok: true; id: string; codigo: string }
  | { ok: false; error?: string; fieldErrors?: Record<string, string> }
  | null;

export type LigacaoActionState = { ok: true } | { ok: false; error?: string; fieldErrors?: Record<string, string> } | null;

/** `fichaId` só vem quando a ficha foi criada mas a ligação falhou: a tela leva até ela. */
export type AbrirFichaActionState =
  | { ok: true; fichaId: string }
  | { ok: false; error?: string; fieldErrors?: Record<string, string>; fichaId?: string }
  | null;

const ROTA = "/concreto";
/** A lista de moldagens vive em /fichas (categoria Concreto); /concreto só redireciona para lá. */
const LISTA = "/fichas";
const SEM_PERMISSAO_FICHA = "Você não tem permissão para preencher esta ficha, ou a ficha não foi encontrada.";

/** A lista, a página da moldagem e a página da ficha mostram o vínculo do cilindro: as três atualizam. */
function revalidarVinculo() {
  revalidatePath(LISTA);
  revalidatePath(`${ROTA}/[id]`, "page");
  revalidatePath("/fichas/[id]", "page");
}

/** Cadastra a moldagem e os cilindros na obra ativa. Quem escreve na concessão cadastra (a mesma função da tela). */
export async function criarMoldagemAction(_prev: MoldagemActionState, formData: FormData): Promise<NonNullable<MoldagemActionState>> {
  await requireUser();
  const parsed = MOLDAGEM_SCHEMA.safeParse({
    peca: formData.get("peca"),
    dataMoldagem: formData.get("dataMoldagem"),
    horaMoldagem: formData.get("horaMoldagem"),
    fckMpa: formData.get("fckMpa"),
    notaFiscal: formData.get("notaFiscal"),
    observacao: formData.get("observacao"),
    idades: formData.getAll("idades"),
  });
  if (!parsed.success) return { ok: false, error: "Verifique os campos.", fieldErrors: fieldErrorsOf(parsed.error) };

  // Obra e concessão vêm do contexto da obra ativa no servidor, nunca do formulário.
  const { obraId, projetoId } = await getActiveObraContext();
  if (!projetoId) return { ok: false, error: "Selecione uma obra com concessão para cadastrar a moldagem." };
  if (!(await podeEscreverConcessao(projetoId))) return { ok: false, error: SO_CONSULTA };

  const r = await criarMoldagem({ projetoId, obraId, ...parsed.data });
  if (!r.ok) return { ok: false, error: r.error };
  revalidatePath(LISTA);
  return { ok: true, id: r.id, codigo: r.codigo };
}

const SEM_MOLDAGEM = "Moldagem não encontrada. Atualize a página.";
const JA_CANCELADA = "Esta moldagem está cancelada: não se corrige nem se cancela de novo.";
const SO_GESTOR_CANCELA = "Só o gestor da obra ou o administrador pode cancelar a moldagem.";

/**
 * Corrige o cadastro da moldagem com motivo (0235). Quem escreve na concessão DA MOLDAGEM corrige (a mesma função do botão);
 * o banco confere de novo o papel, a ligação com ficha e as idades, e grava o histórico. Idades vêm como `idade_<número>`.
 */
export async function corrigirMoldagemAction(_prev: LigacaoActionState, formData: FormData): Promise<NonNullable<LigacaoActionState>> {
  await requireUser();
  const idades: Record<string, string> = {};
  for (const [chave, valor] of formData.entries()) {
    const m = /^idade_(\d+)$/.exec(chave);
    if (m && typeof valor === "string") idades[m[1]] = valor;
  }
  const parsed = CORRECAO_SCHEMA.safeParse({
    moldagemId: formData.get("moldagemId"),
    peca: formData.get("peca"),
    dataMoldagem: formData.get("dataMoldagem"),
    horaMoldagem: formData.get("horaMoldagem"),
    fckMpa: formData.get("fckMpa"),
    notaFiscal: formData.get("notaFiscal"),
    observacao: formData.get("observacao"),
    motivo: formData.get("motivo"),
    idades,
  });
  if (!parsed.success) return { ok: false, error: "Verifique os campos.", fieldErrors: fieldErrorsOf(parsed.error) };

  const m = await lerMoldagem(parsed.data.moldagemId);
  if (!m) return { ok: false, error: SEM_MOLDAGEM };
  if (m.cancelada_em) return { ok: false, error: JA_CANCELADA };
  if (!(await podeEscreverConcessao(m.projeto_id))) return { ok: false, error: SO_CONSULTA };

  const r = await corrigirMoldagem(parsed.data);
  if (!r.ok) return { ok: false, error: r.error };
  revalidarVinculo();
  return { ok: true };
}

/** Cancela a moldagem com motivo; nunca apaga. Só gestor da obra ou administrador (`podeCancelarMoldagem`, a função do botão). */
export async function cancelarMoldagemAction(moldagemId: string, motivo: string): Promise<NonNullable<LigacaoActionState>> {
  await requireUser();
  const parsed = CANCELAMENTO_SCHEMA.safeParse({ moldagemId, motivo });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Verifique os campos.", fieldErrors: fieldErrorsOf(parsed.error) };

  const m = await lerMoldagem(parsed.data.moldagemId);
  if (!m) return { ok: false, error: SEM_MOLDAGEM };
  if (m.cancelada_em) return { ok: false, error: JA_CANCELADA };
  if (!(await podeCancelarMoldagem(m.obra_id))) return { ok: false, error: SO_GESTOR_CANCELA };

  const r = await cancelarMoldagem(parsed.data.moldagemId, parsed.data.motivo);
  if (!r.ok) return { ok: false, error: r.error };
  revalidarVinculo();
  return { ok: true };
}

/**
 * Liga o cilindro a uma posição da ficha de rompimento. A permissão vale pela obra DA FICHA (o laboratório liga na ficha que
 * pode preencher); o banco confere de novo tipo, obra, estado e moldagem da ficha.
 */
export async function ligarCilindroAction(_prev: LigacaoActionState, formData: FormData): Promise<NonNullable<LigacaoActionState>> {
  await requireUser();
  const parsed = LIGACAO_SCHEMA.safeParse({
    cilindroId: formData.get("cilindroId"),
    fichaId: formData.get("fichaId"),
    posicao: formData.get("posicao"),
  });
  if (!parsed.success) return { ok: false, error: "Verifique os campos.", fieldErrors: fieldErrorsOf(parsed.error) };

  const obraDaFichaId = await obraDaFicha(parsed.data.fichaId);
  if (!obraDaFichaId || !(await podePreencherFicha(obraDaFichaId))) return { ok: false, error: SEM_PERMISSAO_FICHA };

  const r = await ligarCilindro(parsed.data.cilindroId, parsed.data.fichaId, parsed.data.posicao);
  if (!r.ok) return { ok: false, error: r.error };
  revalidarVinculo();
  return { ok: true };
}

/**
 * Abre uma ficha de rompimento nova (rascunho) já com a data da moldagem, a idade e o fck do cilindro, e liga o cilindro à
 * primeira posição. A permissão vale pela obra da moldagem (o laboratório também abre a ficha da concessão dele). Se a ficha
 * nasce e a ligação falha, a ficha fica (não se apaga): a resposta diz isso e traz o id para a tela levar até ela.
 */
export async function abrirFichaDoCilindroAction(_prev: AbrirFichaActionState, formData: FormData): Promise<NonNullable<AbrirFichaActionState>> {
  await requireUser();
  const parsed = ABRIR_FICHA_SCHEMA.safeParse({ cilindroId: formData.get("cilindroId"), feCode: formData.get("feCode") });
  if (!parsed.success) return { ok: false, error: "Verifique os campos.", fieldErrors: fieldErrorsOf(parsed.error) };
  const { cilindroId, feCode } = parsed.data;

  const c = await cilindroParaFicha(cilindroId);
  if (!c.ok) return { ok: false, error: c.error };
  if (c.fichaId) return { ok: false, error: "Este cilindro já está ligado a uma ficha. Desligue-o da ficha antes de abrir outra." };
  if (!(await podePreencherFicha(c.obraId))) return { ok: false, error: SEM_PERMISSAO_FICHA };

  const v = await valoresDaFichaPeloCilindro(cilindroId, feCode);
  if (!v.ok) return { ok: false, error: v.error };
  const spec = FICHA_CATALOG[feCode];
  if (!spec) return { ok: false, error: `Ficha ${feCode} não catalogada.` };
  const obra = (await nomesDasObras([c.obraId]))[c.obraId];
  if (!obra) return { ok: false, error: "Não foi possível ler a obra da moldagem. Atualize a página." };

  const hoje = hojeLocal();
  // Mesmo rascunho do laboratório: o cabeçalho que o trecho preencheria nasce "A definir" e se completa na própria ficha.
  const valores = FICHA_INSERT_SCHEMA.safeParse({
    fe_code: feCode,
    familia: spec.familia,
    unidade: "A definir",
    obra,
    rodovia: "",
    pista: "",
    faixa: "",
    estaca_km: "A definir",
    contrato: "A definir",
    data_coleta: hoje,
    data_ensaio: hoje,
    atributos: {
      ...(spec.atributos.some((a) => a.name === "obra") ? { obra } : {}),
      ...(spec.atributos.some((a) => a.name === "data_coleta") ? { data_coleta: hoje } : {}),
      ...v.valores.atributos,
    },
    resultado_bruto: v.valores.resultado_bruto,
  });
  if (!valores.success) return { ok: false, error: valores.error.issues[0]?.message ?? "Dados da ficha inválidos." };

  const criada = await createFicha(c.obraId, buildFichaInsert(valores.data, { tenantId: "", obraId: c.obraId, userId: null }));
  if (!criada.id) return { ok: false, error: criada.error ?? "Falha ao abrir a ficha." };

  const ligada = await ligarCilindro(cilindroId, criada.id, "cp1");
  revalidarVinculo();
  if (!ligada.ok) {
    return {
      ok: false,
      fichaId: criada.id,
      error: `A ficha foi criada, mas o cilindro não ficou ligado a ela: ${ligada.error} Abra a ficha e ligue o cilindro depois.`,
    };
  }
  return { ok: true, fichaId: criada.id };
}

/** Solta o cilindro da ficha em que está. A permissão vale pela obra da ficha atual do cilindro. */
export async function soltarCilindroAction(_prev: LigacaoActionState, formData: FormData): Promise<NonNullable<LigacaoActionState>> {
  await requireUser();
  const parsed = SOLTAR_SCHEMA.safeParse({ cilindroId: formData.get("cilindroId") });
  if (!parsed.success) return { ok: false, error: "Verifique os campos.", fieldErrors: fieldErrorsOf(parsed.error) };

  const atual = await fichaDoCilindro(parsed.data.cilindroId);
  if (!atual.ok) return { ok: false, error: atual.error };
  if (!atual.fichaId) return { ok: false, error: "Este cilindro não está ligado a nenhuma ficha." };

  const obraDaFichaId = await obraDaFicha(atual.fichaId);
  if (!obraDaFichaId || !(await podePreencherFicha(obraDaFichaId))) return { ok: false, error: SEM_PERMISSAO_FICHA };

  const r = await soltarCilindro(parsed.data.cilindroId);
  if (!r.ok) return { ok: false, error: r.error };
  revalidarVinculo();
  return { ok: true };
}
