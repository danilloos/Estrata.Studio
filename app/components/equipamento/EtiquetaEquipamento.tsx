import { Campo, TarjaEtiqueta } from "@/components/testemunho/EtiquetaTestemunho";
import { QrCode } from "@/components/ui/QrCode";
import type { EtiquetaEquipamentoDados } from "@/lib/equipamento/etiqueta";

/**
 * Etiqueta do equipamento, 60 × 40 mm, com o CSS da etiqueta do concreto (o QR leva o endereço). A validade da calibração sai em
 * destaque (DECISÃO-515): a cada calibração imprime-se outra etiqueta.
 */
export function EtiquetaEquipamento({ etiqueta: e }: { etiqueta: EtiquetaEquipamentoDados }) {
  return (
    <article className="etq etq-c" data-testid="etiqueta-equipamento">
      <TarjaEtiqueta codigo={e.codigo} tipo="Equipamento" />
      <div className="etq-meio">
        <QrCode value={e.qr} size={72} className="p-0!" ariaLabel={`QR Code do equipamento ${e.codigo}`} />
        <div className="etq-dir">
          {e.concessionaria && (
            <span className="etq-conc" data-testid="etiqueta-concessionaria">
              {e.concessionaria}
            </span>
          )}
          <div className="etq-rompe">
            <span className="etq-rotulo">Calibração válida até</span>
            <strong data-testid="etiqueta-validade" {...(e.validoAte === null ? { "data-vazio": "true" } : {})}>
              {e.validoAte}
            </strong>
          </div>
          <Campo rotulo="Calibrado em" valor={e.calibradoEm} id="calibracao" />
          {e.marca && <Campo rotulo="Marca" valor={e.marca} id="marca-equipamento" />}
        </div>
      </div>
      <div className="etq-pe">
        <span className="etq-c-corta etq-c-obra" data-testid="etiqueta-descricao">
          {e.descricao}
        </span>
        <Campo rotulo="Certificado" valor={e.certificado} id="certificado" />
      </div>
    </article>
  );
}
