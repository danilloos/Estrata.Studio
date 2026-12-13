"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FormPanel } from "@/components/ui/FormPanel";
import { criarTenantAction } from "@/lib/admin/tenant/actions";
import type { AdminActionState } from "@/lib/admin/_shared";

/** Cadastro de nova concessão (tenant) — Task usuário 2026-08-22 #5, só platform_admin. */
export function NovoTenantPanel() {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [nome, setNome] = useState("");
  const [slug, setSlug] = useState("");
  const [cnpj, setCnpj] = useState("");
  const [politicaNome, setPoliticaNome] = useState("");
  const [politicaCodigo, setPoliticaCodigo] = useState("");
  const [state, setState] = useState<AdminActionState | null>(null);
  const [pending, setPending] = useState(false);

  const fieldError = (field: string) =>
    state && !state.ok ? state.fieldErrors?.[field] : undefined;

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    void (async () => {
      try {
        const result = await criarTenantAction({
          nome,
          slug,
          cnpj,
          politica_qualidade_nome: politicaNome,
          politica_qualidade_codigo: politicaCodigo,
        });
        setState(result);
        if (result.ok) {
          setNome("");
          setSlug("");
          setCnpj("");
          setPoliticaNome("");
          setPoliticaCodigo("");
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
      title="Nova concessão"
      ctaLabel="+ Nova concessão"
      open={aberto}
      onOpenChange={setAberto}
    >
    <form onSubmit={onSubmit} className="space-y-4">
      <label className="block">
        <span className="text-app-label font-medium text-lichen">Nome</span>
        <input
          value={nome}
          onChange={(e) => setNome(e.target.value)}
          required
          className="mt-1 w-full px-3 py-2 rounded-input border border-data text-app-body"
        />
        {fieldError("nome") && <p className="text-app-label text-status-block-text mt-1">{fieldError("nome")}</p>}
      </label>

      <label className="block">
        <span className="text-app-label font-medium text-lichen">Slug</span>
        <input
          value={slug}
          onChange={(e) => setSlug(e.target.value)}
          placeholder="minusculas-com-hifen"
          required
          className="mt-1 w-full px-3 py-2 rounded-input border border-data font-mono text-app-cell"
        />
        {fieldError("slug") && <p className="text-app-label text-status-block-text mt-1">{fieldError("slug")}</p>}
      </label>

      <label className="block">
        <span className="text-app-label font-medium text-lichen">CNPJ</span>
        <input
          value={cnpj}
          onChange={(e) => setCnpj(e.target.value)}
          placeholder="somente números"
          className="mt-1 w-full px-3 py-2 rounded-input border border-data font-mono text-app-cell tnum"
        />
        {fieldError("cnpj") && <p className="text-app-label text-status-block-text mt-1">{fieldError("cnpj")}</p>}
      </label>

      <fieldset className="space-y-3">
        <legend className="text-app-label font-medium text-lichen">Política de qualidade</legend>
        <label className="block">
          <span className="text-app-label text-lichen">Nome do documento</span>
          <input
            value={politicaNome}
            onChange={(e) => setPoliticaNome(e.target.value)}
            maxLength={200}
            placeholder="Política de Controle Tecnológico de Obras"
            className="mt-1 w-full px-3 py-2 rounded-input border border-data text-app-body"
          />
          {fieldError("politica_qualidade_nome") && <p className="text-app-label text-status-block-text mt-1">{fieldError("politica_qualidade_nome")}</p>}
        </label>
        <label className="block">
          <span className="text-app-label text-lichen">Código do documento</span>
          <input
            value={politicaCodigo}
            onChange={(e) => setPoliticaCodigo(e.target.value)}
            maxLength={60}
            placeholder="IN-ENG-01-R07"
            className="mt-1 w-full px-3 py-2 rounded-input border border-data font-mono text-app-cell"
          />
          {fieldError("politica_qualidade_codigo") && <p className="text-app-label text-status-block-text mt-1">{fieldError("politica_qualidade_codigo")}</p>}
        </label>
      </fieldset>

      {state && !state.ok && <p className="text-app-label text-status-block-text">{state.error}</p>}

      <div className="flex items-center gap-3">
        <button type="submit" disabled={pending} className="btn btn-fill btn-sm">
          {pending ? "Criando…" : "Criar concessão"}
        </button>
        <button type="button" onClick={() => setAberto(false)} className="btn btn-outline btn-sm">
          Cancelar
        </button>
      </div>
    </form>
    </FormPanel>
  );
}
