/**
 * Paridade TypeScript × banco das listas de status (SEC-5 item 5). O arquivo-base do banco é a fonte:
 * migration 0002+ que mudar uma dessas listas exige ler a lista nova aqui.
 */
import { describe, it, expect } from "vitest";
import { FICHA_STATUSES } from "@/lib/ficha/status";
import { LOTE_STATUSES } from "@/lib/lote/status";
import { PERIODO_MEDICAO_STATUSES, APLICACAO_STATUS } from "@/lib/trecho/status";
import { DOSAGEM_STATUSES, DOSAGEM_SO_LEITURA } from "@/lib/projeto_dosagem/status";
import { LOCALIZACOES_ACESSO } from "@/lib/domain/obra/localizacao";
import { baseSql, corpoDaFuncao, literais, literaisDaRestricao } from "./base_sql";

function enumNoBanco(nome: string): string[] {
  const m = new RegExp(`CREATE TYPE public\\.${nome} AS ENUM \\(([^)]*)\\)`).exec(baseSql());
  if (!m) throw new Error(`Enum ${nome} não achado no arquivo-base`);
  return literais(m[1]);
}

function listaNaFuncao(funcao: string, padrao: RegExp): string[] {
  const m = padrao.exec(corpoDaFuncao(funcao));
  if (!m) throw new Error(`Lista não achada em ${funcao}`);
  return literais(m[1]);
}

const CASOS: [string, readonly string[], () => string[]][] = [
  ["ficha_en_saio.status", FICHA_STATUSES, () => literaisDaRestricao("ficha_en_saio_status_check")],
  ["lote_status (enum)", LOTE_STATUSES, () => enumNoBanco("lote_status")],
  ["periodo_medicao.status", PERIODO_MEDICAO_STATUSES, () => literaisDaRestricao("periodo_medicao_status_check")],
  ["aplicacao_cbuq.status", APLICACAO_STATUS, () => literaisDaRestricao("aplicacao_cbuq_status_check")],
  ["projeto_dosagem.status", DOSAGEM_STATUSES, () => literaisDaRestricao("projeto_dosagem_status_check")],
  [
    "dosagem só leitura",
    DOSAGEM_SO_LEITURA,
    () => listaNaFuncao("fn_dosagem_so_leitura", /status\s+not\s+in\s*\(([^)]*)\)/),
  ],
  ["obra.localizacao_estado", LOCALIZACOES_ACESSO, () => literaisDaRestricao("obra_localizacao_estado_check")],
];

describe("status TypeScript × banco", () => {
  it.each(CASOS)("%s", (_nome, ts, doBanco) => {
    expect([...ts].sort()).toEqual(doBanco().sort());
  });
});
