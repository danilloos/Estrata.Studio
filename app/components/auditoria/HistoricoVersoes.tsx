"use client";

/**
 * HistoricoVersoes — painel genérico de versões restauráveis (infra de
 * geo-auditoria + restauro, 2026-08-21, migration 0037).
 *
 * Generaliza `GradeHistoricoModal.tsx` (T-40.B, específico de `ficha_en_saio`)
 * para qualquer entidade da allowlist `ENTIDADES_RESTAURAVEIS`: em vez de ler
 * `atributos`/`resultado_bruto`/`resultado_calc` (schema fixo de ficha), usa
 * `calcularDiff(antes, depois)` (já genérico, vive em `lib/admin/schema.ts`)
 * sobre o jsonb completo de `auditoria`.
 *
 * Painel inline (não modal) — mais simples para embutir em qualquer tela de
 * detalhe. `podeRestaurar` já vem resolvido pelo server (is_tenant_admin()
 * ou gestor da obra) — o botão só aparece quando true; a RPC valida de novo
 * no banco (defesa em profundidade, nunca confia só na UI).
 */

import { useState } from "react";
import { useRouter } from "next/navigation";
import { calcularDiff, type AuditoriaRow, type EntidadeRestauravel } from "@/lib/admin/schema";
import { restaurarVersaoAction } from "@/lib/auditoria/actions";
import { useGeoCaptura } from "@/lib/hooks/useGeoCaptura";
import { FUSO_PADRAO, formatTimestamp } from "@/lib/domain/format";

export interface HistoricoVersoesProps {
entidadeTipo: EntidadeRestauravel;
entidadeId: string;
versoes: readonly AuditoriaRow[];
podeRestaurar: boolean;
/** Rota atual — revalidada após um restauro bem-sucedido. */
path: string;
}

export function HistoricoVersoes({
entidadeTipo,
entidadeId,
versoes,
podeRestaurar,
path,
}: HistoricoVersoesProps) {
const router = useRouter();
const capturarGeo = useGeoCaptura();
const [expandedId, setExpandedId] = useState<string | null>(null);
const [restaurandoId, setRestaurandoId] = useState<string | null>(null);
const [erro, setErro] = useState<string | null>(null);

function onRestaurar(auditoriaId: string) {
setErro(null);
setRestaurandoId(auditoriaId);
void (async () => {
try {
const geo = await capturarGeo();
const result = await restaurarVersaoAction(entidadeTipo, entidadeId, auditoriaId, path, geo);
if (result.ok) {
router.refresh();
} else {
setErro(result.error ?? "Falha ao restaurar.");
}
} finally {
setRestaurandoId(null);
}
})();
}

if (versoes.length === 0) {
return (
<div className="rounded-md border border-parchment p-3" data-testid="historico-versoes-empty">
<p className="text-app-body text-lichen">Sem versões anteriores registradas.</p>
</div>
);
}

return (
<div className="rounded-md border border-parchment" data-testid="historico-versoes">
<header className="flex items-center justify-between gap-2 p-3 border-b border-parchment">
<span className="text-app-body font-semibold text-forest-ink">Histórico de versões</span>
<span className="text-app-label text-lichen font-mono">
{versoes.length} {versoes.length === 1 ? "versão" : "versões"}
</span>
</header>

{erro && (
<p className="px-3 pt-2 text-app-label text-status-block-text" data-testid="historico-versoes-erro">
{erro}
</p>
)}

<ul className="flex flex-col divide-y divide-parchment">
{versoes.map((v) => {
const diffs = calcularDiff(v.antes, v.depois);
const isExpanded = expandedId === v.id;
const hasDiff = diffs.length > 0;
const isRestaurando = restaurandoId === v.id;
return (
<li key={v.id} className="p-3" data-testid="historico-versoes-item" data-auditoria-id={v.id}>
<div className="flex items-center justify-between gap-2 flex-wrap">
<div className="flex items-baseline gap-2 flex-wrap min-w-0">
<span className="text-app-label text-forest-ink/80 truncate" data-historico-autor>
{v.autor_nome ?? "—"}
</span>
<span className="text-app-label text-lichen">·</span>
<span className="text-app-label text-lichen" data-historico-data>
{formatTimestamp(v.ts, FUSO_PADRAO)}
</span>
{(v.capturado_lat != null && v.capturado_lng != null) && (
<>
<span className="text-app-label text-lichen">·</span>
<span className="text-app-label text-lichen font-mono" data-historico-geo>
{v.capturado_lat.toFixed(4)}, {v.capturado_lng.toFixed(4)}
</span>
</>
)}
</div>
<div className="flex items-center gap-2 shrink-0">
{hasDiff && (
<button
type="button"
onClick={() => setExpandedId(isExpanded ? null : v.id)}
className="text-app-label text-forest-ink hover:underline"
data-testid="historico-versoes-toggle"
>
{isExpanded ? "Ocultar" : "Ver alterações"}
</button>
)}
{podeRestaurar && (
<button
type="button"
onClick={() => onRestaurar(v.id)}
disabled={isRestaurando}
className="btn btn-outline btn-sm"
data-testid="historico-versoes-restaurar"
>
{isRestaurando ? "Restaurando…" : "Restaurar"}
</button>
)}
</div>
</div>
{isExpanded && hasDiff && (
<dl className="mt-2 flex flex-col gap-1" data-testid="historico-versoes-diff">
{diffs.map((d) => (
<div key={d.campo} className="flex items-baseline gap-2 text-app-label">
<dt className="font-mono text-forest-ink/70">{d.campo}</dt>
<dd className="text-forest-ink/80">
{d.antes ?? "—"} → {d.depois ?? "—"}
</dd>
</div>
))}
</dl>
)}
</li>
);
})}
</ul>
</div>
);
}
