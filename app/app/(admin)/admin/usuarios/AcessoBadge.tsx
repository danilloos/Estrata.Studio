import type { UsuarioRow } from "@/lib/admin/schema";

const BASE = "inline-block rounded-badge px-2.5 py-1 text-app-label";

/** Estado de acesso do usuário — Bloqueado tem prioridade sobre Convite pendente. */
export function AcessoBadge({ usuario }: { usuario: Pick<UsuarioRow, "bloqueado" | "convite_pendente"> }) {
  if (usuario.bloqueado) {
    return <span className={`${BASE} bg-status-block-bg text-status-block-text`}>Bloqueado</span>;
  }
  if (usuario.convite_pendente) {
    return <span className={`${BASE} bg-status-warn-bg text-status-warn-text`}>Convite pendente</span>;
  }
  return <span className={`${BASE} bg-status-ok-bg text-status-ok-text`}>Ativo</span>;
}
