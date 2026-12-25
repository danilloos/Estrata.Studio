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
import { AvisoDescarteProvider } from "./AvisoDescarte";
import { DescartarArquivo } from "./DescartarArquivo";

const TH = "text-left px-4 py-2.5 text-app-eyebrow font-mono uppercase tracking-[0.06em] whitespace-nowrap";
/** Títulos da tabela de arquivos: podem quebrar linha (em 1280 px a tabela cabia mal com tudo em uma linha). */
const TH_ARQ = "text-left px-3 py-2.5 text-app-eyebrow font-mono uppercase tracking-[0.06em]";
/** A coluna Ações fica colada à direita no computador: o botão aparece mesmo se a tabela passar da largura. */
const FIXA = "sm:sticky sm:right-0 sm:bg-paper";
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

function Arquivos({ s, podeDescartar }: { s: SuperficieLinha; podeDescartar: boolean }) {
  const colunas = ["Arquivo", "Data do levantamento", "Fase", "Pontos gravados", "Blocos", "Aberto por", "Aberto em", "Original", ...(podeDescartar ? ["Ações"] : [])];
  return (
    <details data-testid={`superficie-arquivos-${s.id}`} className="border-t border-[rgba(0,31,31,0.08)]">
      <summary className="cursor-pointer px-4 py-2.5 text-app-cell text-forest-ink">
        Arquivos de {s.nome} (v{s.versao}): {s.arquivos.length}
      </summary>
      {s.arquivos.length === 0 ? (
        <p className="px-4 pb-3 text-app-cell text-lichen">Nenhum arquivo carregado nesta superfície.</p>
      ) : (
        <div className="sm:overflow-x-auto">
          <table className="w-full border-collapse max-sm:block">
            <thead className="max-sm:hidden">
              <tr className="text-lichen">
                {colunas.map((h) => (
                  <th key={h} className={h === "Ações" ? `${TH_ARQ} ${FIXA}` : TH_ARQ}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="max-sm:block">
              {s.arquivos.map((a) => (
                <LinhaArquivo key={a.id} a={a} podeDescartar={podeDescartar} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </details>
  );
}

/** Abaixo de `sm` a linha vira cartão: cada célula mostra o rótulo da coluna (`data-label`) ao lado do valor. */
const CEL = "px-3 py-2.5 text-app-cell max-sm:flex max-sm:items-baseline max-sm:justify-between max-sm:gap-3 max-sm:px-0 max-sm:py-1 max-sm:before:content-[attr(data-label)] max-sm:before:shrink-0 max-sm:before:text-app-label max-sm:before:text-lichen";

function LinhaArquivo({ a, podeDescartar }: { a: ArquivoLinha; podeDescartar: boolean }) {
  return (
    <tr className="data-border border-t-0 max-sm:block max-sm:border-t max-sm:border-[rgba(0,31,31,0.08)] max-sm:px-4 max-sm:py-3">
      <td data-label="Arquivo" className={`${CEL} font-mono text-forest-ink break-all sm:min-w-[11rem] max-sm:text-right`}>{a.nome}</td>
      <td data-label="Data do levantamento" className={`${CEL} tnum sm:whitespace-nowrap`}>{formatDate(a.dtLevantamento) ?? "—"}</td>
      <td data-label="Fase" className={CEL}>
        <StatusBadge status={STATUS_FASE[a.fase]} label={ROTULO_FASE[a.fase]} className="whitespace-normal" />
      </td>
      <td data-label="Pontos gravados" className={`${CEL} tnum sm:whitespace-nowrap`}>
        {N(a.pontosGravados)} de {N(a.pontosEsperados)}
      </td>
      <td data-label="Blocos" className={`${CEL} sm:text-right tnum`}>{N(a.blocosGravados)}</td>
      <td data-label="Aberto por" className={CEL}>{a.abertoPor ?? "—"}</td>
      <td data-label="Aberto em" className={`${CEL} tnum sm:whitespace-nowrap`}>{formatTimestamp(a.criadoEm, FUSO_PADRAO) ?? "—"}</td>
      <td data-label="Original" className={`${CEL} max-sm:text-right`}>
        {a.objetoConferidoEm ? `Conferido em ${formatTimestamp(a.objetoConferidoEm, FUSO_PADRAO)}` : "Não conferido"}
      </td>
      {podeDescartar && (
        <td data-label="Ações" className={`${CEL} ${FIXA} max-sm:justify-end max-sm:pt-2 max-sm:before:hidden`}>
          {a.fase !== "completo" && <DescartarArquivo arquivoId={a.id} nome={a.nome} />}
        </td>
      )}
    </tr>
  );
}

/**
 * Tabela de superfícies da concessão (a anulada aparece com selo, quando, por quem e o motivo); cada uma abre a lista dos seus
 * arquivos (`<details>`). `podeDescartar` mostra o botão "Descartar" nos arquivos que não estão completos.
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
      <AvisoDescarteProvider>
        <div className="mt-2">
          {superficies.map((s) => (
            <div key={s.id}>
              {s.anulada && <FaixaAnulada s={s} />}
              <Arquivos s={s} podeDescartar={podeDescartar} />
            </div>
          ))}
        </div>
      </AvisoDescarteProvider>
    </section>
  );
}
