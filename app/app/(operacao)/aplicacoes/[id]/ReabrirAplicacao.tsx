"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { inputCls } from "@/components/ui/inputCls";
import { ReabrirIcon } from "@/components/icons/acao";
import { reabrirAplicacaoAction } from "@/lib/descarga/actions";

/**
 * 0204 (P5): o gestor ou o administrador reabre a aplicação fechada, com justificativa obrigatória (vai para a trilha de
 * auditoria). A página só mostra este botão para quem passa em `podeGerirAplicacao` (a mesma função da action). Depois de
 * reaberta, o apontador corrige e fecha de novo. Sem `<form>`: chama a action direto, com trava de toque duplo.
 */
export function ReabrirAplicacao({ aplicacaoId }: { aplicacaoId: string }) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [justificativa, setJustificativa] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const enviando = useRef(false);

  async function reabrir() {
    if (enviando.current) return;
    enviando.current = true;
    setErro(null);
    setPending(true);
    try {
      const fd = new FormData();
      fd.set("aplicacao_id", aplicacaoId);
      fd.set("justificativa", justificativa);
      const r = await reabrirAplicacaoAction(null, fd);
      if (!r?.ok) return setErro((r && "error" in r && r.error) || "Falha ao reabrir a aplicação.");
      setAberto(false);
      router.refresh();
    } finally {
      enviando.current = false;
      setPending(false);
    }
  }

  if (!aberto) {
    return (
      <button type="button" onClick={() => setAberto(true)} data-testid="reabrir-aplicacao"
        className="inline-flex items-center gap-2 min-h-[48px] px-3 rounded-md font-semibold text-app-body border border-subtle">
        <ReabrirIcon width={20} height={20} />
        Reabrir aplicação
      </button>
    );
  }
  return (
    <div className="space-y-2" data-testid="reabrir-form">
      <label htmlFor={`reabrir-${aplicacaoId}`} className="block text-app-label">Justificativa da reabertura</label>
      <textarea id={`reabrir-${aplicacaoId}`} rows={3} maxLength={500} value={justificativa}
        onChange={(e) => setJustificativa(e.target.value)} className={`${inputCls(false)} min-h-[96px]`} />
      <p className="text-app-label text-lichen">Reaberta, o apontador corrige e fecha de novo. A justificativa fica registrada.</p>
      <div className="flex gap-2">
        <button type="button" disabled={pending || justificativa.trim() === ""} onClick={() => void reabrir()}
          className="min-h-[48px] px-3 rounded-md font-semibold text-app-body flex-1 bg-forest-ink text-paper disabled:opacity-50">
          Confirmar reabertura
        </button>
        <button type="button" onClick={() => setAberto(false)} className="min-h-[48px] px-3 rounded-md font-semibold text-app-body border border-subtle">
          Voltar
        </button>
      </div>
      {erro && <p role="alert" className="text-app-label text-status-block-text">{erro}</p>}
    </div>
  );
}
