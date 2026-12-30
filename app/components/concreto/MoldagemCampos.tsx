"use client";

/**
 * Campos do cadastro da moldagem (peça, data, hora, fck, nota, observação). O cadastro e a correção usam estes mesmos campos:
 * sem `inicial`, é o cadastro novo (data de hoje); com `inicial`, é a correção, com os valores de hoje da moldagem.
 */

import { FieldGroup } from "@/components/ui/FieldGroup";
import { inputCls } from "@/components/ui/inputCls";
import { hojeLocal } from "@/lib/domain/format";
import { NOTA_MAX, OBSERVACAO_MAX, PECA_MAX } from "@/lib/domain/concreto/moldagem";

export const campoMoldagem = `${inputCls(false)} min-h-[44px]`;

export interface ValoresMoldagem {
  peca: string;
  dataMoldagem: string;
  horaMoldagem: string;
  fckMpa: string;
  notaFiscal: string;
  observacao: string;
}

export function MoldagemCampos({ erro, inicial }: { erro: (nome: string) => string | undefined; inicial?: ValoresMoldagem }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <div className="sm:col-span-2">
        <FieldGroup label="Peça concretada *" htmlFor="moldagem-peca" error={erro("peca")}>
          <input
            id="moldagem-peca"
            name="peca"
            className={campoMoldagem}
            maxLength={PECA_MAX}
            autoComplete="off"
            placeholder="Ex.: laje do bloco B"
            defaultValue={inicial?.peca}
            data-testid="moldagem-peca"
          />
        </FieldGroup>
      </div>
      <FieldGroup label="Data da moldagem *" htmlFor="moldagem-data" error={erro("dataMoldagem")}>
        <input
          id="moldagem-data"
          name="dataMoldagem"
          type="date"
          defaultValue={inicial?.dataMoldagem ?? hojeLocal()}
          className={campoMoldagem}
          data-testid="moldagem-data"
        />
      </FieldGroup>
      <FieldGroup label="Hora" htmlFor="moldagem-hora" error={erro("horaMoldagem")}>
        <input id="moldagem-hora" name="horaMoldagem" type="time" defaultValue={inicial?.horaMoldagem} className={campoMoldagem} data-testid="moldagem-hora" />
      </FieldGroup>
      <FieldGroup label="fck (MPa) *" htmlFor="moldagem-fck" error={erro("fckMpa")}>
        <input
          id="moldagem-fck"
          name="fckMpa"
          inputMode="decimal"
          className={campoMoldagem}
          autoComplete="off"
          defaultValue={inicial?.fckMpa}
          data-testid="moldagem-fck"
        />
      </FieldGroup>
      <FieldGroup label="Nota fiscal ou caminhão" htmlFor="moldagem-nota" error={erro("notaFiscal")}>
        <input
          id="moldagem-nota"
          name="notaFiscal"
          className={campoMoldagem}
          maxLength={NOTA_MAX}
          autoComplete="off"
          defaultValue={inicial?.notaFiscal}
          data-testid="moldagem-nota"
        />
      </FieldGroup>
      <div className="sm:col-span-2">
        <FieldGroup label="Observação" htmlFor="moldagem-obs" error={erro("observacao")}>
          <textarea
            id="moldagem-obs"
            name="observacao"
            rows={2}
            maxLength={OBSERVACAO_MAX}
            defaultValue={inicial?.observacao}
            className={inputCls(false)}
            data-testid="moldagem-obs"
          />
        </FieldGroup>
      </div>
    </div>
  );
}
