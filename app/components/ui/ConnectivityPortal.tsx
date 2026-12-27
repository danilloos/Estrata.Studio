"use client";

/**
 * ConnectivityPortal (T-60) — overlay de conectividade + fila offline.
 *
 * Montado no layout `(operacao)`. Responsabilidades:
 * 1. Registra o service worker (/sw.js). A atualização é automática: o SW
 * novo faz skipWaiting no install e a página recarrega no controllerchange.
 * 2. Banner "sem conexão" quando offline.
 * 3. Chip de pendências (fila IndexedDB) + lista expansível com
 * retry/dismiss para erros permanentes (conflitos LWW — ADR-002 D3).
 *
 * Estado vem do `useOfflineQueue` (eventos: online/offline, visibility,
 * interval 60s, queue-changed dos enqueues).
 */

import { EnviarArquivoIcon } from "@/components/icons/acao";
import { useEffect, useState } from "react";
import { useOfflineQueue } from "@/lib/offline/useOfflineQueue";
import { definirOrigemOffline } from "@/lib/offline/origem";
import type { OrigemOffline } from "@/lib/offline/protocol";
import { OFFLINE_KIND_LABEL } from "@/lib/offline/protocol";
import { definirContextoRascunho } from "@/lib/rascunho/contexto";

export function ConnectivityPortal({ origem, clienteId }: { origem?: OrigemOffline; clienteId?: string | null }) {
// T-214 B-01: informa obra + usuário à fila (o cookie da obra é httpOnly).
// Na renderização, antes dos efeitos que drenam a fila.
definirOrigemOffline(origem ?? null);
// Rascunho automático: usuário + cliente + obra. Sem um deles, o rascunho fica desligado.
definirContextoRascunho(origem && clienteId ? { userId: origem.userId, obraId: origem.obraId, clienteId } : null);
const { online, draining, pendingCount, errorCount, outraObraCount, items, dismiss, retry } =
useOfflineQueue();
const [open, setOpen] = useState(false);

// ---------------------------------------------------------------- SW
useEffect(() => {
// T-94: SW registrado só em produção. `_next/static` é cache-first
// assumindo imutabilidade por hash (comentário no próprio sw.js) — em
// `next dev` os chunks HMR mudam sem trocar de URL, então o SW serve
// bundle velho pro cliente enquanto o servidor já recompilou (achado real
// desta sessão, via Sentry: ReferenceError + hydration mismatch causados
// por isso, não por bug de código). `NODE_ENV` é inlined em build time —
// o branch de dev nem entra no bundle de produção.
if (
process.env.NODE_ENV !== "production" ||
typeof navigator === "undefined" ||
!("serviceWorker" in navigator)
) {
return;
}
let registration: ServiceWorkerRegistration | undefined;
let onControllerChange: (() => void) | undefined;

navigator.serviceWorker
.register("/sw.js")
.then((reg) => {
registration = reg;
})
.catch(() => undefined); // SW falhou (browser antigo) — app segue online-only

onControllerChange = () => window.location.reload();
navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);

return () => {
if (onControllerChange) {
navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
}
registration = undefined;
};
}, []);

// ---------------------------------------------------------------- render
const errorItems = items?.filter((op) => op.status === "error") ?? [];

return (
<>
{/* Portal canto inferior direito */}
{(pendingCount > 0 || errorCount > 0 || !online) && (
<div className="fixed bottom-4 right-4 z-60 flex flex-col items-end gap-2 max-w-[380px]">
{/* Lista expansível */}
{open && (items?.length ?? 0) > 0 && (
<div
data-offline-list
className="bg-white rounded-lg border border-black/10 shadow-lg w-full max-h-[320px] overflow-y-auto"
>
<div className="px-3.5 py-2.5 border-b border-black/5 text-[13px] font-semibold text-black/50">
Lançamentos offline
</div>
<ul className="list-none p-0 m-0">
{items?.map((op) => (
<li
key={op.id}
data-offline-item={op.status}
className="px-3.5 py-2.5 border-b border-black/5 last:border-b-0 flex items-start gap-2.5"
>
<span
className={`mt-[5px] w-2 h-2 rounded-full flex-none ${
op.status === "error"
? "bg-status-block-dot"
: op.status === "syncing"
? "bg-status-warn-bg animate-pulse"
: "bg-lichen"
}`}
aria-hidden
/>
<div className="flex-1 min-w-0">
<div className="text-[12.5px] font-semibold text-black/80 truncate">
{OFFLINE_KIND_LABEL[op.kind]}
</div>
<div className="text-[12px] text-black/55 truncate">
{op.summary}
</div>
{op.status === "error" && op.lastError && (
<div className="text-[12px] text-status-block-text mt-1" role="alert">
{op.lastError}
</div>
)}
{op.status !== "error" && op.attempts > 0 && (
<div className="text-[12px] text-black/40 mt-0.5">
aguardando rede · {op.attempts} tentativa(s)
</div>
)}
</div>
{op.status === "error" && (
<div className="flex flex-col gap-1 flex-none">
<button
type="button"
onClick={() => void retry(op.id)}
className="inline-flex min-h-11 min-w-11 items-center justify-center px-2 text-[12px] font-semibold text-forest-ink hover:underline"
>
tentar de novo
</button>
<button
type="button"
onClick={() => void dismiss(op.id)}
className="inline-flex min-h-11 min-w-11 items-center justify-center px-2 text-[12px] text-black/45 hover:underline"
>
descartar
</button>
</div>
)}
</li>
))}
</ul>
</div>
)}

{/* Chip de status */}
<div className="flex items-center gap-2">
{!online && (
<span
role="status"
data-offline-banner
className="bg-status-warn-bg text-status-warn-text border border-status-warn-dot rounded-lg px-3 py-2 text-[12px] font-semibold"
>
Sem conexão — lançamentos salvos offline
</span>
)}
{(pendingCount > 0 || errorCount > 0 || outraObraCount > 0) && (
<button
title={outraObraCount > 0 ? "Registros feitos em outra obra: entre naquela obra para enviá-los." : undefined}
type="button"
data-offline-chip
aria-expanded={open}
onClick={() => setOpen((v) => !v)}
className={`rounded-lg px-3 py-2 text-[12px] font-semibold border transition-colors ${
errorCount > 0
? "bg-status-block-dot/10 text-status-block-text border-status-block-dot hover:bg-status-block-dot/20"
: "bg-white text-black/70 border-black/15 hover:bg-black/4"
}`}
>
{draining && <EnviarArquivoIcon width={16} height={16} className="mr-1.5 inline animate-pulse" />}
{pendingCount > 0
? `${pendingCount} pendente(s) de sync`
: errorCount > 0
? `${errorCount} com erro`
: "sincronizado"}
{errorCount > 0 && ` · ${errorCount} erro(s)`}
{outraObraCount > 0 && ` · ${outraObraCount} de outra obra`}
</button>
)}
</div>
</div>
)}
</>
);
}
