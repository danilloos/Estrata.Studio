"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ConfirmDialog } from "@/components/ui/Dialog";
import { cancelarMoldagemAction } from "@/lib/concreto/actions";
import { MOTIVO_MAX } from "@/lib/domain/concreto/moldagem";

/**
 * Cancelar moldagem registrada por engano (nunca apaga). Quem decide se o botão existe é a página, pela mesma função
 * da action (`podeCancelarMoldagem`); a recusa do servidor aparece no próprio diálogo.
 */
export function CancelarMoldagem({ moldagemId, codigo }: { moldagemId: string; codigo: string }) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);

  async function confirmar(motivo: string): Promise<string | null> {
    const r = await cancelarMoldagemAction(moldagemId, motivo);
    if (!r.ok) return r.error ?? "Não foi possível cancelar a moldagem. Tente de novo.";
    router.refresh();
    return null;
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setAberto(true)}
        className="btn btn-outline btn-sm inline-flex items-center gap-2 whitespace-nowrap min-h-[44px]"
        data-testid="cancelar-moldagem"
      >
        Cancelar moldagem
      </button>
      <ConfirmDialog
        open={aberto}
        onOpenChange={setAberto}
        titulo={`Cancelar a moldagem ${codigo}`}
        descricao="A moldagem sai da lista, mas fica guardada com o motivo no histórico. O código não volta a ser usado, e a moldagem não recebe mais correção, ligação nem etiqueta. Só é possível cancelar sem cilindro ligado a ficha."
        justificativaLabel="Motivo do cancelamento"
        confirmarLabel="Cancelar a moldagem"
        cancelarLabel="Voltar"
        justificativaMax={MOTIVO_MAX}
        onConfirmar={confirmar}
      />
    </>
  );
}
