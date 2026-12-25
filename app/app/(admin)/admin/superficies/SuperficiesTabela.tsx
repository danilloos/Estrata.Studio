import { EmptyState } from "@/components/ui/EmptyState";
import { StatusBadge, type StatusBadgeStatus } from "@/components/ui/StatusBadge";
import { FUSO_PADRAO, formatDate, formatDecimal, formatTimestamp } from "@/lib/domain/format";
import type { SuperficieFase } from "@/lib/cadastro/superficie/schema";
import {
  ROTULO_FASE,
  ROTULO_TIPO,
  rotuloEstado,
  type ArquivoLinha,
  type SuperficieLinha,
} from "@/lib/admin/superficie/schema";

const TH = "text-left px-4 py-2.5 text-app-eyebrow font-mono uppercase tracking-[0.06em] whitespace-nowrap";
const N = (n: number) => formatDecimal(n, 0);

const STATUS_FASE: Record<SuperficieFase, StatusBadgeStatus> = {
  blocos: "em_andamento",
  ladrilhos: "atencao",
  completo: "concluida",
};

function SeloEstado({ s }: { s: SuperficieLinha }) {
  const status: StatusBadgeStatus = s.anulada ? "obsoleto" : s.estado === "publicada" ? "valido" : "em_andamento";
  return <StatusBadge status={status} label={rotuloEstado(s.estado, s.anulada)} />;
}

function Arquivos({ s }: { s: SuperficieLinha }) {
  return (
    <details data-testid={`superficie-arquivos-${s.id}`} className="border-t border-[rgba(0,31,31,0.08)]">
      <summary className="cursor-pointer px-4 py-2.5 text-app-cell text-forest-ink">
        Arquivos de {s.nome} (v{s.versao}): {s.arquivos.length}
      </summary>
      {s.arquivos.length === 0 ? (
        <p className="px-4 pb-3 text-app-cell text-lichen">Nenhum arquivo carregado nesta superfície.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr className="text-lichen">
                {["Arquivo", "Data do levantamento", "Fase", "Pontos gravados", "Blocos", "Aberto por", "Aberto em", "Original"].map((h) => (
                  <th key={h} className={TH}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {s.arquivos.map((a) => (
                <LinhaArquivo key={a.id} a={a} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </details>
  );
}

function LinhaArquivo({ a }: { a: ArquivoLinha }) {
  return (
    <tr className="data-border border-t-0">
      <td className="px-4 py-2.5 text-app-cell font-mono text-forest-ink break-all min-w-[11rem]">{a.nome}</td>
      <td className="px-4 py-2.5 text-app-cell tnum whitespace-nowrap">{formatDate(a.dtLevantamento) ?? "—"}</td>
      <td className="px-4 py-2.5 text-app-cell">
        <StatusBadge status={STATUS_FASE[a.fase]} label={ROTULO_FASE[a.fase]} className="whitespace-normal" />
      </td>
      <td className="px-4 py-2.5 text-app-cell tnum whitespace-nowrap">
        {N(a.pontosGravados)} de {N(a.pontosEsperados)}
      </td>
      <td className="px-4 py-2.5 text-app-cell text-right tnum">{N(a.blocosGravados)}</td>
      <td className="px-4 py-2.5 text-app-cell">{a.abertoPor ?? "—"}</td>
      <td className="px-4 py-2.5 text-app-cell tnum whitespace-nowrap">{formatTimestamp(a.criadoEm, FUSO_PADRAO) ?? "—"}</td>
      <td className="px-4 py-2.5 text-app-cell">
        {a.objetoConferidoEm ? `Conferido em ${formatTimestamp(a.objetoConferidoEm, FUSO_PADRAO)}` : "Não conferido"}
      </td>
    </tr>
  );
}

/** Tabela de superfícies da concessão; cada uma abre a lista dos seus arquivos (`<details>`, sem JavaScript). */
export function SuperficiesTabela({ superficies }: { superficies: SuperficieLinha[] }) {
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
  return (
    <section aria-labelledby="superficies-titulo" className="rounded-card bg-paper elev-lattice overflow-hidden">
      <h2 id="superficies-titulo" className="font-display text-app-h2 text-forest-ink px-4 pt-4">
        Superfícies da concessão
      </h2>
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
            </tbody>
          ))}
        </table>
      </div>
      <div className="mt-2">
        {superficies.map((s) => (
          <Arquivos key={s.id} s={s} />
        ))}
      </div>
    </section>
  );
}
