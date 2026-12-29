"use client";

import { useState } from "react";
import { paraCampoLocal } from "@/lib/domain/testemunho/extracao";
import { parseNumeroPtBr } from "@/lib/form/parse-form-value";
import type { ContaVista } from "@/lib/ligante_conta/schema";
import { textoT } from "@/lib/ligante_conta/status";
import { AcaoPanel, AREA_MOTIVO, Campo, campoCls, CampoMotivo } from "./AcaoPanel";
import { anularSaidaDiretaAction, registrarMedicaoAction, registrarSaidaDiretaAction } from "./actions";

/** Formulários que mexem no saldo (0250): medição do tanque, saída direta para a pista e anulação da saída. */

/** Número digitado; vazio ou inválido conta zero só na conta ao vivo, quem recusa é o esquema. */
const numero = (s: string) => parseNumeroPtBr(s) || 0;

/** `forte`: a linha do resultado, a única que o leitor de tela anuncia enquanto a pessoa digita. */
function LinhaValor({ rotulo, valor, forte }: { rotulo: string; valor: number; forte?: boolean }) {
  return (
    <div aria-live={forte ? "polite" : undefined} aria-atomic={forte} className={`flex justify-between gap-3 ${forte ? "font-bold" : ""}`}>
      <dt>{rotulo}</dt>
      <dd className="tnum">{textoT(valor)}</dd>
    </div>
  );
}

/** Saldo antes, o movimento digitado e o saldo depois. `sinal`: chegada soma, saída desconta. */
export function SaldoAoVivo({ saldoT, rotulo, digitado, sinal }: { saldoT: number; rotulo: string; digitado: string; sinal: 1 | -1 }) {
  const t = sinal * numero(digitado);
  return (
    <dl className="space-y-1 border-t border-data pt-3 text-app-body text-forest-ink">
      <LinhaValor rotulo="Saldo antes" valor={saldoT} />
      <LinhaValor rotulo={rotulo} valor={t} />
      <LinhaValor rotulo="Saldo depois" valor={saldoT + t} forte />
    </dl>
  );
}

function FormMedicao({ conta, erros }: { conta: Pick<ContaVista, "tanques">; erros: Record<string, string> }) {
  const [agora] = useState(() => paraCampoLocal(new Date()));
  const [toneladas, setToneladas] = useState<Record<string, string>>({});
  return (
    <>
      <Campo id="medicao-hora" label="Medido em" erro={erros.medidoEm}>
        <input id="medicao-hora" name="medidoEm" type="datetime-local" defaultValue={agora} className={campoCls(erros.medidoEm)} />
      </Campo>
      {conta.tanques.map((tanque, i) => (
        <fieldset key={tanque.id}>
          <legend className="mb-1 text-app-body font-bold text-forest-ink">Tanque {tanque.codigo}</legend>
          <div className="grid gap-3 sm:grid-cols-3">
            <Campo id={`medicao-volume-${i}`} label="Volume (m³)" erro={erros[`tanques.${i}.volume`]}>
              <input id={`medicao-volume-${i}`} name={`volume.${i}`} inputMode="decimal" autoComplete="off" className={campoCls(erros[`tanques.${i}.volume`])} />
            </Campo>
            <Campo id={`medicao-temperatura-${i}`} label="Temperatura (°C)" erro={erros[`tanques.${i}.temperatura`]}>
              <input id={`medicao-temperatura-${i}`} name={`temperatura.${i}`} inputMode="decimal" autoComplete="off" className={campoCls(erros[`tanques.${i}.temperatura`])} />
            </Campo>
            <Campo id={`medicao-toneladas-${i}`} label="Toneladas" erro={erros[`tanques.${i}.toneladas`]}>
              <input
                id={`medicao-toneladas-${i}`}
                name={`toneladas.${i}`}
                inputMode="decimal"
                autoComplete="off"
                onChange={(e) => setToneladas((v) => ({ ...v, [tanque.id]: e.target.value }))}
                className={campoCls(erros[`tanques.${i}.toneladas`])}
              />
            </Campo>
          </div>
        </fieldset>
      ))}
      {conta.tanques.length === 0 ? (
        <Campo id="medicao-total" label="Total medido (t)" erro={erros.total}>
          <input id="medicao-total" name="total" inputMode="decimal" autoComplete="off" className={campoCls(erros.total)} />
        </Campo>
      ) : (
        <dl className="border-t border-data pt-3 text-app-body text-forest-ink">
          <LinhaValor rotulo="Total medido" valor={Object.values(toneladas).reduce((s, v) => s + numero(v), 0)} forte />
        </dl>
      )}
      <Campo id="medicao-obs" label="Observação (opcional)" erro={erros.observacao}>
        <textarea id="medicao-obs" name="observacao" rows={2} maxLength={500} className={AREA_MOTIVO} />
      </Campo>
      <ul className="list-disc space-y-1 pl-5 text-app-label text-lichen">
        <li>Operador, fiscal da usina ou gestor mede. A primeira medição é só do gestor.</li>
        <li>Todos os tanques daquele ligante entram na mesma medição.</li>
        <li>O saldo teórico só aparece depois de gravar, para não influenciar a leitura.</li>
      </ul>
    </>
  );
}

