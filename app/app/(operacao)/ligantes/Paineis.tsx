"use client";

import { useState } from "react";
import { formatDecimalAte } from "@/lib/domain/format";
import { paraCampoLocal } from "@/lib/domain/testemunho/extracao";
import { formatNumeroPtBr } from "@/lib/form/parse-form-value";
import { NOTA_MAX, SERIE_MAX, type ContaVista, type EntregaVista, type OpcoesPedido, type PedidoVista } from "@/lib/ligante_conta/schema";
import type { OpcaoDeChegada } from "@/lib/ligante_conta/status";
import { AcaoPanel, AREA_MOTIVO, Campo, campoCls, CampoMotivo, Opcoes, OpcaoRadio, PainelMotivo } from "./AcaoPanel";
import {
  abrirContaAction,
  cancelarEntregaAction,
  confirmarChegadaAction,
  corrigirChegadaAction,
  criarPedidoAction,
  definirMinimoAction,
  encerrarPedidoAction,
  marcarACaminhoAction,
} from "./actions";
import { SaldoAoVivo } from "./PaineisSaldo";

/** Formulários flutuantes de pedido, entrega e chegada; os que mexem no saldo ficam em `PaineisSaldo`. Nome de campo = nome no esquema de `lib/ligante_conta/schema.ts`. */

const TEXTO_SEM_PEDIDO =
  "Nenhum pedido espera chegada aqui. Fale com o gestor da obra: ele cria o pedido, marca o caminhão a mais ou corrige a chegada anulada.";

const TEXTO_SEM_FORNECEDOR = "Nenhum fornecedor homologado para ligante. Peça ao administrador da empresa para homologar em Fornecedores.";

/** Densidade a 20 °C da carga: entra na conta das toneladas de cada medição do tanque. */
function CampoDensidade({ id, erro, valor }: { id: string; erro?: string; valor?: number | null }) {
  return (
    <Campo id={id} label="Densidade a 20 °C (kg/m³, opcional)" erro={erro}>
      <input
        id={id}
        name="densidade20"
        inputMode="decimal"
        autoComplete="off"
        defaultValue={valor == null ? "" : formatNumeroPtBr(valor)}
        aria-describedby={`${id}-ajuda`}
        className={campoCls(erro)}
      />
      <p id={`${id}-ajuda`} className="mt-1 text-app-label text-lichen">
        Está no certificado da carga. O sistema usa este valor para calcular as toneladas do tanque.
      </p>
    </Campo>
  );
}

/** Conta de usina que já tem ligante no tanque, sem fazer pedido. Gravada, abre a tela da conta. */
export function AbrirContaPanel({ opcoes }: { opcoes: OpcoesPedido }) {
  return (
    <AcaoPanel title="Abrir conta sem pedido" subtitle="Para a usina que já tem ligante no tanque." ctaLabel="Abrir conta sem pedido" enviarLabel="Abrir conta" executar={abrirContaAction}>
      {(erros) => (
        <>
          <Campo id="abrir-usina" label="Usina" erro={erros.usinaId}>
            <select id="abrir-usina" name="usinaId" defaultValue={opcoes.usinas.length === 1 ? opcoes.usinas[0].id : ""} className={campoCls(erros.usinaId)}>
              <option value="">Escolha a usina</option>
              <Opcoes itens={opcoes.usinas} />
            </select>
          </Campo>
          <Campo id="abrir-ligante" label="Ligante" erro={erros.liganteId}>
            <select id="abrir-ligante" name="liganteId" defaultValue="" className={campoCls(erros.liganteId)}>
              <option value="">Escolha o ligante</option>
              <Opcoes itens={opcoes.ligantes} />
            </select>
          </Campo>
          <p className="text-app-label text-lichen">Depois, na tela da conta, registre a primeira medição do tanque. O saldo começa nela.</p>
        </>
      )}
    </AcaoPanel>
  );
}

