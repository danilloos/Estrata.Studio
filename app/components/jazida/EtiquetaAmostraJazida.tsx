import { Campo, TarjaEtiqueta } from "@/components/testemunho/EtiquetaTestemunho";
import { QrCode } from "@/components/ui/QrCode";
import type { EtiquetaAmostraJazidaDados } from "@/lib/jazida_amostragem/etiqueta";

/** Etiqueta da amostra de jazida, 60 × 40 mm, com o CSS da etiqueta do concreto (o QR leva o endereço). */
export function EtiquetaAmostraJazida({ etiqueta: e }: { etiqueta: EtiquetaAmostraJazidaDados }) {
  return (
    <article className="etq etq-c" data-testid="etiqueta-jazida-amostra">
      <TarjaEtiqueta codigo={e.codigo} tipo={"Amostra\nde jazida"} />
      <div className="etq-meio">
        <QrCode value={e.qr} size={72} className="p-0!" ariaLabel={`QR Code da amostra ${e.codigo}`} />
        <div className="etq-dir">
          {e.concessionaria && (
            <span className="etq-conc" data-testid="etiqueta-concessionaria">
              {e.concessionaria}
            </span>
          )}
          <div className="etq-rompe">
            <span className="etq-rotulo">{e.guardarAte ? "Contraprova, guardar até" : "Finalidade"}</span>
            <strong data-testid="etiqueta-finalidade">{e.guardarAte ?? "Ensaio"}</strong>
          </div>
          <Campo rotulo="Quantidade" valor={e.quantidade} id="quantidade" />
          <Campo rotulo="Colhida em" valor={e.coletadaEm} id="data" />
        </div>
      </div>
      <div className="etq-pe">
        <div className="etq-linha">
          <span className="etq-c-corta etq-c-obra" data-testid="etiqueta-jazida">
            {e.jazida}
          </span>
          <span className="etq-c-corta etq-c-nf" data-testid="etiqueta-ponto">
            {e.ponto}
          </span>
        </div>
        <Campo rotulo="Lacre" valor={e.lacre} id="lacre" />
      </div>
    </article>
  );
}
