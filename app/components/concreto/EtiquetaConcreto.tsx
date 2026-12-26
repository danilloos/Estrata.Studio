import { QrCode } from "@/components/ui/QrCode";
import type { EtiquetaCilindroDados } from "@/lib/domain/concreto/moldagem";

/**
 * Etiqueta do cilindro de concreto moldado, 60 × 40 mm, uma por cilindro. Usa o mesmo QR, a mesma margem de QR e a mesma
 * base de CSS da etiqueta de testemunho (`CSS_ETIQUETA`, que deve ir antes na mesma página); aqui só entra o que é do concreto.
 * Traz "Concreto moldado" junto ao código (a de pista diz "Testemunho de pista"). Só obra e peça concretada cortam com
 * reticências; código, datas, idade e fck sempre saem inteiros.
 */
export const CSS_ETIQUETA_CONCRETO = `
.etq-conc.etq-c-conc { font-size: 2.2mm; -webkit-line-clamp: 3; }
.etq-cod-c { font-size: 3.7mm; }
.etq-nf { font-size: 2.4mm; line-height: 1.1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.etq-c-linhas { display: grid; grid-template-columns: auto 1fr auto auto; column-gap: 1.2mm; row-gap: 0.4mm; font-size: 2.5mm; line-height: 1.1; align-items: baseline; margin-top: auto; }
.etq-c-linhas > .etq-rotulo { font-size: 2.5mm; }
.etq-c-linhas > .etq-c-fim { text-align: right; }
.etq-c-valor { white-space: nowrap; }
.etq-c-corta { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; grid-column: 2 / -1; }
`;

export function EtiquetaConcreto({ etiqueta }: { etiqueta: EtiquetaCilindroDados }) {
  return (
    <article className="etq" data-testid="etiqueta-concreto">
      <div className="etq-topo">
        <QrCode value={etiqueta.qr} size={72} className="p-0!" ariaLabel={`QR Code do cilindro ${etiqueta.codigo}`} />
        <div className="etq-id">
          {etiqueta.concessionaria ? (
            <span className="etq-conc etq-c-conc" data-testid="etiqueta-concessionaria">
              {etiqueta.concessionaria}
            </span>
          ) : (
            <span />
          )}
          <div>
            <span className="etq-cod etq-cod-c" data-testid="etiqueta-codigo">
              {etiqueta.codigo}
            </span>
            <span className="etq-tipo" data-testid="etiqueta-tipo">
              Concreto moldado
            </span>
          </div>
          {etiqueta.notaFiscal ? (
            <span className="etq-nf" data-testid="etiqueta-nf">
              {etiqueta.notaFiscal}
            </span>
          ) : (
            <span />
          )}
        </div>
      </div>
      <div className="etq-c-linhas">
        <span className="etq-rotulo">Moldagem</span>
        <span className="etq-c-valor" data-testid="etiqueta-moldagem">
          {etiqueta.dataMoldagem}
        </span>
        <span className="etq-rotulo">Idade</span>
        <span className="etq-c-valor etq-c-fim" data-testid="etiqueta-idade">
          {etiqueta.idadeDias} dias
        </span>

        <span className="etq-rotulo">Rompe em</span>
        <span className="etq-c-valor" data-testid="etiqueta-rompe">
          {etiqueta.dataPrevista}
        </span>
        <span className="etq-rotulo">fck</span>
        <span className="etq-c-valor etq-c-fim" data-testid="etiqueta-fck">
          {etiqueta.fck}
        </span>

        {etiqueta.obra !== null && (
          <>
            <span className="etq-rotulo">Obra</span>
            <span className="etq-c-corta" data-testid="etiqueta-obra">
              {etiqueta.obra}
            </span>
          </>
        )}
        <span className="etq-rotulo">Peça</span>
        <span className="etq-c-corta" data-testid="etiqueta-peca">
          {etiqueta.peca}
        </span>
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