/** `liganteId`: de dentro de uma conta, o ligante já vem escolhido. Usina única também. */
export function NovoPedidoPanel({ opcoes, liganteId = "", ctaVariant = "fill" }: { opcoes: OpcoesPedido; liganteId?: string; ctaVariant?: "fill" | "outline" }) {
  const [usinaId, setUsinaId] = useState(opcoes.usinas.length === 1 ? opcoes.usinas[0].id : "");
  const obras = opcoes.usinas.find((u) => u.id === usinaId)?.obras ?? [];
  return (
    <AcaoPanel title="Novo pedido" ctaLabel="Novo pedido" ctaVariant={ctaVariant} enviarLabel="Criar pedido" executar={criarPedidoAction}>
      {(erros) => (
        <>
          <Campo id="pedido-usina" label="Usina" erro={erros.usinaId}>
            <select id="pedido-usina" name="usinaId" value={usinaId} onChange={(e) => setUsinaId(e.target.value)} className={campoCls(erros.usinaId)}>
              <option value="">Escolha a usina</option>
              <Opcoes itens={opcoes.usinas} />
            </select>
          </Campo>
          <Campo id="pedido-ligante" label="Ligante" erro={erros.liganteId}>
            <select id="pedido-ligante" name="liganteId" defaultValue={liganteId} className={campoCls(erros.liganteId)}>
              <option value="">Escolha o ligante</option>
              <Opcoes itens={opcoes.ligantes} />
            </select>
          </Campo>
          <Campo id="pedido-obra" label="Obra que pede" erro={erros.obraId}>
            <select id="pedido-obra" name="obraId" defaultValue="" disabled={!usinaId} className={campoCls(erros.obraId)}>
              <option value="">{usinaId ? "Escolha a obra" : "Escolha a usina primeiro"}</option>
              <Opcoes itens={obras} />
            </select>
          </Campo>
          <Campo id="pedido-fornecedor" label="Fornecedor" erro={erros.fornecedorId}>
            <select id="pedido-fornecedor" name="fornecedorId" defaultValue="" className={campoCls(erros.fornecedorId)}>
              <option value="">Escolha o fornecedor</option>
              <Opcoes itens={opcoes.fornecedores} />
            </select>
            {opcoes.fornecedores.length === 0 && (
              <p data-testid="pedido-sem-fornecedor" className="mt-1 text-app-label text-status-block-dot">
                {TEXTO_SEM_FORNECEDOR}
              </p>
            )}
          </Campo>
          <Campo id="pedido-toneladas" label="Toneladas" erro={erros.toneladas}>
            <input id="pedido-toneladas" name="toneladas" inputMode="decimal" autoComplete="off" className={campoCls(erros.toneladas)} />
          </Campo>
          <Campo id="pedido-previsto" label="Previsão de chegada (opcional)" erro={erros.previstoPara}>
            <input id="pedido-previsto" name="previstoPara" type="date" className={campoCls(erros.previstoPara)} />
          </Campo>
          <Campo id="pedido-obs" label="Observação (opcional)" erro={erros.observacao}>
            <textarea id="pedido-obs" name="observacao" rows={2} maxLength={500} className={AREA_MOTIVO} />
          </Campo>
        </>
      )}
    </AcaoPanel>
  );
}

function FormChegada({ opcoes, erros }: { opcoes: OpcaoDeChegada[]; erros: Record<string, string> }) {
  // Guarda a entrega, não a posição: se a lista muda com o painel aberto, a escolha não passa para outra.
  const [escolha, setEscolha] = useState(opcoes[0].id);
  // Data e hora de agora, no horário de Brasília; quem chegou antes corrige o campo.
  const [agora] = useState(() => paraCampoLocal(new Date()));
  const [peso, setPeso] = useState("");
  const sel = opcoes.find((o) => o.id === escolha);
  return (
    <>
      <fieldset className="space-y-2">
        <legend className="mb-1.5 text-app-label font-semibold text-lichen">Qual entrega chegou?</legend>
        {opcoes.map((o) => (
          <OpcaoRadio key={`${o.alvo}-${o.id}`} titulo={o.titulo} detalhe={o.detalhe} name="escolha" checked={o.id === escolha} onChange={() => setEscolha(o.id)} />
        ))}
        {erros.id && <p className="text-app-label text-status-block-dot">{erros.id}</p>}
      </fieldset>
      <input type="hidden" name="alvo" value={sel?.alvo ?? "entrega"} />
      <input type="hidden" name="id" value={sel?.id ?? ""} />
      <Campo id="chegada-peso" label="Peso na balança (t)" erro={erros.peso}>
        <input id="chegada-peso" name="peso" inputMode="decimal" autoComplete="off" onChange={(e) => setPeso(e.target.value)} className={campoCls(erros.peso)} />
      </Campo>
      {sel?.comNota && (
        <p data-testid="chegada-com-nota" className="text-app-label text-lichen">
          Esta entrega tem nota fiscal ligada. Digite o número e a série do papel: o sistema confere com a nota.
        </p>
      )}
      <Campo id="chegada-nota" label="Número da nota" erro={erros.notaNumero}>
        <input id="chegada-nota" name="notaNumero" autoComplete="off" maxLength={NOTA_MAX} className={campoCls(erros.notaNumero)} />
      </Campo>
      <Campo id="chegada-serie" label="Série da nota" erro={erros.notaSerie}>
        <input id="chegada-serie" name="notaSerie" autoComplete="off" maxLength={SERIE_MAX} className={campoCls(erros.notaSerie)} />
      </Campo>
      <Campo id="chegada-tanque" label="Tanque (opcional)" erro={erros.tanqueId}>
        <select key={escolha} id="chegada-tanque" name="tanqueId" defaultValue="" className={campoCls(erros.tanqueId)}>
          <option value="">Sem tanque</option>
          {(sel?.tanques ?? []).map((t) => (
            <option key={t.id} value={t.id}>
              {t.codigo}
            </option>
          ))}
        </select>
      </Campo>
      <Campo id="chegada-hora" label="Chegou em" erro={erros.chegouEm}>
        <input id="chegada-hora" name="chegouEm" type="datetime-local" defaultValue={agora} className={campoCls(erros.chegouEm)} />
      </Campo>
      <CampoDensidade id="chegada-densidade" erro={erros.densidade20} />
      {sel && sel.saldoT !== null && <SaldoAoVivo saldoT={sel.saldoT} rotulo="Chegada" digitado={peso} sinal={1} />}
      <ul className="list-disc space-y-1 pl-5 text-app-label text-lichen">
        <li>Vale o peso da balança, não o da nota.</li>
        <li>Se houver erro, o gestor corrige com motivo. O registro anterior fica no histórico.</li>
        <li>A mesma nota, com o mesmo número e a mesma série, não entra duas vezes.</li>
      </ul>
    </>
  );
}

