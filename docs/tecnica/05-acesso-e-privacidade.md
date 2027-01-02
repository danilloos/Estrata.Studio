# Acesso e privacidade

Este documento descreve como o PaviTrack.Studio controla quem entra, o que cada pessoa vê e quais dados pessoais ficam guardados. Cada afirmação cita o arquivo que a prova.

## Login e sessão

O login usa o serviço de autenticação do banco (Better Auth). O aplicativo guarda dois cookies: `pc_session` (sessão) e `pc_jwt` (token curto). O código está em `app/lib/neon/session.ts`.

| Item | Valor | Arquivo |
|---|---|---|
| Duração do cookie de sessão | 7 dias | `app/lib/neon/session.ts` |
| Renovação do token | quando faltam menos de 60 s | `app/middleware.ts` |
| Algoritmos aceitos no token | EdDSA, ES256, RS256 | `app/lib/neon/session.ts` |
| Inatividade | 1 hora | `app/lib/session-timeout.ts` |
| Senha | mínimo 8, máximo 128 caracteres | `app/lib/neon/auth-actions.ts` |

O emissor e a audiência do token são opcionais e vêm de variáveis de ambiente (`app/lib/neon/session.ts`).

### Fluxo de cada requisição

```mermaid
flowchart TD
  A["Navegador"] -->|envia pedido| B["middleware.ts"]
  B -->|confere rota pública| C{"Rota pública?"}
  C -->|sim| D["Página aberta"]
  C -->|não| E["Confere inatividade"]
  E -->|expirou| F["Vai para /login"]
  E -->|vigente| G["Confere token"]
  G -->|renova se falta pouco| H["Página protegida"]
  G -->|sessão morta| I["Limpa cookies"]
  I -->|redireciona| F
```

O arquivo `app/middleware.ts` mantém uma lista de rotas públicas: `/login`, `/recuperar-senha`, `/convite`, `/restaurar-conta`, `/privacidade`, `/termos` e o ticket público `/c/<código>`. Toda outra rota exige sessão.

### Tempo de inatividade

O cookie `pavicycle_last_seen` guarda o último uso. Ele é `httpOnly`, `sameSite lax` e `secure` em produção (`app/lib/session-timeout.ts`). Passada 1 hora sem uso, o usuário vai para `/login?motivo=inatividade`. Um carimbo ausente, ilegível ou no futuro não expira a sessão.

As rotas `/api` recebem o mesmo controle, com resposta 401, sem consultar o usuário (`app/middleware.ts`).

### Limite de tentativas

O limite usa um contador no banco (função `registrar_tentativa`, definida em `db/migrations/0001_base.sql`). Se o banco falhar, o aplicativo usa um limite em memória (`app/lib/neon/tentativas.ts`).

| Ação | Limite | Janela |
|---|---|---|
| Login por e-mail | 10 | 1 minuto |
| Login por IP | 30 | 1 minuto |
| Recuperar senha por e-mail | 3 | 15 minutos |
| Recuperar senha por IP | 10 | 1 hora |
| Trocar senha por IP | 10 | 15 minutos |

Fonte: `app/lib/neon/auth-actions.ts`. O limite global (300 logins por minuto, 100 recuperações por hora) só gera alarme e não bloqueia.

Além do limite, existe uma espera crescente por par (conta, lugar), sem bloquear a conta (`app/lib/neon/espera-login.ts` e `db/migrations/0188_espera_crescente_login.sql`).

| Falha seguida | Espera |
|---|---|
| 1 a 3 | nenhuma |
| 4 | 5 s |
| 5 | 15 s |
| 6 | 30 s |
| 7 | 60 s |
| 8 | 120 s |
| 9 | 300 s |
| 10 ou mais | 900 s |

Um par sem falha por 24 horas recomeça do zero. O "lugar" é o IPv4 ou o prefixo /64 do IPv6. Com 50 falhas em 24 horas, o sistema entra em modo cauteloso: um lugar desconhecido espera 900 s por falha. Os lugares desconhecidos juntos ganham 10 tentativas por hora.

