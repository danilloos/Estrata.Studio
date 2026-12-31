import { Campo, TarjaEtiqueta } from "@/components/testemunho/EtiquetaTestemunho";
import { QrCode } from "@/components/ui/QrCode";
import { MATERIAL_ROTULO, rotuloOrigem } from "@/lib/domain/amostra/amostra";
import { formatDecimalAte } from "@/lib/domain/format";
import { dataHora } from "@/lib/domain/testemunho/extracao";
import type { AmostraLinha } from "@/lib/amostra_campo/queries";

export type AmostraEtiqueta = Pick<AmostraLinha, "codigo" | "material" | "origem" | "local" | "massaKg" | "colhidaEm">;

/** Etiqueta da amostra, 60 × 40 mm, no papel da etiqueta de testemunho. O QR traz só o código. */
export function EtiquetaAmostra({ amostra: a, concessionaria }: { amostra: AmostraEtiqueta; concessionaria: string | null }) {
  return (
    <article className="etq" data-testid="etiqueta-amostra">
      <TarjaEtiqueta codigo={a.codigo} tipo="Amostra" />
      <div className="etq-meio">
        <QrCode value={a.codigo} size={72} className="p-0!" ariaLabel={`QR Code da amostra ${a.codigo}`} />
        <div className="etq-dir">
          {concessionaria && (
            <span className="etq-conc" data-testid="etiqueta-concessionaria">
              {concessionaria}
            </span>
          )}
          <strong data-testid="etiqueta-material">{MATERIAL_ROTULO[a.material]}</strong>
          <span data-testid="etiqueta-origem">{rotuloOrigem(a.material, a.origem)}</span>
          <Campo rotulo="Quantidade" valor={`${formatDecimalAte(a.massaKg, 3)} kg`} id="quantidade" />
        </div>
      </div>
      <div className="etq-pe">
        <Campo rotulo="Local" valor={a.local} id="local" />
        <Campo rotulo="Colhida em" valor={dataHora(a.colhidaEm)} id="data" />
      </div>
    </article>
  );
}
