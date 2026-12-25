import { KpiCard } from "@/components/ui/KpiCard";
import { formatDecimal, formatPercent } from "@/lib/domain/format";
import { bytesPtBr, usoDoTeto, type ClienteUso } from "@/lib/admin/superficie/schema";

/** Cartões de resumo de `/admin/superficies`: superfícies da concessão e uso do teto de pontos do cliente. */
export function ResumoSuperficies({
  nSuperficies,
  cliente,
  bytesBlocos,
}: {
  nSuperficies: number;
  cliente: ClienteUso;
  bytesBlocos: number;
}) {
  const uso = usoDoTeto(cliente.pontosEsperados, cliente.tetoCliente);
  return (
    <section aria-label="Resumo" data-testid="superficies-resumo">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="Superfícies" value={formatDecimal(nSuperficies, 0)} />
        <KpiCard label="Pontos gravados do cliente" value={formatDecimal(cliente.pontosGravados, 0)} />
        <KpiCard label="Uso do teto de pontos" value={uso === null ? "—" : formatPercent(uso, 2)} />
        <KpiCard label="Espaço dos blocos" value={bytesPtBr(bytesBlocos)} />
      </div>
      <p className="mt-2 text-app-label text-lichen">
        Teto do cliente: {formatDecimal(cliente.tetoCliente, 0)} pontos, no máximo {formatDecimal(cliente.tetoArquivo, 0)} por arquivo
        {cliente.padrao ? " (padrão do banco; só o administrador da plataforma muda)." : "."} O uso conta os pontos esperados de todos os
        arquivos do cliente.
      </p>
      <p className="mt-1 text-app-label text-lichen">
        O banco também conta no teto as superfícies anuladas, mas não as mostra a ninguém do cliente; por isso o uso real pode ser maior
        que o mostrado. O espaço dos blocos é o desta concessão.
      </p>
    </section>
  );
}