O banco recebe só hashes HMAC da conta e do lugar. A chave é `CONTA_EMAIL_PEPPER`. Se o banco falhar, a espera deixa a tentativa passar. As respostas são iguais para e-mail existente e inexistente (`app/lib/neon/auth-actions.ts`).

### Limite por usuário nas rotas de API

O arquivo `app/lib/rate-limit.ts` aplica um limite por `user.id`, em memória, válido para uma instância. As rotas de `/api` usam esse limite com valores entre 6 e 120 pedidos por minuto. A resposta 429 traz `Retry-After: 60`.

O arquivo `app/lib/http/origem.ts` confere `Origin` e `Sec-Fetch-Site` nos POST de sincronização, importação de malha e mapas.

As rotas anônimas por desenho são `health`, `versao`, `rotinas` e `arquivos/publico/[...path]` (`app/app/api/`). A última serve só o bucket `tenant-logos`, apenas imagens raster, com `nosniff` e CSP `sandbox`.

### Limpeza diária

A função `limpar_protecao_acesso()` apaga registros antigos de proteção de acesso. O banco impede mais de uma execução a cada 23 horas (`app/lib/neon/limpeza-protecao.ts`). O arquivo `app/instrumentation.ts` dispara a limpeza na partida do servidor.

## Papéis e permissões

A hierarquia de dados é `tenant` (cliente), `projeto` (concessão) e `obra`. O papel de cada pessoa vale por projeto. Os papéis estão em `USER_ROLES` (`app/lib/admin/schema.ts`):

| Papel no código | Nome na tela |
|---|---|
| `admin` | Administrador da concessão |
| `gestor` | Gestor |
| `operador` | Operador |
| `leitor` | Visualizador |
| `fiscal_usina` | Fiscal da usina |
| `apontador` | Apontador |
| `laboratorio` | Laboratório |

O administrador da plataforma fica fora da matriz. Ele age como administrador do cliente que assume.

### Matriz por assunto

A tela `/admin/permissoes` (`app/app/(admin)/admin/permissoes/page.tsx`) mantém uma lista escrita à mão com 104 ações, os 7 papéis e a coluna Administrador do cliente. O teste `app/app/(admin)/admin/permissoes/__tests__/page.test.tsx` compara essa lista com o corpo das funções SQL. Até a migration 0262 havia também o papel Proprietário, com as mesmas permissões do Administrador da concessão; os dois viraram um.

O administrador do cliente (`app_user.is_tenant_admin`) é uma marca da pessoa, não um papel da concessão. Ele faz tudo o que PA faz. Algumas ações são só dele: nelas, o papel Administrador da concessão não basta.

Siglas: AC (Administrador do cliente, só ele), PA (Administrador da concessão), G (Gestor), O (Operador), V (Visualizador), F (Fiscal da usina), Ap (Apontador), Lab (Laboratório).

Fichas de ensaio:

| Ação | Papéis |
|---|---|
| Validar ou reprovar ficha, depois de assinada | PA, G |
| Assinar o laudo (só o responsável marcado no cadastro do laboratório) | O, Lab |
| Marcar o laboratorista responsável | AC |
| Cadastrar e editar equipamento e laboratório, habilitar laboratório na obra | PA, G |
| Reabrir ou mudar status de ficha finalizada | PA, G |
| Vincular equipamento em ficha finalizada | PA, G |
| Apagar ficha decidida | AC |
| Preencher ficha, escolher mistura, ligar cilindro à ficha | PA, G, O, Lab |
| PDF de ficha assinada e não validada, com marca | PA, G, O, Lab |
| Ver fichas e decisões | PA, G, O, V, Lab |
| PDF de ficha reprovada, PDF e planilha de ficha validada | PA, G, O, V, Lab |

Testemunhos e concreto:

| Ação | Papéis |
|---|---|
| Receber envio, conferir peças, corrigir conferência | PA, G, O, Lab |
| Marcar camada para não ensaiar, despachar envio | PA, G, O |
| Reservar códigos, cadastrar e corrigir moldagem | PA, G, O |
| Ciência e decisão sobre testemunho danificado | PA, G |
| Retirar peça, cancelar envio, anular código | PA, G |
| Cancelar moldagem, reabrir testemunho extraído por engano | PA, G |
| Ligar usuário a laboratório | AC |

