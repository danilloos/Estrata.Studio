"use client";

import { useState } from "react";
import { trocarSenhaAction } from "@/lib/neon/auth-actions";
import { SalvarIcon } from "@/components/icons/acao";

const SENHA_MIN = 8;

/**
 * Troca de senha pra usuário JÁ AUTENTICADO — DS §Componentes, FormPanel.
 *
 * `trocarSenhaAction` (Managed Better Auth) exige a senha atual e, ao
 * suceder, troca o cookie pela sessão nova e manda o aviso "senha alterada"
 * (`notificarSenhaAlterada`, Resend).
 */
export function TrocarSenhaPanel() {
  const [senhaAtual, setSenhaAtual] = useState("");
  const [senha, setSenha] = useState("");
  const [confirmacao, setConfirmacao] = useState("");
  const [pending, setPending] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [sucesso, setSucesso] = useState(false);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErro(null);
    setSucesso(false);

    if (senha.length < SENHA_MIN) {
      setErro(`A nova senha precisa ter pelo menos ${SENHA_MIN} caracteres.`);
      return;
    }
    if (senha !== confirmacao) {
      setErro("As senhas não coincidem.");
      return;
    }

    setPending(true);
    try {
      // A senha atual é conferida pelo Neon Auth (`/change-password`), que
      // também revoga as outras sessões abertas (§Migracao-Neon §3).
      const r = await trocarSenhaAction(senhaAtual, senha);
      if (!r.ok) {
        setErro(r.error);
        return;
      }
      setSucesso(true);
      setSenhaAtual("");
      setSenha("");
      setConfirmacao("");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="rounded-card bg-paper p-5 elev-lattice max-w-md" data-trocar-senha-panel>
      <div className="flex items-center gap-2.5 mb-4">
        <span className="pill-category">Perfil</span>
        <span className="font-display text-app-card text-forest-ink">Trocar senha</span>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col gap-3.5" noValidate>
        <label className="block">
          <span className="text-app-label font-medium text-lichen">Senha atual</span>
          <input
            type="password"
            autoComplete="current-password"
            value={senhaAtual}
            onChange={(e) => setSenhaAtual(e.target.value)}
            disabled={pending}
            className="mt-1 w-full px-3 py-2 rounded-input border border-data text-app-body disabled:opacity-60"
          />
        </label>

        <label className="block">
          <span className="text-app-label font-medium text-lichen">Nova senha</span>
          <input
            type="password"
            autoComplete="new-password"
            value={senha}
            onChange={(e) => setSenha(e.target.value)}
            disabled={pending}
            className="mt-1 w-full px-3 py-2 rounded-input border border-data text-app-body disabled:opacity-60"
          />
        </label>

        <label className="block">
          <span className="text-app-label font-medium text-lichen">Confirmar nova senha</span>
          <input
            type="password"
            autoComplete="new-password"
            value={confirmacao}
            onChange={(e) => setConfirmacao(e.target.value)}
            disabled={pending}
            className="mt-1 w-full px-3 py-2 rounded-input border border-data text-app-body disabled:opacity-60"
          />
        </label>

        {erro && (
          <p role="alert" data-error className="text-app-label text-status-block-text">
            {erro}
          </p>
        )}
        {sucesso && (
          <p data-sucesso className="text-app-label text-status-ok-text">
            Senha alterada.
          </p>
        )}

        <button type="submit" disabled={pending} className="btn btn-fill btn-sm self-start inline-flex items-center gap-2 whitespace-nowrap">
          <SalvarIcon width={20} height={20} />
          {pending ? "Salvando…" : "Salvar nova senha"}
        </button>
      </form>
    </div>
  );
}
