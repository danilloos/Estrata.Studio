"use client";

import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import {
  abrirFichaDaAmostraAction,
  cancelarAmostraAction,
  cancelarEnvioAmostraAction,
  corrigirAmostraAction,
  decidirAmostraAction,
  receberAmostraAction,
} from "@/app/(operacao)/amostras/actions";
import { FormAmostra, type FormAmostraProps } from "@/components/amostra/FormAmostra";
import { AnularIcon, EditarIcon, NovoIcon, SalvarIcon, ValidarIcon } from "@/components/icons/acao";
import { ConfirmDialog } from "@/components/ui/Dialog";
import { FieldGroup } from "@/components/ui/FieldGroup";
import { Modal } from "@/components/ui/Modal";
import { inputCls } from "@/components/ui/inputCls";
import { reduzirFoto } from "@/lib/caminhao/reduzirFoto";
import {
  CHEGADA_ROTULO,
  CHEGADAS,
  CURTO_MAX,
  DECISAO_AMOSTRA_ROTULO,
  DECISOES_AMOSTRA,
  exigeFoto,
  LONGO_MAX,
  type Chegada,
  type DecisaoAmostra,
} from "@/lib/domain/amostra/amostra";
import { ANEXO_MAX_BYTES, ANEXO_MAX_ROTULO } from "@/lib/sondagem/schema";

const botao = "btn btn-sm inline-flex items-center justify-center gap-2 whitespace-nowrap min-h-[44px]";
const SEM_RESPOSTA = "Sem resposta do servidor. Atualize a página e confira antes de tentar de novo.";

/** Executa a mudança: devolve a frase da recusa (o diálogo fica aberto com o texto) ou atualiza a página. */
function useMudanca() {
  const router = useRouter();
  return async (chamada: Promise<{ ok: true } | { ok: false; error: string }>) => {
    try {
      const r = await chamada;
      if (!r.ok) return r.error;
    } catch {
      return SEM_RESPOSTA;
    }
    router.refresh();
    return null;
  };
}

export function CorrigirDados({ amostraId, inicial, laboratorios }: { amostraId: string } & Pick<FormAmostraProps, "inicial" | "laboratorios">) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setAberto(true)} className={`${botao} btn-outline`}>
        <EditarIcon aria-hidden="true" />
        Corrigir dados
      </button>
      <Modal open={aberto} onOpenChange={setAberto} titulo="Corrigir dados da amostra" descricao="Depois do envio, da chegada ou da primeira ficha, os dados não mudam mais. Se a etiqueta já foi impressa, imprima de novo.">
        <FormAmostra
          inicial={inicial}
          laboratorios={laboratorios}
          rotuloSalvar="Salvar correção"
          salvar={async (entrada) => {
            const r = await corrigirAmostraAction(amostraId, entrada);
            if (r.ok) {
              setAberto(false);
              router.refresh();
            }
            return r;
          }}
        />
      </Modal>
    </>
  );
}

function CancelarComMotivo({ rotulo, titulo, descricao, cancelar }: { rotulo: string; titulo: string; descricao: string; cancelar: (motivo: string) => Promise<{ ok: true } | { ok: false; error: string }> }) {
  const [aberto, setAberto] = useState(false);
  const mudar = useMudanca();
  return (
    <>
      <button type="button" onClick={() => setAberto(true)} className={`${botao} btn-outline`}>
        <AnularIcon aria-hidden="true" />
        {rotulo}
      </button>
      <ConfirmDialog
        open={aberto}
        onOpenChange={setAberto}
        titulo={titulo}
        descricao={descricao}
        justificativaLabel="Motivo do cancelamento"
        justificativaMax={LONGO_MAX}
        confirmarLabel="Confirmar cancelamento"
        cancelarLabel="Voltar"
        onConfirmar={(motivo) => mudar(cancelar(motivo))}
      />
    </>
  );
}

export function CancelarAmostra({ amostraId, codigo }: { amostraId: string; codigo: string }) {
  return (
    <CancelarComMotivo
      rotulo="Cancelar amostra"
      titulo={`Cancelar a amostra ${codigo}`}
      descricao="A amostra não serve mais para ensaio. O código não é usado de novo e o motivo fica no histórico."
      cancelar={(motivo) => cancelarAmostraAction(amostraId, motivo)}
    />
  );
}

export function CancelarEnvio({ envioId, codigo }: { envioId: string; codigo: string }) {
  return (
    <CancelarComMotivo
      rotulo="Cancelar envio"
      titulo={`Cancelar o envio ${codigo}`}
      descricao="As amostras voltam para a lista de espera. O número da guia não é usado de novo e o motivo fica no histórico."
      cancelar={(motivo) => cancelarEnvioAmostraAction(envioId, motivo)}
    />
  );
}

export interface ChegadaAnterior {
  temFoto: boolean;
  porQr: boolean;
}

