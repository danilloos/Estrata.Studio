# Decisões vigentes

O código segue estas decisões. Mudar uma delas é decisão do dono do produto.

## Clientes e dados

- **Uma pessoa, um cliente.** Cada usuário pertence a um só cliente (`app_user.tenant_id`). A equipe da plataforma entra em um cliente pelo modo de assunção (`platform_admin`), com motivo registrado.
- **O cliente é o controlador dos dados** que insere no produto. A plataforma é operadora desses dados e controladora só da conta e do uso.
- **Local dos dados é escolha de quem opera.** Os Termos citam onde os dados ficam e quais fornecedores os tratam, a partir da configuração do operador (`INSTALACAO_LOCAL_DADOS`, `INSTALACAO_SUBOPERADORES`).
- **Produto proibido a menores de 18 anos.** O aceite dos termos exige a confirmação.
- Dado de política corporativa de um cliente (limites de aceite próprios) é dado desse cliente, separado do código do produto.

## Arquitetura

- **Um código-base, um banco, vários módulos.** Cada cliente liga os módulos que contratou (a implementar).
- **Regra de negócio em SQL e em `lib/domain/`.** O cálculo é puro e testado.
- **Isolamento por RLS**, não por filtro escrito em cada consulta.
- **Sem Realtime, sem funções de borda e sem funções do provedor de banco.** Mudar isso exige decisão explícita.
- **Operação privilegiada por conexão direta do dono do banco**, nunca por papel de serviço via HTTP.
- **Um arquivo-base de banco** (`0001_base.sql`) mais migrations numeradas a partir da `0176`, que já existe (`docs/banco.md`).
- **Migrations em produção são aplicadas à mão**, uma pessoa de cada vez, com a conexão do dono do banco (`docs/atualizacao.md`). O `migrate.sh` confere a numeração antes de aplicar.

## Fichas de ensaio

- Cada ficha tem um código (`FE02`, `FE17`, `FE20`...). **Pendente:** renumerar para códigos ligados à norma pública que cada ficha segue, com tabela de correspondência para as fichas já gravadas.
- Fórmulas e limites citam normas públicas (DNIT, DNER, ABNT, ASTM). **Pendente:** conferir cada fórmula deduzida com o responsável técnico.

## Produto

- **Nome:** PaviTrack.Studio (até 2026-12-27, Estrata.Studio; até 2026-12-29, Stratto.studio), sempre inteiro, com o endosso do fabricante (`app/lib/brand.ts`).
- **Visual e marca:** `DESIGN.md`. O logotipo é marca desenhada pelo titular.
- **Endereço e remetente:** vêm da configuração da instalação (`NEXT_PUBLIC_APP_URL`, `EMAIL_REMETENTE`); nenhum valor fixo no código (bloco "Instalação neutra" abaixo).
- **Nomes internos** (cookies, banco, pacote, serviço, container) mantêm o nome anterior de propósito (`docs/desenvolvimento.md`).
- **Fora do produto:** a atualização de preços por índice de um cliente específico.

## Código aberto

- **Licença:** Apache-2.0, texto sem alteração em `LICENSE`. Titular: VDC Engenharia e Planejamento Ltda, ano 2026, registrado em `NOTICE`.
- **Crédito do desenvolvedor:** "PaviTrack.Studio by vdc.studio" fica no produto.
- **Marca fora da licença:** o nome "PaviTrack.Studio", o endosso "vdc.studio" e a logomarca de letras próprias, com o P em duas faixas de pista, são marca da titular (`MARCA.md`). Bifurcação pode dizer "baseado no PaviTrack.Studio". Não pode se apresentar como o original nem como endossada pela VDC, e deve trocar nome e logotipo ao distribuir produto modificado.
- **Uso:** uso comercial e personalização livre são permitidos. O repositório não dá garantia. A VDC oferece consultoria de implantação.
- **Terceiros:** fontes (OFL) e dados de tabelas públicas do DNIT têm créditos em `NOTICE`. O texto da OFL fica ao lado de cada família de fonte.
- **Nomes internos** (pacote `pavicycle`, `private: true`) ficam como estão. `private: true` evita publicação acidental no npm.

## Instalação neutra

