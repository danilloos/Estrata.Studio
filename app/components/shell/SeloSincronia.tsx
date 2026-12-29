"use client";

import { StatusBadge } from "@/components/ui/StatusBadge";
import { useOfflineQueue } from "@/lib/offline/useOfflineQueue";

/**
 * Selo do alto da tela: diz se tudo o que foi registrado neste aparelho já chegou ao servidor. Só lê a fila; quem
 * envia e lista os registros é o `ConnectivityPortal`. Registro de outra obra também conta, porque ainda não foi enviado.
 */
export function SeloSincronia() {
  const { items, online, pendingCount, errorCount, outraObraCount } = useOfflineQueue({ soLeitura: true });
  if (!items) return null;
  const aEnviar = pendingCount + outraObraCount;
  const className = "hidden! xl:inline-flex!";
  if (errorCount > 0) return <StatusBadge status="bloqueado" label={`${errorCount} com erro`} className={className} />;
  if (!online) return <StatusBadge status="pendente" label="Sem conexão" className={className} />;
  if (aEnviar > 0) return <StatusBadge status="pendente" label={`${aEnviar} a enviar`} className={className} />;
  return <StatusBadge status="sincronizado" className={className} />;
}
