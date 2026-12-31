/** Catálogo das etiquetas em A4, para a parede do laboratório e a pasta do campo. Fora do layout com menu. */

import { requireUser } from "@/lib/auth";
import { urlDaAplicacao } from "@/lib/app-url";
import { NOME_PRODUTO } from "@/lib/brand";
import { MODELOS_ETIQUETA } from "@/lib/etiquetas/modelos";
import { nomeDaConcessionaria } from "@/lib/testemunho/queries";
import { CSS_EXEMPLO, EtiquetaExemplo } from "@/components/etiquetas/EtiquetaExemplo";
import { BarraGuia } from "../../guias/testemunho/BarraGuia";
import { cssGuia } from "../../guias/testemunho/css";

export const dynamic = "force-dynamic";

const CSS_CATALOGO = `
.guia-modelo { display: grid; grid-template-columns: 60mm minmax(0, 1fr); gap: 6mm; padding: 3mm 0; border-top: 0.2mm solid #000; break-inside: avoid; }
.guia-modelo h2 { margin: 0 0 1mm; font-size: 12pt; font-weight: 700; }
.guia .guia-modelo dl { gap: 0.6mm 3mm; font-size: 9.5pt; line-height: 1.25; }
.guia-modelo .etq figure { padding: 0; }
@media screen and (max-width: 640px) { .guia-modelo { grid-template-columns: minmax(0, 1fr); } }
`;

export default async function CatalogoEtiquetasA4Page() {
  await requireUser();
  const concessionaria = await nomeDaConcessionaria();
  const pe = [concessionaria, "Catálogo de etiquetas"].filter(Boolean).join(" · ");
  return (
    <main className="p-4">
      <style>{CSS_EXEMPLO + cssGuia(pe) + CSS_CATALOGO}</style>
      <BarraGuia voltar="/etiquetas" rotuloVoltar="Voltar ao catálogo" rotuloImprimir="Imprimir catálogo" />
      <article className="guia" data-testid="catalogo-a4">
        {concessionaria && <p className="guia-conc">{concessionaria}</p>}
        <h1>Catálogo de etiquetas de 60 × 40 mm</h1>
        {MODELOS_ETIQUETA.map((m) => (
          <section key={m.id} className="guia-modelo">
            <EtiquetaExemplo modelo={m.id} concessionaria={concessionaria} urlBase={urlDaAplicacao()} />
            <div>
              <h2>{m.nome}</h2>
              <dl>
                <dt>Onde colar</dt>
                <dd>{m.colar}</dd>
                <dt>Quem imprime</dt>
                <dd>{m.imprime}</dd>
                <dt>Em que tela</dt>
                <dd>{m.tela.nome}</dd>
                <dt>O que o QR faz</dt>
                <dd>{m.qr}</dd>
              </dl>
            </div>
          </section>
        ))}
        <footer>{NOME_PRODUTO}. Exemplos com dados de teste. Tarja preta: peça tirada da pista. Tarja só contornada: os outros quatro modelos.</footer>
      </article>
    </main>
  );
}
