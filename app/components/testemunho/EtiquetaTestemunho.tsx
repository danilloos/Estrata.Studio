import { QrCode } from "@/components/ui/QrCode";
import { NOME_PRODUTO } from "@/lib/brand";
import { SIMBOLO_DENTRO, SIMBOLO_FORA } from "@/lib/marca_desenho";
import type { EtiquetaDados } from "@/lib/testemunho/etiqueta";

/**
 * Etiqueta de testemunho de 60 × 40 mm (DECISÃO-365, desenho da DECISÃO-401). Tarja no alto com o código, o tipo da peça e o
 * símbolo do sistema em uma cor só (DECISÃO-515); embaixo, QR só com o código, concessionária, rodovia, km, sentido, faixa e data, e um espaço
 * para o código provisório do aparelho. A tarja da pista (`CPA-…`) é cheia e a do concreto (`CPC-…`) é só contornada: as duas
 * peças se separam de longe, em impressora de uma cor. Campo `null` sai como linha em branco para escrever à mão (etiqueta
 * reservada antes do campo); preenchido, sai com o valor (reimpressão).
 *
 * O `@page` é global: só a página de impressão usa `CSS_ETIQUETA`. Tela comum e folha A4 usam `CSS_ETIQUETA_BASE`.
 */
/**
 * O QR vai colado em peça escura: precisa de margem branca de 4 módulos nos quatro lados (o corte da etiqueta e a tarja são o
 * limite do branco). Um código curto dá QR de versão 1 (21 módulos): 4 módulos = 4 × 17,5 / 21 mm.
 */
export const QR_MM = 17.5;
export const QR_MARGEM_MM = 3.4;

export const CSS_ETIQUETA_BASE = `
.etq-folha { display: flex; flex-wrap: wrap; gap: 12px; }
.etq { box-sizing: border-box; width: 60mm; height: 40mm; display: flex; flex-direction: column; overflow: hidden; background: #fff; color: #000; outline: 1px solid #999; font-family: Overpass, Arial, sans-serif; font-size: 2.7mm; line-height: 1.15; }
.etq-tarja { box-sizing: border-box; flex: none; height: 7.4mm; display: flex; align-items: center; justify-content: space-between; gap: 1mm; white-space: nowrap; }
.etq-tarja-cheia { padding: 0 2.4mm; background: #000; color: #fff; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.etq-tarja-vazada { padding: 0 1.9mm; border: 0.5mm solid #000; }
.etq-cod { padding-top: 0.5mm; font-size: 5mm; font-weight: 800; line-height: 1; letter-spacing: -0.02em; font-feature-settings: "tnum", "zero"; }
.etq-tipo-marca { display: flex; align-items: center; gap: 1.3mm; }
.etq-tipo { padding-top: 0.35mm; font-size: 2.7mm; font-weight: 700; line-height: 1; text-align: right; white-space: pre-line; }
.etq-marca svg { display: block; width: auto; height: 5mm; }
.etq-meio { flex: 1; min-height: 0; display: flex; }
.etq-meio figure { flex: none; margin: ${QR_MARGEM_MM}mm !important; padding: 0 !important; }
.etq-meio figure svg { flex: none; display: block; width: ${QR_MM}mm; height: ${QR_MM}mm; }
.etq-dir { flex: 1; min-width: 0; padding: 1.4mm 2mm 0 0; display: flex; flex-direction: column; gap: 0.95mm; }
.etq-dir > * { flex: none; }
.etq-conc { font-weight: 700; line-height: 1.1; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
.etq-linha { display: flex; align-items: baseline; gap: 1.1mm; min-width: 0; white-space: nowrap; }
.etq-linha:has([data-vazio]) { align-items: end; }
.etq-rotulo { font-size: 2.4mm; font-weight: 600; }
.etq-valor { flex: 1; min-width: 0; font-weight: 700; overflow: hidden; text-overflow: ellipsis; }
.etq-valor[data-vazio] { height: 3.2mm; border-bottom: 0.2mm solid #000; }
.etq-grande:not([data-vazio]) { font-size: 3.5mm; line-height: 1; }
.etq-rod-opcoes { display: grid; grid-template-columns: 1fr 1fr; gap: 0.7mm 0.8mm; font-size: 2.4mm; font-weight: 700; line-height: 1.1; white-space: nowrap; }
.etq-rod-opcoes > span { display: flex; align-items: center; gap: 0.6mm; }
.etq-rod-opcoes > span::before { content: ""; flex: none; box-sizing: border-box; width: 2.6mm; height: 2.6mm; border: 0.3mm solid #000; }
.etq-pe { flex: none; padding: 0 2.4mm 1.5mm; }
.etq-pe-par { display: grid; grid-template-columns: 1fr 1fr; gap: 2mm; margin-bottom: 0.3mm; }
`;

