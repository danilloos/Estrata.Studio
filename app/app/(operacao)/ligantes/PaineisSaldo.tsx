"use client";

import { useEffect, useState } from "react";
import { formatDecimalAte } from "@/lib/domain/format";
import { paraCampoLocal } from "@/lib/domain/testemunho/extracao";
import { parseNumeroPtBr } from "@/lib/form/parse-form-value";
import type { ContaVista, DecisaoMedicao, SaldoVista, TanqueCalculado } from "@/lib/ligante_conta/schema";
import { diaHora, textoPct, textoT } from "@/lib/ligante_conta/status";
import { diferencaPct } from "@/lib/domain/ligante/conta";
import { AcaoPanel, AREA_MOTIVO, Campo, campoCls, CampoMotivo, OpcaoRadio } from "./AcaoPanel";
import { anularMedicaoAction, anularSaidaDiretaAction, calcularMedicaoAction, decidirMedicaoAction, registrarMedicaoAction, registrarSaidaDiretaAction } from "./actions";

/** Formulários que mexem no saldo (0250 e 0251): medição do tanque, decisão da diferença, saída direta para a pista e anulações. */

/** Número digitado; vazio ou inválido conta zero só na conta ao vivo, quem recusa é o esquema. */
const numero = (s: string) => parseNumeroPtBr(s) || 0;