export function ConfirmarChegadaPanel({ opcoes, ctaVariant = "outline" }: { opcoes: OpcaoDeChegada[]; ctaVariant?: "fill" | "outline" }) {
  return (
    <AcaoPanel title="Confirmar chegada" ctaLabel="Confirmar chegada" ctaVariant={ctaVariant} enviarLabel="Confirmar chegada" executar={confirmarChegadaAction} semEnvio={opcoes.length === 0}>
      {(erros) => (opcoes.length === 0 ? <p className="text-app-body text-forest-ink">{TEXTO_SEM_PEDIDO}</p> : <FormChegada opcoes={opcoes} erros={erros} />)}
    </AcaoPanel>
  );
}

export function MarcarACaminhoPanel({ pedido }: { pedido: Pick<PedidoVista, "id" | "numero"> }) {
  return (
    <AcaoPanel
      title={`Marcar caminhão a caminho do pedido ${pedido.numero}`}
      ctaLabel="Marcar caminhão a caminho"
      enviarLabel="Marcar a caminho"
      executar={marcarACaminhoAction}
    >
      {(erros) => (
        <>
          <input type="hidden" name="pedidoId" value={pedido.id} />
          <Campo id={`caminho-${pedido.id}`} label="Toneladas no caminhão (t)" erro={erros.toneladas ?? erros.pedidoId}>
            <input id={`caminho-${pedido.id}`} name="toneladas" inputMode="decimal" autoComplete="off" className={campoCls(erros.toneladas)} />
          </Campo>
        </>
      )}
    </AcaoPanel>
  );
}

export function EncerrarPedidoPanel({ pedido }: { pedido: Pick<PedidoVista, "id" | "numero"> }) {
  return (
    <PainelMotivo
      title={`Encerrar pedido ${pedido.numero}`}
      subtitle="O pedido deixa de receber caminhão. O histórico fica."
      campo="pedidoId"
      valor={pedido.id}
      motivoId={`encerrar-${pedido.id}`}
      rotulo="Motivo do encerramento"
      acao="Encerrar pedido"
      executar={encerrarPedidoAction}
    />
  );
}

/** `rotulo`: "caminhão 2 do pedido 12". Deixa o título de cada painel único na tela. */
export function CancelarEntregaPanel({ entrega, rotulo }: { entrega: Pick<EntregaVista, "id">; rotulo: string }) {
  return (
    <PainelMotivo
      title={`Cancelar entrega do ${rotulo}`}
      subtitle="O caminhão deixa de contar como a caminho."
      campo="entregaId"
      valor={entrega.id}
      motivoId={`cancelar-${entrega.id}`}
      rotulo="Motivo do cancelamento"
      acao="Cancelar entrega"
      executar={cancelarEntregaAction}
    />
  );
}

