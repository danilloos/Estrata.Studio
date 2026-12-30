"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AnularIcon, ReabrirIcon } from "@/components/icons/acao";
import { ConfirmDialog } from "@/components/ui/Dialog";
import { MOTIVO_EVENTO_MAX } from "@/lib/domain/testemunho/laudo";
import { marcarCamadaEnsaiarAction } from "@/app/(operacao)/sondagens/testemunho_actions";

export interface MarcarCamadaProps {
  sondagemId: string;
  camadaId: string;
  letra: string;
  /** A camada está marcada para não ensaiar: o botão desfaz a marca. */
  marcada: boolean;
}

/** Marca a camada do testemunho para não ensaiar, com motivo, ou desfaz a marca (0246). O banco confere de novo. */
export function MarcarCamada({ sondagemId, camadaId, letra, marcada }: MarcarCamadaProps) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const Icone = marcada ? ReabrirIcon : AnularIcon;
  const acao = marcada ? "Voltar a ensaiar" : "Não ensaiar";

  async function confirmar(motivo: string): Promise<string | null> {
    try {
      const r = await marcarCamadaEnsaiarAction(sondagemId, camadaId, marcada, motivo);
      if (!r.ok) return r.error ?? "Não foi possível gravar. Tente de novo.";
    } catch {
      return "Sem resposta do servidor. Atualize a página e confira antes de tentar de novo.";
    }
    router.refresh();
    return null;
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setAberto(true)}
        aria-label={`${acao} a camada ${letra}`}
        className="btn btn-outline btn-sm inline-flex items-center gap-2 whitespace-nowrap min-h-[44px]"
      >
        <Icone aria-hidden="true" />
        {acao}
      </button>
      <ConfirmDialog
        open={aberto}
        onOpenChange={setAberto}
        titulo={`${acao} a camada ${letra}`}
        descricao={
          marcada
            ? "A marca sai e o laudo volta a esperar um ensaio com resultado nesta camada. A mudança fica no histórico."
            : "O laudo sai sem ensaio desta camada e mostra o motivo. A marca pode ser desfeita e fica no histórico."
        }
        justificativaLabel={marcada ? "Motivo (opcional)" : "Motivo de não ensaiar"}
        justificativaMax={MOTIVO_EVENTO_MAX}
        justificativaOpcional={marcada}
        confirmarLabel="Confirmar"
        cancelarLabel="Voltar"
        onConfirmar={confirmar}
      />
    </>
  );
}
