# Registro de mudanças

Todas as mudanças relevantes deste projeto ficam neste arquivo. O formato segue o [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/). Ainda não há versões numeradas: tudo está em "Não lançado" e a versão suportada é o ramo `main`.

Quem atualiza uma instalação deve ler esta página antes ([`docs/atualizacao.md`](docs/atualizacao.md)): ela lista variáveis novas, migrations novas e mudanças que exigem ação.

## [Não lançado]

### Corrigido

- **Foto de campo gravada uma vez só** no levantamento da pilha de RAP e na foto do ponto de coleta (sondagem, ficha de campo etapa 1): cada arquivo escolhido leva um número de envio e o servidor devolve o resultado do primeiro envio, sem erro, sem segunda linha e sem segundo arquivo. A aplicação e a foto da pilha já tinham essa proteção. Sem migration. Telas abertas antes da atualização seguem como antes até recarregar.

### Adicionado

- **Cadastro rodoviário, eixos** (migration `0203`): tabelas `eixo`, `eixo_snv` (partes do eixo por trecho SNV) e `dispositivo`; funções `cadastro_km_snv` e `cadastro_km_conc` (conversão entre o km da concessão e o km SNV por interpolação entre marcos) e `cadastro_gerar_eixos_principais` (gera o eixo principal de cada rodovia e UF a partir dos marcos, só para o administrador do cliente, sem duplicar ao repetir). Tela `/cadastro` com a lista de eixos e o botão "Gerar eixos principais", item "Cadastro rodoviário" no grupo Acervo do menu e casos C950 a C962 na suíte de acesso. Ação ao atualizar: aplicar a migration; nada muda para quem não usa o cadastro.
- **Aplicação: quem fecha, reabertura com justificativa e cadastro manual do gestor** (migration `0204`; exige aplicar no banco). Quem abriu a aplicação (apontador ou fiscal da usina), o gestor e o administrador podem fechá-la. Depois de fechada, só o gestor ou o administrador a reabre, com justificativa obrigatória (gravada na trilha de auditoria e respeitando o período de medição); o apontador corrige e fecha de novo. A aplicação fechada não aceita correção direta. Na tela da aplicação aparecem a última reabertura e, só para leitura e sem somar tonelada, as cargas recusadas na pista com o motivo. O cadastro manual de aplicação passa a ser só do gestor e do administrador, travado no banco; o que o campo mandar depois disso (fila offline) vira pendência para o gestor aceitar ou descartar, com justificativa, e o apontador vê o aviso em `/campo`. Novos: `pode_gerir_aplicacao`, `pode_gerir_aplicacao_obra_ids`, `pode_fechar_aplicacao`, `reabrir_aplicacao`, `resolver_aplicacao_pendente`, tabela `aplicacao_pendente` e casos C1001 a C1011 na suíte de acesso. Ação ao atualizar: aplicar a migration; o operador deixa de cadastrar aplicação à mão.
- Módulo **Execução**: controle tecnológico e rastreabilidade dos materiais de obras rodoviárias (usina, pista, laboratório, fichas de ensaio, não conformidades, jazidas, sondagens, malha por quilômetro, aplicação e medição).
- Isolamento entre clientes por RLS no banco, com suíte SQL de acesso de 880 casos (`db/tests/rls_isolation_test.sql`).
- Banco: migration base `db/migrations/0001_base.sql`, chão de plataforma `db/bootstrap/00_plataforma_shim.sql` e `db/tools/migrate.sh`, que confere a numeração e o registro (a primeira depois da base é a `0176`; a próxima nova é a `0177`) e aceita `--dry-run`.
- **Aviso de navegador antigo** (`app/components/ui/AvisoNavegador.tsx`): em navegador abaixo de Chrome ou Edge 111, Safari 16.4 ou Firefox 128 (mínimo do Tailwind 4), o sistema mostra, em toda página, o pedido para atualizar o navegador. Os mínimos estão em [`docs/instalacao.md`](docs/instalacao.md).
- **E-mails do sistema com a marca**: todos os e-mails usam uma moldura HTML única (`app/lib/notifications/email-shell.ts`), com o logotipo e as cores do guia visual, e saem também em texto puro.
- **Leitor de planilhas** com SheetJS 0.20.3, empacotado em `app/vendor/` (o pacote do npm parou na 0.18.5, com falhas de segurança conhecidas). O leitor recusa faixas grandes demais antes de abrir o arquivo enviado. Mensagens dos importadores corrigidas.
- **Instalação em servidor próprio** (`deploy/servidor-proprio/`): banco Postgres com PostGIS, serviço de login (`auth/`, Better Auth), API de dados (PostgREST), armazenamento de arquivos com porta S3 (SeaweedFS), aplicativo e proxy com HTTPS (Caddy). Gerador de segredos, servidor de e-mail de teste opcional.
- Comando `npm run instalacao:criar` para criar a primeira empresa e o primeiro administrador, sem enviar e-mail (imprime um link de uso único).
- E-mail por SMTP, além do Resend (`SMTP_HOST`, `EMAIL_MOTOR`).
- Estilo de mapa configurável por `MAPA_ESTILO_URL`, sem chave de terceiro.
- Identidade do operador dos dados nos Termos e na política de privacidade, por variáveis `INSTALACAO_*`. Sem elas o aceite dos Termos é recusado.
- Endereços de login, API de dados e origem com nomes neutros (`AUTH_BASE_URL`, `DATA_API_URL`, `AUTH_ORIGIN`), sinônimos dos `NEON_*`.
- Documentação pública: instalação, configuração, atualização, backup e restauração, contribuição, segurança e código de conduta.
- Verificação automática no GitHub (tipos, testes, build, suíte de acesso, login e auditoria de dependências).
- Licença Apache-2.0, `NOTICE` com a titular e os créditos de terceiros, `MARCA.md` sobre o que a licença não cobre.
- **Rascunho automático** também no cadastro manual de aplicação, na saída de carga, no ensaio de campo e nos cadastros de obra e de usuário (admin). Vale até o fim do dia seguinte ao da última edição (fuso do aparelho); o aviso de continuar ou descartar aparece ao abrir. Nunca guarda foto, senha, localização nem chave de envio. O envio com sucesso e a saída da conta apagam o rascunho. A regra de validade (`app/lib/rascunho/validade.ts`) substitui as 24 horas contadas em milissegundos.
- **Foto da pilha de fresado** não grava em dobro: toque duplo ou reenvio pela fila repete o mesmo envio e devolve a mesma foto (mesmo padrão da foto de aplicação, sem migration nova).
- **Servidor próprio: fundo de mapa pronto.** O padrão passa a ser o estilo aberto "liberty" do OpenFreeMap, sem chave (`MAPA_ESTILO_URL` no `.env.exemplo` e no compose). O navegador do usuário precisa de internet até `tiles.openfreemap.org`; não há satélite; é serviço de terceiro, sem contrato. Para usar o MapTiler: `MAPA_ESTILO_URL=` vazio, `NEXT_PUBLIC_MAPTILER_KEY` preenchida e imagem reconstruída. Quem já tem `MAPA_ESTILO_URL` no `.env` não muda.

