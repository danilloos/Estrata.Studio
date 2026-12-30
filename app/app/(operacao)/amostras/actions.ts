"use server";

import { revalidatePath } from "next/cache";
import {
  podeCancelarRemessa,
  podePreencherFicha,
  podeReceberRemessa,
  podeRegistrarAmostra,
  requireUser,
  SO_CONSULTA,
} from "@/lib/auth";
import {
  cancelarAmostra,
  cancelarEnvioAmostra,
  corrigirAmostra,
  decidirAmostra,
  despacharAmostras,
  receberAmostra,
  registrarAmostra,
  type Resultado,
  type ResultadoComId,
} from "@/lib/amostra_campo/gravar";
import { lerAmostra, lerEnvioAmostra, type AmostraLinha } from "@/lib/amostra_campo/queries";
import {
  AMOSTRA_SCHEMA,
  CANCELAMENTO_AMOSTRA_SCHEMA,
  CHEGADA_SCHEMA,
  DECISAO_AMOSTRA_SCHEMA,
  ENVIO_AMOSTRA_SCHEMA,
  type AmostraEntrada,
} from "@/lib/amostra_campo/schema";
import { materialDaFicha } from "@/lib/domain/amostra/amostra";
import { paraCampoLocal } from "@/lib/domain/testemunho/extracao";
import { FICHA_CATALOG } from "@/lib/domain/ficha_catalogo";
import { hojeLocal } from "@/lib/domain/format";
import { createFicha } from "@/lib/ficha/queries";
import { buildFichaInsert, FICHA_INSERT_SCHEMA } from "@/lib/ficha/schema";

/** Amostra colhida (0254). O banco confere de novo papel, concessão, situação e listas. */

type ErroZod = { issues: { path: PropertyKey[]; message: string }[] };
type Falha = { ok: false; error: string; fieldErrors?: Record<string, string> };

const NAO_ENCONTRADA: Falha = { ok: false, error: "Amostra não encontrada ou sem permissão." };
const SO_GESTOR = "Só o gestor ou o administrador pode fazer isto.";

function invalido(erro: ErroZod): Falha {
  const fieldErrors: Record<string, string> = {};
  for (const i of erro.issues) fieldErrors[String(i.path[0])] ??= i.message;
  return { ok: false, error: erro.issues[0]?.message ?? "Verifique os campos.", fieldErrors };
}

function atualizarTelas() {
  revalidatePath("/amostras", "layout");
  revalidatePath("/fichas", "layout");
  revalidatePath("/home");
}

/** Lida pela sessão: a RLS esconde a amostra alheia. */
async function amostraVisivel(id: string): Promise<AmostraLinha | null> {
  const r = await lerAmostra(id);
  return r.ok ? r.amostra : null;
}

export async function registrarAmostraAction(obraId: string, entrada: AmostraEntrada): Promise<ResultadoComId | Falha> {
  await requireUser();
  const v = AMOSTRA_SCHEMA.safeParse(entrada);
  if (!v.success) return invalido(v.error);
  if (!(await podeRegistrarAmostra(obraId))) return { ok: false, error: SO_CONSULTA };
  const r = await registrarAmostra(obraId, v.data);
  if (r.ok) atualizarTelas();
  return r;
}

export async function corrigirAmostraAction(amostraId: string, entrada: AmostraEntrada): Promise<Resultado | Falha> {
  await requireUser();
  const v = AMOSTRA_SCHEMA.safeParse(entrada);
  if (!v.success) return invalido(v.error);
  const a = await amostraVisivel(amostraId);
  if (!a) return NAO_ENCONTRADA;
  if (!(await podeRegistrarAmostra(a.obraId))) return { ok: false, error: SO_CONSULTA };
  const r = await corrigirAmostra(a.id, v.data);
  if (r.ok) atualizarTelas();
  return r;
}

export async function cancelarAmostraAction(id: string, motivo: string): Promise<Resultado> {
  await requireUser();
  const v = CANCELAMENTO_AMOSTRA_SCHEMA.safeParse({ id, motivo });
  if (!v.success) return invalido(v.error);
  const a = await amostraVisivel(v.data.id);
  if (!a) return NAO_ENCONTRADA;
  if (!(await podeCancelarRemessa(a.projetoId))) return { ok: false, error: SO_GESTOR };
  const r = await cancelarAmostra(a.id, v.data.motivo);
  if (r.ok) atualizarTelas();
  return r;
}

/** As amostras vão num envio só: mesma concessão e mesmo laboratório. A concessão sai da primeira; o banco confere as outras. */
export async function despacharAmostrasAction(entrada: {
  laboratorioId: string;
  data: string;
  transportadoPor: string;
  observacao: string;
  amostras: string[];
}): Promise<ResultadoComId | Falha> {
  await requireUser();
  const v = ENVIO_AMOSTRA_SCHEMA.safeParse(entrada);
  if (!v.success) return invalido(v.error);
  const a = await amostraVisivel(v.data.amostras[0]);
  if (!a) return NAO_ENCONTRADA;
  if (!(await podeRegistrarAmostra(a.obraId))) return { ok: false, error: SO_CONSULTA };
  const r = await despacharAmostras(a.projetoId, v.data);
  if (r.ok) atualizarTelas();
  return r;
}