- **Operador dos dados:** razão social, CNPJ, cidade, contato, fornecedores e local dos dados vêm de variáveis `INSTALACAO_*` lidas por `app/lib/instalacao/config.ts` (validação com `zod`). Os textos legais (`app/lib/lgpd/textos/`) são modelos do produto, funções dessa configuração. Sem configuração, as páginas dizem "Operador não configurado nesta instalação" e o aceite dos Termos é recusado no servidor: nunca um nome falso.
- **Versão dos Termos:** os dados do operador não sobem `TERMOS_VERSAO` sozinhos. Trocar a entidade operadora, ou os fornecedores de forma relevante, sobe a versão à mão (todos aceitam de novo).
- **Endereço e remetente:** em produção, `NEXT_PUBLIC_APP_URL` (ARG de build) e `EMAIL_REMETENTE` são obrigatórios e a falta aparece com mensagem clara no ponto de uso. Em desenvolvimento e teste valem `http://localhost:3000` e `nao-responda@exemplo.com.br`. `/api/health` continua só medindo o banco.
- **Marca em um arquivo:** `app/lib/brand.ts` (nome, sufixo, fabricante, textos do manifesto). O manifesto do PWA é a rota `app/app/manifest.ts`. Quem faz fork edita também `app/public/offline.html` e regenera os ícones (`scripts/gen-brand-icons.mjs`).
- **Monitoramento e mapa:** o Sentry liga com `MONITORAMENTO_ATIVO=1` em produção (`RENDER=true` segue aceito como sinônimo). Os hosts do Sentry e do mapa na CSP saem do DSN e da URL de estilo configurados.
- **Vários clientes ou um só:** o modelo não muda (cliente, concessão, obra; papel de administrador da plataforma). Uma instalação pode servir várias empresas ou uma só; a política de privacidade de cada cliente continua no banco.

## Servidor próprio, sem fornecedor

Compose pronto em `deploy/servidor-proprio/`; o caminho hospedado (banco, login e API de dados gerenciados) não mudou.

