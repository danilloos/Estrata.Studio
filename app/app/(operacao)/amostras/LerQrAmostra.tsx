"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { VisorQr, detectorDoNavegador } from "@/components/ui/VisorQr";
import { codigoDoQr } from "@/lib/domain/amostra/amostra";

/** Abre a amostra pela etiqueta. Só aparece no navegador que lê QR; sem ele, a busca da lista faz o mesmo. */
export function LerQrAmostra({ amostras }: { amostras: { id: string; codigo: string }[] }) {
  const router = useRouter();
  const [temLeitor, setTemLeitor] = useState(false);
  const [lendo, setLendo] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => setTemLeitor(!!detectorDoNavegador()), []);

  function lido(texto: string) {
    setLendo(false);
    const codigo = codigoDoQr(texto);
    if (!codigo) return setErro("Este QR não é de uma etiqueta de amostra.");
    const amostra = amostras.find((a) => a.codigo === codigo);
    if (!amostra) return setErro(`A amostra ${codigo} não está na sua lista. Confira a concessão e o laboratório de destino.`);
    router.push(`/amostras/${amostra.id}?qr=1`);
  }

  if (!temLeitor) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setErro(null);
          setLendo(true);
        }}
        className="btn btn-outline btn-sm inline-flex items-center gap-2 whitespace-nowrap min-h-[44px]"
      >
        Ler QR
      </button>
      {erro && (
        <p role="alert" className="basis-full rounded-input bg-status-warn-bg px-3 py-2 text-app-body text-status-warn-text">
          {erro}
        </p>
      )}
      {lendo && (
        <VisorQr titulo="Ler QR da amostra" instrucao="Aponte para o QR da etiqueta da amostra." semCamera="cancele e busque pelo código na lista" onCancelar={() => setLendo(false)} onLido={lido} />
      )}
    </>
  );
}
