"use client";

import { useState } from "react";
import clsx from "clsx";
import { ConfirmDialog } from "@/components/ui/Dialog";
import { cancelarContaAction } from "@/lib/conta/actions";

const PALAVRA_CONFIRMACAO = "CANCELAR";

/** Texto fiel ao que a anonimização faz (§Conta-Cancelamento §3) — não promete "apagar" o que fica. */
const REMOCAO_DADOS =
  'Seu nome, e-mail, cargo e setor são removidos da conta. As atividades que você registrou continuam no sistema como "Usuário excluído", e o histórico de auditoria do cliente mantém os registros já feitos.';

/**
 * Cancelar a própria conta — SPECS-Pavicycle.studio.md §Conta-Cancelamento §3.
 *
 * A action reconfirma a senha atual, anonimiza e já limpa os cookies de
 * sessão; aqui só se leva o usuário ao login com o aviso. O `ConfirmDialog`
 * da DS exige um texto — usado como confirmação por digitação ("CANCELAR"),
 * já que uma ação irreversível de verdade não pode ser um clique distraído.
 */
export function CancelarContaPanel() {
  const [senhaAtual, setSenhaAtual] = useState("");
  const [confirmando, setConfirmando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  function pedirConfirmacao() {
    setErro(null);
    if (!senhaAtual) {
      setErro("Informe a senha atual.");
      return;
    }
    setConfirmando(true);
  }

  async function cancelar(digitado: string) {
    setErro(null);
    if (digitado.trim().toUpperCase() !== PALAVRA_CONFIRMACAO) {
      setErro(`Digite ${PALAVRA_CONFIRMACAO} para confirmar.`);
      return;
    }
    try {
      const r = await cancelarContaAction(senhaAtual);
      if (!r.ok) {
        setErro(r.error);
        return;
      }
      window.location.assign("/login?conta=cancelada");
    } catch {
      setErro("Não foi possível cancelar agora.");
    }
  }

  return (
    <div className="rounded-card bg-paper p-5 elev-lattice max-w-md" data-cancelar-conta-panel>
      <div className="flex items-center gap-2.5 mb-4">
        <span className="pill-category">Perfil</span>
        <span className="font-display text-app-card text-forest-ink">Cancelar conta</span>
      </div>

      <ul className="mb-4 list-disc pl-5 text-app-body text-lichen space-y-1">
        <li>{REMOCAO_DADOS}</li>
        <li>
          Você pode restaurar a conta depois, pelo mesmo e-mail, em &ldquo;Restaurar conta
          cancelada&rdquo; na tela de login. A conta volta sem nenhum acesso a projetos: o
          administrador do seu cliente precisa conceder de novo.
        </li>
      </ul>

      <div className="flex flex-col gap-3.5">
        <label className="block">
          <span className="text-app-label font-medium text-lichen">Senha atual</span>
          <input
            type="password"
            autoComplete="current-password"
            value={senhaAtual}
            onChange={(e) => setSenhaAtual(e.target.value)}
            className="mt-1 w-full px-3 py-2 rounded-input border border-data text-app-body"
          />
        </label>

        {erro && (
          <p role="alert" data-error className="text-app-label text-status-block-text">
            {erro}
          </p>
        )}

        <button
          type="button"
          onClick={pedirConfirmacao}
          className={clsx(
            "btn btn-sm self-start",
            "bg-status-block-text text-parchment hover:bg-status-block-text/90"
          )}
        >
          Cancelar conta
        </button>
      </div>

      <ConfirmDialog
        open={confirmando}
        onOpenChange={setConfirmando}
        titulo="Cancelar sua conta?"
        descricao={`${REMOCAO_DADOS} Você será desconectado. Esta ação não pode ser desfeita por você nesta tela.`}
        justificativaLabel={`Digite ${PALAVRA_CONFIRMACAO} para confirmar`}
        confirmarLabel="Cancelar minha conta"
        cancelarLabel="Manter minha conta"
        onConfirmar={cancelar}
      />
    </div>
  );
}
