import type { SituacaoObra } from "@/lib/domain/obra/escolha";

/** Obra pausada ou encerrada: diz em toda tela da obra por que o lançamento novo é recusado (DECISÃO-525, item 11). */
export function AvisoObraParada({ situacao }: { situacao: SituacaoObra | null | undefined }) {
  if (situacao !== "pausado" && situacao !== "encerrado") return null;
  return (
    <p role="status" data-testid="aviso-obra-parada" className="mx-4 mt-4 rounded-md bg-status-warn-bg p-3 text-app-body text-status-warn-text lg:mx-6">
      A obra está {situacao === "pausado" ? "pausada" : "encerrada"} e não aceita lançamento novo. O que já começou pode terminar. O
      administrador da concessão reativa a obra no cadastro de obras.
    </p>
  );
}
