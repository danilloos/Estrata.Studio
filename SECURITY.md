# Política de segurança

## Versões suportadas

Só o ramo `main` recebe correções de segurança. Não há versões numeradas ainda. Quem roda uma instalação deve acompanhar a `main` e seguir [`docs/atualizacao.md`](docs/atualizacao.md).

## Como relatar uma vulnerabilidade

**Não abra uma issue pública, um pull request nem uma discussão pública** para relatar uma falha de segurança: isso a expõe antes de existir correção.

Relate em **particular**, pelo recurso de relato privado de vulnerabilidades do GitHub: na página do repositório, aba **Security**, botão **Report a vulnerability**. Se esse recurso não estiver disponível, escreva para o contato de segurança da mantenedora: contato@vdcstudio.eng.br.

Inclua, quanto puder:

- o que é a falha e qual o efeito (por exemplo, leitura de dados de outra empresa, escalada de papel, execução de código);
- os passos para reproduzir, com o caminho da tela ou da rota, a versão (commit de `main`) e a configuração relevante;
- uma prova de conceito, se tiver, **sem dados reais de terceiros**;
- como prefere ser creditado (ou se prefere ficar anônimo).

Não use dados de clientes de ninguém para provar a falha, não acesse dados que não são seus e não degrade o serviço de ninguém.

## O que esperar

A mantenedora confirma o recebimento, avalia a gravidade, prepara a correção e publica um aviso, creditando quem relatou (se quiser). Prazos exatos não são prometidos: CONFERIR.

## Modelo de segurança em cinco linhas

1. **Isolamento por linha (RLS).** Toda tabela de cliente tem `tenant_id` e política de acesso no banco; uma empresa não lê nem escreve dados de outra, mesmo que uma tela esqueça um filtro. A suíte `db/tests/rls_isolation_test.sql` prova isso.
2. **Conexão do dono só no servidor.** Operações privilegiadas usam a conexão direta do dono do banco (`DATABASE_URL_ADMIN`), nunca entregue ao navegador e nunca um papel de serviço por HTTP.
3. **Dado do usuário pelo token do usuário.** O aplicativo consulta a API de dados com o token do próprio usuário, então a RLS decide o que ele vê.
4. **Segredos no ambiente.** Chaves, senhas e segredos vivem em variáveis de ambiente ([`docs/configuracao.md`](docs/configuracao.md)), nunca em código.
5. **Nenhum segredo no repositório.** Os arquivos de exemplo trazem só nomes e valores fictícios; `.env` e `.env.local` são ignorados pelo git.

Além disso: a sessão usa cookie `httpOnly` e `Secure`, as rotas de API conferem a origem, o aplicativo envia cabeçalhos de segurança e uma política de segurança de conteúdo (CSP) com nonce por requisição, e o CI roda `npm audit` com um portão que bloqueia vulnerabilidades altas e críticas sem exceção registrada.

## O que a instalação precisa fazer

A segurança de uma instalação depende também de quem a opera: termine HTTPS, não exponha o serviço de login fora da rede privada (quem limita as tentativas de senha é o aplicativo, por conta e por endereço IP; o serviço de login sozinho não limita), proteja o `.env` e os backups, e não troque nem perca o `CONTA_EMAIL_PEPPER` ([`docs/backup.md`](docs/backup.md)).
