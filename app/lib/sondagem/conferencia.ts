import { podeConferir } from "@/lib/domain/sondagem/camadas";

type Linha = Record<string, unknown>;

/** Colunas da sondagem que `motivosDeConferencia` lê. */
export const COLUNAS_CONFERENCIA =
  "tipo, prof_final_m, rodovia, km, lado, pav_pista, pav_tipo_pista, pav_faixa, pav_sentido, janela_comprimento_cm, janela_largura_cm, janela_defeitos";

const texto = (v: unknown) => (typeof v === "string" ? v : null);
const numero = (v: unknown) => (v === null || v === undefined ? null : Number(v));

/** Tudo o que falta para conferir o furo (vazio = pode). A mesma conta no servidor, ao conferir, e na ficha, antes de clicar. */
export function motivosDeConferencia(s: Linha, camadas: readonly Linha[], anexos: readonly Linha[]): string[] {
  const tem = (tipo: string) => anexos.some((a) => a.tipo === tipo);
  const r = podeConferir({
    camadas: camadas.map((c) => ({ profDe: Number(c.prof_de_m), profAte: Number(c.prof_ate_m) })),
    profFinal: Number(s.prof_final_m),
    temBoletimPdf: tem("boletim_pdf"),
    pavimento:
      s.tipo === "pavimento" || s.tipo === "testemunho"
        ? {
            tipo: s.tipo,
            rodovia: texto(s.rodovia),
            km: numero(s.km),
            via: texto(s.pav_pista),
            tipoPista: texto(s.pav_tipo_pista),
            faixa: texto(s.pav_faixa),
            sentido: texto(s.pav_sentido),
            lado: texto(s.lado),
            comprimentoCm: numero(s.janela_comprimento_cm),
            larguraCm: numero(s.janela_largura_cm),
            defeitos: Array.isArray(s.janela_defeitos) ? (s.janela_defeitos as string[]) : [],
            temFoto: tem("foto"),
          }
        : undefined,
  });
  return r.ok ? [] : [...r.motivos];
}