Qualidade:

| Ação | Papéis |
|---|---|
| Lançar ensaio | PA, G, O |
| Bloquear lote, com justificativa (o cliente pode exigir gestor no plano de controle) | PA, G, O |
| Encerrar NC, pedir ou confirmar cancelamento de NC | PA, G |
| Responder contestação, mover NC de etapa | PA, G |
| Contestar NC | V |
| Receber NC como responsável | PA, G, O |

Usina e lotes:

| Ação | Papéis |
|---|---|
| Cadastrar usina, reabrir lote, reabrir período | PA, G |
| Encerrar retenção, resolver conferência da saída | PA, G |
| Abrir e fechar lote, registrar e cancelar saída | PA, G, F |
| Destino da carga retida, enviar saída offline | PA, G, F |

Ligante:

| Ação | Papéis |
|---|---|
| Ver conta | PA, G, O, V, F |
| Confirmar chegada, registrar medição do tanque e saída direta | PA, G, O, F |
| Marcar a caminho | PA, G, O |
| Pedir ligante, abrir conta, anular saída direta | PA, G |
| Decidir diferença da medição | PA, G |

Caminhão e empreiteira:

| Ação | Papéis |
|---|---|
| Ver motorista | PA, G, O, F |
| Trocar motorista, cadastrar caminhão | PA, G, F |
| Habilitar empreiteira | PA, G |
| Cadastrar empreiteira | AC |
| Cadastrar tanque de ligante, ajustar saldo de RAP | PA, G |
| Confirmar a densidade medida na obra | PA, G |
| Cancelar fresagem, transferência de fresado, pilha ou densidade, com motivo | PA, G; O, só o que lançou |
| Cadastrar jazida, registrar análise, liberar etapa, cancelar jazida com motivo | AC |

Aplicação e descarga:

| Ação | Papéis |
|---|---|
| Cadastrar aplicação à mão, decidir cadastro pendente | PA, G |
| Reabrir aplicação, encerrar recusa, conferir descarga | PA, G |
| Ligar descarga à carga | PA, G |
| Enviar cadastro manual, anexar foto | PA, G, O, F, Ap |
| Registrar descarga, enviar descarga offline | PA, G, Ap |
| Informar retorno da carga recusada | PA, G, Ap |
| Fechar aplicação do dia | PA, G, F, Ap |

Para a foto, o fiscal e o apontador só atuam nos registros que eles mesmos fizeram.

Cadastros e administração:

| Ação | Papéis |
|---|---|
| Editar dosagem aprovada ou obsoleta | ninguém |
| Aprovar dosagem, recalcular trechos homogêneos | AC |
| Ver superfícies topográficas | AC |
| Mudar cadastro da empresa, gerir usuários | AC |
| Cadastrar política de privacidade | AC |

Monitoração do pavimento:

| Ação | Papéis |
|---|---|
| Criar campanha, importar leituras, cancelar carga (com motivo) | PA, G, O |
| Cadastrar e editar limite | AC |
| Ver campanhas, resumo, segmentos, cargas e limites | PA, G, O, V |

O menu mostra a tela a esses quatro papéis. No banco, quem vê a concessão e não é só laboratório também lê as tabelas. A importação só grava pela função `gravar_carga_pavimento`, que repete a conferência de papel. A tela e a ação usam `podeEscreverConcessao` para escrever e `podeAdministrarCliente` para o limite (`app/lib/auth.ts`). Campanha, carga e limite entram na trilha `auditoria` (`fn_auditoria_pavimento`); a leitura não entra.

Contratos e valor em reais (migrations `0270` a `0272`). Sigla nova: PE (pessoa da empresa). PE não é um papel da concessão: é uma pessoa ligada a uma empreiteira ou usina na ficha do usuário (tabela `usuario_empresa`). Uma pessoa liga a uma só empresa. PE pode ter qualquer papel, por exemplo Visualizador.

