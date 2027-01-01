import { explicacaoMassa, textoMassa, type QuantidadeRegistrada } from "@/lib/fresado/medida";

/** Massa na listagem: "18,0 t", com "estimada" embaixo enquanto a densidade é a da literatura; ou "Cancelada". */
export function MassaDoFresado({ registro }: { registro: Pick<QuantidadeRegistrada, "massa" | "cancelado_em"> }) {
  const { massa, cancelado_em } = registro;
  return (
    <span className={cancelado_em ? "text-status-block-text font-semibold" : "text-forest-ink"} title={massa ? explicacaoMassa(massa) : undefined}>
      {textoMassa(registro)}
      {massa?.origem === "literatura" && <span className="block text-app-label text-lichen">estimada</span>}
    </span>
  );
}
