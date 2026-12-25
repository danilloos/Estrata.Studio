"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FormPanel } from "@/components/ui/FormPanel";
import { renomearProjetoAction } from "@/lib/admin/obra/actions";
import type { AdminActionState } from "@/lib/admin/_shared";
import { SalvarIcon } from "@/components/icons/acao";

/** Corrige o nome de um projeto (concessão). `pode` vem de `podeAdministrar`; sem ele não há botão. */
export function RenomearProjetoPanel({ projetoId, nomeAtual, pode }: { projetoId: string; nomeAtual: string; pode: boolean }) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [nome, setNome] = useState(nomeAtual);
  const [state, setState] = useState<AdminActionState | null>(null);
  const [pending, setPending] = useState(false);

  if (!pode) return null;

  const erroNome = state && !state.ok ? state.fieldErrors?.nome : undefined;

  function abrirOuFechar(open: boolean) {
    setAberto(open);
    if (open) {
      setNome(nomeAtual);
      setState(null);
    }
  }

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    void (async () => {
      try {
        const result = await renomearProjetoAction(projetoId, { nome });
        setState(result);
        if (result.ok) {
          setAberto(false);
          router.refresh();
        }
      } finally {
        setPending(false);
      }
    })();
  }

  return (
    <FormPanel
      title={`Renomear ${nomeAtual}`}
      ctaLabel="Renomear"
      ctaVariant="outline"
      storageKey="renomear-projeto"
      open={aberto}
      onOpenChange={abrirOuFechar}
    >
      <form onSubmit={onSubmit} className="space-y-4">
        <div>
          <label className="block">
            <span className="text-app-label font-medium text-lichen">Nome</span>
            <input
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              required
              className="mt-1 w-full px-3 py-2 rounded-input border border-data text-app-body"
            />
          </label>
          {erroNome && <p className="text-app-label text-status-block-text mt-1">{erroNome}</p>}
        </div>

        {state && !state.ok && !erroNome && <p className="text-app-label text-status-block-text">{state.error}</p>}

        <div className="flex items-center gap-3">
          <button type="submit" disabled={pending} className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap">
            <SalvarIcon width={20} height={20} />
            {pending ? "Salvando…" : "Salvar nome"}
          </button>
          <button type="button" onClick={() => setAberto(false)} className="btn btn-outline btn-sm">
            Cancelar
          </button>
        </div>
      </form>
    </FormPanel>
  );
}