- **Login próprio:** serviço pequeno em `auth/` (Better Auth 1.7.30, `pg`), configurado para o aplicativo não mudar: cookie `__Secure-neon-auth.session_token`, token ES256 com JWKS em `<base>/.well-known/jwks.json`, `role: "authenticated"` no token, ids uuid, tabelas no esquema `neon_auth`, cadastro aberto desligado (a conta nasce pelo convite e pelo comando da primeira empresa).
- **Tabelas do login ficam em `auth/migracoes/`, não em `db/migrations/`:** no caminho hospedado essas tabelas pertencem ao provedor do login, então uma migration numerada do produto colidiria com elas. O serviço versiona o próprio SQL e `auth/test/schema.test.mjs` falha se uma versão nova do Better Auth pedir tabela ou coluna que ele não cria.
- **API de dados:** PostgREST oficial com versão fixada. Ele lê as chaves de um arquivo, não de uma URL. O serviço de login grava o JWKS num volume compartilhado e avisa o PostgREST pelo próprio banco (`NOTIFY pgrst, 'reload config'`): sem socket do Docker e sem sinal entre contêineres. O aviso sai também logo depois de uma chave nova ser criada e antes de o token assinado com ela sair; uma volta a cada 5 segundos é a rede de segurança. Chave antiga continua no arquivo durante o período de graça (2 dias).
- **Arquivos:** SeaweedFS (Apache-2.0) com porta S3. MinIO não serve: é AGPL e a edição comunitária deixou de publicar imagens. O aplicativo usa um bucket só; o navegador busca os links assinados no endereço de arquivos, por isso ele é um segundo nome no proxy (`arquivos.<domínio>`).
- **Endereços dos serviços:** nomes neutros (`AUTH_BASE_URL`, `DATA_API_URL`, `AUTH_ORIGIN`) como sinônimos dos `NEON_*`, lidos num só ponto (`app/lib/instalacao/servicos.ts`). Quando os dois existem, o nome `NEON_*` vale: a instalação hospedada nunca muda de comportamento, mesmo que outra ferramenta defina um nome genérico.
- **E-mail:** dois motores (`app/lib/notifications/enviar.ts`). Resend continua igual; SMTP por `nodemailer` liga com `SMTP_HOST`. Os dois configurados: vale o Resend (`EMAIL_MOTOR=smtp` escolhe à mão). Sem nenhum: o e-mail não sai e o convite devolve o link ao administrador.
- **Mapa:** o endereço do estilo vem de `MAPA_ESTILO_URL` (e `MAPA_ESTILO_HIBRIDO_URL`); vence a chave do MapTiler; sem nenhum dos dois, o aviso de sempre. O host entra na CSP.
- **TLS:** o proxy (Caddy) termina o TLS porque o cookie do aplicativo é `Secure`. Primeira execução em `https://localhost` com certificado local; domínio real com Let's Encrypt automático.
- **Sem limitador no serviço de login:** todos os pedidos chegam do aplicativo, do mesmo endereço, e o limite por IP viraria um limite global. Quem limita tentativas é o aplicativo (`app/lib/neon/auth-actions.ts`, contador no banco, vale para várias instâncias e sobrevive a reinício): no login, 10 por minuto por e-mail e 30 por minuto por IP; na recuperação de senha, 3 por 15 minutos por e-mail e 10 por hora por IP; na troca de senha, 10 por 15 minutos por IP. O proxy (Caddy) não limita nada. **Não existe bloqueio de conta** depois de N erros: o que existe é uma espera que cresce (próximo item), com teto de 15 minutos.
- **Espera crescente no login, por conta e por lugar de origem (sem bloqueio de conta):** a espera conta os erros de cada par (conta, lugar), então quem erra de propósito é barrado no lugar dele e o dono da conta, de outro lugar, entra normalmente. "Lugar" é o IP que o aplicativo enxerga (`ipDoCliente()`, que no servidor próprio não aceita cabeçalho forjado); IP desconhecido é um lugar só; IPv6 é agrupado pelo prefixo /64, porque quem tem uma rede IPv6 recebe um /64 inteiro e trocar de endereço dentro dele não pode valer como outro lugar. Curva por par: 0 s nas três primeiras falhas seguidas, depois 5 s, 15 s, 30 s, 1 min, 2 min, 5 min e, da décima em diante, 15 min (teto fixo, nunca bloqueio permanente). **Teto diário por conta:** 50 falhas em 24 horas, somando todos os lugares, ligam um modo cauteloso da conta, que dura 24 horas a contar da última falha: nele, um lugar sem sucesso nessa conta nos últimos 30 dias espera 15 minutos depois de cada falha; um lugar que já entrou com sucesso há menos de 30 dias segue a curva normal e fica fora do limite seguinte. **Limite comum dos lugares desconhecidos:** no modo cauteloso, TODOS os lugares desconhecidos juntos têm 10 tentativas por hora por conta, em janela deslizante (cada falha conta por 1 hora a partir do próprio instante, então não há virada da hora para aproveitar em rajada dupla). Só conta a senha que chegou a ser conferida e estava errada; a tentativa recusada pela espera não gasta o limite. Com o limite cheio, a tentativa de lugar desconhecido é recusada sem conferir a senha, com a mesma mensagem de espera, e o tempo dito é o que falta para a próxima caber. Consequência aceita pelo dono: um atacante que gasta as 10 tentativas assim que elas liberam mantém um usuário legítimo de lugar novo sempre fora, enquanto o modo cauteloso durar; a saída é "Esqueci minha senha" ou o link do administrador, que zeram tudo. Conta fora do modo cauteloso não usa o limite. Entrar com sucesso zera o par e guarda o lugar como conhecido; trocar ou redefinir a senha zera todos os pares e o modo cauteloso (os lugares conhecidos ficam). Pares esquecem sozinhos depois de 24 horas sem falha e lugares conhecidos depois de 30 dias; cada chamada apaga o vencido em lote pequeno (até 20 linhas por tabela), então as tabelas não crescem sem fim. Fica no banco (migration `0188`, funções `espera_login_*`), vale nas duas instalações e só recebe hashes (HMAC com `CONTA_EMAIL_PEPPER`, prefixos diferentes para conta e para lugar): nenhuma tabela guarda e-mail nem IP em claro, e nenhuma função consulta usuário, então e-mail cadastrado e inexistente têm a mesma história, a mesma espera e a mesma frase ("E-mail ou senha incorretos."), inclusive no modo cauteloso, que a pessoa nunca vê. Sem `CONTA_EMAIL_PEPPER` vale SHA-256 simples (com aviso no log): o IP fica fácil de adivinhar por força bruta, então o segredo deve estar configurado. Durante a espera a senha não é conferida (o serviço de login nem é chamado) e a tentativa não aumenta a espera; a tela diz "Muitas tentativas. Tente de novo em N minutos." (ou segundos), sem o número de tentativas, e o botão volta sozinho. Acesso bloqueado pelo administrador e serviço de login fora do ar não contam como senha errada. "Esqueci minha senha" e a redefinição pelo link nunca são barrados. Os limites por minuto (10 por e-mail, 30 por IP) e o alarme global continuam valendo junto. Pior caso para quem é alvo: quem divide o IP com o atacante (rede de escritório, CGNAT) divide o par e sofre a mesma espera de até 15 minutos; em lugar novo com a conta em modo cauteloso, cada falha custa 15 minutos e, com o limite comum cheio, nem a senha certa é conferida até uma vaga liberar. Nos dois casos a saída é "Esqueci minha senha" ou o link de senha gerado pelo administrador do cliente, e concluir qualquer um zera a conta. A recuperação tem o limite próprio de 3 pedidos por 15 minutos por e-mail, que o mesmo atacante também pode gastar.
- **E-mail no vencimento da não conformidade (migration `0238`):** o responsável recebe um e-mail no dia do prazo, a partir das 7 h de São Paulo; sem responsável que possa receber, vão os gestores da concessão. O aplicativo pergunta ao banco ao subir e a cada hora (`lib/tarefa/nc/aviso_prazo.ts`), só em produção. A tabela `nc_aviso_prazo` garante um aviso por pessoa e por prazo, com várias instâncias; prazo mudado avisa de novo. Aviso recusado pelo serviço de e-mail volta na hora seguinte, até 3 dias depois do prazo; NC vencida há mais tempo não gera aviso, para a primeira execução não mandar um e-mail por NC antiga. Alarme: `GET /api/rotinas` responde 503 com `parada` ou `com_falha`, e o fluxo `vigia-rotinas.yml` pergunta uma vez por dia e abre uma ocorrência.
- **Resumo semanal e indicadores de não conformidade (migration `0243`):** quem só acompanha (papel leitor) recebe na segunda-feira, a partir das 7 h de São Paulo, um e-mail com as canceladas e as que voltaram na semana anterior e todas as vencidas. Sem nada a contar, não há e-mail. Se o aplicativo estava parado, o resumo ainda sai até quarta-feira. A lista do e-mail para em 20 linhas. Mesmo desenho do aviso de prazo (`lib/tarefa/nc/resumo_semanal.ts`, tabela com uma linha por pessoa e semana, `/api/rotinas`). Nos indicadores de `/qualidade`, canceladas, categorias e tempo são do mês; voltas e contestações contam desde o início da obra, porque a volta pode vir meses depois e a conta do mês passaria de 100%. No mapa, as três situações saem do mesmo ponto e por isso são desenhadas lado a lado.
- **Tipo detalhado da obra (migration `0239`):** `obra.tipo_detalhe` é texto livre e opcional. Aparece na página da obra e no balão do mapa, e entra no nome automático no lugar do tipo do catálogo. Ícone, filtro e regra continuam pelo tipo do catálogo. Nome digitado não muda.
- **Limpeza diária dos registros da proteção de acesso:** `limite_tentativa` e as quatro tabelas `espera_login*` são varridas por inteiro uma vez por dia, sem ninguém precisar tentar entrar e sem serviço novo nem extensão do banco (a imagem PostGIS da instalação própria não traz `pg_cron`). O aplicativo pergunta ao banco ao subir e depois a cada hora (`instrumentation.ts`, `lib/neon/limpeza-protecao.ts`); a função `limpar_protecao_acesso()` (migration `0192`) só executa se a última limpeza foi há 23 horas ou mais (linha em `limpeza_controle`, com bloqueio de linha: duas instâncias ao mesmo tempo, só uma limpa), apaga em lotes de 5.000 e registra só as contagens. Vencido quer dizer: janela do limite por minuto já passada; última falha há mais de 24 h; modo cauteloso e janela de 24 h acabados; último sucesso há mais de 30 dias; falha de lugar desconhecido há mais de 1 hora. A limpeza oportunista a cada chamada continua. Prazo real máximo = o prazo do dado mais até cerca de 24 horas, enquanto o aplicativo estiver de pé. Na instalação própria o aplicativo fica sempre de pé; num serviço que dorme sem uso (hospedagem gratuita), nada roda enquanto dorme, e a limpeza acontece assim que o serviço acorda: o registro vencido pode ficar parado por todo o tempo que o serviço dormir, mas durante esse tempo ninguém o lê (as leituras já ignoram o que venceu).
- **Sessão com várias abas:** cada aba mede a inatividade em memória e grava a última atividade no `localStorage` (chave `estrata.atividade`, só um carimbo de tempo, no máximo a cada 10 s); a saída por inatividade usa o maior instante entre o da aba e o do armazenamento, então uma aba esquecida não derruba a aba em uso. Com todas as abas paradas por 1 hora a saída é a de sempre, e o middleware continua sendo quem decide no servidor (carimbo `pavicycle_last_seen` por pedido). Sem `localStorage`, cada aba mede sozinha.
- **Serviço de login fora do ar:** a falha em buscar as chaves de assinatura, como a falha em renovar o token, é indisponibilidade e não derruba a sessão: os cookies ficam, a rota protegida responde a página 503 (com a marca e o botão "Tentar de novo") e nada protegido é servido sem token conferido. Token inválido de verdade (assinatura, validade, emissor, algoritmo) segue recusado. Depois de uma renovação que falhou por indisponibilidade, o processo não tenta de novo por 10 segundos (memória do processo; com várias instâncias, cada uma faz a sua tentativa). No login, a queda aparece como mensagem ("O serviço de login está indisponível por instantes. Tente de novo em alguns segundos.") e não conta como senha errada. Server Action durante a queda mostra o aviso "Serviço indisponível por instantes. Seus dados não foram enviados; tente de novo." (o servidor deixa o cookie `estrata_login_indisponivel`, de 30 segundos, que distingue a queda de uma sessão expirada).
- **Banco:** o dono do banco do compose é `postgres` (superusuário). Quem exigir dono sem superusuário precisa instalar o PostGIS antes e rodar o shim; o shim agora explica o que falta em vez de errar por permissão.