| Ação | Quem |
|---|---|
| Ver e cadastrar contratos, serviços e preços; importar a planilha de preços; encerrar contrato | PA, G |
| Ver os contratos da própria empresa, com os preços, sem cadastrar nem alterar | PE |
| Ligar a pessoa a uma empresa | AC |
| Ver e informar o valor em reais da produção e da medição (campo, colunas e quadro "Valor total") | PA, G |

O preço do contrato é dado comercial. Quem não é PA, G nem PE não vê o item Contratos no menu, e o endereço direto mostra a recusa "Seu papel nesta obra não dá acesso a contratos". O operador continua a registrar produção (quantidade), mas não vê nem digita o valor. PA e G informam o valor depois, pelo botão "Informar valor" na lista de produção (mesma função `podeVerValor` para o botão e para a ação), e a confirmação de fechar o período avisa quantos lançamentos estão sem valor. A pessoa da empresa não vê o contrato de outra empresa: a página dele dá "não encontrado". As funções SQL são `projetos_ve_preco` (PA e G, e o administrador do cliente), `contratos_da_empresa` (PE) e `pode_ver_valor_obra` (valor da produção). No aplicativo, `podeVerPreco`, `temEmpresa`, `podeVerContratos` e `podeVerValor` ficam em `app/lib/auth.ts`. Depois da `0272`, as colunas `producao_etapa.valor_unitario` e `periodo_medicao.valor_acumulado` não são legíveis nem graváveis pela tabela: o valor passa pelas visões `vw_producao_valor` e `vw_periodo_valor` e pela função `producao_definir_valor`. Contrato, serviço, preço e vínculo pessoa-empresa entram na trilha `auditoria`.

Leitura e auditoria:

| Ação | Papéis |
|---|---|
| Ver relatórios, fator de pagamento do lote | PA, G, O, V |
| Nota fiscal com preço e PDF | PA, G, O, V |
| Enviar arquivo XML ou PDF de nota fiscal, conferir e gravar ou completar a nota (`/nfe/importar`) | PA, G, O |
| Gravar nota fiscal de ligante ligada a pedido em aberto (cria a entrega a caminho) | PA, G, O |
| Homologar fornecedor de ligante e emulsão; manter a lista de CNPJ aceitos como destinatário da nota (Minha empresa) | PA |
| Número da nota sem preço, lista e detalhe do lote | PA, G, O, V, F |
| Situação do laboratório | F |
| Trilha de auditoria inteira | AC |
| Histórico de tarefa, limite ou fresagem que já enxerga | PA, G, O, V, F, Ap |

Nota fiscal por arquivo (`0274`): o arquivo original e os itens têm as mesmas regras de acesso da nota (ver relatórios para ler, `podeEscrever` para gravar). O fiscal da usina não vê preço, item nem arquivo: só a visão `vw_nota_fiscal_usina`, que não mudou. O visualizador vê a nota e o arquivo, mas não tem o botão "Enviar arquivos" e, pelo endereço direto, recebe o aviso de só consulta. O arquivo é lido pelo servidor, sem serviço de terceiros, e guardado na pasta `nfe-anexos` do armazenamento do cliente, com endereço assinado para baixar. A nota traz dado de empresa (CNPJ, razão social) e de transportador, não de pessoa; emitente com CPF (pessoa física) não é lido: o CNPJ fica em branco e a tela pede o dado à mão.

Homologação e CNPJ aceitos (`0275`): só o administrador do cliente muda a marca `fornecedor.homologado_ligante` e mantém a lista `tenant_cnpj_aceito`. A regra mora no banco (`is_tenant_admin()`: gatilho do fornecedor e políticas da lista) e na tela, por `podeAdministrarCliente` (`app/lib/auth.ts`). Quem não é administrador e cadastra um fornecedor o cria sem homologação, e quem tenta mudar a marca recebe recusa. Gestor, operador e leitor leem a lista; o laboratório não a lê; um cliente não vê a lista do outro. Ao gravar a nota ligada ao pedido, a entrega a caminho sai pela função `ligante_entrega_da_nota`, que refaz o papel (gestor da usina, ou quem escreve em obra ligada a ela). A lista guarda CNPJ e razão social de empresa, não dado de pessoa.

A tela afirma que a matriz é documental. A regra real mora nas funções SQL e em `app/lib/auth.ts`.

