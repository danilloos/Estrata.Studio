"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ConfirmDialog } from "@/components/ui/Dialog";
import { descartarArquivoAction } from "@/lib/admin/superficie/actions";
import { JUSTIFICATIVA_MAX, JUSTIFICATIVA_MIN } from "@/lib/admin/superficie/schema";
import { useAvisoDescarte } from "./AvisoDescarte";

/**
 * Botão "Descartar" de um arquivo com a carga parada e o diálogo de confirmação com justificativa.
 * Quem decide se o botão existe é a tabela (arquivo não completo e `podeAdministrarCliente`); a regra de verdade
 * fica no banco e a action devolve a frase da recusa, que o diálogo mostra junto do campo.
 */
export function DescartarArquivo({ arquivoId, nome }: { arquivoId: string; nome: string }) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const avisar = useAvisoDescarte();

  async function confirmar(justificativa: string): Promise<string | null> {
    const r = await descartarArquivoAction(arquivoId, justificativa);
    if (!r.ok) return r.error ?? "Não foi possível descartar o arquivo agora. Tente de novo.";
    avisar();
    router.refresh();
    return null;
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setAberto(true)}
        data-testid={`descartar-${arquivoId}`}
        aria-label={`Descartar o arquivo ${nome}`}
        className="btn btn-outline btn-sm whitespace-nowrap max-sm:min-h-11 max-sm:min-w-11"
      >
        Descartar
      </button>
      <ConfirmDialog
        open={aberto}
        onOpenChange={setAberto}
        titulo={`Descartar o arquivo "${nome}"`}
        descricao="Os pontos gravados deste arquivo saem do banco e deixam de contar no teto de pontos do cliente. O arquivo pode ser enviado de novo. O original guardado no armazenamento não é apagado. O descarte fica registrado na auditoria, com a sua justificativa."
        justificativaLabel="Justificativa do descarte"
        confirmarLabel="Descartar arquivo"
        cancelarLabel="Cancelar"
        justificativaMin={JUSTIFICATIVA_MIN}
        justificativaMax={JUSTIFICATIVA_MAX}
        onConfirmar={confirmar}
      />
    </>
  );
}
