import { getActiveObraId, listAccessibleObras, podeVerContratos, podeVerPreco, requireUser } from "@/lib/auth";
import { listarContratos, listarEmpresas, type ContratoComServicos } from "@/lib/contratos/queries";
import type { Empresa } from "@/lib/contratos/schema";
import { formatTotal, rotuloValor, situacaoContrato, totalContrato } from "@/lib/domain/contrato";
import { formatDate, hojeLocal } from "@/lib/domain/format";
import { ContratoForm } from "@/components/contratos/AcoesContrato";
import { ContratosTabela, type LinhaContrato } from "@/components/contratos/ContratosTabela";
import { SemAcessoContratos } from "@/components/contratos/SemAcessoContratos";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";

/**
 * `/contratos` — contratos com empreiteira ou usina: número, empresa, vigência, situação e valor total. Quem vê preço em alguma
 * concessão (administrador e gestor) lê e cadastra; a pessoa ligada a uma empresa lê só os contratos dela, sem cadastrar. A RLS
 * decide o que cada um recebe; esta tela só escolhe o que mostrar.
 */

const FUSO_CONTRATO = "America/Bahia";

async function carregar(projetoId: string | null): Promise<{ contratos: ContratoComServicos[]; empresas: Empresa[] } | null> {
  try {
    const [contratos, empresas] = await Promise.all([listarContratos(projetoId), listarEmpresas()]);
    return { contratos, empresas };
  } catch {
    return null;
  }
}

export default async function ContratosPagina() {
  await requireUser();
  if (!(await podeVerContratos())) return <SemAcessoContratos />;

  // Obra ativa como o layout a valida: o cookie só vale se a obra está entre as acessíveis (cookie velho = sem obra ativa).
  const cookie = await getActiveObraId();
  const obraAtiva = cookie ? (await listAccessibleObras())?.find((o) => o.id === cookie) : undefined;
  const projetoAtivo = obraAtiva?.projeto_id ?? null;
  const pode = projetoAtivo ? await podeVerPreco(projetoAtivo) : false;
  // Quem cadastra (administrador e gestor) vê a concessão da obra ativa. A pessoa da empresa, que não vê preço nessa concessão,
  // lê sempre todos os contratos que a RLS deixa (`null`), com ou sem obra ativa.
  const projetoId = pode ? projetoAtivo : null;
  const dados = await carregar(projetoId);

  const hoje = hojeLocal(new Date(), FUSO_CONTRATO);
  const nomes = new Map(dados?.empresas.map((e) => [e.id, e.nome]));
  const linhas: LinhaContrato[] =
    dados?.contratos.map((c) => ({
      id: c.id,
      numero: c.numero,
      // A lista de empresas não traz as removidas: contrato que aponta para uma empresa sem nome é de empresa removida.
      empresa: nomes.get(c.empreiteira_id ?? c.usina_id ?? "") ?? (c.empreiteira_id ?? c.usina_id ? "Empresa removida" : "—"),
      vigencia: `${formatDate(c.vig_ini)} a ${formatDate(c.vig_fim)}`,
      situacao: situacaoContrato(c.vig_ini, c.vig_fim, c.encerrado_em, hoje),
      total: rotuloValor(c.servicos.some((s) => s.preco != null) ? totalContrato(c.servicos) : null, true, formatTotal),
    })) ?? [];

  return (
    <div className="mx-auto max-w-[1200px] space-y-5 p-4 lg:p-6" data-testid="contratos-page">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-app-h1 text-forest-ink">Contratos</h1>
          <p className="mt-1 max-w-2xl text-app-body text-lichen">
            Contratos com empreiteiras e usinas, com os serviços, as quantidades e os preços de cada data-base.
          </p>
        </div>
        {projetoId && pode && dados && <ContratoForm empresas={dados.empresas} />}
      </header>

      {!dados ? (
        <div className="rounded-card bg-paper elev-lattice">
          <ErrorState titulo="Não foi possível ler os contratos" descricao="Nada foi alterado. Recarregue a página; se continuar, avise o suporte." />
        </div>
      ) : linhas.length === 0 ? (
        <div className="rounded-card bg-paper elev-lattice">
          <EmptyState
            titulo="Nenhum contrato ainda"
            descricao={pode ? "Crie o primeiro contrato e cadastre os serviços, ou importe a planilha de serviços e preços." : "Quando houver contrato para você, ele aparece aqui."}
          />
        </div>
      ) : (
        <ContratosTabela linhas={linhas} />
      )}
    </div>
  );
}
