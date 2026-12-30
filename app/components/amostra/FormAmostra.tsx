"use client";

import { useRef, useState, type FormEvent } from "react";
import { SalvarIcon } from "@/components/icons/acao";
import { FieldGroup } from "@/components/ui/FieldGroup";
import { inputCls } from "@/components/ui/inputCls";
import type { AmostraEntrada } from "@/lib/amostra_campo/schema";
import {
  CURTO_MAX,
  ENSAIO_ROTULO,
  ENSAIOS_DO_MATERIAL,
  MATERIAIS_AMOSTRA,
  MATERIAL_ROTULO,
  ORIGENS_DO_MATERIAL,
  rotuloOrigem,
} from "@/lib/domain/amostra/amostra";

type Resposta = { ok: true } | { ok: false; error: string; fieldErrors?: Record<string, string> };

export interface FormAmostraProps {
  inicial: Partial<AmostraEntrada> & { colhidaEm: string };
  /** Nulo: quem registra é o laboratório, e o destino é o laboratório dele. */
  laboratorios: { id: string; nome: string }[] | null;
  /** Só o laboratório escolhe a obra: o escritório registra na obra ativa. */
  obras?: { id: string; nome: string }[];
  rotuloSalvar: string;
  salvar: (entrada: AmostraEntrada, obraId: string) => Promise<Resposta>;
}

const alto = (erro: boolean) => `${inputCls(erro)} min-h-[44px]`;