export const CSS_ETIQUETA = `
@page { size: 60mm 40mm; margin: 0 }
${CSS_ETIQUETA_BASE}
@media print {
  .etq-folha { display: block; gap: 0; }
  .etq { outline: 0; break-after: page; page-break-after: always; }
  .etq:last-child { break-after: auto; page-break-after: auto; }
  .etq-pagina, .etq-pagina * { visibility: visible; }
  .etq-pagina { padding: 0 !important; }
  .nao-imprime, .nao-imprime * { visibility: hidden !important; }
  .nao-imprime { display: none !important; }
}
`;

/** Tarja do alto, comum às cinco etiquetas: código, tipo (quebra de linha no texto quebra na etiqueta) e símbolo em uma cor. */
export function TarjaEtiqueta({ codigo, tipo, cheia = false }: { codigo: string; tipo: string; cheia?: boolean }) {
  return (
    <div className={`etq-tarja ${cheia ? "etq-tarja-cheia" : "etq-tarja-vazada"}`} data-testid="etiqueta-tarja">
      <span className="etq-cod" data-testid="etiqueta-codigo">
        {codigo}
      </span>
      <div className="etq-tipo-marca">
        <span className="etq-tipo" data-testid="etiqueta-tipo">
          {tipo}
        </span>
        <span className="etq-marca" data-testid="etiqueta-marca">
          <svg viewBox="22 8 212 240" role="img" aria-label={NOME_PRODUTO} fill="currentColor">
            <path d={SIMBOLO_FORA} />
            <path d={SIMBOLO_DENTRO} />
          </svg>
        </span>
      </div>
    </div>
  );
}

/** Rótulo e valor; `null` vira linha para escrever à mão. */
export function Campo({ rotulo, valor, id, grande = false }: { rotulo: string; valor: string | null; id: string; grande?: boolean }) {
  return (
    <div className="etq-linha">
      <span className="etq-rotulo">{rotulo}</span>
      <span
        className={`etq-valor${grande ? " etq-grande" : ""}`}
        data-testid={`etiqueta-${id}`}
        {...(valor === null ? { "data-vazio": "true" } : {})}
      >
        {valor}
      </span>
    </div>
  );
}

export function EtiquetaTestemunho({ etiqueta }: { etiqueta: EtiquetaDados }) {
  return (
    <article className="etq" data-testid="etiqueta-testemunho">
      <TarjaEtiqueta codigo={etiqueta.codigo} tipo={"Testemunho\nde pista"} cheia />
      <div className="etq-meio">
        <QrCode value={etiqueta.qr} size={72} className="p-0!" ariaLabel={`QR Code do testemunho ${etiqueta.codigo}`} />
        <div className="etq-dir">
          {etiqueta.concessionaria && (
            <span className="etq-conc" data-testid="etiqueta-concessionaria">
              {etiqueta.concessionaria}
            </span>
          )}
          {etiqueta.rodoviasMarcar.length > 0 ? (
            <div className="etq-rod-opcoes" data-testid="etiqueta-rodovia">
              {etiqueta.rodoviasMarcar.map((r) => (
                <span key={r} data-testid="etiqueta-rodovia-opcao">
                  {r}
                </span>
              ))}
            </div>
          ) : (
            <Campo rotulo="Rodovia" valor={etiqueta.rodovia} id="rodovia" grande />
          )}
          <Campo rotulo="Km" valor={etiqueta.km} id="km" grande />
          <Campo rotulo="Sentido" valor={etiqueta.sentido} id="sentido" />
        </div>
      </div>
      <div className="etq-pe">
        <div className="etq-pe-par">
          <Campo rotulo="Faixa" valor={etiqueta.faixa} id="faixa" />
          <Campo rotulo="Data" valor={etiqueta.data} id="data" />
        </div>
        <div className="etq-linha">
          <span className="etq-rotulo">Cód. do aparelho</span>
          <span className="etq-valor" data-vazio="true" />
        </div>
      </div>
    </article>
  );
}

export function FolhaEtiquetas({ etiquetas }: { etiquetas: readonly EtiquetaDados[] }) {
  return (
    <div className="etq-folha">
      {etiquetas.map((e, i) => (
        <EtiquetaTestemunho key={`${e.codigo}-${i}`} etiqueta={e} />
      ))}
    </div>
  );
}
