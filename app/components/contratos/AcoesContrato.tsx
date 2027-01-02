"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { SalvarIcon } from "@/components/icons/acao";
import { ConfirmDialog } from "@/components/ui/Dialog";
import { FieldGroup } from "@/components/ui/FieldGroup";
import { FormPanel } from "@/components/ui/FormPanel";
import { inputCls } from "@/components/ui/inputCls";
import {
  encerrarContratoAction,
  novoPrecoAction,
  salvarContratoAction,
  salvarServicoAction,
  type ErroAcao,
} from "@/lib/contratos/actions";
import { ROTULO_UNIDADE, UNIDADES_SERVICO, type Empresa } from "@/lib/contratos/schema";

/**
 * Cadastros flutuantes do contrato. A página só monta estes painéis para quem escreve na concessão do contrato
 * (`podeVerPreco`, a mesma função da action); a action confere de novo e o banco também.
 */

type Retorno = { ok: true; id?: string; aviso?: string } | ErroAcao;

/** Envio de um formulário para uma action: estado do retorno, espera e queda de conexão. */
function useEnvio(action: (fd: FormData) => Promise<Retorno>, aoConcluir: (r: { ok: true; id?: string; aviso?: string }) => void) {
  const [estado, setEstado] = useState<Retorno | null>(null);
  const [pendente, setPendente] = useState(false);
  const erroDe = (campo: string) => (estado && !estado.ok ? estado.fieldErrors?.[campo] : undefined);
  function enviar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setPendente(true);
    void (async () => {
      try {
        const r = await action(fd);
        setEstado(r);
        if (r.ok) aoConcluir(r);
      } catch {
        setEstado({ ok: false, error: "Sem conexão com o servidor. Tente de novo." });
      } finally {
        setPendente(false);
      }
    })();
  }
  /** Painel fechado: a mensagem do envio anterior não volta na próxima abertura. */
  const limpar = () => setEstado(null);
  return { estado, pendente, erroDe, enviar, limpar };
}

function Rodape({ estado, pendente, rotulo, pendenteRotulo }: { estado: Retorno | null; pendente: boolean; rotulo: string; pendenteRotulo: string }) {
  return (
    <>
      {estado && !estado.ok && estado.error && (
        <p role="alert" className="text-app-body text-status-block-text">
          {estado.error}
        </p>
      )}
      {estado?.ok && estado.aviso && (
        <p role="status" className="text-app-body">
          {estado.aviso}
        </p>
      )}
      <button type="submit" disabled={pendente} className="btn btn-fill min-h-[44px] inline-flex items-center gap-2 whitespace-nowrap disabled:opacity-60">
        <SalvarIcon width={20} height={20} />
        {pendente ? pendenteRotulo : rotulo}
      </button>
    </>
  );
}

function SeletorEmpresa({ empresas, valor, erro }: { empresas: Empresa[]; valor?: string; erro?: string }) {
  const grupo = (tipo: Empresa["tipo"]) => empresas.filter((e) => e.tipo === tipo);
  return (
    <FieldGroup label="Empresa" htmlFor="contrato-empresa" error={erro} size="md">
      <select id="contrato-empresa" name="empresa" required defaultValue={valor ?? ""} className={inputCls(!!erro)}>
        <option value="" disabled>
          Escolha a empresa
        </option>
        <optgroup label="Empreiteiras">
          {grupo("empreiteira").map((e) => (
            <option key={e.id} value={`empreiteira:${e.id}`}>
              {e.nome}
            </option>
          ))}
        </optgroup>
        <optgroup label="Usinas">
          {grupo("usina").map((e) => (
            <option key={e.id} value={`usina:${e.id}`}>
              {e.nome}
            </option>
          ))}
        </optgroup>
      </select>
    </FieldGroup>
  );
}

export interface ContratoEditavel {
  id: string;
  numero: string;
  objeto: string | null;
  empreiteira_id: string | null;
  usina_id: string | null;
  vig_ini: string;
  vig_fim: string;
  data_base: string | null;
}

