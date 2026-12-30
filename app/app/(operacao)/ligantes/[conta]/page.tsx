import { notFound, redirect } from "next/navigation";
import { BackLink } from "@/components/ui/BackLink";
import { cartaoCls } from "@/components/ui/cartaoCls";
import { ErrorState } from "@/components/ui/ErrorState";
import { z } from "@/lib/zod";
import { isIsoDate } from "@/lib/domain/format";
import { paraCampoLocal } from "@/lib/domain/testemunho/extracao";
import { lerConsumoObra, lerContas, lerExtrato, obrasDaUsina } from "@/lib/ligante_conta/queries";
import { opcoesParaPedido } from "@/lib/ligante_conta/opcoes";
import { permissoesPorUsina } from "@/lib/ligante_conta/permissoes";
import { opcoesDeChegada } from "@/lib/ligante_conta/status";
import { ContaDetalhe } from "../ContaDetalhe";
import type { ExtratoVista } from "../Extrato";

type Busca = Record<string, string | string[] | undefined>;

/** Período e página do endereço. Data que não existe é ignorada, não derruba a tela. */
async function carregarExtrato(contaId: string, busca: Busca): Promise<ExtratoVista> {
  const data = (v: Busca[string]) => (typeof v === "string" && isIsoDate(v) ? v : null);
  const periodo = { de: data(busca.de), ate: data(busca.ate) };
  const pagina = typeof busca.pagina === "string" && /^[1-9]\d{0,5}$/.test(busca.pagina) ? Number(busca.pagina) : 1;
  const [leitura, consumo] = await Promise.all([lerExtrato(contaId, { ...periodo, pagina }), lerConsumoObra(contaId, periodo)]);
  if (leitura.ok && leitura.movimentos.length === 0 && pagina > 1) {
    const q = new URLSearchParams(Object.entries(periodo).flatMap(([k, v]) => (v ? [[k, v]] : [])));
    redirect(`/ligantes/${contaId}${q.size ? `?${q}` : ""}`);
  }
  return { periodo, pagina, leitura, consumo };
}

/** Uma conta de ligante: saldo, extrato, pedidos e entregas. A conta que a sessão não alcança é 404, como as outras. */
export default async function ContaLigantePage(props: { params: Promise<{ conta: string }>; searchParams: Promise<Busca> }) {
  const { conta: contaId } = await props.params;
  if (!z.string().guid().safeParse(contaId).success) notFound();

  const leitura = await lerContas(contaId);
  if (!leitura.ok) {
    return (
      <div className="space-y-5 p-4 lg:p-6 max-w-[1400px] mx-auto">
        <BackLink href="/ligantes" label="Ligantes" />
        <div className={cartaoCls}>
          <ErrorState titulo={leitura.indisponivel ? "A conta de ligante ainda não está disponível" : "Não foi possível carregar a conta"} descricao={leitura.error} />
        </div>
      </div>
    );
  }
  const conta = leitura.contas[0];
  if (!conta) notFound();

  const [pode, opcoesPedido] = await Promise.all([permissoesPorUsina([conta.usinaId]), opcoesParaPedido(conta.usinaId)]);
  const podeAqui = pode[conta.usinaId] ?? { gerir: false, marcar: false, receber: false };
  const [extrato, obrasSaida] = await Promise.all([
    conta.saldo ? carregarExtrato(conta.id, await props.searchParams) : null,
    conta.saldo && podeAqui.receber ? obrasDaUsina(conta.usinaId) : [],
  ]);

  return (
    <div className="space-y-5 p-4 lg:p-6 max-w-[1400px] mx-auto">
      <BackLink href="/ligantes" label="Ligantes" />
      <header>
        <h1 className="font-display text-app-h1 text-forest-ink">
          {conta.usinaNome}, {conta.liganteNome}
        </h1>
        <p className="mt-1 text-app-body text-lichen">Conta de ligante da usina.</p>
      </header>
      <ContaDetalhe
        conta={conta}
        pode={podeAqui}
        opcoesPedido={opcoesPedido}
        opcoesChegada={opcoesDeChegada(podeAqui.receber ? [conta] : [])}
        obrasSaida={obrasSaida}
        extrato={extrato}
        hoje={paraCampoLocal(new Date()).slice(0, 10)}
      />
    </div>
  );
}
