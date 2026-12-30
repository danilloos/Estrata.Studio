"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { EnviarArquivoIcon, NovoIcon, VerDetalheIcon } from "@/components/icons/acao";
import { FieldGroup } from "@/components/ui/FieldGroup";
import { Modal } from "@/components/ui/Modal";
import { inputCls } from "@/components/ui/inputCls";
import { formatDate, semAcento } from "@/lib/domain/format";
import { agruparPorCaixa, contar, listaDeLetras, MAX_CAIXAS, MAX_TESTEMUNHOS, motivoSemEnviar, OBSERVACAO_MAX, TRANSPORTADO_POR_MAX } from "@/lib/domain/testemunho/envio";
import type { TestemunhoParaEnvio } from "@/lib/testemunho/envio";
import { despacharEnvioAction } from "../actions";

interface Props {
  hoje: string;
  laboratorios: { id: string; nome: string; local: string }[];
  testemunhos: TestemunhoParaEnvio[];
}

/** Acima disto aparece a busca. */
const COM_BUSCA = 10;
const testemunhos_ = (n: number) => contar(n, "testemunho", "testemunhos");

/** Monta o envio: marcar põe o testemunho na caixa aberta. Nada é gravado antes de "Despachar envio", no resumo. */
export function MontarEnvio({ hoje, laboratorios, testemunhos }: Props) {
  const router = useRouter();
  const [caixaDe, setCaixaDe] = useState<Record<string, number>>({});
  const [aberta, setAberta] = useState(1);
  const [ultima, setUltima] = useState(1);
  const [busca, setBusca] = useState("");
  const [campos, setCampos] = useState({ laboratorioId: "", data: hoje, transportadoPor: "", observacao: "" });
  const [erros, setErros] = useState<Record<string, string>>({});
  const [erroGeral, setErroGeral] = useState<string | null>(null);
  const [resumo, setResumo] = useState(false);
  const [enviando, setEnviando] = useState(false);

  const marcados = testemunhos.filter((t) => caixaDe[t.id] !== undefined);
  const caixas = agruparPorCaixa(marcados.map((t) => ({ ...t, caixa: `Caixa ${caixaDe[t.id]}` })));
  const furosAbertos = marcados.filter((t) => !t.furoFechado).map((t) => t.codigo);
  const ultimaVazia = !Object.values(caixaDe).includes(ultima);
  const opcoesCaixa = Array.from({ length: ultima }, (_, i) => i + 1);
  const termo = semAcento(busca.trim());
  const visiveis = testemunhos
    .filter((t) => !termo || semAcento(`${t.codigo} ${t.local}`).includes(termo))
    .sort((a, b) => Number(motivoSemEnviar(a) !== null) - Number(motivoSemEnviar(b) !== null));
  const destino = laboratorios.find((l) => l.id === campos.laboratorioId);

  const mudar = (campo: keyof typeof campos) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    setCampos((c) => ({ ...c, [campo]: e.target.value }));
    setErros(({ [campo]: _fora, ...resto }) => resto);
  };
  const alternar = (id: string) => {
    setCaixaDe(({ [id]: atual, ...resto }) => (atual === undefined ? { ...resto, [id]: aberta } : resto));
    setErros(({ pecas: _fora, ...resto }) => resto);
  };
  const abrirCaixa = () => {
    setUltima(ultima + 1);
    setAberta(ultima + 1);
  };

  const conferir = (e: React.FormEvent) => {
    e.preventDefault();
    const faltas: Record<string, string> = {};
    if (!campos.laboratorioId) faltas.laboratorioId = "Escolha o laboratório de destino.";
    if (!campos.data) faltas.data = "Informe a data do envio.";
    else if (campos.data > hoje) faltas.data = "A data do envio não pode ser futura.";
    if (!campos.transportadoPor.trim()) faltas.transportadoPor = "Informe quem leva as peças.";
    if (marcados.length === 0) faltas.pecas = "Marque ao menos um testemunho.";
    else if (marcados.length > MAX_TESTEMUNHOS) faltas.pecas = `Um envio leva até ${MAX_TESTEMUNHOS} testemunhos.`;
    setErros(faltas);
    setErroGeral(null);
    if (Object.keys(faltas).length === 0) setResumo(true);
  };

  const despachar = async () => {
    setEnviando(true);
    setErroGeral(null);
    try {
      const r = await despacharEnvioAction({ ...campos, pecas: marcados.map((t) => ({ sondagemId: t.id, caixa: caixaDe[t.id] })) });
      if (r.ok) {
        router.push(`/sondagens/testemunho/envios/${r.id}`);
        return;
      }
      setErros(r.fieldErrors ?? {});
      setErroGeral(Object.values(r.fieldErrors ?? {})[0] ?? r.error);
    } catch {
      // Sem resposta não dá para saber se gravou: a lista de envios diz.
      setErroGeral("Sem resposta do servidor. Confira na lista de envios se o despacho foi gravado antes de tentar de novo.");
    }
    setEnviando(false);
  };

  return (
    <form onSubmit={conferir} noValidate className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <section className="space-y-3 rounded-card bg-section-registry elev-lattice p-4 lg:p-5" aria-labelledby="t-pecas">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 id="t-pecas" className="font-display text-app-card text-forest-ink">
            Testemunhos
          </h2>
          <div className="flex flex-wrap items-end gap-2">
            {ultima > 1 && (
              <FieldGroup label="Colocar na" htmlFor="caixa-aberta">
                <select id="caixa-aberta" value={aberta} onChange={(e) => setAberta(Number(e.target.value))} className={`${inputCls(false)} min-h-[44px]`}>
                  {opcoesCaixa.map((n) => (
                    <option key={n} value={n}>
                      Caixa {n}
                    </option>
                  ))}
                </select>
              </FieldGroup>
            )}
            <button
              type="button"
              onClick={abrirCaixa}
              disabled={ultimaVazia || ultima >= MAX_CAIXAS}
              className="btn btn-outline btn-sm inline-flex items-center gap-2 whitespace-nowrap min-h-[44px]"
            >
              <NovoIcon aria-hidden="true" />
              Abrir caixa {ultima + 1}
            </button>
          </div>
        </div>
        {testemunhos.length > COM_BUSCA && (
          <FieldGroup label="Buscar por código, rodovia ou km" htmlFor="busca">
            <input id="busca" type="search" value={busca} onChange={(e) => setBusca(e.target.value)} className={`${inputCls(false)} min-h-[44px]`} />
          </FieldGroup>
        )}
        {erros.pecas && (
          <p role="alert" className="text-app-label text-status-block-text">
            {erros.pecas}
          </p>
        )}
        <ul className="divide-y divide-border-subtle" data-testid="lista-testemunhos">
          {visiveis.map((t) => {
            const falta = motivoSemEnviar(t);
            const caixa = caixaDe[t.id];
            return (
              <li key={t.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1">
                <label className={`flex min-h-[44px] min-w-0 flex-1 basis-60 items-center gap-3 py-1 ${falta ? "cursor-not-allowed" : "cursor-pointer"}`}>
                  <input type="checkbox" checked={caixa !== undefined} disabled={falta !== null} onChange={() => alternar(t.id)} className="size-5 shrink-0 accent-accent-500" />
                  <span className="min-w-0">
                    <span className={`block text-app-body font-semibold tnum ${falta ? "text-lichen" : "text-forest-ink"}`}>{t.codigo}</span>
                    <span className="block text-app-label text-lichen">
                      {t.local}
                      {t.letras.length > 0 && `. Camadas: ${listaDeLetras(t.letras)}`}
                    </span>
                    {falta && <span className="block text-app-label text-forest-ink">{falta}</span>}
                  </span>
                </label>
                {caixa !== undefined && (
                  <select
                    aria-label={`Caixa de ${t.codigo}`}
                    value={caixa}
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      setCaixaDe((c) => ({ ...c, [t.id]: n }));
                    }}
                    className="min-h-[44px] rounded-md border border-input px-3 text-app-body text-forest-ink"
                  >
                    {opcoesCaixa.map((n) => (
                      <option key={n} value={n}>
                        Caixa {n}
                      </option>
                    ))}
                  </select>
                )}
              </li>
            );
          })}
        </ul>
        {visiveis.length === 0 && <p className="text-app-body text-lichen">Nenhum testemunho com esse texto.</p>}
      </section>

      <section className="space-y-4 rounded-card bg-section-registry elev-lattice p-4 lg:sticky lg:top-4 lg:p-5" aria-labelledby="t-envio">
        <h2 id="t-envio" className="font-display text-app-card text-forest-ink">
          Envio
        </h2>
        <FieldGroup label="Laboratório de destino *" htmlFor="laboratorioId" error={erros.laboratorioId}>
          <select id="laboratorioId" value={campos.laboratorioId} onChange={mudar("laboratorioId")} className={`${inputCls(!!erros.laboratorioId)} min-h-[44px]`}>
            <option value="">Escolha</option>
            {laboratorios.map((l) => (
              <option key={l.id} value={l.id}>
                {l.local ? `${l.nome} (${l.local})` : l.nome}
              </option>
            ))}
          </select>
        </FieldGroup>
        <FieldGroup label="Data do envio *" htmlFor="data" error={erros.data}>
          <input id="data" type="date" max={hoje} value={campos.data} onChange={mudar("data")} className={`${inputCls(!!erros.data)} min-h-[44px]`} />
        </FieldGroup>
        <FieldGroup label="Quem leva as peças *" htmlFor="transportadoPor" error={erros.transportadoPor}>
          <input
            id="transportadoPor"
            value={campos.transportadoPor}
            onChange={mudar("transportadoPor")}
            maxLength={TRANSPORTADO_POR_MAX}
            placeholder="Nome da pessoa ou da transportadora"
            className={`${inputCls(!!erros.transportadoPor)} min-h-[44px]`}
          />
        </FieldGroup>
        <FieldGroup label="Observação" htmlFor="observacao" error={erros.observacao}>
          <textarea id="observacao" rows={2} value={campos.observacao} onChange={mudar("observacao")} maxLength={OBSERVACAO_MAX} className={inputCls(!!erros.observacao)} />
        </FieldGroup>
        <ul className="space-y-1 border-t border-subtle pt-3 text-app-body text-forest-ink tnum" data-testid="resumo-caixas" aria-live="polite">
          {caixas.length === 0 ? (
            <li className="text-lichen">Nenhum testemunho marcado.</li>
          ) : (
            caixas.map((c) => (
              <li key={c.caixa} className="flex justify-between gap-3">
                <span>{c.caixa}</span> <span>{testemunhos_(c.itens.length)}</span>
              </li>
            ))
          )}
        </ul>
        <button type="submit" className="btn btn-fill btn-sm inline-flex w-full items-center justify-center gap-2 whitespace-nowrap min-h-[44px]">
          <VerDetalheIcon aria-hidden="true" />
          Conferir envio
        </button>
      </section>

      <Modal
        open={resumo}
        onOpenChange={(v) => !enviando && setResumo(v)}
        titulo="Conferir antes de despachar"
        descricao="Depois de despachar, só o gestor ou o administrador retira peça ou cancela, com motivo."
        maxW="xl"
      >
        <div className="space-y-4 text-app-body text-forest-ink">
          <p>
            {testemunhos_(marcados.length)} em {contar(caixas.length, "caixa", "caixas")} para <strong>{destino?.nome}</strong>, em {formatDate(campos.data)}, com {campos.transportadoPor.trim()}.
          </p>
          <dl className="space-y-2">
            {caixas.map((c) => (
              <div key={c.caixa}>
                <dt className="font-semibold">{c.caixa}</dt>
                <dd className="tnum">{c.itens.map((t) => t.codigo).join(", ")}</dd>
              </div>
            ))}
          </dl>
          {furosAbertos.length > 0 && (
            <p className="rounded-input bg-status-warn-bg px-3 py-2 text-app-label text-status-warn-text">
              {furosAbertos.length === 1 ? `O furo de ${furosAbertos[0]} ainda não foi fechado` : `Os furos de ${furosAbertos.join(", ")} ainda não foram fechados`} no sistema. O envio pode seguir.
            </p>
          )}
          {erroGeral && (
            <p role="alert" className="text-app-label text-status-block-text">
              {erroGeral}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => setResumo(false)} disabled={enviando} className="btn btn-outline btn-sm min-h-[44px]">
              Voltar e corrigir
            </button>
            <button type="button" onClick={() => void despachar()} disabled={enviando} className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap min-h-[44px]">
              <EnviarArquivoIcon aria-hidden="true" />
              {enviando ? "Despachando..." : "Despachar envio"}
            </button>
          </div>
        </div>
      </Modal>
    </form>
  );
}