function FormChegada({ amostraId, anterior, peloQr, onGravada }: { amostraId: string; anterior: ChegadaAnterior | null; peloQr: boolean; onGravada: () => void }) {
  const [chegada, setChegada] = useState<Chegada | null>(null);
  const [outra, setOutra] = useState("");
  const [foto, setFoto] = useState<File | null>(null);
  const [observacao, setObservacao] = useState("");
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const enviandoRef = useRef(false);
  const pedeFoto = chegada !== null && exigeFoto(chegada);

  async function registrar(ev: FormEvent) {
    ev.preventDefault();
    if (enviandoRef.current) return;
    if (!chegada) return setErro("Escolha como a amostra chegou.");
    if (chegada === "outra" && !outra.trim()) return setErro("Escreva como a amostra chegou.");
    if (pedeFoto && !foto && !anterior?.temFoto) return setErro("Tire a foto da amostra. Ela é obrigatória quando a amostra não chega em ordem.");
    if (anterior && !motivo.trim()) return setErro("Escreva o motivo da correção.");
    setErro(null);
    enviandoRef.current = true;
    setEnviando(true);
    try {
      const f = new FormData();
      f.set("amostraId", amostraId);
      f.set("chegada", chegada);
      f.set("outra", outra);
      f.set("porQr", String(peloQr || anterior?.porQr === true));
      f.set("observacao", observacao);
      f.set("motivo", motivo);
      if (pedeFoto && foto) {
        const reduzida = await reduzirFoto(foto);
        if (reduzida.size > ANEXO_MAX_BYTES) return setErro(`A foto passa de ${ANEXO_MAX_ROTULO}. Tire outra com resolução menor.`);
        f.set("foto", reduzida);
      }
      const r = await receberAmostraAction(f);
      if (r.ok) onGravada();
      else setErro(r.error);
    } catch {
      setErro(SEM_RESPOSTA);
    } finally {
      enviandoRef.current = false;
      setEnviando(false);
    }
  }

  return (
    <form onSubmit={registrar} className="space-y-4" noValidate>
      <fieldset disabled={enviando}>
        <legend className="text-app-label font-semibold text-lichen">Como chegou</legend>
        <div className="mt-1 grid gap-x-4 sm:grid-cols-2">
          {CHEGADAS.map((c) => (
            <label key={c} className="flex min-h-[44px] cursor-pointer items-center gap-2 text-app-body text-forest-ink">
              <input
                type="radio"
                name="chegada"
                value={c}
                checked={chegada === c}
                onChange={() => {
                  setChegada(c);
                  if (!exigeFoto(c)) setFoto(null);
                }}
                className="size-5"
              />
              {CHEGADA_ROTULO[c]}
            </label>
          ))}
        </div>
      </fieldset>

      {chegada === "outra" && (
        <FieldGroup label="Qual problema" htmlFor="chegada-outra" size="md">
          <input id="chegada-outra" value={outra} maxLength={CURTO_MAX} disabled={enviando} onChange={(ev) => setOutra(ev.target.value)} className={`${inputCls(false)} min-h-[44px]`} />
        </FieldGroup>
      )}
      {pedeFoto && (
        <>
          <p className="rounded-input bg-status-warn-bg px-3 py-2 text-app-body text-status-warn-text">
            A foto fica obrigatória e o gestor recebe aviso no sistema. Ele escolhe entre ensaiar assim mesmo e pedir nova amostra.
          </p>
          <FieldGroup label="Foto da amostra" htmlFor="chegada-foto" size="md">
            <input id="chegada-foto" type="file" accept="image/*" capture="environment" disabled={enviando} onChange={(ev) => setFoto(ev.target.files?.[0] ?? null)} className="block min-h-[44px] w-full text-app-body text-forest-ink" />
            {anterior?.temFoto && <p className="mt-1 text-app-label text-lichen">Sem foto nova, vale a foto do registro anterior.</p>}
          </FieldGroup>
        </>
      )}
      <FieldGroup label="Observação (opcional)" htmlFor="chegada-observacao" size="md">
        <textarea id="chegada-observacao" rows={2} maxLength={LONGO_MAX} value={observacao} disabled={enviando} onChange={(ev) => setObservacao(ev.target.value)} className={inputCls(false)} />
      </FieldGroup>
      {anterior && (
        <FieldGroup label="Motivo da correção" htmlFor="chegada-motivo" size="md">
          <textarea id="chegada-motivo" rows={2} maxLength={LONGO_MAX} value={motivo} disabled={enviando} onChange={(ev) => setMotivo(ev.target.value)} className={inputCls(false)} />
          <p className="mt-1 text-app-label text-lichen">O registro anterior continua no histórico. A decisão do gestor precisa ser tomada de novo.</p>
        </FieldGroup>
      )}
      {erro && (
        <p role="alert" className="text-app-body text-status-block-text">
          {erro}
        </p>
      )}
      <button type="submit" disabled={enviando} aria-busy={enviando} className={`${botao} btn-fill w-full sm:w-auto`}>
        <SalvarIcon aria-hidden="true" />
        {enviando ? "Registrando" : "Registrar chegada"}
      </button>
    </form>
  );
}

