/**
 * T-214 B-01 — contexto (obra + usuário) em que a fila offline está sendo
 * usada agora. O cookie da obra ativa é `httpOnly`, então o navegador não o
 * lê: quem informa é o layout da operação, via `ConnectivityPortal`.
 *
 * Módulo de estado do cliente (uma aba = um contexto). `null` = desconhecido:
 * nada é carimbado e o drain não filtra (comportamento antigo).
 */

import { origemPorUsuario, type OfflineOpKind, type OrigemOffline } from "./protocol";

let atual: OrigemOffline | null = null;

export function definirOrigemOffline(origem: OrigemOffline | null): void {
  atual = origem;
}

export function origemOffline(): OrigemOffline | null {
  return atual;
}

/**
 * A op pode ser enviada no contexto atual? Op antiga (sem origem) ou contexto desconhecido: sim.
 * T-250.5b: kinds cujo contexto é o USUÁRIO (a saída de carga é da usina, não da obra ativa; a troca de
 * motorista vai dentro dela) não ficam presos se o fiscal trocar de obra.
 */
export function pertenceAoContexto(op: { origem?: OrigemOffline; kind?: OfflineOpKind }, contexto: OrigemOffline | null): boolean {
  if (!op.origem || !contexto) return true;
  if (op.origem.userId !== contexto.userId) return false;
  return (op.kind !== undefined && origemPorUsuario(op.kind)) || op.origem.obraId === contexto.obraId;
}
