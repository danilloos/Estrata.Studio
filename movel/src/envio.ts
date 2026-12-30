/** Rodada de envio: confere sinal e sessão antes de tocar na fila. */
import type { Fila } from "./fila";
import { situacaoDe } from "./fila";
import { horaDoServidor, type Estado, type Resultado, type Sessao } from "./sessao";

export const esperando = (fila: Fila, estado: Estado) =>
  fila.lista(estado.pacote?.usuario.id ?? "").filter((r) => situacaoDe(r) === "espera").length;

/**
 * Baixar o pacote primeiro prova que há sinal e que a sessão vale, e acerta a hora. Sem isso, uma tentativa no meio da
 * rodovia sem sinal travaria a correção de todo registro ("enviado sem confirmação").
 */
export async function enviarPendentes(sessao: Sessao, fila: Fila): Promise<Resultado> {
  const r = await sessao.atualizar();
  const { token, pacote } = r.estado;
  if (r.aviso || !token || !pacote) return r;
  const falha = await fila.enviar(token, pacote.usuario.id, () => horaDoServidor(r.estado));
  // A sessão terminou no meio da rodada: `atualizar` recebe a mesma recusa e leva à tela de entrar.
  if (falha?.codigo === "unauthorized") return sessao.atualizar();
  return { estado: r.estado, aviso: falha };
}
