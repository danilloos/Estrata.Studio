import { QrCode } from "@/components/ui/QrCode";
import { TarjaEtiqueta } from "@/components/testemunho/EtiquetaTestemunho";
import type { EtiquetaCilindroDados } from "@/lib/domain/concreto/moldagem";

/**
 * Etiqueta do cilindro de concreto moldado, 60 × 40 mm, uma por cilindro. Usa a tarja e a base de CSS da etiqueta de testemunho
 * (`CSS_ETIQUETA`, que deve ir antes na mesma página), com a tarja só contornada; aqui só entra o que é do concreto. A data de
 * romper é o dado que o laboratório procura primeiro: sai em destaque. Só obra, peça concretada e nota fiscal cortam com
 * reticências; código, datas, idade e fck sempre saem inteiros. As etiquetas de equipamento e de amostra de jazida reusam este
 * CSS: o QR delas também leva um endereço.
 */
/** O QR leva o endereço do cilindro (versão 6, 41 módulos), mais denso que o da pista: é maior, e 4 módulos de margem são 1,9 mm. */
export const QR_CONCRETO_MM = 19.5;
export const QR_CONCRETO_MARGEM_MM = 2.1;

export const CSS_ETIQUETA_CONCRETO = `
.etq-c .etq-meio figure { margin: ${QR_CONCRETO_MARGEM_MM}mm 2.2mm ${QR_CONCRETO_MARGEM_MM}mm 2.4mm !important; }
.etq-c .etq-meio figure svg { width: ${QR_CONCRETO_MM}mm; height: ${QR_CONCRETO_MM}mm; }
.etq-c .etq-dir { gap: 0.8mm; padding-top: 1.2mm; }
.etq-rompe { border-top: 0.3mm solid #000; border-bottom: 0.3mm solid #000; padding: 0.8mm 0 0.5mm; white-space: nowrap; }
.etq-rompe > span { display: block; }
.etq-rompe > strong { display: block; font-size: 4.6mm; font-weight: 800; line-height: 1.05; }
.etq-rompe > strong[data-vazio] { height: 4.8mm; }
.etq-c-valor { font-weight: 700; white-space: nowrap; }
.etq-c-fim { margin-left: auto; }
.etq-c-idade { gap: 0.7mm; font-size: 2.5mm; }
.etq-c-idade > .etq-rotulo { font-size: 2.3mm; }
.etq-c .etq-pe { padding-bottom: 1.2mm; font-size: 2.6mm; }
.etq-c-corta { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.etq-c-obra { display: block; font-weight: 700; }
.etq-c-nf { flex: none; max-width: 50%; margin-left: auto; }
`;

export function EtiquetaConcreto({ etiqueta }: { etiqueta: EtiquetaCilindroDados }) {
  return (
    <article className="etq etq-c" data-testid="etiqueta-concreto">
      <TarjaEtiqueta codigo={etiqueta.codigo} tipo={"Concreto\nmoldado"} />
      <div className="etq-meio">
        <QrCode value={etiqueta.qr} size={72} className="p-0!" ariaLabel={`QR Code do cilindro ${etiqueta.codigo}`} />
        <div className="etq-dir">
          {etiqueta.concessionaria && (
            <span className="etq-conc" data-testid="etiqueta-concessionaria">
              {etiqueta.concessionaria}
            </span>
          )}
          <div className="etq-rompe">
            <span className="etq-rotulo">Romper em</span>
            <strong data-testid="etiqueta-rompe">{etiqueta.dataPrevista}</strong>
          </div>
          <div className="etq-linha etq-c-idade">
            <span className="etq-rotulo">Idade</span>
            <span className="etq-c-valor" data-testid="etiqueta-idade">
              {etiqueta.idadeDias} dias
            </span>
            <span className="etq-rotulo etq-c-fim">fck</span>
            <span className="etq-c-valor" data-testid="etiqueta-fck">
              {etiqueta.fck}
            </span>
          </div>
          <div className="etq-linha">
            <span className="etq-rotulo">Moldado em</span>
            <span className="etq-c-valor" data-testid="etiqueta-moldagem">
              {etiqueta.dataMoldagem}
            </span>
          </div>
        </div>
      </div>
      <div className="etq-pe">
        {etiqueta.obra !== null && (
          <span className="etq-c-corta etq-c-obra" data-testid="etiqueta-obra">
            {etiqueta.obra}
          </span>
        )}
        <div className="etq-linha">
          <span className="etq-c-corta" data-testid="etiqueta-peca">
            {etiqueta.peca}
          </span>
          {etiqueta.notaFiscal && (
            <span className="etq-c-corta etq-c-nf" data-testid="etiqueta-nf">
              {etiqueta.notaFiscal}
            </span>
          )}
        </div>
      </div>
    </article>
  );
}

export function FolhaEtiquetasConcreto({ etiquetas }: { etiquetas: readonly EtiquetaCilindroDados[] }) {
  return (
    <div className="etq-folha">
      {etiquetas.map((e) => (
        <EtiquetaConcreto key={e.codigo} etiqueta={e} />
      ))}
    </div>
  );
}
