import { lerInstalacao, type InstalacaoConfigurada } from "../config";

/** Operador fictício usado pelos testes (nenhum dado real). */
export const SUB_ANEXO = [
  { nome: "Neon", servico: "Banco de dados e login", pais: "Brasil (São Paulo)" },
  { nome: "Render", servico: "Servidor da aplicação", pais: "Estados Unidos" },
  { nome: "Cloudflare", servico: "Arquivos (R2), cópia externa, rede", pais: "Fora do Brasil; rede global" },
  { nome: "GitHub", servico: "Cópia de segurança diária (15 dias)", pais: "Fora do Brasil, principalmente Estados Unidos" },
  { nome: "Sentry", servico: "Registro de erros", pais: "Estados Unidos" },
  { nome: "Resend", servico: "E-mail", pais: "Fora do Brasil" },
  { nome: "MapTiler", servico: "Mapas", pais: "Fora do Brasil" },
];
export const SUB_POLITICA = [
  { nome: "Neon", servico: "Banco de dados e login", pais: "Brasil (São Paulo)" },
  { nome: "Render", servico: "Servidor da aplicação", pais: "Estados Unidos" },
  { nome: "Cloudflare (R2 e rede)", servico: "Guardar fotos, anexos e a cópia de segurança; entregar o site com segurança", pais: "Fora do Brasil; rede global" },
  { nome: "GitHub", servico: "Cópia de segurança diária cifrada (15 dias)", pais: "Fora do Brasil, principalmente Estados Unidos" },
  { nome: "Resend", servico: "Envio de e-mails", pais: "Fora do Brasil" },
  { nome: "Sentry", servico: "Registro de erros", pais: "Estados Unidos" },
  { nome: "MapTiler", servico: "Mapas exibidos na tela", pais: "Fora do Brasil" },
];
export const ENV_FIXTURE: Record<string, string> = {
  INSTALACAO_OPERADOR_NOME: "EXEMPLO SERVIÇOS LTDA",
  INSTALACAO_OPERADOR_NOME_CURTO: "Exemplo",
  INSTALACAO_OPERADOR_CNPJ: "00.000.000/0001-91",
  INSTALACAO_OPERADOR_CIDADE: "Cidade Exemplo/UF",
  INSTALACAO_OPERADOR_CONTATO: "privacidade@exemplo.com.br",
  INSTALACAO_SUBOPERADORES: JSON.stringify(SUB_ANEXO),
  INSTALACAO_SUBOPERADORES_POLITICA: JSON.stringify(SUB_POLITICA),
  INSTALACAO_LOCAL_DADOS:
    "O banco de dados e o login ficam no Brasil (São Paulo). Durante a fase beta, o servidor da aplicação, os arquivos e o envio de e-mails ficam fora do Brasil, principalmente nos Estados Unidos.",
  INSTALACAO_NOTA_TRANSFERENCIA:
    "Hoje a Plataforma roda nos Estados Unidos; a Exemplo só trata Dados do Cliente lá com essa autorização e está preparando a hospedagem no Brasil.",
};

export function instalacaoFixture(extra: Record<string, string | undefined> = {}): InstalacaoConfigurada {
  const r = lerInstalacao({ ...ENV_FIXTURE, ...extra });
  if (!r.configurado) throw new Error(`fixture inválida: ${JSON.stringify(r)}`);
  return r;
}