### Alterado

- O endereço público (`NEXT_PUBLIC_APP_URL`) e o remetente de e-mail (`EMAIL_REMETENTE`) passaram a ser obrigatórios em produção, sem valor padrão no código. Sem o endereço, `/api/health` responde 503.
- Nome do produto e marca concentrados em `app/lib/brand.ts`.
- **Migration `0176_ver_relatorios`** (exige aplicar no banco): "Ver relatórios" da matriz de permissões passa a valer nas telas, na exportação e no banco. Fichas de ensaio (lista, detalhe e exportação PDF/Excel), indicadores (`/qualidade`) e o quadro de não conformidades (`/nc`) ficam só para proprietário, administrador, gestor, operador e visualizador. Fiscal da usina e apontador voltam para a visão geral; a exportação responde 403. Eles continuam vendo a NC que a própria saída ou descarga abriu e a NC de que são responsáveis. O aplicativo novo funciona antes da migration (aplica a mesma regra pelo papel); a migration pode ir antes do aplicativo.

- **Atualização de bibliotecas**, uma versão maior por pull request: Next.js 15 para 16, React 18 para 19 (com `@react-pdf/renderer` 4.9), TypeScript 5 para 7, Tailwind 3 para 4 (sem `tailwind.config.ts`; os tokens visuais ficam em `@theme` dentro de `app/app/globals.css`; a aparência foi mantida), recharts 2 para 3, zod 3 para 4, `@sentry/nextjs` 10 para 11 (coleta de dados desligada de forma explícita), pino 9 para 10, framer-motion 14 para 15, e as ferramentas de teste (vitest 5, vite 8, jsdom 31). Mais doze atualizações menores e a troca de dependências com alerta de segurança (`unzipper` fixado em 0.12.4 ou mais novo). Quem usa o repositório precisa do Node 24 (`.nvmrc`).
- **Navegadores mínimos**: Chrome ou Edge 111, Safari 16.4 e Firefox 128 (exigência do Tailwind 4). Navegador mais antigo vê o aviso de atualização.
- **Correções vindas do teste com personas** (percurso de cada papel no navegador): quatro defeitos na tela da ficha de ensaio, oito em formulários e importadores, três do ensaio com React 19, e as caixas de aceite dos Termos na página de nova senha, que agora aparecem quando o servidor as exige. Os botões de exportação da ficha passaram a ser links comuns, não links do framework.
- **Comando da primeira empresa**: `npm run instalacao:criar` voltou a rodar (`vite-node` declarado como dependência de desenvolvimento).

