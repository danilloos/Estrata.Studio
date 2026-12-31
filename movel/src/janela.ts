/** Formulário da janela de pavimento: o que a pessoa digitou, em texto, e a passagem para a operação do servidor. */
import { CAMPO_OP_SCHEMA } from "@/lib/campo/protocolo";
import { lerNumero } from "@/lib/domain/malha/numeros";
import { comumParaOp, errosDe, novoComum, ou, type FormComum, type Pronto } from "./registro";

export interface FormJanela extends FormComum {
  tipo: "janela";
  comprimentoCm: string;
  larguraCm: string;
  defeitos: string[];
}

export function novaJanela(id: string, concessao: { id: string; rodovias: string[] }, hora: Date): FormJanela {
  return { ...novoComum(id, concessao, hora), tipo: "janela", comprimentoCm: "", larguraCm: "", defeitos: [] };
}

export function paraJanela(f: FormJanela): Pronto {
  const r = CAMPO_OP_SCHEMA.safeParse({
    kind: "janela_dados",
    ...comumParaOp("janela", f),
    comprimentoCm: ou(lerNumero(f.comprimentoCm)),
    larguraCm: ou(lerNumero(f.larguraCm)),
    defeitos: f.defeitos,
  });
  return r.success ? { ok: true, op: r.data } : { ok: false, erros: errosDe(r.error.issues) };
}