/** Contrato novo (sem `contrato`) ou correção do que existe (vigência, empresa, data-base: aditivo de prazo). */
export function ContratoForm({ empresas, contrato }: { empresas: Empresa[]; contrato?: ContratoEditavel }) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const { estado, pendente, erroDe, enviar, limpar } = useEnvio(salvarContratoAction, (r) => {
    setAberto(false);
    if (contrato) router.refresh();
    else if (r.id) router.push(`/contratos/${r.id}`);
  });
  const atual = contrato ? (contrato.empreiteira_id ? `empreiteira:${contrato.empreiteira_id}` : `usina:${contrato.usina_id}`) : undefined;

  return (
    <FormPanel
      title={contrato ? "Editar contrato" : "Novo contrato"}
      subtitle={contrato ? "Corrija a vigência, a empresa ou a data-base. Serviços e preços não mudam aqui." : "Depois de criar, cadastre os serviços ou importe a planilha."}
      ctaLabel={contrato ? "Editar contrato" : "+ Novo contrato"}
      ctaVariant={contrato ? "outline" : "fill"}
      open={aberto}
      onOpenChange={(v) => {
        setAberto(v);
        if (!v) limpar();
      }}
      somenteEscrita={false}
      testId={contrato ? "contrato-editar" : "contrato-novo"}
    >
      <form onSubmit={enviar} className="max-w-2xl space-y-4" noValidate>
        {contrato && <input type="hidden" name="id" value={contrato.id} />}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FieldGroup label="Número do contrato" htmlFor="contrato-numero" error={erroDe("numero")} size="md">
            <input id="contrato-numero" name="numero" required maxLength={60} defaultValue={contrato?.numero} className={inputCls(!!erroDe("numero"))} />
          </FieldGroup>
          <SeletorEmpresa empresas={empresas} valor={atual} erro={erroDe("empresa")} />
          <FieldGroup label="Início da vigência" htmlFor="contrato-ini" error={erroDe("vig_ini")} size="md">
            <input id="contrato-ini" name="vig_ini" type="date" required defaultValue={contrato?.vig_ini} className={inputCls(!!erroDe("vig_ini"))} />
          </FieldGroup>
          <FieldGroup label="Fim da vigência" htmlFor="contrato-fim" error={erroDe("vig_fim")} size="md">
            <input id="contrato-fim" name="vig_fim" type="date" required defaultValue={contrato?.vig_fim} className={inputCls(!!erroDe("vig_fim"))} />
          </FieldGroup>
          <FieldGroup label="Data-base do contrato" htmlFor="contrato-data-base" error={erroDe("data_base")} size="md">
            <input id="contrato-data-base" name="data_base" type="date" defaultValue={contrato?.data_base ?? ""} className={inputCls(!!erroDe("data_base"))} />
          </FieldGroup>
        </div>
        <FieldGroup label="Objeto" htmlFor="contrato-objeto" error={erroDe("objeto")} size="md">
          <textarea id="contrato-objeto" name="objeto" rows={3} maxLength={500} defaultValue={contrato?.objeto ?? ""} className={inputCls(!!erroDe("objeto"))} />
        </FieldGroup>
        <Rodape estado={estado} pendente={pendente} rotulo={contrato ? "Salvar contrato" : "Criar contrato"} pendenteRotulo="Salvando…" />
      </form>
    </FormPanel>
  );
}

/** Serviço novo com o primeiro preço. */
export function NovoServico({ contratoId }: { contratoId: string }) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const { estado, pendente, erroDe, enviar, limpar } = useEnvio(salvarServicoAction, (r) => {
    // Com aviso (o serviço já existia), o painel fica aberto para a pessoa ler; a lista atrás já é atualizada.
    if (!r.aviso) setAberto(false);
    router.refresh();
  });
  return (
    <FormPanel
      title="Novo serviço"
      subtitle="O serviço nasce com o primeiro preço, numa data-base. Aditivo de quantidade é outra linha do mesmo código."
      ctaLabel="+ Novo serviço"
      open={aberto}
      onOpenChange={(v) => {
        setAberto(v);
        if (!v) limpar();
      }}
      somenteEscrita={false}
      testId="contrato-novo-servico"
    >
      <form onSubmit={enviar} className="max-w-2xl space-y-4" noValidate>
        <input type="hidden" name="contratoId" value={contratoId} />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FieldGroup label="Código" htmlFor="servico-codigo" error={erroDe("codigo")} size="md">
            <input id="servico-codigo" name="codigo" required maxLength={60} className={inputCls(!!erroDe("codigo"))} />
          </FieldGroup>
          <FieldGroup label="Aditivo (se for)" htmlFor="servico-aditivo" error={erroDe("aditivo")} size="md">
            <input id="servico-aditivo" name="aditivo" maxLength={60} className={inputCls(!!erroDe("aditivo"))} />
          </FieldGroup>
        </div>
        <FieldGroup label="Descrição" htmlFor="servico-descricao" error={erroDe("descricao")} size="md">
          <input id="servico-descricao" name="descricao" required maxLength={500} className={inputCls(!!erroDe("descricao"))} />
        </FieldGroup>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FieldGroup label="Unidade" htmlFor="servico-unidade" error={erroDe("unidade")} size="md">
            <select id="servico-unidade" name="unidade" required defaultValue="" className={inputCls(!!erroDe("unidade"))}>
              <option value="" disabled>
                Escolha
              </option>
              {UNIDADES_SERVICO.map((u) => (
                <option key={u} value={u}>
                  {ROTULO_UNIDADE[u]}
                </option>
              ))}
            </select>
          </FieldGroup>
          <FieldGroup label="Quantidade" htmlFor="servico-quantidade" error={erroDe("quantidade")} size="md">
            <input id="servico-quantidade" name="quantidade" inputMode="decimal" required className={inputCls(!!erroDe("quantidade"))} />
          </FieldGroup>
          <FieldGroup label="Data-base do preço" htmlFor="servico-data-base" error={erroDe("data_base")} size="md">
            <input id="servico-data-base" name="data_base" type="date" required className={inputCls(!!erroDe("data_base"))} />
          </FieldGroup>
          <FieldGroup label="Preço unitário (R$)" htmlFor="servico-preco" error={erroDe("preco")} size="md">
            <input id="servico-preco" name="preco" inputMode="decimal" required className={inputCls(!!erroDe("preco"))} />
          </FieldGroup>
        </div>
        <Rodape estado={estado} pendente={pendente} rotulo="Cadastrar serviço" pendenteRotulo="Gravando…" />
      </form>
    </FormPanel>
  );
}

