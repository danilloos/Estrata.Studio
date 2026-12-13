import { z } from "@/lib/zod";
import { INACTIVITY_TIMEOUT_MS } from "@/lib/session-timeout";

/**
 * T-262 (DECISÃO-98) — trilha de assunção do Master Admin.
 * As listas abaixo espelham os CHECKs de `platform_assuncao` (0145); o teste
 * `platform_assuncao_paridade_sql.test.ts` garante a paridade.
 */
export const MOTIVOS_ASSUNCAO = [
  "suporte_cliente",
  "implantacao",
  "correcao_dado",
  "investigacao_erro",
  "outro",
] as const;
export type MotivoAssuncao = (typeof MOTIVOS_ASSUNCAO)[number];

export const MOTIVO_ASSUNCAO_LABEL: Readonly<Record<MotivoAssuncao, string>> = {
  suporte_cliente: "Suporte a pedido do cliente",
  implantacao: "Implantação",
  correcao_dado: "Correção de dado",
  investigacao_erro: "Investigação de erro",
  outro: "Outro",
};

export const FIM_ASSUNCAO_TIPOS = ["voltou", "trocou", "logout"] as const;
export type FimAssuncaoTipo = (typeof FIM_ASSUNCAO_TIPOS)[number];

export const MOTIVO_TEXTO_MAX = 200;

export const motivoAssuncaoSchema = z
  .object({
    tipo: z.enum(MOTIVOS_ASSUNCAO),
    texto: z.string().trim().max(MOTIVO_TEXTO_MAX).optional(),
  })
  .refine((m) => m.tipo !== "outro" || (m.texto?.length ?? 0) > 0, {
    message: 'Descreva o motivo em "Outro".',
    path: ["texto"],
  });
export type MotivoAssuncaoInput = z.infer<typeof motivoAssuncaoSchema>;

export interface AssuncaoLinha {
  id: string;
  masterNome: string;
  tenantId: string;
  tenantNome: string | null;
  motivoTipo: MotivoAssuncao;
  motivoTexto: string | null;
  inicio: string;
  ultimoAcesso: string;
  fim: string | null;
  fimTipo: FimAssuncaoTipo | null;
}

export type FimExibidoTipo = FimAssuncaoTipo | "expirou" | "em_andamento";

export const FIM_EXIBIDO_LABEL: Readonly<Record<FimExibidoTipo, string>> = {
  voltou: "Voltou ao cliente de origem",
  trocou: "Trocou de cliente",
  logout: "Saiu do sistema",
  expirou: "Fim por expiração da sessão",
  em_andamento: "Em andamento",
};

/**
 * Fim mostrado na trilha: o gravado; sem ele, o último acesso quando já passou
 * a janela de inatividade (1 h); senão a assunção ainda está em andamento.
 */
export function fimExibido(
  l: Pick<AssuncaoLinha, "fim" | "fimTipo" | "ultimoAcesso">,
  agoraMs: number
): { fim: string | null; tipo: FimExibidoTipo } {
  if (l.fim && l.fimTipo) return { fim: l.fim, tipo: l.fimTipo };
  const ultimo = Date.parse(l.ultimoAcesso);
  if (Number.isFinite(ultimo) && agoraMs - ultimo > INACTIVITY_TIMEOUT_MS) {
    return { fim: l.ultimoAcesso, tipo: "expirou" };
  }
  return { fim: null, tipo: "em_andamento" };
}

/** "Suporte a pedido do cliente" ou "Outro: texto". */
export function motivoLegivel(tipo: MotivoAssuncao, texto: string | null): string {
  const base = MOTIVO_ASSUNCAO_LABEL[tipo];
  return texto ? `${base}: ${texto}` : base;
}
