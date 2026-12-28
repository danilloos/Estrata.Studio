import "server-only";

import { after } from "next/server";
import { logger } from "@/lib/logger";
import { notificarNcCargaRetida } from "@/lib/tarefa/nc/queries";
import { createAdminClient } from "@/lib/supabase-admin";
import { sendSystemEmail } from "@/lib/notifications/enviar";
import { assuntoEmail, renderEmailShell } from "@/lib/notifications/email-shell";
import { marcaDoCliente } from "@/lib/notifications/marca";
import { APP_URL } from "@/lib/app-url";
import { CONFERENCIA_MOTIVO_LABEL, isConferenciaMotivo } from "./status";

export interface AvisoNc {
  ncId: string;
  numero: string | null;
}

/** NCs que a saída abriu e que avisam por e-mail: carga retida (DECISÃO-80) e NC de localização NOVA (4b). */
export function avisosDaSaida(r: {
  status: string;
  ncId?: string | null;
  ncNumero?: string | null;
  ncLocalizacao?: { id: string; numero: string | null; nova: boolean } | null;
}): AvisoNc[] {
  return [
    r.status === "retida" && r.ncId ? { ncId: r.ncId, numero: r.ncNumero ?? null } : null,
    r.ncLocalizacao?.nova ? { ncId: r.ncLocalizacao.id, numero: r.ncLocalizacao.numero } : null,
  ].filter((a): a is AvisoNc => !!a);
}

/**
 * Pendência de conferência (DECISÃO-83): avisa por e-mail o fiscal que fez a saída, os gestores da obra
 * de destino e os admins do cliente. Leitura pela conexão do dono (o fiscal pode não ser membro da obra
 * de destino; mesma razão de `notificarNcCargaRetida`). Falha só loga.
 */
export async function notificarPendenciaConferencia(saidaId: string): Promise<void> {
  const admin = createAdminClient();
  const { data: s } = await admin
    .from("saida_carga")
    .select("id, tenant_id, usina_id, codigo, placa, conferencia_motivos, criado_por, lote_id, obra_id")
    .eq("id", saidaId)
    .maybeSingle();
  if (!s) return;
  const saida = s as unknown as {
    tenant_id: string; usina_id: string; codigo: string; placa: string; conferencia_motivos: string[] | null;
    criado_por: string | null; lote_id: string; obra_id: string;
  };
  const { data: obra } = await admin.from("obra").select("projeto_id").eq("id", saida.obra_id).maybeSingle();
  const { data: membros } = await admin
    .from("projeto_membership")
    .select("user_id")
    .eq("projeto_id", (obra as { projeto_id: string } | null)?.projeto_id ?? null)
    .eq("role", "gestor");
  const gestores = ((membros ?? []) as { user_id: string }[]).map((m) => m.user_id);
  const { data: usuarios } = await admin.from("app_user").select("id, nome, email, is_tenant_admin").eq("tenant_id", saida.tenant_id);
  const destinatarios = ((usuarios ?? []) as { id: string; nome: string; email: string; is_tenant_admin: boolean }[])
    .filter((u) => u.email && (u.is_tenant_admin || gestores.includes(u.id) || u.id === saida.criado_por));
  const motivos = (saida.conferencia_motivos ?? []).map((m) => (isConferenciaMotivo(m) ? CONFERENCIA_MOTIVO_LABEL[m] : m));
  const href = `${APP_URL}/saidas?usina=${saida.usina_id}&lote=${saida.lote_id}&ticket=${saidaId}`;
  const marca = destinatarios.length > 0 ? await marcaDoCliente(saida.tenant_id) : null;
  for (const u of destinatarios) {
    sendSystemEmail({
      to: u.email,
      subject: assuntoEmail(`Carga ${saida.codigo} — pendência de conferência`),
      ...renderEmailShell({
        marca,
        preheader: `A carga ${saida.codigo} foi aceita e precisa de conferência.`,
        titulo: `Carga ${saida.codigo} — pendência de conferência`,
        nome: u.nome,
        status: { tom: "atencao", texto: "Pendência de conferência" },
        paragrafos: [
          "A saída foi feita sem internet e chegou ao servidor com conflito.",
          "A carga foi aceita e precisa de conferência.",
          "Na tela da saída, aceite a carga com justificativa ou cancele-a.",
        ],
        dados: [
          { rotulo: "Carga", valor: saida.codigo },
          { rotulo: "Placa", valor: saida.placa },
          { rotulo: "Motivo", valor: motivos.join("; ") },
        ],
        cta: { label: "Abrir saída", href },
        motivo: "Você recebeu este aviso porque acompanha as saídas desta obra como fiscal, gestor ou administrador.",
      }),
    }).catch((err: unknown) => logger.warn({ err, saidaId }, "[carga.notificarPendenciaConferencia] envio"));
  }
}

/** DECISÃO-84: o aviso da pendência também roda depois da resposta. */
export function agendarAvisoConferencia(saidaId: string): void {
  after(async () => {
    try {
      await notificarPendenciaConferencia(saidaId);
    } catch (err) {
      logger.warn({ err, saidaId }, "[carga] aviso da pendência de conferência");
    }
  });
}

/**
 * Aviso por e-mail das NCs da saída. DECISÃO-84: roda em `after()`, depois da resposta (o fiscal não
 * espera o e-mail); falha só loga e nunca desfaz a saída. Usado pela action online e pelo /api/sync.
 */
export function agendarAvisosNc(avisos: AvisoNc[]): void {
  if (avisos.length === 0) return;
  after(async () => {
    for (const aviso of avisos) {
      try {
        await notificarNcCargaRetida(aviso);
      } catch (err) {
        logger.warn({ err, ncId: aviso.ncId }, "[carga] aviso da NC");
      }
    }
  });
}