/** Preço novo numa data-base para um serviço que já existe. O histórico só cresce. */
export function NovoPreco({ contratoId, servicos }: { contratoId: string; servicos: { id: string; codigo: string; aditivo: string | null; descricao: string }[] }) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const { estado, pendente, erroDe, enviar, limpar } = useEnvio(novoPrecoAction, () => {
    setAberto(false);
    router.refresh();
  });
  return (
    <FormPanel
      title="Novo preço"
      subtitle="O preço anterior continua no histórico. Cada data-base vale uma vez por serviço."
      ctaLabel="+ Novo preço"
      ctaVariant="outline"
      open={aberto}
      onOpenChange={(v) => {
        setAberto(v);
        if (!v) limpar();
      }}
      somenteEscrita={false}
      testId="contrato-novo-preco"
    >
      <form onSubmit={enviar} className="max-w-2xl space-y-4" noValidate>
        <input type="hidden" name="contratoId" value={contratoId} />
        <FieldGroup label="Serviço" htmlFor="preco-servico" error={erroDe("servicoId")} size="md">
          <select id="preco-servico" name="servicoId" required defaultValue="" className={inputCls(!!erroDe("servicoId"))}>
            <option value="" disabled>
              Escolha o serviço
            </option>
            {servicos.map((s) => (
              <option key={s.id} value={s.id}>
                {`${s.codigo}${s.aditivo ? ` (${s.aditivo})` : ""} · ${s.descricao}`}
              </option>
            ))}
          </select>
        </FieldGroup>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FieldGroup label="Data-base do preço" htmlFor="preco-data-base" error={erroDe("data_base")} size="md">
            <input id="preco-data-base" name="data_base" type="date" required className={inputCls(!!erroDe("data_base"))} />
          </FieldGroup>
          <FieldGroup label="Preço unitário (R$)" htmlFor="preco-valor" error={erroDe("preco")} size="md">
            <input id="preco-valor" name="preco" inputMode="decimal" required className={inputCls(!!erroDe("preco"))} />
          </FieldGroup>
        </div>
        <Rodape estado={estado} pendente={pendente} rotulo="Gravar preço" pendenteRotulo="Gravando…" />
      </form>
    </FormPanel>
  );
}

/** Encerrar pede o motivo. Contrato encerrado não recebe mais serviço nem preço. */
export function EncerrarContrato({ contratoId }: { contratoId: string }) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setAberto(true)} className="btn btn-outline btn-sm min-h-[44px] whitespace-nowrap">
        Encerrar contrato
      </button>
      <ConfirmDialog
        open={aberto}
        onOpenChange={setAberto}
        titulo="Encerrar contrato"
        descricao="O contrato continua na lista, mas não recebe mais serviço nem preço. Não dá para reabrir."
        justificativaLabel="Motivo do encerramento"
        justificativaMax={500}
        confirmarLabel="Encerrar"
        onConfirmar={async (motivo) => {
          const fd = new FormData();
          fd.set("contratoId", contratoId);
          fd.set("motivo", motivo);
          try {
            const r = await encerrarContratoAction(fd);
            if (r.ok) {
              router.refresh();
              return null;
            }
            return r.fieldErrors?.motivo ?? r.error ?? "Não foi possível encerrar o contrato.";
          } catch {
            return "Sem conexão com o servidor. Tente de novo.";
          }
        }}
      />
    </>
  );
}
