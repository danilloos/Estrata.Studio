"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FormPanel } from "@/components/ui/FormPanel";
import { criarTenantAction } from "@/lib/admin/tenant/actions";
import type { ConviteActionState } from "@/lib/admin/_shared";
import { AvisoConviteSemEmail } from "../usuarios/AvisoConviteSemEmail";
import { NovoIcon } from "@/components/icons/acao";

/**
 * Cadastro de novo cliente (tenant) — só platform_admin. Pede também quem administra a
 * empresa: essa pessoa recebe o convite por e-mail. Sem motor de e-mail, o link aparece
 * aqui para quem criou copiar (o cliente já existe; o formulário não reenvia).
 */
export function NovoTenantPanel() {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [nome, setNome] = useState("");
  const [slug, setSlug] = useState("");
  const [cnpj, setCnpj] = useState("");
  const [politicaNome, setPoliticaNome] = useState("");
  const [politicaCodigo, setPoliticaCodigo] = useState("");
  const [adminNome, setAdminNome] = useState("");
  const [adminEmail, setAdminEmail] = useState("");
  const [state, setState] = useState<ConviteActionState | null>(null);
  const [pending, setPending] = useState(false);

  const fieldError = (field: string) =>
    state && !state.ok ? state.fieldErrors?.[field] : undefined;
  const semEmail = state?.ok && state.emailEnviado === false && state.conviteLink ? state.conviteLink : null;

  function limpar() {
    setNome("");
    setSlug("");
    setCnpj("");
    setPoliticaNome("");
    setPoliticaCodigo("");
    setAdminNome("");
    setAdminEmail("");
    setState(null);
  }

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
          admin_nome: adminNome,
          admin_email: adminEmail,
        });
        setState(result);
        if (result.ok) {
          router.refresh();
          if (!result.conviteLink) {
            limpar();
            setAberto(false);
          }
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
      onOpenChange={(v) => {
        setAberto(v);
        if (!v && semEmail) limpar();
      }}
    >
    {semEmail ? (
      <div className="space-y-4">
        <AvisoConviteSemEmail link={semEmail} />
        <button
          type="button"
          onClick={() => {
            limpar();
            setAberto(false);
          }}
          className="btn btn-outline btn-sm"
        >
          Fechar
        </button>
      </div>
    ) : (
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

      <fieldset className="space-y-3">
        <legend className="text-app-label font-medium text-lichen">Administrador da empresa</legend>
        <p className="text-app-label text-lichen">
          Esta pessoa recebe um convite por e-mail e administra só esta empresa.
        </p>
        <label className="block">
          <span className="text-app-label text-lichen">Nome do administrador da empresa</span>
          <input
            value={adminNome}
            onChange={(e) => setAdminNome(e.target.value)}
            required
            className="mt-1 w-full px-3 py-2 rounded-input border border-data text-app-body"
          />
          {fieldError("admin_nome") && <p className="text-app-label text-status-block-text mt-1">{fieldError("admin_nome")}</p>}
        </label>
        <label className="block">
          <span className="text-app-label text-lichen">E-mail do administrador da empresa</span>
          <input
            type="email"
            value={adminEmail}
            onChange={(e) => setAdminEmail(e.target.value)}
            required
            className="mt-1 w-full px-3 py-2 rounded-input border border-data text-app-body"
          />
          {fieldError("admin_email") && <p className="text-app-label text-status-block-text mt-1">{fieldError("admin_email")}</p>}
        </label>
      </fieldset>

      {state && !state.ok && <p className="text-app-label text-status-block-text">{state.error}</p>}

      <div className="flex items-center gap-3">
        <button type="submit" disabled={pending} className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap">
          <NovoIcon width={20} height={20} />
          {pending ? "Criando…" : "Criar cliente e enviar convite"}
        </button>
        <button
          type="button"
          onClick={() => {
            setAberto(false);
            setState(null);
          }}
          className="btn btn-outline btn-sm"
        >
          Cancelar
        </button>
      </div>
    </form>
    )}
    </FormPanel>
  );
}
