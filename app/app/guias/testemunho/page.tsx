/**
 * Guia de envio de testemunhos ao laboratório, em A4 (migration 0244). Fica fora do layout com menu para o papel sair só com a
 * guia. `?envio=<id>`. A RLS esconde o que não é do usuário; quem só é laboratório não abre (a tela dele é a do recebimento, 0245). Envio cancelado não imprime.
 */

import Link from "next/link";
import { ehSoLaboratorio, requireUser } from "@/lib/auth";
import { APP_URL } from "@/lib/app-url";
import { NOME_PRODUTO } from "@/lib/brand";
import { formatDate } from "@/lib/domain/format";
import { agruparPorCaixa, contar, listaDeLetras } from "@/lib/domain/testemunho/envio";
import { lerEnvio } from "@/lib/testemunho/envio";
import { nomeDaConcessionaria } from "@/lib/testemunho/queries";
import { EmptyState } from "@/components/ui/EmptyState";
import { QrCode } from "@/components/ui/QrCode";
import { BarraGuia } from "./BarraGuia";
import { cssGuia } from "./css";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LISTA = "/sondagens/testemunho/envios";

function Aviso({ titulo, descricao, voltar }: { titulo: string; descricao: string; voltar: string }) {
  return (
    <main className="p-4 max-w-2xl mx-auto">
      <EmptyState
        titulo={titulo}
        descricao={descricao}
        acao={
          <Link href={voltar} className="btn btn-outline btn-sm min-h-[44px] inline-flex items-center">
            Voltar
          </Link>
        }
      />
    </main>
  );
}

export default async function GuiaTestemunhoPage(props: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireUser();
  const { envio: id } = await props.searchParams;
  const naoAchada = <Aviso titulo="Guia não encontrada" descricao="O envio não existe ou não é da sua concessão." voltar={LISTA} />;
  if (typeof id !== "string" || !UUID.test(id) || (await ehSoLaboratorio())) return naoAchada;
  const [r, concessionaria] = await Promise.all([lerEnvio(id), nomeDaConcessionaria()]);
  if (!r.ok) return <Aviso titulo="Não foi possível abrir a guia" descricao={r.error} voltar={LISTA} />;
  if (!r.envio) return naoAchada;
  const e = r.envio;
  const detalhe = `${LISTA}/${e.id}`;
  if (e.cancelamento) return <Aviso titulo="Envio cancelado" descricao="Envio cancelado não imprime guia. Abra o envio para ver o motivo." voltar={detalhe} />;

  const caixas = agruparPorCaixa(e.testemunhos);
  const pecas = e.testemunhos.reduce((n, t) => n + t.letras.length, 0);
  if (!concessionaria) return <Aviso titulo="Não foi possível abrir a guia" descricao="O nome da concessionária não foi lido. Tente de novo." voltar={detalhe} />;
  const lab = e.laboratorio;

  return (
    <main className="p-4">
      <style>{cssGuia(`${concessionaria} · Guia ${e.codigo}`)}</style>
      <BarraGuia voltar={detalhe} />
      <article className="guia" data-testid="guia-testemunho">
        <header className="guia-topo">
          <div>
            <p className="guia-conc">{concessionaria}</p>
            <h1>Guia de envio de testemunhos {e.codigo}</h1>
            <dl>
              <dt>Destino</dt>
              <dd>
                {lab?.nome ?? "Não informado"}
                {lab && <span className="guia-menor">{[lab.endereco, [lab.municipio, lab.uf].filter(Boolean).join("/")].filter(Boolean).join(", ")}</span>}
              </dd>
              <dt>Data do envio</dt>
              <dd>{formatDate(e.dataEnvio)}</dd>
              <dt>Quem leva</dt>
              <dd>{e.transportadoPor}</dd>
              {e.observacao && (
                <>
                  <dt>Observação</dt>
                  <dd>{e.observacao}</dd>
                </>
              )}
            </dl>
          </div>
          <div className="guia-qr">
            <QrCode value={`${APP_URL}${detalhe}`} size={112} ariaLabel={`QR do envio ${e.codigo}`} />
            <p>Abre este envio no sistema</p>
          </div>
        </header>

        <p className="guia-total">
          {contar(e.testemunhos.length, "testemunho", "testemunhos")}, {contar(pecas, "peça", "peças")}, {contar(caixas.length, "caixa", "caixas")}
        </p>

        {caixas.map((c) => (
          <div key={c.caixa} className="guia-caixa">
            <table>
              <caption>
                {c.caixa} ({contar(c.itens.length, "testemunho", "testemunhos")})
              </caption>
              <thead>
                <tr>
                  <th scope="col">Testemunho</th>
                  <th scope="col">Local</th>
                  <th scope="col">Camadas</th>
                  <th scope="col">Conferido</th>
                </tr>
              </thead>
              <tbody>
                {c.itens.map((t) => (
                  <tr key={t.sondagemId}>
                    <td className="guia-cod">{t.codigo}</td>
                    <td>{t.local}</td>
                    <td>{listaDeLetras(t.letras)}</td>
                    <td>
                      <span className="guia-quadro" aria-hidden="true" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}

        <section className="guia-assinaturas" aria-label="Assinaturas">
          {["Entrega", "Recebimento no laboratório"].map((papel) => (
            <div key={papel}>
              <h2>{papel}</h2>
              <p>Nome</p>
              <p>Data e hora</p>
              <p className="guia-assina">Assinatura</p>
            </div>
          ))}
        </section>
        <footer>{NOME_PRODUTO}</footer>
      </article>
    </main>
  );
}
