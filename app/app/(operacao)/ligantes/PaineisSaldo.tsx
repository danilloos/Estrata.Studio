"use client";

import { useState } from "react";
import { paraCampoLocal } from "@/lib/domain/testemunho/extracao";
import { parseNumeroPtBr } from "@/lib/form/parse-form-value";
import type { ContaVista, DecisaoMedicao, SaldoVista } from "@/lib/ligante_conta/schema";
import { diaHora, textoPct, textoT } from "@/lib/ligante_conta/status";
import { diferencaPct } from "@/lib/domain/ligante/conta";
import { AcaoPanel, AREA_MOTIVO, Campo, campoCls, CampoMotivo, OpcaoRadio } from "./AcaoPanel";
import { anularMedicaoAction, anularSaidaDiretaAction, decidirMedicaoAction, registrarMedicaoAction, registrarSaidaDiretaAction } from "./actions";

/** Formulários que mexem no saldo (0250 e 0251): medição do tanque, decisão da diferença, saída direta para a pista e anulações. */

/** Número digitado; vazio ou inválido conta zero só na conta ao vivo, quem recusa é o esquema. */
const numero = (s: string) => parseNumeroPtBr(s) || 0;

/** `vivo`: a linha do resultado, a única que o leitor de tela anuncia enquanto a pessoa preenche. */
function LinhaValor({ rotulo, valor, apoio, forte, vivo }: { rotulo: string; valor: number; apoio?: string; forte?: boolean; vivo?: boolean }) {
  return (
    <div aria-live={vivo ? "polite" : undefined} aria-atomic={vivo} className={`flex justify-between gap-3 ${forte || vivo ? "font-bold" : ""}`}>
      <dt>{rotulo}</dt>
      <dd className="tnum text-right">
        {textoT(valor)}
        {apoio}
      </dd>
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
      <LinhaValor rotulo="Saldo depois" valor={saldoT + t} vivo />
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
          <LinhaValor rotulo="Total medido" valor={Object.values(toneladas).reduce((s, v) => s + numero(v), 0)} vivo />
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

const OPCOES_DECISAO: { valor: DecisaoMedicao; titulo: string; detalhe: string }[] = [
  { valor: "ajustar", titulo: "Ajustar o saldo para o medido", detalhe: "A diferença entra no extrato" },
  { valor: "manter", titulo: "Manter o saldo teórico", detalhe: "A diferença fica só registrada" },
];

type Ultima = NonNullable<SaldoVista["ultima"]>;
/** Medição com diferença: não é a que abriu a conta. */
export type MedicaoComDiferenca = Ultima & { teoricoT: number; diferencaT: number };

function FormDecisao({ saldoT, medicao, erros }: { saldoT: number; medicao: MedicaoComDiferenca; erros: Record<string, string> }) {
  const [decisao, setDecisao] = useState<DecisaoMedicao>("ajustar");
  const pct = diferencaPct(medicao.diferencaT, medicao.teoricoT);
  return (
    <>
      <input type="hidden" name="medicaoId" value={medicao.id} />
      <dl className="space-y-1 text-app-body text-forest-ink">
        <LinhaValor rotulo="Saldo teórico" valor={medicao.teoricoT} />
        <LinhaValor rotulo={`Medido em ${diaHora(medicao.em)}`} valor={medicao.t} />
        <LinhaValor rotulo="Diferença" valor={medicao.diferencaT} apoio={pct === null ? undefined : ` (${textoPct(pct)})`} forte />
      </dl>
      <fieldset className="space-y-2">
        <legend className="mb-1.5 text-app-label font-semibold text-lichen">O que fazer?</legend>
        {OPCOES_DECISAO.map((o) => (
          <OpcaoRadio key={o.valor} titulo={o.titulo} detalhe={o.detalhe} name="decisao" value={o.valor} checked={o.valor === decisao} onChange={() => setDecisao(o.valor)} />
        ))}
      </fieldset>
      <CampoMotivo id="decisao-motivo" label="Motivo" erro={erros.motivo ?? erros.decisao ?? erros.medicaoId} />
      <dl className="space-y-1 border-t border-data pt-3 text-app-body text-forest-ink">
        {/* O saldo de hoje já conta o que veio depois da medição: o ajuste soma a diferença nele. */}
        {saldoT !== medicao.teoricoT && <LinhaValor rotulo="Saldo hoje" valor={saldoT} />}
        <LinhaValor rotulo="Saldo depois" valor={decisao === "ajustar" ? saldoT + medicao.diferencaT : saldoT} vivo />
      </dl>
      <ul className="list-disc space-y-1 pl-5 text-app-label text-lichen">
        <li>Só o gestor decide, uma vez, e o motivo é obrigatório.</li>
        <li>Sem decisão, o saldo não muda.</li>
        <li>Se uma chegada antiga for corrigida depois, o extrato avisa que os lançamentos mudaram.</li>
      </ul>
    </>
  );
}

export function DecidirDiferencaPanel({ conta, saldoT, medicao }: { conta: Pick<ContaVista, "usinaNome" | "liganteNome">; saldoT: number; medicao: MedicaoComDiferenca }) {
  return (
    <AcaoPanel title="Decidir a diferença" subtitle={`${conta.usinaNome}, ${conta.liganteNome}`} ctaLabel="Decidir a diferença" enviarLabel="Gravar decisão" executar={(v) => decidirMedicaoAction({ ...v, diferencaT: medicao.diferencaT })}>
      {(erros) => <FormDecisao saldoT={saldoT} medicao={medicao} erros={erros} />}
    </AcaoPanel>
  );
}

export function AnularMedicaoPanel({ medicao }: { medicao: Ultima }) {
  return (
    <AcaoPanel
      title={`Anular medição de ${diaHora(medicao.em)}`}
      subtitle={
        medicao.teoricoT === null
          ? "A conta volta a ficar sem saldo até o gestor medir de novo. O registro fica no histórico."
          : "A medição sai do extrato, com o ajuste dela, se houver, e a anterior volta a ser a última. O registro fica no histórico."
      }
      ctaLabel="Anular medição"
      enviarLabel="Anular medição"
      executar={anularMedicaoAction}
    >
      {(erros) => (
        <>
          <input type="hidden" name="medicaoId" value={medicao.id} />
          <CampoMotivo id="anular-medicao" label="Motivo da anulação" erro={erros.motivo ?? erros.medicaoId} />
        </>
      )}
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