export function CorrigirChegadaPanel({ conta, entrega, rotulo }: { conta: Pick<ContaVista, "tanques">; entrega: EntregaVista; rotulo: string }) {
  const r = entrega.recebimento;
  if (!r) return null;
  return (
    <AcaoPanel
      title={`Corrigir chegada do ${rotulo}`}
      subtitle="O registro anterior fica no histórico."
      ctaLabel="Corrigir chegada"
      enviarLabel="Gravar correção"
      executar={(v) => corrigirChegadaAction({ ...v, anular: false })}
    >
      {(erros) => (
        <>
          <input type="hidden" name="entregaId" value={entrega.id} />
          <Campo id={`corrigir-peso-${entrega.id}`} label="Peso na balança (t)" erro={erros.peso}>
            <input id={`corrigir-peso-${entrega.id}`} name="peso" inputMode="decimal" defaultValue={r.anulado ? "" : formatNumeroPtBr(r.pesoT)} className={campoCls(erros.peso)} />
          </Campo>
          <Campo id={`corrigir-nota-${entrega.id}`} label="Número da nota" erro={erros.notaNumero}>
            <input id={`corrigir-nota-${entrega.id}`} name="notaNumero" defaultValue={r.notaNumero ?? ""} maxLength={NOTA_MAX} className={campoCls(erros.notaNumero)} />
          </Campo>
          <Campo id={`corrigir-serie-${entrega.id}`} label="Série da nota" erro={erros.notaSerie}>
            <input id={`corrigir-serie-${entrega.id}`} name="notaSerie" defaultValue={r.notaSerie ?? ""} maxLength={SERIE_MAX} className={campoCls(erros.notaSerie)} />
          </Campo>
          <Campo id={`corrigir-tanque-${entrega.id}`} label="Tanque (opcional)" erro={erros.tanqueId}>
            <select id={`corrigir-tanque-${entrega.id}`} name="tanqueId" defaultValue={r.tanqueId ?? ""} className={campoCls(erros.tanqueId)}>
              <option value="">Sem tanque</option>
              {r.tanqueId && !conta.tanques.some((t) => t.id === r.tanqueId) && <option value={r.tanqueId}>Tanque atual, fora da lista</option>}
              {conta.tanques.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.codigo}
                </option>
              ))}
            </select>
          </Campo>
          <Campo id={`corrigir-hora-${entrega.id}`} label="Chegou em" erro={erros.chegouEm}>
            <input id={`corrigir-hora-${entrega.id}`} name="chegouEm" type="datetime-local" defaultValue={paraCampoLocal(r.chegouEm)} className={campoCls(erros.chegouEm)} />
          </Campo>
          <CampoDensidade id={`corrigir-densidade-${entrega.id}`} erro={erros.densidade20} valor={r.densidade20} />
          <CampoMotivo id={`corrigir-motivo-${entrega.id}`} label="Motivo da correção" erro={erros.motivo} />
        </>
      )}
    </AcaoPanel>
  );
}

export function AnularChegadaPanel({ entrega, rotulo }: { entrega: Pick<EntregaVista, "id">; rotulo: string }) {
  return (
    <PainelMotivo
      title={`Anular chegada do ${rotulo}`}
      subtitle="A entrega volta a ficar a caminho. O registro anterior fica no histórico."
      campo="entregaId"
      valor={entrega.id}
      motivoId={`anular-${entrega.id}`}
      rotulo="Motivo da anulação"
      acao="Anular chegada"
      executar={(v) => corrigirChegadaAction({ ...v, anular: true })}
    />
  );
}

export function MinimoPanel({ conta }: { conta: Pick<ContaVista, "id" | "minimoT"> }) {
  return (
    <AcaoPanel title="Mínimo da conta" subtitle="Deixe vazio para não ter mínimo." ctaLabel="Definir mínimo" enviarLabel="Gravar mínimo" executar={definirMinimoAction}>
      {(erros) => (
        <>
          <input type="hidden" name="contaId" value={conta.id} />
          <Campo id={`minimo-${conta.id}`} label="Mínimo (t)" erro={erros.toneladas ?? erros.contaId}>
            <input
              id={`minimo-${conta.id}`}
              name="toneladas"
              inputMode="decimal"
              defaultValue={conta.minimoT === null ? "" : formatNumeroPtBr(conta.minimoT)}
              className={campoCls(erros.toneladas)}
            />
          </Campo>
          {conta.minimoT !== null && <p className="text-app-label text-lichen">Hoje: {formatDecimalAte(conta.minimoT, 3)} t.</p>}
        </>
      )}
    </AcaoPanel>
  );
}