/** Dados da coleta: o mesmo formulário registra e corrige. O servidor e o banco conferem tudo de novo. */
export function FormAmostra({ inicial, laboratorios, obras, rotuloSalvar, salvar }: FormAmostraProps) {
  const [obraId, setObraId] = useState(obras?.length === 1 ? obras[0].id : "");
  const [v, setV] = useState({
    material: inicial.material ?? null,
    origem: inicial.origem ?? "",
    local: inicial.local ?? "",
    massa: inicial.massa ?? "",
    colhidaEm: inicial.colhidaEm,
    laboratorioId: inicial.laboratorioId ?? (laboratorios?.length === 1 ? laboratorios[0].id : ""),
    ensaios: inicial.ensaios ?? [],
  });
  const [erros, setErros] = useState<Record<string, string>>({});
  const [erroGeral, setErroGeral] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const enviandoRef = useRef(false);

  function mudar(parte: Partial<typeof v>) {
    setV((antes) => ({ ...antes, ...parte }));
    setErros((antes) => Object.fromEntries(Object.entries(antes).filter(([campo]) => !(campo in parte))));
  }

  async function enviar(ev: FormEvent) {
    ev.preventDefault();
    if (enviandoRef.current) return;
    const faltas: Record<string, string> = {};
    if (obras && !obraId) faltas.obra = "Escolha a obra.";
    if (!v.material) faltas.material = "Escolha o material.";
    if (laboratorios && !v.laboratorioId) faltas.laboratorioId = "Escolha o laboratório de destino.";
    setErros(faltas);
    setErroGeral(null);
    if (!v.material || Object.keys(faltas).length > 0) return;
    enviandoRef.current = true;
    setEnviando(true);
    try {
      const r = await salvar({ ...v, material: v.material }, obraId);
      if (r.ok) return; // quem chamou muda de tela; o botão segue travado até lá
      setErros(r.fieldErrors ?? {});
      if (!r.fieldErrors) setErroGeral(r.error);
    } catch {
      setErroGeral("Sem resposta do servidor. Confira na lista de amostras se já foi gravada antes de tentar de novo.");
    }
    enviandoRef.current = false;
    setEnviando(false);
  }

  const erro = (campo: string) =>
    erros[campo] && (
      <p role="alert" className="mt-1 text-app-label text-status-block-text">
        {erros[campo]}
      </p>
    );

  return (
    <form onSubmit={enviar} noValidate className="space-y-5">
      {obras && (
        <FieldGroup label="Obra" htmlFor="amostra-obra" size="md" error={erros.obra}>
          <select id="amostra-obra" value={obraId} disabled={enviando} onChange={(e) => setObraId(e.target.value)} className={alto(!!erros.obra)}>
            <option value="">Escolha</option>
            {obras.map((o) => (
              <option key={o.id} value={o.id}>
                {o.nome}
              </option>
            ))}
          </select>
        </FieldGroup>
      )}

      <fieldset disabled={enviando}>
        <legend className="text-app-label font-semibold text-lichen">Material</legend>
        <div className="mt-1 flex flex-wrap gap-x-6">
          {MATERIAIS_AMOSTRA.map((m) => (
            <label key={m} className="flex min-h-[44px] cursor-pointer items-center gap-2 text-app-body text-forest-ink">
              <input type="radio" name="material" value={m} checked={v.material === m} onChange={() => mudar({ material: m, origem: "", ensaios: [] })} className="size-5" />
              {MATERIAL_ROTULO[m]}
            </label>
          ))}
        </div>
        {erro("material")}
      </fieldset>

      {v.material && (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <FieldGroup label="Onde foi colhida" htmlFor="amostra-origem" size="md" error={erros.origem}>
              <select id="amostra-origem" value={v.origem} disabled={enviando} onChange={(e) => mudar({ origem: e.target.value })} className={alto(!!erros.origem)}>
                <option value="">Escolha</option>
                {ORIGENS_DO_MATERIAL[v.material].map((o) => (
                  <option key={o} value={o}>
                    {rotuloOrigem(v.material!, o)}
                  </option>
                ))}
              </select>
            </FieldGroup>
            <FieldGroup label="Caminhão, km ou pilha" htmlFor="amostra-local" size="md" error={erros.local}>
              <input id="amostra-local" value={v.local} maxLength={CURTO_MAX} disabled={enviando} onChange={(e) => mudar({ local: e.target.value })} className={alto(!!erros.local)} />
            </FieldGroup>
            <FieldGroup label="Quantidade (kg)" htmlFor="amostra-massa" size="md" error={erros.massa}>
              <input id="amostra-massa" inputMode="decimal" value={v.massa} disabled={enviando} onChange={(e) => mudar({ massa: e.target.value })} className={alto(!!erros.massa)} />
            </FieldGroup>
            <FieldGroup label="Data e hora da coleta" htmlFor="amostra-hora" size="md" error={erros.colhidaEm}>
              <input id="amostra-hora" type="datetime-local" value={v.colhidaEm} disabled={enviando} onChange={(e) => mudar({ colhidaEm: e.target.value })} className={alto(!!erros.colhidaEm)} />
            </FieldGroup>
            {laboratorios && (
              <FieldGroup label="Laboratório de destino" htmlFor="amostra-laboratorio" size="md" error={erros.laboratorioId}>
                <select id="amostra-laboratorio" value={v.laboratorioId} disabled={enviando} onChange={(e) => mudar({ laboratorioId: e.target.value })} className={alto(!!erros.laboratorioId)}>
                  <option value="">Escolha</option>
                  {laboratorios.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.nome}
                    </option>
                  ))}
                </select>
              </FieldGroup>
            )}
          </div>

          <fieldset disabled={enviando}>
            <legend className="text-app-label font-semibold text-lichen">Ensaios pedidos</legend>
            <div className="mt-1 grid gap-x-6 sm:grid-cols-2">
              {ENSAIOS_DO_MATERIAL[v.material].map((fe) => (
                <label key={fe} className="flex min-h-[44px] cursor-pointer items-center gap-2 text-app-body text-forest-ink">
                  <input
                    type="checkbox"
                    checked={v.ensaios.includes(fe)}
                    onChange={(e) => mudar({ ensaios: e.target.checked ? [...v.ensaios, fe] : v.ensaios.filter((x) => x !== fe) })}
                    className="size-5 shrink-0 accent-accent-500"
                  />
                  {ENSAIO_ROTULO[fe]}
                </label>
              ))}
            </div>
            {erro("ensaios")}
          </fieldset>
        </>
      )}

      {erroGeral && (
        <p role="alert" className="text-app-body text-status-block-text">
          {erroGeral}
        </p>
      )}
      <button type="submit" disabled={enviando} aria-busy={enviando} className="btn btn-fill btn-sm inline-flex w-full items-center justify-center gap-2 whitespace-nowrap min-h-[44px] sm:w-auto">
        <SalvarIcon aria-hidden="true" />
        {enviando ? "Salvando" : rotuloSalvar}
      </button>
    </form>
  );
}
