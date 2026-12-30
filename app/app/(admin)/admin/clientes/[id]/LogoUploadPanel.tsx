"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { Dropzone } from "@/components/ui/Dropzone";
import { uploadLogoAction } from "@/lib/admin/tenant/actions";
import { uploadProjetoLogoAction } from "@/lib/admin/projeto/actions";
import type { AdminActionState } from "@/lib/admin/_shared";
import { EnviarArquivoIcon } from "@/components/icons/acao";
import { lerLogo } from "@/lib/theme/coresDaLogo";

/**
 * LogoUploadPanel — logomarca do cliente ou da concessão (Task usuário 2026-08-22 #2).
 * Ação separada de `salvarTenantAction` (FormData vs objeto plano — ver
 * comentário em `lib/admin/actions.ts:uploadLogoAction`).
 *
 * A do cliente tem duas versões, sempre PNG com fundo transparente: a padrão, de onde sai a cor do
 * cliente, e a branca, para a barra escura (DECISÃO-391).
 */
export function LogoUploadPanel({
  tenantId,
  projetoId,
  versao = "padrao",
  titulo = "Logomarca",
  logoUrl,
  onCor,
}: {
  /** Logo do cliente. */
  tenantId?: string;
  /** T-210 — logo da concessão (tem precedência sobre `tenantId`). */
  projetoId?: string;
  versao?: "padrao" | "branca";
  titulo?: string;
  logoUrl: string | null;
  /** Cor lida da logo padrão e já gravada como cor do cliente. */
  onCor?: (cor: string) => void;
}) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [pending, setPending] = useState(false);
  const [state, setState] = useState<AdminActionState | null>(null);
  const [recado, setRecado] = useState("Logo atualizado.");
  const branca = versao === "branca";

  function onEnviar() {
    if (!file) return;
    setPending(true);
    void (async () => {
      try {
        const fd = new FormData();
        fd.append("logo", file);
        let result: AdminActionState;
        let cor: string | undefined;
        if (projetoId) {
          result = await uploadProjetoLogoAction(projetoId, fd);
        } else {
          const logo = await lerLogo(file).catch(() => null);
          if (!logo?.transparente) {
            setState({ ok: false, error: "Use um PNG com fundo transparente." });
            return;
          }
          if (branca && !logo.clara) {
            setState({ ok: false, error: "Esta logo é escura e some na barra. Envie a versão branca." });
            return;
          }
          fd.append("versao", versao);
          cor = branca ? undefined : logo.cores[0];
          if (cor) fd.append("cor", cor);
          result = await uploadLogoAction(tenantId ?? "", fd);
        }
        setState(result);
        if (result.ok) {
          if (cor) onCor?.(cor);
          setRecado(
            cor
              ? `Logo atualizado. Cor do cliente lida da logo: ${cor}.`
              : projetoId || branca
                ? "Logo atualizado."
                : "Logo atualizado. Ela não tem cor própria; a cor do cliente ficou como estava.",
          );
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
        <span className="font-display text-app-card text-forest-ink">{titulo}</span>
      </div>

      {logoUrl && (
        <div className="mb-3 flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- logo dinâmico de storage, sem otimização next/image necessária aqui */}
          <img src={logoUrl} alt="Logo atual" className={clsx("h-12 w-auto rounded-sm border border-data", branca && "bg-forest-ink p-1.5")} />
          <span className="text-app-label text-mist">Logo atual</span>
        </div>
      )}

      <Dropzone
        accept={projetoId ? "image/png,image/jpeg,image/webp,image/gif" : "image/png"}
        label="Arraste o logo aqui ou clique"
        hint={projetoId ? "PNG, JPEG, WebP ou GIF — até 2 MB" : "PNG com fundo transparente, até 2 MB"}
        onFiles={(files) => {
          setFile(files[0] ?? null);
          setState(null);
        }}
      />

      {!projetoId && (
        <p className="mt-2 text-app-label text-lichen">
          {branca
            ? "Aparece no alto da barra esquerda, sobre o fundo escuro. Sem ela, a barra mostra a logo padrão em negativo: o que é escuro fica branco e as cores claras ficam."
            : "Aparece nas telas claras e nos relatórios. O sistema lê a cor principal dela e a usa como cor do cliente."}
        </p>
      )}

      {state && !state.ok && (
        <p role="alert" className="mt-2 text-app-label text-status-block-text">{state.error}</p>
      )}
      {state?.ok && (
        <p role="status" className="mt-2 text-app-label text-status-ok-text">{recado}</p>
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
