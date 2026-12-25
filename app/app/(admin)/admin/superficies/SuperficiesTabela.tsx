import { EmptyState } from "@/components/ui/EmptyState";
import { StatusBadge, type StatusBadgeStatus } from "@/components/ui/StatusBadge";
import { FUSO_PADRAO, formatDate, formatDecimal, formatTimestamp } from "@/lib/domain/format";
import { ROTULO_TIPO, rotuloEstado, type SuperficieLinha } from "@/lib/admin/superficie/schema";
import { ArquivosDaSuperficie } from "./ArquivosDaSuperficie";
import { AvisoDescarteProvider } from "./AvisoDescarte";

const TH = "text-left px-4 py-2.5 text-app-eyebrow font-mono uppercase tracking-[0.06em] whitespace-nowrap";
const N = (n: number) => formatDecimal(n, 0);

function SeloEstado({ s }: { s: SuperficieLinha }) {
  const status: StatusBadgeStatus = s.anulada ? "obsoleto" : s.estado === "publicada" ? "valido" : "em_andamento";
  return <StatusBadge status={status} label={rotuloEstado(s.estado, s.anulada)} />;
}

/** Faixa sob a linha da superfície anulada: quando, por quem e o motivo (o banco guarda os três). */
function FaixaAnulada({ s }: { s: SuperficieLinha }) {
  const quando = formatTimestamp(s.anuladaEm, FUSO_PADRAO);
  return (
    <p data-testid={`superficie-anulada-${s.id}`} className="border-t border-[rgba(0,31,31,0.08)] px-4 pt-2.5 text-app-label text-lichen">
      <strong className="font-medium text-forest-ink">{s.nome} (v{s.versao}).</strong>{" "}
      {`Anulada${quando ? ` em ${quando}` : ""}${s.anuladaPor ? ` por ${s.anuladaPor}` : ""}.${s.anuladaMotivo ? ` Motivo: ${s.anuladaMotivo}.` : ""} Os arquivos dela continuam contando no teto de pontos do cliente.`}
    </p>
  );
}

/**
 * Tabela de superfícies da concessão (a anulada aparece com selo, e abaixo da tabela vêm quando, por quem e o motivo); cada
 * superfície tem, logo sob a sua linha, o botão que abre a lista dos seus arquivos (linha que ocupa todas as colunas).
 * `podeDescartar` mostra o botão "Descartar" nos arquivos que não estão completos.
 */
export function SuperficiesTabela({ superficies, podeDescartar = false }: { superficies: SuperficieLinha[]; podeDescartar?: boolean }) {
  if (superficies.length === 0) {
    return (
      <section className="rounded-card bg-paper elev-lattice">
        <EmptyState
          titulo="Nenhuma superfície carregada neste projeto."
          descricao="A carga é feita por comando, pelo operador técnico. Esta tela só mostra o que já foi carregado."
        />
      </section>
    );
  }
  const anuladas = superficies.filter((s) => s.anulada);
  return (
    <section aria-labelledby="superficies-titulo" className="rounded-card bg-paper elev-lattice overflow-hidden">
      <h2 id="superficies-titulo" className="font-display text-app-h2 text-forest-ink px-4 pt-4">
        Superfícies da concessão
      </h2>
      <AvisoDescarteProvider local>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full border-collapse" data-testid="superficies-tabela">
            <thead>
              <tr className="bg-forest-ink text-parchment">
                <th className={TH}>Nome</th>
                <th className={TH}>Tipo</th>
                <th className={TH}>Versão</th>
                <th className={TH}>Estado</th>
                <th className={TH}>Levantamento</th>
                <th className={TH}>Altitude</th>
                <th className={TH}>Fuso</th>
                <th className={`${TH} text-right`}>Completos</th>
                <th className={`${TH} text-right`}>Em carga</th>
                <th className={`${TH} text-right`}>Pontos</th>
              </tr>
            </thead>
            {superficies.map((s) => (
              <tbody key={s.id} className="border-t border-[rgba(0,31,31,0.08)]">
                <tr>
                  <td className="px-4 py-2.5 text-app-cell text-forest-ink">{s.nome}</td>
                  <td className="px-4 py-2.5 text-app-cell whitespace-nowrap">{ROTULO_TIPO[s.tipo]}</td>
                  <td className="px-4 py-2.5 text-app-cell tnum">v{s.versao}</td>
                  <td className="px-4 py-2.5 text-app-cell">
                    <SeloEstado s={s} />
                  </td>
                  <td className="px-4 py-2.5 text-app-cell tnum whitespace-nowrap">{formatDate(s.dtLevantamento) ?? "—"}</td>
                  <td className="px-4 py-2.5 text-app-cell">{s.datumVertical}</td>
                  <td className="px-4 py-2.5 text-app-cell tnum whitespace-nowrap">{s.fuso ?? "—"}</td>
                  <td className="px-4 py-2.5 text-app-cell text-right tnum">{N(s.arquivosCompletos)}</td>
                  <td className="px-4 py-2.5 text-app-cell text-right tnum">{N(s.arquivosEmCarga)}</td>
                  <td className="px-4 py-2.5 text-app-cell text-right tnum">{N(s.pontosGravados)}</td>
                </tr>
                <ArquivosDaSuperficie s={s} podeDescartar={podeDescartar} />
              </tbody>
            ))}
          </table>
        </div>
        {anuladas.length > 0 && (
          <div className="mt-2 pb-3">
            {anuladas.map((s) => (
              <FaixaAnulada key={s.id} s={s} />
            ))}
          </div>
        )}
      </AvisoDescarteProvider>
    </section>
  );
}
