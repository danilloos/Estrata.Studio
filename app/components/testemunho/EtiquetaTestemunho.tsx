import { QrCode } from "@/components/ui/QrCode";
import type { EtiquetaDados } from "@/lib/testemunho/etiqueta";

/**
 * Etiqueta de testemunho de 60 × 40 mm (DECISÃO-365): QR só com o código, concessionária, código em letras, rodovia, km,
 * sentido, faixa e data, e um espaço para o código provisório do aparelho. Junto ao código sai "Testemunho de pista" (o código é
 * `CPA-…`; o corpo de prova de concreto moldado na obra é `CPC-…`), para as duas etiquetas não se confundirem. Campo `null` sai como linha em branco para escrever à mão (etiqueta
 * reservada antes do campo); preenchido, sai com o valor (reimpressão).
 *
 * O `@page` é global: só a página de impressão monta a folha (nunca ponha `CSS_ETIQUETA` numa tela comum).
 */
/**
 * O QR vai colado em peça escura: precisa de margem branca de 4 módulos nos quatro lados, contando a margem da etiqueta
 * (o corte da etiqueta é o limite do branco). Um código curto dá QR de versão 1 (21 módulos): 4 módulos = 4 × 17,5 / 21 mm.
 * Lados de fora (cima e esquerda): margem da etiqueta + margem extra do QR. Lados de dentro (direita e baixo): a margem inteira.
 */
export const QR_MM = 17.5;
export const QR_MARGEM_MM = 3.4;
export const MARGEM_ETIQUETA_MM = 2;
export const MARGEM_EXTRA_QR_MM = Math.round((QR_MARGEM_MM - MARGEM_ETIQUETA_MM) * 10) / 10;

export const CSS_ETIQUETA = `
@page { size: 60mm 40mm; margin: 0 }
.etq-folha { display: flex; flex-wrap: wrap; gap: 12px; }
.etq { box-sizing: border-box; width: 60mm; height: 40mm; padding: ${MARGEM_ETIQUETA_MM}mm; display: flex; flex-direction: column; overflow: hidden; background: #fff; color: #000; border: 1px solid #999; border-radius: 2mm; font-family: Arial, Helvetica, sans-serif; break-after: page; page-break-after: always; }
.etq-topo { display: flex; align-items: flex-start; gap: ${QR_MARGEM_MM}mm; }
.etq-topo figure { margin: ${MARGEM_EXTRA_QR_MM}mm 0 ${QR_MARGEM_MM}mm ${MARGEM_EXTRA_QR_MM}mm !important; padding: 0 !important; flex: none; }
.etq-topo svg { display: block; width: ${QR_MM}mm; height: ${QR_MM}mm; }
.etq-id { flex: 1; min-width: 0; height: ${QR_MM + QR_MARGEM_MM}mm; margin-top: ${MARGEM_EXTRA_QR_MM}mm; display: flex; flex-direction: column; justify-content: space-between; }
.etq-conc { font-size: 2.4mm; font-weight: 700; line-height: 1.15; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
.etq-cod { display: block; font-size: 4.6mm; font-weight: 700; line-height: 1; white-space: nowrap; font-family: "Courier New", monospace; }
.etq-tipo { display: block; margin-top: 0.3mm; font-size: 2.4mm; font-weight: 700; line-height: 1.1; white-space: nowrap; }
.etq-rod { display: flex; align-items: end; gap: 1.2mm; font-size: 2.6mm; }
.etq-rod .etq-valor { flex: 1; }
.etq-rod-opcoes { display: grid; grid-template-columns: 1fr 1fr; gap: 1mm; font-size: 2.4mm; line-height: 1.1; white-space: nowrap; }
.etq-rod-opcoes > span { display: flex; align-items: center; gap: 0.7mm; }
.etq-rod-opcoes > span::before { content: ""; flex: none; box-sizing: border-box; width: 2.6mm; height: 2.6mm; border: 0.25mm solid #000; }
.etq-linhas { display: grid; grid-template-columns: auto 1fr auto 1fr; column-gap: 1.2mm; row-gap: 1mm; font-size: 2.6mm; align-items: end; }
.etq-rotulo { font-weight: 700; white-space: nowrap; line-height: 1.1; }
.etq-valor { min-height: 3.2mm; line-height: 1.1; border-bottom: 0.2mm solid #000; padding-left: 0.8mm; overflow: hidden; white-space: nowrap; }
.etq-rodape { margin-top: auto; display: flex; align-items: end; gap: 1.5mm; font-size: 2.6mm; }
.etq-rodape .etq-valor { flex: 1; }
@media print {
  .etq-folha { display: block; gap: 0; }
  .etq { border: 0; border-radius: 0; }
  .etq:last-child { break-after: auto; page-break-after: auto; }
  .etq-pagina, .etq-pagina * { visibility: visible; }
  .etq-pagina { padding: 0 !important; }
  .nao-imprime, .nao-imprime * { visibility: hidden !important; }
  .nao-imprime { display: none !important; }
}
`;

const CAMPOS: { chave: "km" | "sentido" | "faixa" | "data"; rotulo: string }[] = [
  { chave: "km", rotulo: "Km" },
  { chave: "sentido", rotulo: "Sentido" },
  { chave: "faixa", rotulo: "Faixa" },
  { chave: "data", rotulo: "Data" },
];

export function EtiquetaTestemunho({ etiqueta }: { etiqueta: EtiquetaDados }) {
  return (
    <article className="etq" data-testid="etiqueta-testemunho">
      <div className="etq-topo">
        <QrCode value={etiqueta.qr} size={72} className="p-0!" ariaLabel={`QR Code do testemunho ${etiqueta.codigo}`} />
        <div className="etq-id">
          {etiqueta.concessionaria && (
            <span className="etq-conc" data-testid="etiqueta-concessionaria">
              {etiqueta.concessionaria}
            </span>
          )}
          <div>
            <span className="etq-cod">{etiqueta.codigo}</span>
            <span className="etq-tipo" data-testid="etiqueta-tipo">
              Testemunho de pista
            </span>
          </div>
          {etiqueta.rodoviasMarcar.length > 0 ? (
            <div className="etq-rod-opcoes" data-testid="etiqueta-rodovia">
              {etiqueta.rodoviasMarcar.map((r) => (
                <span key={r} data-testid="etiqueta-rodovia-opcao">
                  {r}
                </span>
              ))}
            </div>
          ) : (
            <div className="etq-rod">
              <span className="etq-rotulo">Rodovia</span>
              <span className="etq-valor" data-testid="etiqueta-rodovia" {...(etiqueta.rodovia === null ? { "data-vazio": "true" } : {})}>
                {etiqueta.rodovia}
              </span>
            </div>
          )}
        </div>
      </div>
      <div className="etq-linhas">
        {CAMPOS.map(({ chave, rotulo }) => {
          const valor = etiqueta[chave];
          return (
            <div key={chave} style={{ display: "contents" }}>
              <span className="etq-rotulo">{rotulo}</span>
              <span className="etq-valor" data-testid={`etiqueta-${chave}`} {...(valor === null ? { "data-vazio": "true" } : {})}>
                {valor}
              </span>
            </div>
          );
        })}
      </div>
      <div className="etq-rodape">
        <span className="etq-rotulo">Cód. do aparelho:</span>
        <span className="etq-valor" />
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