### Migrations `0177` a `0202`

Uma linha por migration, em ordem. O texto sai do cabeçalho de cada arquivo em `db/migrations/` e de [`docs/decisoes.md`](docs/decisoes.md). **AÇÃO DO INSTALADOR** marca o que exige um passo seu. No servidor próprio, o `up` aplica todas elas ([`docs/atualizacao.md`](docs/atualizacao.md)).

- `0177_projeto_nome_unico`: o nome do projeto é único por cliente (sem diferença de maiúsculas nem de espaços nas pontas; projeto excluído não conta). **AÇÃO DO INSTALADOR:** se já existirem nomes repetidos entre projetos ativos do mesmo cliente, a migration para e lista os repetidos. Corrija os nomes e aplique de novo.
- `0178_ensaio_ver_relatorios`: os resultados de ensaio e a carta de controle (`vw_kpi_cep`) fecham para fiscal da usina e apontador, como a `0176` fez com as fichas.
- `0179_auditoria_leitura`: a trilha de auditoria só é lida pelo administrador do cliente e da plataforma. Os demais papéis veem só o histórico de um registro que já enxergam e que alguma tela usa.
- `0180_lote_fp_tabela_propria`: o fator de pagamento (FP) do lote sai de `lote_usinagem` e vai para uma tabela própria, com leitura fechada a quem não vê relatórios. **AÇÃO DO INSTALADOR:** a migration apaga quatro colunas da tabela do lote depois de copiar e conferir os valores. Faça a cópia de segurança antes.
- `0181_evento_acesso`: o link de nova senha gerado pelo administrador do cliente deixa registro na trilha de auditoria.
- `0182_ficha_decisao`: a ficha de ensaio passa a ter histórico de decisões (autor, data e justificativa). O passado não é carregado: o histórico começa na data em que esta migration foi aplicada.
- `0183_ficha_exclusao_so_admin`: ficha de ensaio já decidida só é apagada pelo administrador do cliente. O gestor deixa de poder apagá-la.
- `0184_restaurar_versao_localizacao`: corrige a restauração de uma versão anterior quando o navegador enviava a localização.
- `0185_auditoria_vinculo_com_cliente`: a mudança de vínculo de usuário com projeto passa a sair na trilha com a marca do cliente. O administrador do cliente passa a vê-la. Linhas antigas não mudam.
- `0186_evento_acesso_bloqueio_convite`: bloquear usuário, liberar acesso e revogar convite passam a deixar registro em `/admin/auditoria`.
- `0187_registrar_aplicacao_apontador_fiscal`: apontador e fiscal da usina passam a poder registrar aplicação.
- `0188_espera_crescente_login`: espera crescente a cada senha errada seguida, por conta e por lugar de origem, sem bloquear a conta (no máximo 15 minutos). **AÇÃO DO INSTALADOR:** confira que `CONTA_EMAIL_PEPPER` está no `.env`. Sem ele a proteção usa um cálculo mais fraco e registra um aviso no log.
- `0189_foto_aplicacao_autor`: apontador e fiscal da usina anexam fotos só nas aplicações que eles mesmos registraram.
- `0190_vinculo_projeto_atomico`: incluir, mudar o papel ou retirar alguém de um projeto vira um ato só, no banco, com o registro de quem fez. Cria função nova que o aplicativo usa. **AÇÃO DO INSTALADOR:** o serviço de dados precisa recarregar o esquema. No servidor próprio o `migrate.sh` avisa sozinho; confira com o passo 5 de [`docs/atualizacao.md`](docs/atualizacao.md). Em banco gerenciado, recarregue o cache do esquema da API de dados à mão.
- `0191_administrador_atomico`: marcar ou desmarcar o administrador do cliente vira um ato só, no banco, e mantém a trava do último administrador. Cria função nova. **AÇÃO DO INSTALADOR:** o mesmo da `0190`.
- `0192_limpeza_diaria_protecao_acesso`: os registros vencidos da proteção de acesso são apagados uma vez por dia, pelo aplicativo, sem serviço novo. Cria função nova. **AÇÃO DO INSTALADOR:** o mesmo da `0190`.
- `0193_evento_acesso_so_aplicativo`: só o aplicativo grava os eventos de link de senha, bloqueio, liberação e convite revogado. A função antiga é apagada e a nova não é executável pela API de dados. **AÇÃO DO INSTALADOR:** aplique a migration e publique o aplicativo novo juntos, porque o aplicativo anterior chama a função apagada. O `up` do servidor próprio faz os dois no mesmo comando. Recarregue também o serviço de dados, como na `0190`.
- `0194_ultimo_administrador_ativo`: "administrador ativo" passa a ser quem consegue entrar (não bloqueado, com senha definida ou sessão aberta). Rebaixar o último administrador que entra é recusado.
- `0195_ultimo_administrador_regra_unica`: rebaixar, bloquear e cancelar a conta seguem a mesma regra do último administrador, conferida no banco.
- `0196_bloqueio_exige_motivo`: bloquear um usuário exige o motivo também no banco (a tela já exigia).
- `0198_obra_contrato`: a obra ganha o campo opcional "contrato" (até 120 caracteres), editado pelo administrador do cliente e registrado na trilha. A ficha de ensaio aberta pelo assistente nasce com ele. Obra dividida por trecho homogêneo herda o contrato da origem.
- `0199_envio_unico_aplicacao`: cadastrar aplicação e anexar foto não gravam em dobro por dois toques ou reenvio. Cada envio leva um identificador gerado no aparelho; o segundo envio igual devolve o mesmo resultado, sem erro. O cadastro online passou a usar a mesma função do cadastro sem internet (uma transação só, sem trecho solto), e identificador já usado em outra obra é recusado.
- `0200_aplicacao_aberta_de_outro_dia`: a descarga entra numa aplicação aberta de outro dia, desde que seja do mesmo mês (mesmo período de medição, que está aberto) e de quem registra; antes só entrava no mesmo dia. Outro mês ou aplicação de outro apontador recusa com mensagem clara (offline vira pendência). A data da aplicação continua sendo a da abertura. A aplicação aberta há mais de 12 horas é só aviso (ao apontador e, no dia seguinte, na lista de pendências do gestor); nunca fecha sozinha. A lista de pendências aceita a origem "aplicação esquecida" também como tarefa.
- `0201_faixas_numeradas`: a faixa passa a ser `faixa_1`, `faixa_2`, `faixa_3`, `acostamento` ou `central` ("Faixa 1", "Faixa 2", "Faixa 3", "Acostamento", "Canteiro central"). Os registros gravados migram direto: `faixa_a` vira `faixa_1`, `faixa_b` vira `faixa_2`, `faixa_c` vira `faixa_3`, em `trecho`, `saida_carga` e `descarga_carga`. O aplicativo ainda aceita o código antigo que um aparelho ou ticket guardado traga. **AÇÃO DO INSTALADOR:** aplique a migration e publique o aplicativo novo juntos.
- `0202_aplicacao_faixas`: a aplicação guarda as faixas por onde passou (`faixas`, lista). É obrigatória só nas aplicações que nascem da descarga; as antigas ficam com a lista vazia. A área não é dividida por faixa. Um apontador pode ter várias aplicações abertas, mas o banco recusa duas abertas dele no mesmo trecho e camada com faixas que se cruzam. A tela de descarga sugere "Somar" só na aplicação aberta cuja lista contém a faixa da descarga e avisa (sem bloquear) quando outro apontador tem aplicação aberta no mesmo trecho e faixa. Duas faixas em paralelo são duas aplicações; uma passada larga é uma aplicação com as duas faixas. As funções de registro de descarga e a restauração de versão foram reescritas por inteiro, com os mesmos privilégios.

Na instalação em servidor próprio, o período trouxe também: `deploy/servidor-proprio/scripts/backup.sh` (cópia diária cifrada com `age`, sem o `.env`; [`docs/backup.md`](docs/backup.md), seção 5), `CA_EXTRA` preenchido pelo gerador para nomes `.internal` e `.local`, a seção "Rede local sem domínio" e o aviso do `db/tools/migrate.sh` ao serviço de dados depois de aplicar migration.

### Especificado, ainda não construído

- Módulo **Planejamento**.
- **Cadastro rodoviário** em células de 20 m ([`docs/cadastro-rodoviario.md`](docs/cadastro-rodoviario.md)).
- Ligar e desligar módulos por cliente ([`docs/arquitetura.md`](docs/arquitetura.md)).
