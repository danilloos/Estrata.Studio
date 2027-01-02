import { notFound } from "next/navigation";
import { podeVerContratos, podeVerPreco, requireUser } from "@/lib/auth";
import { listarEmpresas, obterContrato, type ContratoDetalhe } from "@/lib/contratos/queries";
import { ID_SCHEMA, type Empresa } from "@/lib/contratos/schema";
import { SITUACAO_CONTRATO_BADGE, formatTotal, rotuloValor, situacaoContrato, totalContrato } from "@/lib/domain/contrato";
import { formatDate, formatTimestamp, hojeLocal } from "@/lib/domain/format";
import { ContratoForm, EncerrarContrato, NovoPreco, NovoServico } from "@/components/contratos/AcoesContrato";
import { ImportarServicos } from "@/components/contratos/ImportarServicos";
import { SemAcessoContratos } from "@/components/contratos/SemAcessoContratos";
import { ServicosTabela } from "@/components/contratos/ServicosTabela";
import { BackLink } from "@/components/ui/BackLink";
import { DetailField } from "@/components/ui/DetailField";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { StatusBadge } from "@/components/ui/StatusBadge";

/**
 * `/contratos/[id]` — o contrato com os serviços, o preço vigente e o histórico de preços de cada serviço. Quem escreve na
 * concessão do contrato cadastra serviço e preço, importa a planilha, edita e encerra; a pessoa ligada à empresa só lê.
 * Contrato que não existe ou que a RLS esconde dá 404.
 */

const FUSO_CONTRATO = "America/Bahia";

async function carregar(id: string): Promise<{ detalhe: ContratoDetalhe | null; empresas: Empresa[] } | null> {
  try {
    const [detalhe, empresas] = await Promise.all([obterContrato(id), listarEmpresas()]);
    return { detalhe, empresas };
  } catch {
    return null;
  }
}

export default async function DetalheContratoPagina({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireUser();
  if (!(await podeVerContratos())) return <SemAcessoContratos />;
  if (!ID_SCHEMA.safeParse(id).success) notFound();

  const dados = await carregar(id);
  if (!dados) {
    return (
      <div className="mx-auto max-w-[1200px] space-y-5 p-4 lg:p-6">
        <BackLink href="/contratos" label="Contratos" />
        <div className="rounded-card bg-paper elev-lattice">
          <ErrorState titulo="Não foi possível ler o contrato" descricao="Nada foi alterado. Recarregue a página; se continuar, avise o suporte." />
        </div>
      </div>
    );
  }
  if (!dados.detalhe) notFound();

  const { contrato, servicos } = dados.detalhe;
  const escreve = await podeVerPreco(contrato.projeto_id);
  const encerrado = contrato.encerrado_em !== null;
  const situacao = SITUACAO_CONTRATO_BADGE[situacaoContrato(contrato.vig_ini, contrato.vig_fim, contrato.encerrado_em, hojeLocal(new Date(), FUSO_CONTRATO))];
  const empresaId = contrato.empreiteira_id ?? contrato.usina_id;
  // A lista de empresas não traz as removidas: contrato com empresa sem nome é de empresa removida.
  const empresa = dados.empresas.find((e) => e.id === empresaId)?.nome ?? (empresaId ? "Empresa removida" : undefined);
  const total = rotuloValor(servicos.some((s) => s.preco != null) ? totalContrato(servicos) : null, true, formatTotal);

  return (
    <div className="mx-auto max-w-[1200px] space-y-5 p-4 lg:p-6" data-testid="contrato-detalhe">
      <BackLink href="/contratos" label="Contratos" />
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <h1 className="font-display text-app-h1 text-forest-ink">Contrato {contrato.numero}</h1>
          <StatusBadge status={situacao.status} label={situacao.label} />
        </div>
        {escreve && !encerrado && (
          <div className="flex flex-wrap items-center gap-2">
            <NovoServico contratoId={contrato.id} />
            <ImportarServicos contratoId={contrato.id} />
            {servicos.length > 0 && <NovoPreco contratoId={contrato.id} servicos={servicos} />}
            <ContratoForm empresas={dados.empresas} contrato={contrato} />
            <EncerrarContrato contratoId={contrato.id} />
          </div>
        )}
      </header>

      <dl className="grid grid-cols-1 gap-4 rounded-card bg-paper p-4 elev-lattice sm:grid-cols-2 lg:grid-cols-4">
        <DetailField label="Empresa" value={empresa ?? "—"} />
        <DetailField label="Vigência" value={`${formatDate(contrato.vig_ini)} a ${formatDate(contrato.vig_fim)}`} />
        <DetailField label="Data-base do contrato" value={formatDate(contrato.data_base) ?? "não informada"} />
        <DetailField label="Valor total" value={total} />
        {contrato.objeto && (
          <div className="sm:col-span-2 lg:col-span-4">
            <DetailField label="Objeto" value={contrato.objeto} multiline />
          </div>
        )}
        {encerrado && (
          <div className="sm:col-span-2 lg:col-span-4">
            <DetailField
              label="Encerrado"
              value={contrato.encerrado_motivo}
              sub={`em ${formatTimestamp(contrato.encerrado_em, FUSO_CONTRATO)}`}
              multiline
            />
          </div>
        )}
      </dl>

      {servicos.length === 0 ? (
        <div className="rounded-card bg-paper elev-lattice">
          <EmptyState
            titulo="Nenhum serviço neste contrato"
            descricao={escreve && !encerrado ? "Cadastre o primeiro serviço ou importe a planilha de serviços e preços." : "Quando houver serviço cadastrado, ele aparece aqui."}
          />
        </div>
      ) : (
        <ServicosTabela servicos={servicos} podeVer />
      )}
    </div>
  );
}
