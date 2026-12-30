import { isIsoDate, OFFSET_BRASILIA } from "@/lib/domain/format";
import type { AuditoriaAcao, AuditoriaFiltro } from "./schema";

/** Parâmetros crus da URL de `/admin/auditoria`. */
export interface AuditoriaParams {
  entidade?: string;
  acao?: string;
  usuario?: string;
  de?: string;
  ate?: string;
  pagina?: string;
}

const ACOES = new Set(["INSERT", "UPDATE", "DELETE", "EVENTO"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DIA_REAL = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Dia válido e que existe no calendário (recusa 30/02, que `Date.parse` aceita). */
function diaValido(v: string | undefined): v is string {
  if (!v || !isIsoDate(v)) return false;
  const m = v.match(DIA_REAL)!;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

/** Parâmetros da URL → filtro da consulta (sem página). Valor inválido é descartado. */
export function filtroDeAuditoria(p: AuditoriaParams): Omit<AuditoriaFiltro, "pagina" | "porPagina"> {
  return {
    entidade: p.entidade || undefined,
    acao: p.acao && ACOES.has(p.acao) ? (p.acao as AuditoriaAcao) : undefined,
    userId: p.usuario && UUID.test(p.usuario) ? p.usuario : undefined,
    desde: diaValido(p.de) ? `${p.de}T00:00:00${OFFSET_BRASILIA}` : undefined,
    ate: diaValido(p.ate) ? `${p.ate}T23:59:59.999${OFFSET_BRASILIA}` : undefined,
  };
}

/** Endereço da tela com os filtros preservados (estado compartilhável). */
export function queryDeAuditoria(p: AuditoriaParams): string {
  const qs = new URLSearchParams();
  for (const k of ["entidade", "acao", "usuario", "de", "ate"] as const) {
    if (p[k]) qs.set(k, p[k]!);
  }
  if (p.pagina && p.pagina !== "1") qs.set("pagina", p.pagina);
  const s = qs.toString();
  return s ? `/admin/auditoria?${s}` : "/admin/auditoria";
}
