"use server";

import { revalidatePath } from "next/cache";
import { podeEncerrarRetencao, podeRegistrarSaida, podeResolverConferencia, requireUser } from "@/lib/auth";
import { fieldErrorsOf } from "@/lib/form/field-errors";
import { lerFotoSaida } from "./foto";
import { agendarAvisosNc, avisosDaSaida } from "./avisos";
import {
  CANCELAR_SAIDA_SCHEMA,
  DESTINO_RETIDA_SCHEMA,
  ENCERRAR_RETENCAO_SCHEMA,
  GPS_SCHEMA,
  REGISTRAR_SAIDA_SCHEMA,
  RESOLVER_CONFERENCIA_SCHEMA,
  type GpsSaida,
} from "./schema";
import type { SaidaStatus } from "./status";
import {
  cancelarSaida,
  encerrarRetencao,
  indicarDestinoRetida,
  registrarSaida,
  resolverConferencia,
  usinaDe,
} from "./queries";

/**
 * Actions da saída de carga (T-250 fatia 4a). Permissão pela usina do lote/saída com as
 * mesmas funções do botão (`podeRegistrarSaida`, `podeEncerrarRetencao`; SEC-5 item 4);
 * o banco repete a regra. Limite de 10 MB do corpo da action: o registro leva 2 fotos já reduzidas
 * no navegador (termômetro e caminhão estampada; a tela confere a soma antes de enviar). T-260 (D14):
 * a original sem estampa que uma tela antiga ainda mande é ignorada.
 */

const SEM_PERMISSAO = "Só o fiscal da usina, o gestor ou o administrador registra e cancela saída.";
const SEM_PERMISSAO_ENCERRAR = "Só o gestor ou o administrador encerra a retenção.";
const SEM_PERMISSAO_CONFERENCIA = "Só o gestor ou o administrador resolve a pendência de conferência.";

export type SaidaActionState =
  | { ok: true; id: string; codigo: string; status: SaidaStatus }
  | { ok: false; error?: string; fieldErrors?: Record<string, string> }
  | null;
export type SimplesState = { ok: true } | { ok: false; error?: string; fieldErrors?: Record<string, string> } | null;

const texto = (fd: FormData, nome: string): string => String(fd.get(nome) ?? "").trim();

const lerFoto = lerFotoSaida;

/** GPS do celular: nenhum campo = sem GPS (null); parcial ou fora da faixa = inválido. */
function lerGps(fd: FormData): GpsSaida | null | "invalido" {
  const campos = { lat: texto(fd, "gps_lat"), lng: texto(fd, "gps_lng"), precisaoM: texto(fd, "gps_precisao_m") };
  if (Object.values(campos).every((v) => v === "")) return null;
  const lidoEm = texto(fd, "gps_lido_em");
  const p = GPS_SCHEMA.safeParse(lidoEm ? { ...campos, lidoEm } : campos);
  return p.success && Object.values(campos).every((v) => v !== "") ? p.data : "invalido";
}

async function podePorUsinaDe(tabela: "lote_usinagem" | "saida_carga", id: string): Promise<boolean> {
  if (!id) return false;
  const usina = await usinaDe(tabela, id);
  return !!usina && (await podeRegistrarSaida(usina));
}

export async function registrarSaidaAction(_prev: SaidaActionState, fd: FormData): Promise<SaidaActionState> {
  await requireUser();
  if (!(await podePorUsinaDe("lote_usinagem", texto(fd, "lote_id")))) return { ok: false, error: SEM_PERMISSAO };

  const parsed = REGISTRAR_SAIDA_SCHEMA.safeParse({
    lote_id: texto(fd, "lote_id"),
    caminhao_id: texto(fd, "caminhao_id"),
    obra_id: texto(fd, "obra_id"),
    termometro_id: texto(fd, "termometro_id"),
    rodovia: texto(fd, "rodovia"),
    km: texto(fd, "km"),
    sentido: texto(fd, "sentido"),
    faixa: texto(fd, "faixa"),
    peso_t: texto(fd, "peso_t"),
    temperatura_c: texto(fd, "temperatura_c"),
    ticket_balanca: texto(fd, "ticket_balanca"),
    justificativa_peso: texto(fd, "justificativa_peso"),
    justificativa_empreiteira: texto(fd, "justificativa_empreiteira"),
    saida_id: texto(fd, "saida_id"),
    codigo: texto(fd, "codigo"),
    motorista_nome: texto(fd, "motorista_nome"),
    motorista_whatsapp: texto(fd, "motorista_whatsapp"),
  });
  const foto = await lerFoto(fd, "foto_termometro");
  // 4b: foto do caminhão COM estampa, da câmera ao vivo. T-260 (D14): `foto_caminhao_original` não é lida.
  const caminhao = await lerFoto(fd, "foto_caminhao");
  const gps = lerGps(fd);
  if (!parsed.success || !foto.foto || !caminhao.foto || gps === "invalido") {
    const fieldErrors = parsed.success ? {} : fieldErrorsOf(parsed.error);
    if (foto.erro) fieldErrors.foto_termometro = foto.erro;
    if (caminhao.erro) fieldErrors.foto_caminhao = `Foto do caminhão: ${caminhao.erro}`;
    if (gps === "invalido") fieldErrors.gps = "Localização do celular inválida. Tente de novo.";
    return { ok: false, error: "Verifique os campos.", fieldErrors };
  }

  const r = await registrarSaida(parsed.data, { termometro: foto.foto, caminhao: caminhao.foto }, gps);
  if (!r.ok) return { ok: false, error: r.error };
  // DECISÃO-80: a NC da carga retida avisa gestores e admins; 4b: a NC de localização só quando ABRE.
  // DECISÃO-84: o aviso vai para depois da resposta (after) e não há revalidatePath: a tela navega
  // para o ticket (página dinâmica, um render só); /nc é dinâmica e busca de novo ao abrir.
  agendarAvisosNc(avisosDaSaida(r));
  return { ok: true, id: r.id, codigo: r.codigo, status: r.status };
}