export function MedicaoPanel({ conta }: { conta: Pick<ContaVista, "id" | "tanques"> }) {
  return (
    <AcaoPanel
      title="Registrar medição do tanque"
      ctaLabel="Registrar medição"
      enviarLabel="Gravar medição"
      executar={(v) =>
        registrarMedicaoAction({
          contaId: conta.id,
          medidoEm: v.medidoEm,
          total: v.total ?? "",
          observacao: v.observacao,
          tanques: conta.tanques.map((t, i) => ({ tanqueId: t.id, volume: v[`volume.${i}`], temperatura: v[`temperatura.${i}`], toneladas: v[`toneladas.${i}`] })),
        })
      }
    >
      {(erros) => <FormMedicao conta={conta} erros={erros} />}
    </AcaoPanel>
  );
}

function FormSaida({ conta, saldoT, obras, erros }: { conta: Pick<ContaVista, "id">; saldoT: number; obras: { id: string; nome: string }[]; erros: Record<string, string> }) {
  const [agora] = useState(() => paraCampoLocal(new Date()));
  const [toneladas, setToneladas] = useState("");
  return (
    <>
      <input type="hidden" name="contaId" value={conta.id} />
      <Campo id="saida-obra" label="Obra que recebeu" erro={erros.obraId}>
        <select id="saida-obra" name="obraId" defaultValue={obras.length === 1 ? obras[0].id : ""} className={campoCls(erros.obraId)}>
          <option value="">Escolha a obra</option>
          {obras.map((o) => (
            <option key={o.id} value={o.id}>
              {o.nome}
            </option>
          ))}
        </select>
      </Campo>
      <Campo id="saida-toneladas" label="Toneladas" erro={erros.toneladas}>
        <input id="saida-toneladas" name="toneladas" inputMode="decimal" autoComplete="off" onChange={(e) => setToneladas(e.target.value)} className={campoCls(erros.toneladas)} />
      </Campo>
      <Campo id="saida-hora" label="Saiu em" erro={erros.saiuEm}>
        <input id="saida-hora" name="saiuEm" type="datetime-local" defaultValue={agora} className={campoCls(erros.saiuEm)} />
      </Campo>
      <Campo id="saida-obs" label="Observação (opcional)" erro={erros.observacao}>
        <textarea id="saida-obs" name="observacao" rows={2} maxLength={500} className={AREA_MOTIVO} />
      </Campo>
      <SaldoAoVivo saldoT={saldoT} rotulo="Saída direta" digitado={toneladas} sinal={-1} />
    </>
  );
}

export function SaidaDiretaPanel({ conta, saldoT, obras }: { conta: Pick<ContaVista, "id" | "usinaNome" | "liganteNome">; saldoT: number; obras: { id: string; nome: string }[] }) {
  return (
    <AcaoPanel
      title="Saída direta para a pista"
      subtitle={`${conta.usinaNome}, ${conta.liganteNome}. Use quando o ligante sai do tanque sem virar massa, como na pintura de ligação.`}
      ctaLabel="Saída direta"
      enviarLabel="Registrar saída"
      executar={registrarSaidaDiretaAction}
    >
      {(erros) => <FormSaida conta={conta} saldoT={saldoT} obras={obras} erros={erros} />}
    </AcaoPanel>
  );
}

export function AnularSaidaPanel({ saidaId, rotulo }: { saidaId: string; rotulo: string }) {
  return (
    <AcaoPanel title={`Anular saída direta de ${rotulo}`} subtitle="As toneladas voltam para o saldo. O registro fica no histórico." ctaLabel="Anular saída" enviarLabel="Anular saída" executar={anularSaidaDiretaAction}>
      {(erros) => (
        <>
          <input type="hidden" name="saidaId" value={saidaId} />
          <CampoMotivo id={`anular-saida-${saidaId}`} label="Motivo da anulação" erro={erros.motivo ?? erros.saidaId} />
        </>
      )}
    </AcaoPanel>
  );
}
