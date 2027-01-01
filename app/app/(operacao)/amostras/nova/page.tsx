/** Tela — Registrar amostra colhida (migration 0254). O escritório e o campo registram na obra ativa; o laboratório escolhe a obra. */

import Link from "next/link";
import { QuemResolveCadastro } from "@/components/cadastro/CadastrosPendentes";
import { cadastrosPendentes } from "@/lib/cadastro/pendentes";
import { ehSoLaboratorio, getActiveObraContext, podeRegistrarAmostra, requireUser, SO_CONSULTA } from "@/lib/auth";
import { paraCampoLocal } from "@/lib/domain/testemunho/extracao";
import { listObrasLaboratorio } from "@/lib/ficha/laboratorio";
import { listLaboratorios } from "@/lib/laboratorio/queries";
import { laboratorioLigado } from "@/lib/testemunho/recebimento";
import { BackLink } from "@/components/ui/BackLink";
import { EmptyState } from "@/components/ui/EmptyState";
import { NovaAmostra } from "./NovaAmostra";

const cartao = "rounded-card bg-section-registry elev-lattice";

export default async function NovaAmostraPage() {
  const user = await requireUser();
  const soLaboratorio = await ehSoLaboratorio();
  const obraAtiva = soLaboratorio ? null : (await getActiveObraContext()).obraId;
  const pode = obraAtiva ? await podeRegistrarAmostra(obraAtiva) : Boolean(await laboratorioLigado(user.id));
  const [laboratorios, obras] = !pode
    ? [null, undefined]
    : obraAtiva
      ? [(await listLaboratorios()).filter((l) => l.ativo).map((l) => ({ id: l.id, nome: l.nome })), undefined]
      : [null, await listObrasLaboratorio()];
  const cadastros = (soLaboratorio && !pode) || laboratorios?.length === 0 ? await cadastrosPendentes(obraAtiva) : [];

  return (
    <div className="space-y-5 p-4 lg:p-6 max-w-3xl mx-auto">
      <BackLink href="/amostras" label="Amostras" />
      <header>
        <h1 className="font-display text-app-h1 text-forest-ink">Registrar amostra</h1>
        <p className="mt-1 text-app-body text-lichen">
          {soLaboratorio
            ? "Use quando a amostra chega sem registro da obra. Informe a data e a hora reais da coleta: o laudo mostra que o registro foi feito depois."
            : "Preencha no local da coleta. O código sai na etiqueta."}
        </p>
      </header>
      {!pode ? (
        <div className={cartao}>
          <EmptyState
            titulo={soLaboratorio ? "Seu usuário ainda não tem laboratório" : SO_CONSULTA}
            descricao={soLaboratorio ? "Peça ao administrador para escolher o seu laboratório no cadastro de usuários." : "Quem registra é o campo, o escritório da obra ou o laboratório."}
            acao={<QuemResolveCadastro pendencias={cadastros} obraId={null} tipo="pessoa_sem_laboratorio" />}
          />
        </div>
      ) : laboratorios?.length === 0 ? (
        <div className={cartao}>
          <EmptyState
            titulo="Nenhum laboratório disponível"
            descricao="A amostra precisa de um laboratório de destino ativo."
            acao={<QuemResolveCadastro pendencias={cadastros} obraId={obraAtiva} tipo="nenhum_laboratorio" />}
          />
        </div>
      ) : (
        <div className={`${cartao} p-4 lg:p-5`}>
          <NovaAmostra obraAtiva={obraAtiva} agora={paraCampoLocal(new Date())} laboratorios={laboratorios} obras={obras} />
        </div>
      )}
    </div>
  );
}