## Monitoração do pavimento

Telas em `/pavimento`; banco nas migrations `0267` e `0268` (`docs/banco.md`).

- **A campanha é da concessão.** Reúne as cargas de uma medição. Quem escreve na concessão (administrador da concessão, gestor, operador) cria campanha, importa e cancela carga. O leitor só consulta.
- **Limite é do administrador do cliente.** O gestor e o operador veem os limites e não os editam. A tela e o banco usam a mesma regra (`podeAdministrarCliente` e `is_tenant_admin()`).
- **Limite contratual decide; limite de alerta só informa.** A situação vem do limite contratual vigente na data da medição. O alerta aparece à parte e não muda a situação.
- **Regra da situação.** Limite máximo: acima do limite não atende; acima de 90% dele, em risco. Limite mínimo: abaixo do limite não atende; até 110% dele, em risco. Valor vazio é "sem leitura". Sem limite vigente é "sem limite". Nunca arredonda antes de comparar.
- **Base do segmento.** Leitura de até 0,5 km de extensão usa o limite de base 200 m; acima disso, o de 1000 m. Leitura pontual (deflexão) não tem base e fica sem limite.
- **A carga entra inteira ou não entra.** A importação tem duas etapas: conferir (nada é gravado) e gravar (o arquivo é lido de novo e só vale se o hash for o da conferência). Com problema em qualquer linha, não grava.
- **Carga errada se cancela, não se apaga.** O cancelamento exige motivo. A carga cancelada fica guardada, sai dos resumos e libera o mesmo arquivo para entrar de novo. Enquanto está em vigor, o mesmo arquivo não entra duas vezes na campanha.
- **Km: coordenada primeiro, km escrito depois.** Com coordenada a até 100 m do traçado da referência, o sistema calcula o km sozinho. Sem ela, vale o km escrito, na referência (SNV ou PER) que a pessoa escolhe ao importar. A leitura guarda o método, e a tela marca "km escrito na planilha".
- **A referência de km é cópia própria.** `km_referencia` copia o eixo da concessão, para a conversão não mudar quando o eixo muda. Enquanto não houver cópia de uma rodovia e UF, a importação recusa o arquivo e diz quem resolve: o administrador do cliente.
- **Planilha padrão e três formatos de terceiros.** O modelo padrão (`public/modelos`) cobre os oito parâmetros. O leitor também reconhece as planilhas de IRI, ATR e FWD. Só `.xlsx`, até 10 MB, sem misturar formatos no mesmo arquivo.

