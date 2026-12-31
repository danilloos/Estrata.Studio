/** Guia de envio de amostras ao laboratório, em A4 (migration 0254), fora do layout com menu. `?envio=<id>`. Envio cancelado não imprime. */

import Link from "next/link";
import { ehSoLaboratorio, requireUser } from "@/lib/auth";
import { APP_URL } from "@/lib/app-url";
import { NOME_PRODUTO } from "@/lib/brand";
import { lerEnvioAmostra } from "@/lib/amostra_campo/queries";
import { ENSAIO_ROTULO, MATERIAL_ROTULO, rotuloOrigem } from "@/lib/domain/amostra/amostra";
import { formatDate, formatDecimalAte } from "@/lib/domain/format";
import { contar } from "@/lib/domain/testemunho/envio";
import { nomeDaConcessionaria } from "@/lib/testemunho/queries";
import { EmptyState } from "@/components/ui/EmptyState";
import { QrCode } from "@/components/ui/QrCode";
import { BarraGuia } from "../testemunho/BarraGuia";
import { cssGuia } from "../testemunho/css";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function Aviso({ titulo, descricao, voltar = "/amostras" }: { titulo: string; descricao: string; voltar?: string }) {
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

export default async function GuiaAmostraPage(props: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireUser();
  const { envio: id } = await props.searchParams;
  const naoAchada = <Aviso titulo="Guia não encontrada" descricao="O envio não existe ou não é da sua concessão." />;
  if (typeof id !== "string" || !UUID.test(id) || (await ehSoLaboratorio())) return naoAchada;
  const [r, concessionaria] = await Promise.all([lerEnvioAmostra(id), nomeDaConcessionaria()]);
  if (!r.ok) return <Aviso titulo="Não foi possível abrir a guia" descricao={r.error} />;
  if (!r.envio) return naoAchada;
  const e = r.envio;
  const detalhe = `/amostras/envios/${e.id}`;
  if (e.cancelado) return <Aviso titulo="Envio cancelado" descricao="Envio cancelado não imprime guia. Abra o envio para ver o motivo." voltar={detalhe} />;
  if (!concessionaria) return <Aviso titulo="Não foi possível abrir a guia" descricao="O nome da concessionária não foi lido. Tente de novo." voltar={detalhe} />;
  const lab = e.laboratorio;

  return (
    <main className="p-4">
      <style>{cssGuia(`${concessionaria} · Guia ${e.codigo}`)}</style>
      <BarraGuia voltar={detalhe} />
      <article className="guia" data-testid="guia-amostra">
        <header className="guia-topo">
          <div>
            <p className="guia-conc">{concessionaria}</p>
            <h1>Guia de envio de amostras {e.codigo}</h1>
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

        <table>
          <caption>{contar(e.amostras.length, "amostra", "amostras")}</caption>
          <thead>
            <tr>
              <th scope="col">Amostra</th>
              <th scope="col">Material e local</th>
              <th scope="col">Ensaios pedidos</th>
              <th scope="col" className="guia-num">Kg</th>
              <th scope="col">Conferida</th>
            </tr>
          </thead>
          <tbody>
            {e.amostras.map((a) => (
              <tr key={a.id}>
                <td className="guia-cod">{a.codigo}</td>
                <td>
                  {MATERIAL_ROTULO[a.material]}
                  <span className="guia-menor">
                    {rotuloOrigem(a.material, a.origem)}: {a.local}
                  </span>
                </td>
                <td>{a.ensaios.map((fe) => ENSAIO_ROTULO[fe] ?? fe).join("; ")}</td>
                <td className="guia-num">{formatDecimalAte(a.massaKg, 3)}</td>
                <td>
                  <span className="guia-quadro" aria-hidden="true" />
                </td>
              </tr>
            ))}
          </tbody>
        </table>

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
