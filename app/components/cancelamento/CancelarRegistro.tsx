"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ConfirmDialog } from "@/components/ui/Dialog";
import { cancelarRegistroAction } from "@/lib/cancelamento/actions";
import { MOTIVO_CANCELAMENTO_MAX, type TabelaCancelavel } from "@/lib/cancelamento/schema";

/** Botão de cancelar com motivo. Quem decide se ele existe é a página; a recusa do banco aparece no próprio diálogo. */
export function CancelarRegistro({
  tabela,
  id,
  rotulo,
  titulo,
  efeito,
}: {
  tabela: TabelaCancelavel;
  id: string;
  /** Texto do botão e da confirmação. Ex.: "Cancelar fresagem". */
  rotulo: string;
  titulo: string;
  /** O que acontece depois de cancelar. */
  efeito: string;
}) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);

  async function confirmar(motivo: string): Promise<string | null> {
    const r = await cancelarRegistroAction(tabela, id, motivo);
    if (!r.ok) return r.error ?? "Não foi possível cancelar. Tente de novo.";
    router.refresh();
    return null;
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setAberto(true)}
        className="btn btn-outline btn-sm inline-flex items-center gap-2 whitespace-nowrap min-h-[44px]"
        data-testid={`cancelar-${id}`}
      >
        {rotulo}
      </button>
      <ConfirmDialog
        open={aberto}
        onOpenChange={setAberto}
        titulo={titulo}
        descricao={`${efeito} O registro não é apagado: fica guardado com o motivo no histórico.`}
        justificativaLabel="Motivo do cancelamento"
        confirmarLabel={rotulo}
        cancelarLabel="Voltar"
        justificativaMax={MOTIVO_CANCELAMENTO_MAX}
        onConfirmar={confirmar}
      />
    </>
  );
}