## As duas barreiras

Toda ação passa por duas conferências independentes.

```mermaid
flowchart LR
  A["Tela ou API"] -->|chama| B["Server Action"]
  B -->|confere papel| C["Função de app/lib/auth.ts"]
  C -->|consulta| D["RPC no banco"]
  B -->|lê ou grava| E["Tabela com RLS"]
  E -->|filtra por tenant e papel| F["Dados permitidos"]
  C -->|nega| G["Ação recusada"]
```

1. Barreira do aplicativo. As funções de `app/lib/auth.ts` decidem se a ação segue. Entre elas estão `requireUser`, `requireActiveObra`, `autorizar`, `podeAdministrar`, `podeAdministrarCliente` e `resolveUserContext`. A última nega por padrão. As funções `pode*` (por exemplo `podeEscrever`, `podeVerRelatorios`, `podeValidarFicha`, `podeGerirAplicacao`) chamam RPCs do banco.
2. Barreira do banco. O RLS filtra cada consulta por cliente, projeto, obra e papel. Ela vale mesmo se o aplicativo tiver um erro.

As listas de papéis por ação estão em `app/lib/admin/schema.ts` (constantes `PAPEIS_*`).

O teste `app/lib/__tests__/server_actions_guard.test.ts` falha se uma Server Action exportada não chamar uma conferência. As exceções públicas ficam listadas no teste: login, recuperação de senha, restauração de conta, `clienteDoConviteAction`, saída e `validateUpload`.

Existem 28 arquivos de teste em `app/lib/__tests__/` com `paridade` ou `_sql.test` no nome. Eles comparam constantes do TypeScript com o SQL das migrações.

### Prova de isolamento no banco

O arquivo `db/tests/rls_isolation_test.sql` tem 34526 linhas. Ele roda dentro de uma transação e termina com `ROLLBACK`. Cada caso grava o resultado na tabela temporária `_test_results`. A última linha emite `Todos os % casos PASSaram.`.

Em 29/12/2026 a verificação automática rodou 1383 casos, e todos passaram. O número sobe a cada caso novo.

Regra para tabela nova: sem a política `laboratorio_sem_leitura`, o caso C1339 falha (`docs/banco.md`).

## Política de segurança do navegador

O arquivo `app/lib/csp.ts` monta a CSP por requisição, com um `nonce` novo. O `app/middleware.ts` só a aplica com `NODE_ENV=production`.

| Diretiva | Valor |
|---|---|
| `default-src` | `'self'` |
| `script-src` | `'self'`, `nonce`, `'strict-dynamic'` |
| `style-src` | `'self'`, `'unsafe-inline'` |
| `img-src` | `'self'`, `data:`, `blob:`, `https:` |
| `connect-src` | origem própria, estilo de mapa, Sentry, armazenamento |
| `worker-src` | `'self'`, `blob:` |
| `frame-ancestors`, `object-src` | `'none'` |
| `base-uri`, `form-action` | `'self'` |

Cabeçalhos fixos em `app/next.config.mjs`:

| Cabeçalho | Valor |
|---|---|
| `X-Frame-Options` | `DENY` |
| `X-Content-Type-Options` | `nosniff` |
| `Strict-Transport-Security` | `max-age=63072000; includeSubDomains; preload` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| `Permissions-Policy` | câmera e GPS só do próprio site; microfone, pagamento e USB desligados |
| `Cross-Origin-Opener-Policy` | `same-origin` |

As 3 páginas que recebem `?token=` usam `Referrer-Policy: no-referrer`. Alguns caminhos usam `Cache-Control: no-store`.

## Dados pessoais

Esta seção descreve só o que o código mostra. Ela não é um registro oficial de tratamento.

| Dado | Onde fica | Arquivo |
|---|---|---|
| Nome, e-mail, cargo, setor | tabela `app_user` e serviço de autenticação | `app/lib/conta/actions.ts` |
| Papel por projeto | tabela `projeto_membership` | `app/lib/conta/actions.ts` |
| Aceite dos termos e declaração de 18 anos | tabela `aceite_termos` | `app/lib/lgpd/aceite.ts` |
| Fotos de campo | bucket `campo-fotos` | `app/lib/lgpd/purga_fotos.ts` |
| Local do registro (latitude e longitude) | colunas de auditoria e de registros de campo | `db/migrations/0001_base.sql` |
| Rascunhos offline | IndexedDB e localStorage do navegador | `app/lib/lgpd/textos/privacidade.ts` |

