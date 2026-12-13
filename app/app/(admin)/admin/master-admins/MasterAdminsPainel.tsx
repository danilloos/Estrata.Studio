"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FormPanel } from "@/components/ui/FormPanel";
import { concederMasterAction, revogarMasterAction } from "@/lib/platform/master";
import type { MasterAdminRow, UsuarioElegivel } from "@/lib/platform/queries";

interface MasterAdminsPainelProps {
  linhas: MasterAdminRow[];
  elegiveis: UsuarioElegivel[];
  /** Usuário logado — a RPC recusa revogar o próprio perfil, a tela nem oferece. */
  euId: string;
  origemNome: string;
}

/**
 * T-209 (D4/D5) — lista de Master Admins, painel flutuante para conceder
 * (só usuários do cliente de origem) e revogação com confirmação na linha.
 */
export function MasterAdminsPainel({ linhas, elegiveis, euId, origemNome }: MasterAdminsPainelProps) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [confirmando, setConfirmando] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  function executar(acao: () => Promise<{ ok: boolean; error?: string }>, aoSucesso: () => void) {
    setErro(null);
    setPending(true);
    void (async () => {
      try {
        const r = await acao();
        if (!r.ok) {
          setErro(r.error ?? "Falha ao gravar.");
          return;
        }
        aoSucesso();
        router.refresh();
      } catch {
        setErro("Falha ao gravar. Tente novamente.");
      } finally {
        setPending(false);
      }
    })();
  }

  return (
    <div>
      <header className="flex items-start justify-between gap-4">
        <div>
          <div className="pill-category inline-block">Master Admin</div>
          <h1 className="mt-2.5 font-display text-app-h1 text-forest-ink">Master Admins</h1>
          <p className="mt-1 max-w-2xl text-app-body text-lichen">
            Quem pode entrar em qualquer cliente da plataforma. Tudo o que fizerem fica na
            auditoria do cliente, com o autor &quot;Suporte VDC (Master Admin)&quot;.
          </p>
        </div>
        <FormPanel
          title="Conceder perfil Master Admin"
          ctaLabel="+ Conceder perfil"
          open={aberto}
          onOpenChange={setAberto}
        >
          {elegiveis.length === 0 ? (
            <p className="text-app-body text-lichen">
              Nenhum usuário elegível. Só usuários ativos de {origemNome} podem receber o perfil.
            </p>
          ) : (
            <ul className="list-none space-y-2 p-0">
              {elegiveis.map((u) => (
                <li key={u.id} className="flex items-center justify-between gap-3">
                  <span className="text-app-body text-forest-ink">
                    {u.nome} <span className="text-lichen">· {u.email}</span>
                  </span>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() =>
                      executar(
                        () => concederMasterAction(u.id),
                        () => setAberto(false)
                      )
                    }
                    className="rounded-sm bg-forest-ink px-3 py-1.5 text-app-label text-white disabled:opacity-60"
                  >
                    Conceder a {u.nome}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </FormPanel>
      </header>

      {erro && (
        <p role="alert" className="mt-4 text-app-body text-status-block-text">
          {erro}
        </p>
      )}

      <table className="mt-6 w-full text-left text-app-body">
        <thead>
          <tr className="border-b border-data text-app-label text-lichen">
            <th className="py-2 pr-4 font-medium">Nome</th>
            <th className="py-2 pr-4 font-medium">E-mail</th>
            <th className="py-2 font-medium">Ação</th>
          </tr>
        </thead>
        <tbody>
          {linhas.map((l) => (
            <tr key={l.id} className="border-b border-data">
              <td className="py-2 pr-4 text-forest-ink">{l.nome}</td>
              <td className="py-2 pr-4 text-lichen">{l.email}</td>
              <td className="py-2">
                {l.id === euId ? (
                  <span className="text-app-label text-lichen">Você</span>
                ) : confirmando === l.id ? (
                  <span className="flex items-center gap-2">
                    <span className="text-app-label text-forest-ink">
                      Revogar o perfil de {l.nome}? Essa pessoa perde o acesso a todos os clientes.
                    </span>
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() =>
                        executar(
                          () => revogarMasterAction(l.id),
                          () => setConfirmando(null)
                        )
                      }
                      className="rounded-sm bg-status-block-bg px-3 py-1 text-app-label text-status-block-text"
                    >
                      Confirmar revogação
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmando(null)}
                      className="text-app-label text-lichen underline"
                    >
                      Cancelar
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmando(l.id)}
                    className="text-app-label text-forest-ink underline"
                  >
                    Revogar
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
