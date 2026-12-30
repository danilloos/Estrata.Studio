"use client";

import { useState } from "react";
import { SalvarIcon } from "@/components/icons/acao";
import Link from "next/link";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { FormPanel } from "@/components/ui/FormPanel";
import { Tabs, TabPanel } from "@/components/ui/Tabs";
import { abasPorTipo, TIPOS_SONDAGEM, type TipoSondagem } from "@/lib/domain/sondagem/nbr6484";
import { TIPO_ROTULO } from "@/lib/sondagem/status";
import { filhasQueSomem, mensagemTrocaDeTipo, type FilhaDoTipo } from "@/lib/sondagem/troca_tipo";
import { ANEXO_MAX_ROTULO, type SondagemDetalhe, type SondagemListRow, type SondagemUnidadeRow } from "@/lib/sondagem/schema";
import {
  criarSondagemAction,
  salvarCamadasAction,
  salvarDcpAction,
  salvarManobrasAction,
  salvarNaAction,
  salvarSondagemAction,
  salvarSptAction,
  type SondagemActionState,
} from "./actions";
import { Campo, ALVO_TOQUE } from "./form/campos";
import {
  ABA_ROTULO,
  ABAS_FILHAS,
  abaDoCampo,
  ehTestemunho,
  estadoDeDetalhe,
  estadoInicial,
  montarFilha,
  montarSondagem,
  mudarPosicao,
  type Aba,
  type AbaFilha,
  type EstadoSondagem,
} from "./form/estado";
import { AbaLocalizacao } from "./form/AbaLocalizacao";
import { AbaExecucao } from "./form/AbaExecucao";
import { AbaCamadas } from "./form/AbaCamadas";
import { AbaJanela } from "./form/AbaJanela";
import { AbaSpt } from "./form/AbaSpt";
import { AbaNa } from "./form/AbaNa";
import { AbaManobras } from "./form/AbaManobras";
import { AbaDcp } from "./form/AbaDcp";

/**
 * Cadastro de sondagem — SPECS §Sondagens §7. Flutuante sobre o acervo
 * (`FormPanel`, regra do projeto), abas conforme o tipo (`abasPorTipo`).
 *
 * Salvar = cria/atualiza a sondagem e depois substitui cada lista filha
 * (camadas, SPT, NA, manobras). Se uma filha falha, o furo já existe: o id
 * fica guardado e o próximo "Salvar" atualiza em vez de criar outro.
 *
 * Com `sondagem` (detalhe), o painel edita: abre preenchido com o furo, salva
 * por `salvarSondagemAction(id)` e substitui todas as listas do tipo. Reabrir
 * recarrega o furo da prop (a página já foi atualizada pelo `router.refresh`).
 * No cadastro, reabrir depois de uma falha parcial recomeça limpo: o furo
 * gravado pela metade já está na lista e se completa pelo "Editar" do detalhe.
 */

const SALVAR_FILHA: Record<AbaFilha, (id: string, linhas: unknown) => Promise<SondagemActionState>> = {
  camadas: salvarCamadasAction,
  spt: salvarSptAction,
  na: salvarNaAction,
  manobras: salvarManobrasAction,
  dcp: salvarDcpAction,
};

const TIPOS = TIPOS_SONDAGEM.map((t) => ({ valor: t, rotulo: TIPO_ROTULO[t] }));

export interface SondagemFormPanelProps {
  unidades: SondagemUnidadeRow[];
  /** Candidatos a furo de origem: o acervo da concessão, não a lista filtrada. */
  sondagens: Pick<SondagemListRow, "id" | "codigo">[];
  /** Furo existente (`getSondagem`): o painel abre em modo edição. */
  sondagem?: SondagemDetalhe;
  defaultOpen?: boolean;
  /** Rótulo da pílula — o vazio da tela abre o mesmo cadastro com outro texto. */
  ctaLabel?: string;
  ctaVariant?: "fill" | "outline";
  /** Admin do tenant: a aba Camadas mostra o atalho para o catálogo de unidades. */
  podeGerenciarUnidades?: boolean;
  /** Códigos de testemunho reservados e ainda livres: o cadastro do testemunho escolhe entre eles. */
  codigosReservados?: string[];
}

