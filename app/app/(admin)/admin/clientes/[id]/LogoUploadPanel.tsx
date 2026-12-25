"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Dropzone } from "@/components/ui/Dropzone";
import { uploadLogoAction } from "@/lib/admin/tenant/actions";
import { uploadProjetoLogoAction } from "@/lib/admin/projeto/actions";
import type { AdminActionState } from "@/lib/admin/_shared";
import { EnviarArquivoIcon } from "@/components/icons/acao";

/**
 * LogoUploadPanel — logomarca da concessão (Task usuário 2026-08-22 #2).
 * Ação separada de `salvarTenantAction` (FormData vs objeto plano — ver
 * comentário em `lib/admin/actions.ts:uploadLogoAction`).
 */
export function LogoUploadPanel({
  tenantId,
  projetoId,
  titulo = "Logomarca",
  logoUrl,
}: {
  /** Logo do cliente. */
  tenantId?: string;
  /** T-210 — logo da concessão (tem precedência sobre `tenantId`). */
  projetoId?: string;
  titulo?: string;
  logoUrl: string | null;
}) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [pending, setPending] = useState(false);
  const [state, setState] = useState<AdminActionState | null>(null);

  function onEnviar() {
    if (!file) return;
    setPending(true);
    void (async () => {
      try {
        const fd = new FormData();
        fd.append("logo", file);
        const result = projetoId
          ? await uploadProjetoLogoAction(projetoId, fd)
          : await uploadLogoAction(tenantId ?? "", fd);
        setState(result);
        if (result.ok) {
          setFile(null);
          router.refresh();
        }
      } finally {
        setPending(false);
      }
    })();
  }

  return (
    <div className="rounded-card bg-paper p-5 elev-lattice">
      <div className="flex items-center gap-2.5 mb-4">
        <span className="pill-category">Cadastro</span>
        <span className="font-display text-app-card text-forest-ink">{titulo}</span>
      </div>

      {logoUrl && (
        <div className="mb-3 flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- logo dinâmico de storage, sem otimização next/image necessária aqui */}
          <img src={logoUrl} alt="Logo atual" className="h-12 w-auto rounded-sm border border-data" />
          <span className="text-app-label text-mist">Logo atual</span>
        </div>
      )}

      <Dropzone
        accept="image/png,image/jpeg,image/webp,image/gif"
        label="Arraste o logo aqui ou clique"
        hint="PNG, JPEG, WebP ou GIF — até 2 MB"
        onFiles={(files) => setFile(files[0] ?? null)}
      />

      {state && !state.ok && (
        <p className="mt-2 text-app-label text-status-block-text">{state.error}</p>
      )}
      {state?.ok && (
        <p className="mt-2 text-app-label text-status-ok-text">Logo atualizado.</p>
      )}

      <button
        type="button"
        onClick={onEnviar}
        disabled={!file || pending}
        className="mt-3 btn btn-fill btn-sm disabled:opacity-60 inline-flex items-center gap-2 whitespace-nowrap"
      >
        <EnviarArquivoIcon width={20} height={20} />
        {pending ? "Enviando…" : "Enviar logo"}
      </button>
    </div>
  );
}
