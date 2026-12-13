"use client";

import { CRITERIOS_PARALISACAO, type TipoSondagem } from "@/lib/domain/sondagem/nbr6484";
import { ORIGENS_DADO, type SondagemListRow } from "@/lib/sondagem/schema";
import { ORIGEM_DADO_ROTULO } from "@/lib/sondagem/status";
import { Campo, type Opcao } from "./campos";
import { temPercussao, type CampoExecucao } from "./estado";

/** §Sondagens §3.1 — responsáveis, documento, datas, paralisação e equipamento. */

const CRITERIOS: Opcao[] = CRITERIOS_PARALISACAO.map((c) => ({ valor: c.valor, rotulo: c.rotulo }));
const SISTEMAS: Opcao[] = [
  { valor: "manual", rotulo: "Manual" },
  { valor: "automatico", rotulo: "Automático" },
];

type Def = { campo: CampoExecucao; rotulo: string; numerico?: boolean; type?: "date"; placeholder?: string; opcoes?: Opcao[] };

const RESPONSAVEIS: Def[] = [
  { campo: "finalidade", rotulo: "Finalidade", placeholder: "Fundação de OAE, subleito…" },
  { campo: "executora", rotulo: "Executora" },
  { campo: "laboratorio", rotulo: "Laboratório" },
  { campo: "responsavel_tecnico", rotulo: "Responsável técnico" },
  { campo: "crea", rotulo: "CREA" },
  { campo: "art", rotulo: "ART" },
  { campo: "sondador", rotulo: "Sondador" },
];
const DOCUMENTO: Def[] = [
  { campo: "documento_numero", rotulo: "Nº do boletim" },
  { campo: "documento_revisao", rotulo: "Revisão" },
  { campo: "os_contrato", rotulo: "OS / contrato" },
  { campo: "data_inicio", rotulo: "Início", type: "date" },
  { campo: "data_fim", rotulo: "Término", type: "date" },
];
const ORIGEM: Def[] = [
  { campo: "origem_dado", rotulo: "Origem do dado", opcoes: ORIGENS_DADO.map((o) => ({ valor: o, rotulo: ORIGEM_DADO_ROTULO[o] })) },
  { campo: "origem_ref", rotulo: "Lote / projeto / contrato", placeholder: "DNIT BR-116/BA Lote 02" },
  { campo: "data_documento", rotulo: "Data do documento (referência)", type: "date" },
];
const PARALISACAO: Def[] = [
  { campo: "prof_programada_m", rotulo: "Prof. programada (m)", numerico: true },
  { campo: "criterio_paralisacao", rotulo: "Critério de paralisação", opcoes: CRITERIOS },
  { campo: "paralisacao_obs", rotulo: "Observação da paralisação" },
];
const EQUIPAMENTO_PERCUSSAO: Def[] = [
  { campo: "revestimento_diam_mm", rotulo: "Revestimento Ø (mm)", numerico: true },
  { campo: "revestimento_comp_m", rotulo: "Revestimento comp. (m)", numerico: true },
  { campo: "amostrador_de_mm", rotulo: "Amostrador Øext (mm)", numerico: true, placeholder: "50,8" },
  { campo: "amostrador_di_mm", rotulo: "Amostrador Øint (mm)", numerico: true, placeholder: "34,9" },
  { campo: "martelo_kg", rotulo: "Martelo (kg)", numerico: true, placeholder: "65" },
  { campo: "queda_cm", rotulo: "Altura de queda (cm)", numerico: true, placeholder: "75" },
  { campo: "sistema", rotulo: "Sistema", opcoes: SISTEMAS },
];

export interface AbaExecucaoProps {
  tipo: TipoSondagem;
  valores: Record<CampoExecucao, string>;
  onChange: (campo: CampoExecucao, v: string) => void;
  erro: (campo: string) => string | undefined;
  /** Furos já cadastrados — candidatos a "furo de origem" (deslocado após impenetrável). */
  sondagens: Pick<SondagemListRow, "id" | "codigo">[];
}

export function AbaExecucao({ tipo, valores, onChange, erro, sondagens }: AbaExecucaoProps) {
  const grupo = (titulo: string, defs: Def[]) => (
    <fieldset className="space-y-3">
      <legend className="font-sans font-medium text-app-card text-forest-ink mb-2">{titulo}</legend>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {defs.map((d) => (
          <Campo
            key={d.campo}
            id={`sond-${d.campo}`}
            rotulo={d.rotulo}
            valor={valores[d.campo]}
            onChange={(v) => onChange(d.campo, v)}
            numerico={d.numerico}
            type={d.type}
            placeholder={d.placeholder}
            opcoes={d.opcoes}
            erro={erro(d.campo)}
          />
        ))}
      </div>
    </fieldset>
  );

  const percussao = temPercussao(tipo);
  const origens: Opcao[] = sondagens.map((s) => ({ valor: s.id, rotulo: s.codigo }));

  return (
    <div className="space-y-6">
      {grupo("Responsáveis", RESPONSAVEIS)}
      {grupo("Documento e datas", DOCUMENTO)}
      {grupo("Origem do dado", ORIGEM)}
      {grupo("Paralisação", PARALISACAO)}
      {percussao && grupo("Equipamento", EQUIPAMENTO_PERCUSSAO)}
      {tipo === "trado" &&
        grupo("Equipamento", [{ campo: "diametro_trado_pol", rotulo: "Diâmetro do trado (pol)", numerico: true }])}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Campo
          id="sond-sondagem_origem_id"
          rotulo="Furo de origem"
          valor={valores.sondagem_origem_id}
          onChange={(v) => onChange("sondagem_origem_id", v)}
          opcoes={origens}
          erro={erro("sondagem_origem_id")}
          dica="Furo deslocado (sufixo A/B) após impenetrável."
        />
        <div className="sm:col-span-2">
          <Campo
            id="sond-observacao"
            rotulo="Observação"
            valor={valores.observacao}
            onChange={(v) => onChange("observacao", v)}
            erro={erro("observacao")}
          />
        </div>
      </div>
    </div>
  );
}