O GPS é lido só no momento do registro (texto de `app/lib/lgpd/textos/privacidade.ts`).

### Cookies

O texto de privacidade lista estes cookies: `__Secure-neon-auth.session_token`, `pc_session`, `pc_jwt`, `pavicycle_obra_id`, `pavicycle_cliente_assumido` e `pavicycle_last_seen`.

### Para onde os dados vão

O armazenamento de arquivos usa um serviço compatível com S3. O e-mail usa Resend ou SMTP. Erros vão ao Sentry, com coleta mínima (próxima seção). Os subprocessadores listados na política vêm das variáveis `INSTALACAO_*` (`app/lib/lgpd/textos/privacidade.ts`).

O modelo de política afirma que o cliente é o controlador e o operador é o operador de dados. Ele cita backup de 15 dias, links assinados de até 7 dias e aviso de incidente ao cliente em até 24 horas.

> **Revisão do responsável:** a base legal, os prazos de retenção por finalidade e o prazo de 24 horas são texto contratual. O código não os prova.

### Termos e aceite

A versão vigente é `TERMOS_VERSAO = "2.8"`, válida desde 2026-12-30 (`app/lib/lgpd/termos.ts`). A função `exigirAceiteVigente` leva a pessoa a `/aceite` quando a versão da política do cliente mudou; versão nova dos Termos não pede novo aceite. O administrador da plataforma fica isento. Uma falha de leitura não trava o aplicativo (`app/lib/lgpd/aceite.ts`).

### Exclusão de conta

A ação `cancelarContaAction` (`app/lib/conta/actions.ts`) pede a senha de novo. Ela recusa o administrador da plataforma e o último administrador do cliente. Em uma transação, ela faz isto:

1. Grava `conta_cancelada` com `user_id` e `email_hmac`.
2. Troca em `app_user` o nome por "Usuário excluído", zera e-mail, cargo e setor e marca `cancelada_em`.
3. Apaga `projeto_membership` e `spot_check_acesso`.
4. Troca o e-mail em `neon_auth.user` por `cancelada+<id>@contas.invalid` e bane a conta.
5. Apaga sessão, conta e verificação do serviço de autenticação.

O HMAC é `HMAC-SHA256(CONTA_EMAIL_PEPPER, lower(trim(email)))` (`app/lib/conta/email_hmac.ts`). Nunca rotacione `CONTA_EMAIL_PEPPER`: a restauração e a espera de login deixam de reconhecer as contas.

A restauração pede o token e o mesmo e-mail. Ela não devolve os vínculos com projetos (`app/lib/conta/actions.ts`). As respostas não revelam se o e-mail existe.

### Purga de fotos

A rotina `app/lib/lgpd/purga_fotos.ts` apaga as fotos originais listadas na fila `foto_original_purga`. Na partida do servidor, ela tenta a cada 5 minutos por até 2 horas (`app/instrumentation.ts`).

### Prazo de guarda das cargas

O administrador do cliente define o prazo, de 1 a 60 anos contados da data da carga, em `/admin/privacidade` (`app/lib/lgpd/guarda_carga_actions.ts`). Não há prazo padrão. Sem prazo, nada é apagado e `/admin` mostra um aviso.

Vencido o prazo, a rotina diária `anonimizar_cargas_vencidas()` (`db/migrations/0256_guarda_carga_anonimizacao.sql`) age assim:

| Dado | Destino |
|---|---|
| Posição do celular na saída e na descarga (latitude, longitude, precisão, distância, hora da leitura) | apagada |
| Nome e telefone do motorista copiados na saída | apagados |
| Cadastro do motorista de caminhão sem saída dentro do prazo | apagado |
| Os mesmos campos na trilha de auditoria | mascarados; a linha fica |
| Placa, peso, temperaturas, destino, resultado da conferência e fotos carimbadas | ficam |