## Cadastro Rodoviário

Especificação: `docs/cadastro-rodoviario.md`.

- **D1. Célula de 20 m.** Resolve melhor tapers e narizes; 50 células por km de eixo.
- **D2. Dois endereços.** Km da concessão e km SNV são aceitos em busca e em lançamento; o sistema converte nos dois sentidos, interpolando entre marcos.
- **D3. Grade cortada em km SNV.** A chave da célula leva o trecho SNV e o km SNV; o km da concessão é calculado por célula.
- **D4. SNV 202607A congelado.** É a versão dos marcos da malha atual. Versões futuras entram por tabela de equivalência.
- **D5. Faixa 1 é a mais interna**, e a numeração cresce ao se afastar do eixo. A troca vale em todo o sistema, não só no cadastro.
- **D6. Migração direta das faixas gravadas:** `faixa_a` → 1, `faixa_b` → 2, `faixa_c` → 3, sem revisão por obra. Aplicada na migration `0201_faixas_numeradas` com os códigos `faixa_1`, `faixa_2`, `faixa_3`, `acostamento` e `central` (rótulos "Faixa 1", "Faixa 2", "Faixa 3", "Acostamento", "Canteiro central"). O aplicativo ainda converte o código antigo (`faixa_a/b/c`) que um aparelho ou ticket guardado traga. Na `0202`, a aplicação por descarga guarda a lista de faixas (`faixas`), sem dividir a área por faixa: duas faixas em paralelo são duas aplicações, uma passada larga é uma.
- **D7. Pixel só com atributos:** chave, largura, comprimento e área. Sem polígono gravado, para não inflar o banco (centenas de milhares de pixels por cenário).
- **D8. Desenho em three.js dentro do MapLibre**, por textura de dados ou malha instanciada.
- **D9. Polígono sob demanda.** QGIS e exportação geográfica usam polígono calculado por função PostGIS, só do trecho pedido.
- **D10. Plataforma:** PostgreSQL com PostGIS, o banco atual.
- **D11. Fontes de geometria:** LiDAR móvel e ortofoto. As built não é fonte primária.
- **D12. Escopo de carga:** uma concessão inteira, sem piloto.
- **D13. Conserva rotineira por pixel, com fração de área**, lançada na interface do empreiteiro: reaproveita contrato, medição mensal e trava de período fechado.
- **D14. Estrutura existente** de sondagens, poços e projetos antigos, com confiabilidade. Sem GPR.
- **D15. Corte e aterro na primeira fase:** condição, altura, inclinação, área de face e área em planta. Seções e volumes depois.
- **D16. Canteiro cadastrado no eixo da pista crescente.**
- **D17. Lançamento de serviços pela contratada, por formulário; a engenharia valida.** Só o validado altera estrutura e greide.
- **D18. Consulta:** aplicativo web com seleção de pixels, QGIS e exportação Excel.
- **D19. Integrações da primeira fase:** SGP e HDM-4, relatórios de monitoração da ANTT, Civil 3D e BIM, orçamento de Capex.
- **D20. Núcleo, sempre ligado** para todo cliente. Execução e Planejamento leem do cadastro.
- **D21. Construção só depois da instalação básica** estar pronta: o cadastro nasce neste repositório, já no modelo aberto.

Divergência registrada sobre a régua da grade (D3): a recomendação técnica era cortar a grade no km da concessão, porque a maior parte dos marcos diverge mais de 100 m do km SNV. O dono escolheu o km SNV. Custo se a escolha se mostrar errada: regenerar células e pixels, que são dados derivados. Nenhum evento se perde, porque os eventos guardam os dois endereços.
