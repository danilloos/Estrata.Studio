"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FormPanel } from "@/components/ui/FormPanel";
import { criarProjetoAction } from "@/lib/admin/obra/actions";
import type { AdminActionState } from "@/lib/admin/_shared";
import { NovoIcon } from "@/components/icons/acao";

/** Cadastro de projeto (concessão) — colapsado por padrão. */
export function NovoProjetoPanel() {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [nome, setNome] = useState("");
  const [codigo, setCodigo] = useState("");
  const [status, setStatus] = useState<"ativo" | "encerrado">("ativo");
  const [state, setState] = useState<AdminActionState | null>(null);
  const [pending, setPending] = useState(false);

  const fieldError = (field: string) =>
    state && !state.ok ? state.fieldErrors?.[field] : undefined;

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    void (async () => {
      try {
        const result = await criarProjetoAction({ nome, codigo, status });
        setState(result);
        if (result.ok) {
          setNome("");
          setCodigo("");
          setStatus("ativo");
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
      title="Novo projeto"
      ctaLabel="+ Novo projeto"
      open={aberto}
      onOpenChange={setAberto}
    >
    <form
      onSubmit={onSubmit}
      className="space-y-4"
    >
      <label className="block">
        <span className="text-app-label font-medium text-lichen">Nome</span>
        <input
          value={nome}
          onChange={(e) => setNome(e.target.value)}
          required
          className="mt-1 w-full px-3 py-2 rounded-input border border-data text-app-body"
        />
        {fieldError("nome") && (
          <p className="text-app-label text-status-block-text mt-1">{fieldError("nome")}</p>
        )}
      </label>

      <label className="block">
        <span className="text-app-label font-medium text-lichen">Código</span>
        <input
          value={codigo}
          onChange={(e) => setCodigo(e.target.value)}
          placeholder="código interno da concessão"
          className="mt-1 w-full px-3 py-2 rounded-input border border-data font-mono text-app-cell"
        />
        {fieldError("codigo") && (
          <p className="text-app-label text-status-block-text mt-1">{fieldError("codigo")}</p>
        )}
      </label>

      <label className="block">
        <span className="text-app-label font-medium text-lichen">Status</span>
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value as "ativo" | "encerrado")}
          className="mt-1 w-full px-3 py-2 rounded-input border border-data text-app-body"
        >
          <option value="ativo">Ativo</option>
          <option value="encerrado">Encerrado</option>
        </select>
      </label>

      {state && !state.ok && state.error !== fieldError("nome") && (
        <p className="text-app-label text-status-block-text">{state.error}</p>
      )}

      <div className="flex items-center gap-3">
        <button type="submit" disabled={pending} className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap">
          <NovoIcon width={20} height={20} />
          {pending ? "Criando…" : "Criar projeto"}
        </button>
        <button
          type="button"
          onClick={() => setAberto(false)}
          className="btn btn-outline btn-sm"
        >
          Cancelar
        </button>
      </div>
    </form>
    </FormPanel>
  );
}
