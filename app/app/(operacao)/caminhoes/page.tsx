/**
 * Tela — Caminhões do cliente (T-250 fatia 2, DECISÃO-68).
 * Cadastro por cliente (não por obra nem usina): placa, empreiteira dona,
 * capacidade t e m³ e 3 fotos obrigatórias. O botão de cadastro usa a mesma
 * função da action (`podeCadastrarCaminhao`, SEC-5 item 4), não `podeEscrever`:
 * o fiscal da usina cadastra mas não escreve no resto da obra.
 */

import { CadastroFlutuante } from "@/components/ui/CadastroFlutuante";
import { CadastrosPendentes } from "@/components/cadastro/CadastrosPendentes";
import { CaminhaoFormPanel } from "@/components/caminhao/CaminhaoFormPanel";
import { requireUser, getActiveObraId, podeCadastrarCaminhao, podeVerMotorista } from "@/lib/auth";
import { listCaminhoes, listEmpreiteirasHabilitadas } from "@/lib/caminhao/queries";
import { cadastrosPendentes } from "@/lib/cadastro/pendentes";
import { CaminhaoListagem } from "./CaminhaoListagem";

export default async function CaminhoesPage() {
  await requireUser();
  // O caminhão é do cliente: a página não exige obra ativa (pode ser nula).
  const obraId = await getActiveObraId();
  // DECISÃO-75: o select só tem empreiteira habilitada e vigente na obra ativa (admin: todas do cliente).
  const [rows, opcoes, podeCadastrar, verMotorista] = await Promise.all([
    listCaminhoes(),
    listEmpreiteirasHabilitadas(obraId),
    podeCadastrarCaminhao(),
    podeVerMotorista(),
  ]);
  const cadastros = obraId && podeCadastrar && opcoes.length === 0 ? await cadastrosPendentes(obraId) : [];

  return (
    <div className="p-4 lg:p-6 max-w-[900px] mx-auto space-y-5" data-testid="caminhoes-page">
      <header className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h1 className="font-display text-app-h1 text-forest-ink">Caminhões</h1>
          <p className="text-app-body text-lichen mt-1">
            {rows.length} cadastrado{rows.length === 1 ? "" : "s"} · servem a qualquer usina e obra do cliente
          </p>
        </div>
        {podeCadastrar && (
          <CadastroFlutuante
            title="Novo caminhão"
            subtitle="Placa, empreiteira, capacidade em t e m³ e as 3 fotos (frontal, traseira e lateral)."
            ctaLabel="+ Novo caminhão"
            testId="caminhoes-cadastro"
            somenteEscrita={false}
          >
            <CaminhaoFormPanel empreiteiras={opcoes} />
          </CadastroFlutuante>
        )}
      </header>

      <CadastrosPendentes pendencias={cadastros} obraId={obraId} tipos={["sem_empreiteira"]} />
      <CaminhaoListagem rows={rows} empreiteiras={opcoes} podeCadastrar={podeCadastrar} verMotorista={verMotorista} />
    </div>
  );
}
