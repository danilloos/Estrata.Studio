import Link from "next/link";

/**
 * T-250 6c (DECISÃO-92): aplicação aberta pela descarga em dia anterior não fecha sozinha; aparece em destaque
 * para o apontador ou o gestor fechar (a área entra só no fechamento; até lá fica fora da soma de área).
 */
export function AplicacoesParaFecharAviso({ quantidade }: { quantidade: number }) {
  if (quantidade <= 0) return null;
  const texto =
    quantidade === 1
      ? "1 aplicação da descarga de dia anterior ainda aberta (área em aberto)."
      : `${quantidade} aplicações da descarga de dias anteriores ainda abertas (área em aberto).`;
  return (
    <p role="status" className="flex flex-wrap items-center gap-3 rounded-md bg-status-warn-bg text-status-warn-text p-3 text-app-body font-semibold">
      {texto}
      <Link href="/descarga" className="min-h-11 inline-flex items-center underline">Fechar na descarga</Link>
    </p>
  );
}