/** Registra a chegada ou corrige a já registrada. Aberta pelo QR da etiqueta, a janela já nasce aberta. */
export function RegistrarChegada({ amostraId, codigo, anterior, peloQr }: { amostraId: string; codigo: string; anterior: ChegadaAnterior | null; peloQr: boolean }) {
  const router = useRouter();
  const [aberto, setAberto] = useState(peloQr && !anterior);
  const Icone = anterior ? EditarIcon : ValidarIcon;
  return (
    <>
      <button type="button" onClick={() => setAberto(true)} className={`${botao} ${anterior ? "btn-outline" : "btn-fill"}`}>
        <Icone aria-hidden="true" />
        {anterior ? "Corrigir chegada" : "Registrar chegada"}
      </button>
      <Modal open={aberto} onOpenChange={setAberto} titulo={`Chegada da amostra ${codigo}`} maxW="lg">
        <FormChegada
          amostraId={amostraId}
          anterior={anterior}
          peloQr={peloQr}
          onGravada={() => {
            setAberto(false);
            router.refresh();
          }}
        />
      </Modal>
    </>
  );
}

const EFEITO: Record<DecisaoAmostra, string> = {
  ensaiar: "O laboratório segue com os ensaios. A decisão e o motivo ficam no histórico da amostra.",
  nova_amostra: "Esta amostra não serve mais para validar ficha. A obra colhe outra.",
};

/** O gestor decide sobre a amostra que não chegou em ordem. Pode mudar até a primeira ficha validada. */
export function DecidirAmostra({ amostraId, recebimentoId, codigo, atual }: { amostraId: string; recebimentoId: string; codigo: string; atual: DecisaoAmostra | null }) {
  const [aberto, setAberto] = useState(false);
  const [escolha, setEscolha] = useState<DecisaoAmostra | null>(atual);
  const mudar = useMudanca();
  const Icone = atual ? EditarIcon : ValidarIcon;
  function abrir(sim: boolean) {
    setEscolha(atual);
    setAberto(sim);
  }
  return (
    <>
      <button type="button" onClick={() => abrir(true)} className={`${botao} ${atual ? "btn-outline" : "btn-fill"}`}>
        <Icone aria-hidden="true" />
        {atual ? "Mudar decisão" : "Decidir"}
      </button>
      <ConfirmDialog
        open={aberto}
        onOpenChange={abrir}
        titulo={`Decidir sobre ${codigo}`}
        descricao="A amostra não chegou em ordem ao laboratório."
        extraFields={
          <fieldset>
            <legend className="text-app-label font-medium text-lichen">O que fazer com a amostra</legend>
            {DECISOES_AMOSTRA.map((d) => (
              <label key={d} className="flex min-h-[44px] cursor-pointer items-start gap-2 py-2 text-app-body text-forest-ink">
                <input type="radio" name="decisao" value={d} checked={escolha === d} onChange={() => setEscolha(d)} className="size-5 flex-none" />
                <span>
                  {DECISAO_AMOSTRA_ROTULO[d]}
                  <span className="block text-app-label text-lichen">{EFEITO[d]}</span>
                </span>
              </label>
            ))}
          </fieldset>
        }
        justificativaLabel="Motivo da decisão"
        justificativaMax={LONGO_MAX}
        confirmarLabel="Confirmar decisão"
        cancelarLabel="Voltar"
        onConfirmar={(motivo) => (escolha ? mudar(decidirAmostraAction(amostraId, recebimentoId, escolha, motivo)) : "Escolha ensaiar assim mesmo ou pedir nova amostra.")}
      />
    </>
  );
}

/** Abre a ficha do ensaio já ligada a esta amostra e leva para ela. */
export function AbrirFicha({ amostraId, fe, children }: { amostraId: string; fe: string; children: ReactNode }) {
  const router = useRouter();
  const [abrindo, setAbrindo] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  async function abrir() {
    setAbrindo(true);
    setErro(null);
    try {
      const r = await abrirFichaDaAmostraAction(amostraId, fe);
      if (r.ok) return router.push(`/fichas/${r.id}`);
      setErro(r.error);
    } catch {
      setErro(SEM_RESPOSTA);
    }
    setAbrindo(false);
  }
  return (
    <div className="space-y-1">
      <button type="button" onClick={() => void abrir()} disabled={abrindo} aria-busy={abrindo} className={`${botao} btn-outline`}>
        <NovoIcon aria-hidden="true" />
        {abrindo ? "Abrindo" : children}
      </button>
      {erro && (
        <p role="alert" className="max-w-xs text-app-label text-status-block-text">
          {erro}
        </p>
      )}
    </div>
  );
}
