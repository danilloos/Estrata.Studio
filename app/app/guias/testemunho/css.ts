/**
 * Papel A4 da guia. O `@page` é global: só a página de impressão usa este texto. O `globals.css` esconde tudo na impressão;
 * aqui a guia volta a aparecer. A repetição do cabeçalho da tabela em cada folha é do navegador (`thead`).
 */
/** Texto entre aspas do CSS; o `<` sai escapado para não fechar a tag `style`. */
const texto = (t: string) => JSON.stringify(t).replace(/</g, "\\3c ");

/** `identificacao`: concessionária e código da guia, no pé de toda folha impressa, com o número da página. */
export const cssGuia = (identificacao: string) => `
@page {
  size: A4 portrait; margin: 14mm 14mm 16mm;
  @bottom-left { content: ${texto(identificacao)}; font: 9pt Overpass, Arial, sans-serif; }
  @bottom-right { content: counter(page) " / " counter(pages); font: 9pt Overpass, Arial, sans-serif; }
}
.guia { box-sizing: border-box; max-width: 210mm; margin: 0 auto; padding: 14mm; background: #fff; color: #000; outline: 1px solid #999; font-family: Overpass, Arial, sans-serif; font-size: 11pt; line-height: 1.35; }
.guia-topo { display: flex; justify-content: space-between; gap: 8mm; }
.guia-topo > div:first-child { min-width: 0; }
.guia-conc { font-size: 13pt; font-weight: 700; }
.guia h1 { margin: 0 0 4mm; font-size: 18pt; font-weight: 800; line-height: 1.15; text-wrap: balance; }
.guia dl { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 1mm 4mm; overflow-wrap: anywhere; }
.guia dt { font-weight: 600; }
.guia-menor { display: block; font-size: 9.5pt; }
.guia-qr { flex: none; width: 32mm; text-align: center; font-size: 9pt; line-height: 1.2; }
.guia-qr figure { padding: 0; }
.guia-total { margin: 5mm 0 0; padding: 2mm 0; border-block: 0.4mm solid #000; font-weight: 700; }
.guia table { width: 100%; margin-top: 5mm; border-collapse: collapse; }
/* O navegador não segura o título junto da primeira linha: este bloco de altura inteira, sem ocupar espaço, muda de folha com eles. */
.guia-caixa::before { content: ""; display: block; height: 34mm; margin-bottom: -34mm; break-inside: avoid; }
.guia caption { padding-bottom: 1mm; text-align: left; font-size: 12pt; font-weight: 700; break-after: avoid; }
.guia th { text-align: left; font-size: 9.5pt; font-weight: 600; }
.guia th, .guia td { padding: 1.5mm 2mm 1.5mm 0; border-bottom: 0.2mm solid #000; vertical-align: middle; }
.guia tr { break-inside: avoid; }
.guia th:last-child, .guia td:last-child { width: 20mm; padding-right: 0; text-align: center; }
.guia-cod { font-weight: 700; white-space: nowrap; font-feature-settings: "tnum", "zero"; }
.guia .guia-num { text-align: right; padding-right: 6mm; white-space: nowrap; font-feature-settings: "tnum"; }
.guia-quadro { display: inline-block; width: 4.5mm; height: 4.5mm; border: 0.3mm solid #000; vertical-align: middle; }
.guia-assinaturas { display: grid; grid-template-columns: 1fr 1fr; gap: 10mm; margin-top: 10mm; break-inside: avoid; }
.guia-assinaturas h2 { font-size: 11pt; font-weight: 700; }
.guia-assinaturas p { margin: 0; padding-top: 6mm; border-bottom: 0.2mm solid #000; font-size: 9.5pt; }
.guia-assinaturas .guia-assina { padding-top: 14mm; }
.guia footer { margin-top: 6mm; font-size: 9pt; }
@media screen and (max-width: 640px) {
  .guia { padding: 16px; }
  .guia-topo { flex-direction: column; }
  .guia-cod { white-space: normal; }
  .guia-assinaturas { grid-template-columns: 1fr; }
}
@media print {
  .guia, .guia * { visibility: visible; }
  .guia { max-width: none; padding: 0; outline: 0; }
  main { padding: 0 !important; }
  .nao-imprime { display: none !important; }
}
`;
