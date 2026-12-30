// Endereços e nomes da pilha de ensaio. Os padrões batem com e2e/scripts/pilha.sh.
export const BASE = process.env.E2E_URL ?? "https://localhost:4501";
export const CORREIO = process.env.E2E_CORREIO ?? "http://127.0.0.1:4503";
export const PROJETO_DOCKER = process.env.E2E_PROJETO ?? "estrata_e2e";
export const CONTEINER_APP = `${PROJETO_DOCKER}_app`;

// Dados fictícios.
export const SENHA = "Senha-E2E-12345";
export const ANA_EMAIL = "ana@exemplo.com.br";
export const ARQUIVO_ANA = ".estado/ana.json";

// Sufixo único desta execução: e-mails e nomes não colidem entre casos nem entre execuções na mesma pilha.
export const EXECUCAO = Date.now().toString(36);
let contador = 0;
export function unico(prefixo: string): string {
  contador += 1;
  return `${prefixo}${EXECUCAO}${contador}${Math.random().toString(36).slice(2, 5)}`;
}