interface Resultado {
  erros: Record<string, string>;
  errosAba: Partial<Record<Aba, string>>;
  mensagem: string | null;
  avisos: string[];
  salva: { id: string; codigo: string } | null;
}

const SEM_RESULTADO: Resultado = { erros: {}, errosAba: {}, mensagem: null, avisos: [], salva: null };

export function SondagemFormPanel({
  unidades,
  sondagens,
  sondagem,
  defaultOpen,
  ctaLabel,
  ctaVariant,
  podeGerenciarUnidades = false,
  codigosReservados = [],
}: SondagemFormPanelProps) {
  const router = useRouter();
  const edicao = sondagem !== undefined;
  const [aberto, setAberto] = useState(Boolean(defaultOpen));
  const [estado, setEstado] = useState<EstadoSondagem>(() => (sondagem ? estadoDeDetalhe(sondagem) : estadoInicial()));
  const [aba, setAba] = useState<Aba>("localizacao");
  const [sondagemId, setSondagemId] = useState<string | null>(sondagem?.id ?? null);
  const [pendente, setPendente] = useState(false);
  const [res, setRes] = useState<Resultado>(SEM_RESULTADO);

  function recomecar(proximo: EstadoSondagem, id: string | null) {
    setEstado(proximo);
    setSondagemId(id);
    setAba("localizacao");
    setRes(SEM_RESULTADO);
  }

  function alternarPainel(abrir: boolean) {
    setAberto(abrir);
    if (!abrir) return;
    if (sondagem) recomecar(estadoDeDetalhe(sondagem), sondagem.id);
    else if (sondagemId !== null) recomecar(estadoInicial(), null); // falha parcial anterior
    else if (res.salva) setRes(SEM_RESULTADO);
  }

  // R17 (espelho do servidor): trocar para um tipo sem a aba SPT/NA/Manobras enquanto o furo tem linhas
  // gravadas e o formulário ainda as mantém. Esvaziar a lista antes libera a troca (ver `gravar`).
  const bloqueioTipo = (() => {
    if (!sondagem) return null;
    const gravadas: Partial<Record<FilhaDoTipo, number>> = {};
    for (const f of filhasQueSomem(estado.tipo)) gravadas[f] = estado[f].length > 0 ? sondagem[f].length : 0;
    return mensagemTrocaDeTipo(estado.tipo, gravadas);
  })();

  const abas = abasPorTipo(estado.tipo);
  const abaAtiva = abas.includes(aba) ? aba : "localizacao";
  const erro = (campo: string) => res.erros[campo];
  const abasComErro = new Set<Aba>([
    ...Object.keys(res.erros).map(abaDoCampo).filter((a): a is Aba => a !== null),
    ...(Object.keys(res.errosAba) as Aba[]),
  ]);

  const set = <K extends keyof EstadoSondagem>(campo: K, valor: EstadoSondagem[K]) =>
    setEstado((e) => ({ ...e, [campo]: valor }));

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    setPendente(true);
    try {
      setRes(await gravar(estado, sondagemId));
    } finally {
      setPendente(false);
    }
  }

  /** Grava a sondagem e as filhas; devolve o que a tela precisa mostrar. */
  async function gravar(atual: EstadoSondagem, idExistente: string | null): Promise<Resultado> {
    // Edição com troca de tipo: as listas que somem e têm linhas gravadas (já esvaziadas no
    // formulário, senão o botão estaria bloqueado) são apagadas ANTES do furo, pois o
    // servidor recusa o novo tipo enquanto houver linhas órfãs.
    if (sondagem && idExistente === sondagem.id) {
      const novas = abasPorTipo(atual.tipo);
      for (const filha of ABAS_FILHAS) {
        if (novas.includes(filha) || sondagem[filha].length === 0) continue;
        const rf = await SALVAR_FILHA[filha](idExistente, []);
        if (rf.ok) continue;
        const erros: Record<string, string> = {};
        for (const [k, msg] of Object.entries(rf.fieldErrors ?? {})) erros[`${filha}.${k}`] = msg;
        return { ...SEM_RESULTADO, erros, errosAba: { [filha]: rf.error ?? "Falha ao salvar." }, mensagem: rf.error ?? "Falha ao salvar." };
      }
    }
    const payload = montarSondagem(atual);
    const r = idExistente ? await salvarSondagemAction(idExistente, payload) : await criarSondagemAction(payload);
    const avisos = [...(r.avisos ?? [])];
    if (!r.ok || !r.id) {
      const erros = r.fieldErrors ?? {};
      irParaPrimeiroErro(Object.keys(erros).map(abaDoCampo));
      return { ...SEM_RESULTADO, erros, mensagem: r.error ?? "Falha ao salvar.", avisos };
    }
    const id = r.id;
    setSondagemId(id);

    const erros: Record<string, string> = {};
    const errosAba: Partial<Record<Aba, string>> = {};
    for (const filha of ABAS_FILHAS) {
      if (!abasPorTipo(atual.tipo).includes(filha)) continue;
      // Sondagem nova sem linhas não tem o que substituir; na regravação, lista vazia apaga.
      if (atual[filha].length === 0 && !idExistente) continue;
      const rf = await SALVAR_FILHA[filha](id, montarFilha(atual, filha));
      avisos.push(...(rf.avisos ?? []));
      if (rf.ok && filha === "camadas" && rf.camadaIds) {
        // A camada recém-criada passa a ter o id gravado: a próxima correção de profundidade mantém a mesma camada.
        const idDe = new Map(atual.camadas.map((c, i) => [c.chave, rf.camadaIds![i]]));
        setEstado((e) => ({ ...e, camadas: e.camadas.map((c) => ({ ...c, id: idDe.get(c.chave) ?? c.id })) }));
      }
      if (rf.ok) continue;
      for (const [k, msg] of Object.entries(rf.fieldErrors ?? {})) erros[`${filha}.${k}`] = msg;
      errosAba[filha] = rf.error ?? "Falha ao salvar.";
    }
    router.refresh();
    const unicos = Array.from(new Set(avisos));

    const falhas = Object.keys(errosAba) as Aba[];
    if (falhas.length > 0) {
      irParaPrimeiroErro(falhas);
      const nomes = falhas.map((a) => ABA_ROTULO[a]).join(", ");
      return { erros, errosAba, avisos: unicos, salva: null, mensagem: `Sondagem gravada, mas ${nomes} não. Corrija e salve de novo.` };
    }

    // O código mostrado é o que o banco gravou: no testemunho pode ter sido gerado ou ser o reservado escolhido.
    const codigoGravado = r.codigo ?? atual.codigo;
    // Edição: o formulário fica com o que foi salvo.
    if (edicao) return { ...SEM_RESULTADO, avisos: unicos, salva: { id, codigo: codigoGravado } };
    // Cadastro: o painel volta limpo para o próximo furo; o resultado (e os avisos) ficam.
    setEstado(estadoInicial());
    setSondagemId(null);
    setAba("localizacao");
    return { ...SEM_RESULTADO, avisos: unicos, salva: { id, codigo: codigoGravado } };
  }

  function irParaPrimeiroErro(candidatas: (Aba | null)[]) {
    const primeira = abasPorTipo(estado.tipo).find((a) => candidatas.includes(a));
    if (primeira) setAba(primeira);
  }

  const semAnexo =
    estado.tipo === "pavimento"
      ? "Sem o PDF do boletim e uma foto da janela, a sondagem não pode ser conferida."
      : "Sem o PDF do boletim a sondagem não pode ser conferida.";
  const items = abas.map((a) => ({ value: a, label: ABA_ROTULO[a], alerta: abasComErro.has(a) }));

  return (
    <FormPanel
      title={edicao ? "Editar sondagem" : "Cadastrar sondagem"}
      ctaLabel={ctaLabel ?? (edicao ? "Editar" : "+ Nova sondagem")}
      ctaVariant={ctaVariant}
      open={aberto}
      onOpenChange={alternarPainel}
      storageKey="sondagem-form"
      testId="sondagem-form-panel"
    >
      <form onSubmit={salvar} className="space-y-4 pt-1" noValidate>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {ehTestemunho(estado.tipo) ? (
            edicao ? (
              <Campo id="sond-codigo" rotulo="Código" valor={estado.codigo} onChange={() => {}} somenteLeitura erro={erro("codigo")} dica="O código do testemunho não muda." />
            ) : (
              <Campo
                id="sond-codigo"
                rotulo="Código"
                valor={estado.codigo}
                onChange={(v) => set("codigo", v)}
                opcoes={codigosReservados.map((c) => ({ valor: c, rotulo: c }))}
                vazio="Gerar código pelo sistema"
                erro={erro("codigo")}
                dica={
                  codigosReservados.length === 0
                    ? "Nenhum código reservado livre. O sistema gera o código ao salvar."
                    : "Escolha o código da etiqueta já colada na peça, ou deixe o sistema gerar."
                }
              />
            )
          ) : (
            <Campo id="sond-codigo" rotulo="Código *" valor={estado.codigo} onChange={(v) => set("codigo", v)} placeholder="SP-01" erro={erro("codigo")} />
          )}
          <Campo
            id="sond-tipo"
            rotulo="Tipo *"
            valor={estado.tipo}
            onChange={(v) => {
              if (!v) return;
              // O código digitado não vale como escolha de reserva (e a escolha não vale como texto): recomeça vazio.
              const muda = !edicao && ehTestemunho(v as TipoSondagem) !== ehTestemunho(estado.tipo);
              setEstado((e) => ({ ...e, tipo: v as TipoSondagem, codigo: muda ? "" : e.codigo }));
            }}
            // Furo de outro tipo não vira testemunho: o banco trocaria o código dele.
            opcoes={sondagem && !ehTestemunho(sondagem.tipo) ? TIPOS.filter((t) => !ehTestemunho(t.valor)) : TIPOS}
            erro={bloqueioTipo ?? erro("tipo")}
          />
          <Campo
            id="sond-prof-final"
            rotulo="Prof. final (m) *"
            valor={estado.prof_final_m}
            onChange={(v) => set("prof_final_m", v)}
            placeholder="12,45"
            numerico
            erro={erro("prof_final_m")}
          />
        </div>

        <Tabs items={items} value={abaAtiva} onValueChange={(v) => setAba(v as Aba)}>
          {res.errosAba[abaAtiva] && (
            <p role="alert" className="mt-3 rounded-input bg-status-block-bg px-3 py-2 text-app-label text-status-block-text">
              {res.errosAba[abaAtiva]}
            </p>
          )}
          <TabPanel value="localizacao">
            <AbaLocalizacao
              tipo={estado.tipo}
              local={estado.local}
              onLocal={(campo, v) => set("local", { ...estado.local, [campo]: v })}
              posicao={estado.posicao}
              onPosicao={(p) => set("posicao", mudarPosicao(estado.posicao, p, sondagem))}
              cota={estado.cota_boca_m}
              cotaOrigem={estado.cota_origem}
              onCota={(campo, v) => set(campo, v)}
              rastreio={estado.rastreio}
              onRastreio={(r) => set("rastreio", { ...estado.rastreio, ...r })}
              erro={erro}
            />
          </TabPanel>
          <TabPanel value="execucao">
            <AbaExecucao
              tipo={estado.tipo}
              valores={estado.execucao}
              onChange={(campo, v) => set("execucao", { ...estado.execucao, [campo]: v })}
              erro={erro}
              sondagens={sondagem ? sondagens.filter((o) => o.id !== sondagem.id) : sondagens}
            />
          </TabPanel>
          <TabPanel value="camadas">
            <AbaCamadas tipo={estado.tipo} linhas={estado.camadas} onLinhas={(l) => set("camadas", l)} unidades={unidades} erros={res.erros} podeGerenciarUnidades={podeGerenciarUnidades} />
          </TabPanel>
          <TabPanel value="janela">
            <AbaJanela
              codigo={estado.codigo}
              janela={estado.janela}
              onJanela={(j) => set("janela", { ...estado.janela, ...j })}
              camadas={estado.camadas}
              erro={erro}
            />
          </TabPanel>
          <TabPanel value="spt">
            <AbaSpt linhas={estado.spt} onLinhas={(l) => set("spt", l)} erros={res.erros} />
          </TabPanel>
          <TabPanel value="na">
            <AbaNa linhas={estado.na} onLinhas={(l) => set("na", l)} erros={res.erros} />
          </TabPanel>
          <TabPanel value="manobras">
            <AbaManobras linhas={estado.manobras} onLinhas={(l) => set("manobras", l)} erros={res.erros} />
          </TabPanel>
          <TabPanel value="dcp">
            <AbaDcp linhas={estado.dcp} onLinhas={(l) => set("dcp", l)} erros={res.erros} />
          </TabPanel>
          <TabPanel value="anexos">
            {sondagem ? (
              <p className="text-app-body text-lichen max-w-xl">
                O PDF do boletim, fotos e croquis (até {ANEXO_MAX_ROTULO} cada) ficam no{" "}
                <Link
                  href={`/sondagens/${sondagem.id}#anexos-titulo`}
                  onClick={() => setAberto(false)}
                  className="underline underline-offset-2 font-medium text-forest-ink"
                >
                  painel Anexos desta sondagem
                </Link>
                . {semAnexo}
              </p>
            ) : (
              <p className="text-app-body text-lichen max-w-xl">
                O PDF do boletim, fotos e croquis (até {ANEXO_MAX_ROTULO} cada) são anexados no detalhe da sondagem,
                depois de salvar. {semAnexo}
              </p>
            )}
          </TabPanel>
        </Tabs>

        <div className="sticky -bottom-4 -mx-5 -mb-4 px-5 py-3 bg-paper border-t border-subtle space-y-2">
          {sondagem?.status === "conferida" && !res.salva && (
            <p className="text-app-label text-status-warn-text">
              Salvar alterações devolve a sondagem a rascunho: será preciso conferir de novo.
            </p>
          )}
          {res.avisos.length > 0 && (
            <div className="rounded-input bg-status-warn-bg px-3 py-2 text-app-label text-status-warn-text" data-testid="sondagem-avisos">
              <p className="font-semibold">Avisos</p>
              <ul className="list-disc pl-4">
                {res.avisos.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
            </div>
          )}
          {res.mensagem && (
            <p role="alert" className="text-app-body text-status-block-text">
              {res.mensagem}
            </p>
          )}
          {res.salva && edicao && (
            <p role="status" className="text-app-body text-status-ok-text">
              Alterações de <span className="font-mono tnum font-semibold">{res.salva.codigo}</span> salvas.
            </p>
          )}
          {res.salva && !edicao && (
            <p role="status" className="text-app-body text-status-ok-text">
              Sondagem <span className="font-mono tnum font-semibold">{res.salva.codigo}</span> salva em rascunho.{" "}
              <Link href={`/sondagens/${res.salva.id}`} className="underline underline-offset-2 font-medium">
                Abrir a sondagem
              </Link>
            </p>
          )}
          <div className="flex justify-end">
            <button type="submit" disabled={pendente || bloqueioTipo !== null} className={clsx("btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap disabled:opacity-60 disabled:cursor-not-allowed", ALVO_TOQUE)}>
              <SalvarIcon width={20} height={20} />
              {pendente ? "Salvando…" : edicao ? "Salvar alterações" : "Salvar sondagem"}
            </button>
          </div>
        </div>
      </form>
    </FormPanel>
  );
}