/** `vivo`: a linha do resultado, a única que o leitor de tela anuncia enquanto a pessoa preenche. */
function LinhaValor({ rotulo, valor, apoio, forte, vivo }: { rotulo: string; valor: number | string; apoio?: string; forte?: boolean; vivo?: boolean }) {
  return (
    <div aria-live={vivo ? "polite" : undefined} aria-atomic={vivo} className={`flex justify-between gap-3 ${forte || vivo ? "font-bold" : ""}`}>
      <dt>{rotulo}</dt>
      <dd className="tnum text-right">
        {typeof valor === "string" ? valor : textoT(valor)}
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

type ContaMedida = Pick<ContaVista, "id" | "tanques" | "digitaToneladas" | "saldo">;
interface Digitado {
  volume: string;
  temperatura: string;
  toneladas: string;
}
const VAZIO: Digitado = { volume: "", temperatura: "", toneladas: "" };

/** Dá para calcular: volume válido e, se houver volume, temperatura. */
function preenchido({ volume, temperatura }: Digitado): boolean {
  const v = parseNumeroPtBr(volume);
  return v !== null && v >= 0 && (v === 0 || (parseNumeroPtBr(temperatura) ?? NaN) > 0);
}

/** Toneladas calculadas pelo banco com o que está na tela. Resposta de valores que já mudaram é descartada. */
function useCalculo(conta: ContaMedida, medidoEm: string, digitado: Record<string, Digitado>) {
  const prontos = conta.digitaToneladas
    ? []
    : conta.tanques.flatMap(({ id }) => {
        const d = digitado[id] ?? VAZIO;
        return preenchido(d) ? [{ tanqueId: id, volume: d.volume, temperatura: d.temperatura }] : [];
      });
  const pedido = prontos.length === 0 ? null : JSON.stringify({ contaId: conta.id, medidoEm, tanques: prontos });
  const [resposta, setResposta] = useState<{ pedido: string; tanques: TanqueCalculado[]; erro: string | null } | null>(null);
  useEffect(() => {
    if (!pedido) return;
    let vale = true;
    const espera = setTimeout(async () => {
      try {
        const r = await calcularMedicaoAction(JSON.parse(pedido));
        if (vale) setResposta({ pedido, tanques: r.ok ? r.tanques : [], erro: r.ok ? null : r.error });
      } catch {
        if (vale) setResposta({ pedido, tanques: [], erro: "Não foi possível calcular agora. O sistema calcula de novo ao gravar." });
      }
    }, 400);
    return () => {
      vale = false;
      clearTimeout(espera);
    };
  }, [pedido]);
  const atual = resposta?.pedido === pedido ? resposta : null;
  return {
    de: new Map(atual?.tanques.map((t) => [t.tanqueId, t])),
    calculando: new Set(atual ? [] : prontos.map((p) => p.tanqueId)),
    erro: atual?.erro ?? null,
  };
}

const ORIGEM = { certificado: "do certificado da última carga", tanque: "do cadastro do tanque" };
const TABELA = {
  anp: "Tabela da ANP, Resolução 894/2022.",
  mississippi: "Tabela pública do Mississippi (EUA), passada de 60 °F para 20 °C. Não é norma brasileira.",
};
const MOTIVO_SEM_T = {
  sem_densidade: "Falta a densidade a 20 °C. Registre-a na chegada da carga ou no cadastro do tanque.",
  fora_da_tabela: "A temperatura ou a densidade está fora da tabela de correção.",
};

/** Toneladas do tanque e a conta que chegou nelas: volume, fator, densidade e origem de cada um. */
function ToneladasCalculadas({ volume, calculo, calculando }: { volume: string; calculo: TanqueCalculado | undefined; calculando: boolean }) {
  return (
    <div aria-live="polite" className="mt-2 text-app-body text-forest-ink">
      <dl>
        <LinhaValor rotulo="Toneladas" valor={calculando ? "Calculando…" : !calculo ? "A calcular" : (calculo.t ?? "Sem toneladas")} forte />
      </dl>
      {calculo?.motivoSemT && <p className="text-app-label text-status-warn-text">{MOTIVO_SEM_T[calculo.motivoSemT]}</p>}
      {calculo?.t != null && calculo.fator !== null && calculo.volume20M3 !== null && calculo.densidade20 !== null && calculo.origem && calculo.tabela && (
        <p className="tnum text-app-label text-lichen">
          {`${formatDecimalAte(numero(volume), 3)} m³ × ${formatDecimalAte(calculo.fator, 4)} = ${formatDecimalAte(calculo.volume20M3, 3)} m³ a 20 °C. Densidade de ${formatDecimalAte(calculo.densidade20, 1)} kg/m³, ${ORIGEM[calculo.origem]}. ${TABELA[calculo.tabela]}`}
        </p>
      )}
    </div>
  );
}

function FormMedicao({ conta, erros }: { conta: ContaMedida; erros: Record<string, string> }) {
  const [medidoEm, setMedidoEm] = useState(() => paraCampoLocal(new Date()));
  const [digitado, setDigitado] = useState<Record<string, Digitado>>({});
  const digitar = (id: string, campo: keyof Digitado, valor: string) => setDigitado((d) => ({ ...d, [id]: { ...VAZIO, ...d[id], [campo]: valor } }));
  const calculo = useCalculo(conta, medidoEm, digitado);
  const calculadas = conta.tanques.map((t) => calculo.de.get(t.id));
  const total = conta.digitaToneladas
    ? Object.values(digitado).reduce((s, d) => s + numero(d.toneladas), 0)
    : calculadas.some((c) => c?.motivoSemT)
      ? "Sem toneladas"
      : calculadas.every((c) => c !== undefined)
        ? calculadas.reduce((s, c) => s + (c?.t ?? 0), 0)
        : "A calcular";
  return (
    <>
      <Campo id="medicao-hora" label="Medido em" erro={erros.medidoEm}>
        <input id="medicao-hora" name="medidoEm" type="datetime-local" value={medidoEm} onChange={(e) => setMedidoEm(e.target.value)} className={campoCls(erros.medidoEm)} />
      </Campo>
      {conta.tanques.map((tanque, i) => (
        <fieldset key={tanque.id}>
          <legend className="mb-1 text-app-body font-bold text-forest-ink">Tanque {tanque.codigo}</legend>
          <div className={`grid gap-3 ${conta.digitaToneladas ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
            <Campo id={`medicao-volume-${i}`} label="Volume (m³)" erro={erros[`tanques.${i}.volume`]}>
              <input
                id={`medicao-volume-${i}`}
                name={`volume.${i}`}
                inputMode="decimal"
                autoComplete="off"
                onChange={(e) => digitar(tanque.id, "volume", e.target.value)}
                className={campoCls(erros[`tanques.${i}.volume`])}
              />
            </Campo>
            <Campo id={`medicao-temperatura-${i}`} label="Temperatura (°C)" erro={erros[`tanques.${i}.temperatura`]}>
              <input
                id={`medicao-temperatura-${i}`}
                name={`temperatura.${i}`}
                inputMode="decimal"
                autoComplete="off"
                onChange={(e) => digitar(tanque.id, "temperatura", e.target.value)}
                className={campoCls(erros[`tanques.${i}.temperatura`])}
              />
            </Campo>
            {conta.digitaToneladas && (
              <Campo id={`medicao-toneladas-${i}`} label="Toneladas" erro={erros[`tanques.${i}.toneladas`]}>
                <input
                  id={`medicao-toneladas-${i}`}
                  name={`toneladas.${i}`}
                  inputMode="decimal"
                  autoComplete="off"
                  onChange={(e) => digitar(tanque.id, "toneladas", e.target.value)}
                  className={campoCls(erros[`tanques.${i}.toneladas`])}
                />
              </Campo>
            )}
          </div>
          {!conta.digitaToneladas && (
            <ToneladasCalculadas volume={digitado[tanque.id]?.volume ?? ""} calculo={calculo.de.get(tanque.id)} calculando={calculo.calculando.has(tanque.id)} />
          )}
        </fieldset>
      ))}
      {conta.tanques.length === 0 ? (
        <Campo id="medicao-total" label="Total medido (t)" erro={erros.total}>
          <input id="medicao-total" name="total" inputMode="decimal" autoComplete="off" className={campoCls(erros.total)} />
          {!conta.digitaToneladas && (
            <p className="mt-1 text-app-label text-lichen">Sem tanque cadastrado, só vale zero. Cadastre o tanque na página da usina para o sistema calcular as toneladas.</p>
          )}
        </Campo>
      ) : (
        <dl className="border-t border-data pt-3 text-app-body text-forest-ink">
          <LinhaValor rotulo="Total medido" valor={total} vivo />
        </dl>
      )}
      {calculo.erro && <p role="status" className="text-app-label text-status-warn-text">{calculo.erro}</p>}
      <Campo id="medicao-obs" label="Observação (opcional)" erro={erros.observacao}>
        <textarea id="medicao-obs" name="observacao" rows={2} maxLength={500} className={AREA_MOTIVO} />
      </Campo>
      <ul className="list-disc space-y-1 pl-5 text-app-label text-lichen">
        <li>Operador, fiscal da usina ou gestor mede. A primeira medição é só do gestor.</li>
        <li>Todos os tanques daquele ligante entram na mesma medição.</li>
        <li>
          {conta.digitaToneladas
            ? "Este ligante não tem tabela de correção pela temperatura: digite as toneladas de cada tanque."
            : conta.saldo
              ? "O sistema calcula as toneladas. Sem elas, a medição fica registrada, mas não muda o saldo."
              : "O sistema calcula as toneladas. A medição que abre a conta precisa delas."}
        </li>
        <li>O saldo teórico só aparece depois de gravar, para não influenciar a leitura.</li>
      </ul>
    </>
  );
}

export function MedicaoPanel({ conta }: { conta: ContaMedida }) {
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
          tanques: conta.tanques.map((t, i) => ({ tanqueId: t.id, volume: v[`volume.${i}`], temperatura: v[`temperatura.${i}`], toneladas: v[`toneladas.${i}`] ?? "" })),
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
export type MedicaoComDiferenca = Ultima & { t: number; teoricoT: number; diferencaT: number };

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
