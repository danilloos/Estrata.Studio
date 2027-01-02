// Chave de acesso da NF-e (44 dígitos) e dígito verificador.
//
// Fonte conferida em 2027-01-02, Portal Nacional da NF-e (https://www.nfe.fazenda.gov.br/portal/):
// "Manual de Orientação do Contribuinte - MOC - versão 7.0 - NF-e e NFC-e", Visão Geral (Novembro de 2020),
// seção 2.2.6.1 (composição da chave, Tabela 2-1) e 2.2.6.2 (cálculo do dígito verificador, módulo 11).
// Composição, nesta ordem: cUF (2), AAMM (4), CNPJ (14), mod (2), série (3), nNF (9), tpEmis (1), cNF (8), cDV (1).
// Dígito verificador: pesos 2,3,4,5,6,7,8,9,2,3... da direita para a esquerda sobre os 43 primeiros dígitos;
// DV = 11 - (soma mod 11); resto 0 ou 1 dá DV 0.

export interface PartesChave {
  /** Código IBGE da UF do emitente. */
  uf: string;
  ano: string;
  mes: string;
  cnpj: string;
  modelo: string;
  /** Sem zeros à esquerda, como aparece na tag serie. */
  serie: string;
  /** Sem zeros à esquerda, como aparece na tag nNF. */
  numero: string;
}

const CHAVE = /^\d{44}$/;

function semZeros(s: string): string {
  return s.replace(/^0+(?=\d)/, "");
}

export function validarChave(chave: string): boolean {
  if (!CHAVE.test(chave)) return false;
  let soma = 0;
  let peso = 2;
  for (let i = 42; i >= 0; i--) {
    soma += Number(chave[i]) * peso;
    peso = peso === 9 ? 2 : peso + 1;
  }
  const resto = soma % 11;
  const dv = resto < 2 ? 0 : 11 - resto;
  return dv === Number(chave[43]);
}

/** Separa os campos da chave. `null` se não há 44 dígitos; não confere o dígito verificador (use `validarChave`). */
export function partesDaChave(chave: string): PartesChave | null {
  if (!CHAVE.test(chave)) return null;
  return {
    uf: chave.slice(0, 2),
    ano: `20${chave.slice(2, 4)}`,
    mes: chave.slice(4, 6),
    cnpj: chave.slice(6, 20),
    modelo: chave.slice(20, 22),
    serie: semZeros(chave.slice(22, 25)),
    numero: semZeros(chave.slice(25, 34)),
  };
}
