"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ConfirmDialog } from "@/components/ui/Dialog";
import { alterarHomologacaoLiganteAction } from "./actions";

/**
 * Botão "Homologar" ou "Retirar homologação" de um fornecedor (0275). Quem decide se ele existe é a listagem
 * (`podeAdministrarCliente`); a regra de verdade fica no banco e a frase da recusa aparece embaixo do botão.
 * Retirar pede confirmação, porque vale também para os pedidos já abertos.
 */
export function HomologarFornecedor({ id, nome, homologado }: { id: string; nome: string; homologado: boolean }) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [pending, setPending] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function alterar(valor: boolean): Promise<string | null> {
    setPending(true);
    try {
      const r = await alterarHomologacaoLiganteAction(id, valor);
      if (!r.ok) return r.error;
      router.refresh();
      return null;
    } finally {
      setPending(false);
    }
  }

  async function aoClicar() {
    if (homologado) {
      setAberto(true);
      return;
    }
    setErro(await alterar(true));
  }

  return (
    <>
      <button
        type="button"
        onClick={() => void aoClicar()}
        disabled={pending}
        data-testid="fornecedor-homologar"
        aria-label={`${homologado ? "Retirar homologação de" : "Homologar"} ${nome}`}
        className="btn btn-outline btn-sm whitespace-nowrap max-sm:min-h-11 disabled:opacity-60"
      >
        {homologado ? "Retirar homologação" : "Homologar"}
      </button>
      {erro && (
        <p className="mt-1 text-app-label text-status-block-text" role="alert">
          {erro}
        </p>
      )}
      <ConfirmDialog
        open={aberto}
        onOpenChange={setAberto}
        titulo={`Retirar a homologação de "${nome}"`}
        descricao="Sem homologação, o fornecedor não recebe pedido de ligante e a nota dele não é gravada, nem nos pedidos já abertos."
        justificativaOpcional
        confirmarLabel="Confirmar retirada"
        cancelarLabel="Cancelar"
        onConfirmar={() => alterar(false)}
      />
    </>
  );
}