A rotina espera 7 dias depois de o prazo ser definido ou mudado. Retirar o prazo vale na hora. O dado apagado não volta: só existe em cópia de segurança, até ela expirar.

A estampa da foto pode mostrar a posição, e a foto fica: decisão do responsável em 30/12/2026. Os Termos marcam a medida como "Em uso" (`app/lib/lgpd/textos/termos.ts`, Anexo I). Veja [`07-limites-e-divida.md`](07-limites-e-divida.md).

## Trilha de auditoria

A função `fn_auditoria()` (`db/migrations/0001_base.sql`, `SECURITY DEFINER`) grava na tabela `auditoria`: cliente, projeto, obra, `user_id`, ação, tipo e id da entidade, valores `antes` e `depois` e a posição capturada. A contagem de comandos `execute function public.fn_auditoria` nas migrações é 93, incluindo recriações.

| Quem lê | O que lê |
|---|---|
| Administrador do cliente e da plataforma | trilha inteira |
| Demais papéis | só o histórico de `tarefa`, `limite_aceite` e `fresagem` |

Fonte: `db/migrations/0179_auditoria_leitura.sql`. A migração `db/migrations/0181_evento_acesso.sql` cria `registrar_evento_acesso`, com lista fixa de eventos (hoje `link_senha_gerado`), rotulada em `EVENTO_ACESSO_LABEL` (`app/lib/admin/schema.ts`).

As versões restauráveis seguem `tenant.max_versoes_restauraveis`, padrão 2 (`app/lib/auditoria/queries.ts`). Linhas gravadas pela conexão do dono do banco não têm autor.

### O que é mascarado

O arquivo `app/lib/redact.ts` troca por `[REDACTED]` as chaves `password`, `senha`, `token`, `authorization`, `cookie`, `email`, `cpf`, `cnpj`, `service_role_key`, `access_token` e `refresh_token`. A regra vale na raiz e um nível abaixo. O `app/lib/logger.ts` (pino) usa os mesmos caminhos.

Para o Sentry, `redactEventoSentry` remove query string e hash das URLs, cookies e corpo da requisição, cabeçalhos proibidos e os campos `email`, `ip_address` e `username` do usuário. A configuração `COLETA_MINIMA` em `app/lib/sentry.ts` desliga dados de usuário, cookies, cabeçalhos, corpos e parâmetros de consulta. Com `tracesSampleRate: 0`, não há rastreamento de desempenho. Sem DSN, o Sentry não faz nada.

## Uso de IA no desenvolvimento

O repositório orienta assistentes de IA em `AGENTS.md`. As regras são: escrever o teste primeiro, respeitar o RLS, seguir o padrão das migrações, nunca ler arquivos `.env*`, nunca usar dados reais de cliente e perguntar à mantenedora na dúvida.

Controles que existem:

| Controle | Onde |
|---|---|
| Tipos, testes e build a cada pedido de mudança | `.github/workflows/verificacao.yml` |
| Suíte RLS em banco PostGIS limpo | `.github/workflows/verificacao.yml` |
| Testes-guarda de referências e licenças | `CONTRIBUTING.md` |
| Lista de conferência do pedido de mudança | `.github/pull_request_template.md` |
| Atualização mensal de dependências | `.github/dependabot.yml` |
| Merge feito pela mantenedora | `CONTRIBUTING.md` |

Os testes-guarda são `referencias_cliente_ausentes`, `referencias_terceiros_ausentes`, `ativos_terceiros_ausentes`, `licenca_aberta`, `marca_fabricante`, `nome_produto_guard`, `documentos_publicos`, `server_actions_guard` e `foco_visivel_guard`.

A `main` é protegida na configuração do GitHub. Cinco verificações são obrigatórias: tipos e testes, build, suíte de acesso entre clientes, serviço de login e auditoria de dependências. O roteiro de tela roda, mas não é obrigatório. O repositório não tem arquivo `CODEOWNERS`.

Para o processo completo de contribuição, veja [CONTRIBUTING.md](../../CONTRIBUTING.md) e [SECURITY.md](../../SECURITY.md).
