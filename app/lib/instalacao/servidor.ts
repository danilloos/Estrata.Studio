import "server-only";
import { lerInstalacao, type ResultadoInstalacao } from "./config";

/** Configuração da instalação lida do ambiente do servidor, a cada chamada (nada é guardado no import). */
export function instalacaoAtual(): ResultadoInstalacao {
  return lerInstalacao(process.env);
}

/** O operador dos dados está definido? Trava o aceite dos Termos e da política enquanto for falso. */
export function operadorConfigurado(): boolean {
  return instalacaoAtual().configurado;
}

export const MSG_OPERADOR_NAO_CONFIGURADO =
  "Esta instalação ainda não identifica o operador dos dados. O administrador da instalação precisa configurá-lo antes de os aceites serem registrados.";
