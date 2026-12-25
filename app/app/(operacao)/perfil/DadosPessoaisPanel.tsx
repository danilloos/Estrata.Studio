"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { salvarPerfilAction, type PerfilActionState } from "@/lib/perfil/actions";
import type { PerfilDados } from "@/lib/perfil/schema";
import { SalvarIcon } from "@/components/icons/acao";

/**
 * DadosPessoaisPanel — nome completo, cargo, setor (Task usuário
 * 2026-08-22 #3; telefone removido em T-181, `SPECS-Pavicycle.studio.md
 * §Conta-Cancelamento §7`). Mesmo padrão visual de `TrocarSenhaPanel.tsx` (painel
 * irmão nesta mesma tela).
 */
export function DadosPessoaisPanel({ dados }: { dados: PerfilDados }) {
  const router = useRouter();
  const [nome, setNome] = useState(dados.nome ?? "");
  const [cargo, setCargo] = useState(dados.cargo ?? "");
  const [setor, setSetor] = useState(dados.setor ?? "");
  const [pending, setPending] = useState(false);
  const [state, setState] = useState<PerfilActionState | null>(null);

  const fieldError = (field: string): string | undefined =>
    state && !state.ok ? state.fieldErrors?.[field] : undefined;

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    void (async () => {
      try {
        const result = await salvarPerfilAction({ nome, cargo, setor });
        setState(result);
        if (result.ok) router.refresh();
      } finally {
        setPending(false);
      }
    })();
  }

  return (
    <div className="rounded-card bg-paper p-5 elev-lattice max-w-md" data-dados-pessoais-panel>
      <div className="flex items-center gap-2.5 mb-4">
        <span className="pill-category">Perfil</span>
        <span className="font-display text-app-card text-forest-ink">Dados pessoais</span>
      </div>

      <form onSubmit={onSubmit} className="flex flex-col gap-3.5" noValidate>
        <label className="block">
          <span className="text-app-label font-medium text-lichen">Nome completo</span>
          <input
            value={nome}
            onChange={(e) => setNome(e.target.value)}
            disabled={pending}
            className="mt-1 w-full px-3 py-2 rounded-input border border-data text-app-body disabled:opacity-60"
          />
          {fieldError("nome") && (
            <p role="alert" className="mt-1 text-app-label text-status-block-text">
              {fieldError("nome")}
            </p>
          )}
        </label>

        <label className="block">
          <span className="text-app-label font-medium text-lichen">Cargo</span>
          <input
            value={cargo}
            onChange={(e) => setCargo(e.target.value)}
            disabled={pending}
            className="mt-1 w-full px-3 py-2 rounded-input border border-data text-app-body disabled:opacity-60"
          />
        </label>

        <label className="block">
          <span className="text-app-label font-medium text-lichen">Setor</span>
          <input
            value={setor}
            onChange={(e) => setSetor(e.target.value)}
            disabled={pending}
            className="mt-1 w-full px-3 py-2 rounded-input border border-data text-app-body disabled:opacity-60"
          />
        </label>

        {state && !state.ok && state.error && (
          <p role="alert" data-error className="text-app-label text-status-block-text">
            {state.error}
          </p>
        )}
        {state?.ok && (
          <p data-sucesso className="text-app-label text-status-ok-text">
            Dados salvos.
          </p>
        )}

        <button type="submit" disabled={pending} className="btn btn-fill btn-sm self-start inline-flex items-center gap-2 whitespace-nowrap">
          <SalvarIcon width={20} height={20} />
          {pending ? "Salvando…" : "Salvar dados"}
        </button>
      </form>
    </div>
  );
}