export async function cancelarSaidaAction(_prev: SimplesState, fd: FormData): Promise<SimplesState> {
  await requireUser();
  const parsed = CANCELAR_SAIDA_SCHEMA.safeParse({ saida_id: texto(fd, "saida_id"), motivo: texto(fd, "motivo") });
  if (!parsed.success) return { ok: false, error: "Informe o motivo.", fieldErrors: fieldErrorsOf(parsed.error) };
  if (!(await podePorUsinaDe("saida_carga", parsed.data.saida_id))) return { ok: false, error: SEM_PERMISSAO };
  const r = await cancelarSaida(parsed.data.saida_id, parsed.data.motivo);
  if (!r.ok) return { ok: false, error: r.error };
  revalidatePath("/saidas");
  return { ok: true };
}

export async function destinoRetidaAction(_prev: SimplesState, fd: FormData): Promise<SimplesState> {
  await requireUser();
  const parsed = DESTINO_RETIDA_SCHEMA.safeParse({ saida_id: texto(fd, "saida_id"), observacao: texto(fd, "observacao") });
  const foto = await lerFoto(fd, "foto_destino");
  if (!parsed.success || !foto.foto) {
    const fieldErrors = parsed.success ? {} : fieldErrorsOf(parsed.error);
    if (foto.erro) fieldErrors.foto_destino = foto.erro;
    return { ok: false, error: "Foto e observação são obrigatórias.", fieldErrors };
  }
  if (!(await podePorUsinaDe("saida_carga", parsed.data.saida_id))) return { ok: false, error: SEM_PERMISSAO };
  const r = await indicarDestinoRetida(parsed.data.saida_id, foto.foto, parsed.data.observacao);
  if (!r.ok) return { ok: false, error: r.error };
  revalidatePath("/saidas");
  return { ok: true };
}

/** Pendência de conferência da saída feita sem internet (DECISÃO-83): gestor/admin aceita com justificativa ou cancela. */
export async function resolverConferenciaAction(_prev: SimplesState, fd: FormData): Promise<SimplesState> {
  await requireUser();
  const parsed = RESOLVER_CONFERENCIA_SCHEMA.safeParse({
    saida_id: texto(fd, "saida_id"),
    decisao: texto(fd, "decisao"),
    justificativa: texto(fd, "justificativa"),
  });
  if (!parsed.success) return { ok: false, error: "Informe a decisão e a justificativa.", fieldErrors: fieldErrorsOf(parsed.error) };
  const usina = await usinaDe("saida_carga", parsed.data.saida_id);
  if (!usina || !(await podeResolverConferencia(usina))) return { ok: false, error: SEM_PERMISSAO_CONFERENCIA };
  const r = await resolverConferencia(parsed.data.saida_id, parsed.data.decisao, parsed.data.justificativa);
  if (!r.ok) return { ok: false, error: r.error };
  revalidatePath("/saidas");
  return { ok: true };
}

export async function encerrarRetencaoAction(_prev: SimplesState, fd: FormData): Promise<SimplesState> {
  await requireUser();
  const parsed = ENCERRAR_RETENCAO_SCHEMA.safeParse({ saida_id: texto(fd, "saida_id"), observacao: texto(fd, "observacao") });
  if (!parsed.success) return { ok: false, error: "Saída não identificada." };
  const usina = await usinaDe("saida_carga", parsed.data.saida_id);
  if (!usina || !(await podeEncerrarRetencao(usina))) return { ok: false, error: SEM_PERMISSAO_ENCERRAR };
  const r = await encerrarRetencao(parsed.data.saida_id, parsed.data.observacao ?? null);
  if (!r.ok) return { ok: false, error: r.error };
  revalidatePath("/saidas");
  return { ok: true };
}