export async function cancelarEnvioAmostraAction(id: string, motivo: string): Promise<Resultado> {
  await requireUser();
  const v = CANCELAMENTO_AMOSTRA_SCHEMA.safeParse({ id, motivo });
  if (!v.success) return invalido(v.error);
  const lido = await lerEnvioAmostra(v.data.id);
  if (!lido.ok || !lido.envio) return { ok: false, error: "Envio não encontrado ou sem permissão." };
  if (!(await podeCancelarRemessa(lido.envio.projetoId))) return { ok: false, error: SO_GESTOR };
  const r = await cancelarEnvioAmostra(lido.envio.id, v.data.motivo);
  if (r.ok) atualizarTelas();
  return r;
}

/** Chegada ao laboratório e correção dela. Vem como FormData por causa da foto. */
export async function receberAmostraAction(formData: FormData): Promise<Resultado> {
  const user = await requireUser();
  const v = CHEGADA_SCHEMA.safeParse({
    amostraId: formData.get("amostraId"),
    chegada: formData.get("chegada"),
    outra: formData.get("outra") ?? "",
    porQr: formData.get("porQr") === "true",
    observacao: formData.get("observacao") ?? "",
    motivo: formData.get("motivo") ?? "",
  });
  if (!v.success) return invalido(v.error);
  const a = await amostraVisivel(v.data.amostraId);
  if (!a) return NAO_ENCONTRADA;
  if (!(await podeReceberRemessa(a.projetoId))) return { ok: false, error: SO_CONSULTA };
  const foto = formData.get("foto");
  const r = await receberAmostra(user.id, v.data, foto instanceof File && foto.size > 0 ? foto : null);
  if (r.ok) atualizarTelas();
  return r;
}

export async function decidirAmostraAction(amostraId: string, recebimentoId: string, decisao: string, motivo: string): Promise<Resultado> {
  await requireUser();
  const v = DECISAO_AMOSTRA_SCHEMA.safeParse({ amostraId, recebimentoId, decisao, motivo });
  if (!v.success) return invalido(v.error);
  const a = await amostraVisivel(v.data.amostraId);
  if (!a) return NAO_ENCONTRADA;
  if (!(await podeCancelarRemessa(a.projetoId))) return { ok: false, error: SO_GESTOR };
  const r = await decidirAmostra(v.data.recebimentoId, v.data.decisao, v.data.motivo);
  if (r.ok) atualizarTelas();
  return r;
}

/** Abre a ficha de um ensaio já ligada à amostra, com obra, local e data da coleta preenchidos. */
export async function abrirFichaDaAmostraAction(amostraId: string, feCode: string): Promise<ResultadoComId> {
  await requireUser();
  const a = await amostraVisivel(amostraId);
  if (!a) return NAO_ENCONTRADA;
  if (!(await podePreencherFicha(a.obraId))) return { ok: false, error: SO_CONSULTA };
  const spec = FICHA_CATALOG[feCode];
  if (!spec || materialDaFicha(feCode) !== a.material) return { ok: false, error: "Este ensaio não usa o material da amostra." };

  const obra = a.obra ?? "A definir";
  const coleta = paraCampoLocal(a.colhidaEm).slice(0, 10);
  const tem = (campo: string) => spec.atributos.some((c) => c.name === campo);
  const valores = FICHA_INSERT_SCHEMA.safeParse({
    fe_code: feCode,
    familia: spec.familia,
    unidade: "A definir",
    obra,
    rodovia: "",
    pista: "",
    faixa: "",
    // O campo da ficha aceita 100 caracteres; o local da amostra, 120. O texto inteiro fica na amostra.
    estaca_km: a.local.slice(0, 100),
    contrato: "A definir",
    data_coleta: coleta,
    data_ensaio: hojeLocal(),
    atributos: { ...(tem("obra") ? { obra } : {}), ...(tem("data_coleta") ? { data_coleta: coleta } : {}) },
    resultado_bruto: {},
  });
  if (!valores.success) return { ok: false, error: valores.error.issues[0]?.message ?? "Dados da ficha inválidos." };
  const criada = await createFicha(a.obraId, {
    ...buildFichaInsert(valores.data, { tenantId: "", obraId: a.obraId, userId: null }),
    amostra_campo_id: a.id,
  });
  if (!criada.id) return { ok: false, error: criada.error ?? "Falha ao abrir a ficha." };
  atualizarTelas();
  return { ok: true, id: criada.id };
}
