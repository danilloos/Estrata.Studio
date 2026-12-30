
## Resumo

- O PaviTrack.Studio é uma plataforma de controle tecnológico de obras rodoviárias. Só empresas clientes contratam. Só pessoas convidadas entram.
- **Acme Rodovias S.A.** é a controladora de todos os dados tratados na plataforma: os da sua conta de acesso e os que a empresa lança (cargas, fotos, GPS, motoristas).
- A Exemplo Serviços Ltda. fornece a plataforma e é **operadora**: trata os dados só por instrução de Acme Rodovias S.A..
- Não vendemos dados. Não usamos publicidade, analytics nem cookies de terceiros.
- O banco de dados e o login ficam no Brasil (São Paulo). Durante a fase beta, o servidor da aplicação, os arquivos e o envio de e-mails ficam fora do Brasil, principalmente nos Estados Unidos.
- A plataforma é só para maiores de 18 anos.

---

## 1. Quem decide sobre os seus dados

**Controladora**: Acme Rodovias S.A.. Ela decide para que e como os seus dados são tratados.

**Operadora**: EXEMPLO SERVIÇOS LTDA, CNPJ 00.000.000/0001-91, Cidade Exemplo/UF, fornecedora da plataforma. A Exemplo segue as instruções de Acme Rodovias S.A., guarda e protege os dados na plataforma e ajuda tecnicamente (exportar, corrigir, apagar). Contato da Exemplo como operadora: privacidade@exemplo.com.br.

| Dados | Controlador | Papel da Exemplo |
|---|---|---|
| Sua conta: nome, e-mail, cargo, senha, acesso, aceite desta política | Acme Rodovias S.A. | Operadora |
| Dados que a empresa lança: cargas, saídas com GPS e foto, motoristas, caminhões, fotos de campo, anexos, comentários, contatos de empresas | Acme Rodovias S.A. | Operadora |

## 2. Encarregado e canal de privacidade

- Para pedidos sobre seus dados, fale com **Acme Rodovias S.A.** (procure o setor responsável da empresa contratante).

O canal atende titulares e a ANPD (LGPD, Art. 41, § 2º). A Exemplo encaminha à controladora qualquer pedido que receber.

## 3. Quais dados tratamos, para quê e com qual base legal

A controladora define a finalidade, a base legal e o prazo. Valem como referência, até que Acme Rodovias S.A. informe de outra forma:

| Finalidade | Dados | Base legal (LGPD) | Por quanto tempo |
|---|---|---|---|
| Criar sua conta e dar acesso à plataforma | Nome, e-mail, cargo, setor, senha (guardada só em hash), sessão, papel por projeto e obra, aceite desta política e da declaração de maioridade (versão e data) | Legítimo interesse (Art. 7º, IX) | Enquanto a conta existir. Ao cancelar, apagamos e-mail, cargo, setor e sessões e trocamos o nome por "Usuário excluído". |
| Enviar e-mails do serviço (convite, aviso de conta, menção, NC, senha) | E-mail, nome, nome do projeto ou tarefa | Legítimo interesse (Art. 7º, IX) | A plataforma não guarda o destinatário em log. Os logs do provedor seguem o prazo dele. |
| Proteger o acesso contra tentativas repetidas | E-mail digitado e origem da conexão (endereço IP). Para o limite por minuto, ficam como digitados; para a espera crescente e para reconhecer de onde a conta costuma entrar, ficam só como código irreversível | Legítimo interesse (Art. 7º, IX) | Tentativas de acesso: deixam de valer em até 1 dia e são apagadas em até 2 dias após a última. Origens de onde a conta já entrou com sucesso: valem por 30 dias e são apagadas em até 31. A limpeza é diária, enquanto o serviço está em funcionamento. Ao trocar ou redefinir a senha, as esperas são apagadas. |
| Permitir restaurar uma conta cancelada e evitar convite duplicado | Código cifrado (HMAC) do e-mail | Legítimo interesse (Art. 7º, IX) | Pelo tempo necessário a essa finalidade. |
| Detectar e corrigir erros | Evento de erro (endereço da página sem parâmetros, passos anteriores ao erro), IP | Legítimo interesse (Art. 7º, IX) | Pelo prazo de cada fornecedor (Sentry e Render). |
| Suporte pela equipe da Exemplo | Registro de início, fim e motivo de cada acesso ao ambiente do cliente | Legítimo interesse (Art. 7º, IX), por instrução da controladora | Pelo tempo necessário a essa finalidade. |
| Cópia de segurança | Cópia cifrada do banco de dados | Segurança (Art. 46) e a base de cada dado copiado | 15 dias. |
| Provar local, hora e temperatura da carga na saída | Localização do celular do fiscal **lida uma vez** na emissão, hora, autor, placa, foto do caminhão com data/hora/coordenada, foto do termômetro | Legítimo interesse (Art. 7º, IX) | Prazo definido pela controladora, em regra o do contrato mais a garantia da obra. Depois, a localização e os dados do motorista são anonimizados. |
| Saber quem leva a carga e enviar o ticket | Motorista: nome e WhatsApp | Legítimo interesse (Art. 7º, IX) | Igual ao da saída de carga. Depois, anonimizados. |
| Identificar o caminhão e registrar evidência de aplicação, coleta, sondagem, nota fiscal | Caminhão, fotos, anexos e coordenadas de campo | Legítimo interesse (Art. 7º, IX) | Definido pela controladora. |
| Rastrear quem lançou o quê | Autoria, comentários e histórico de alterações | Legítimo interesse (Art. 7º, IX) | Definido pela controladora. Dado de conta cancelada e de motorista é mascarado após o prazo. |
| Cadastrar empreiteira, laboratório, fornecedor e usina | Contatos de empresas e consulta de CNPJ | Legítimo interesse (Art. 7º, IX) | Enquanto o cadastro existir. Da consulta de CNPJ gravamos só razão social, endereço, situação e CNAE. |

Registros de acesso (IP, data e hora) ficam nos logs dos fornecedores (Neon e Render), pelo prazo de cada um. Não guardamos a foto original sem estampa; só a foto com data, hora e coordenada.

A plataforma **não** acompanha sua localização o tempo todo. O GPS é lido só no momento em que você grava um registro: saída, descarga, ponto de campo, e também fresagem, jazida e RAP (para guardar onde o registro foi feito).

Não tratamos dados sensíveis (Art. 5º, II). As fotos não passam por reconhecimento facial.

## 4. Cookies e armazenamento no aparelho

Usamos só cookies **estritamente necessários**, da própria plataforma:

| Cookie ou recurso | Para quê |
|---|---|
| __Secure-neon-auth.session_token, pc_session, pc_jwt | Manter você conectado |
| pavicycle_obra_id, pavicycle_cliente_assumido, pavicycle_last_seen | Lembrar a obra ativa, o cliente em atendimento e encerrar a sessão por inatividade |
| Armazenamento local do navegador (IndexedDB e localStorage) | Guardar no celular, sem internet, as saídas e fotos até sincronizar, e lembrar que você já viu o aviso de localização. Guardar também, só no aparelho, o rascunho de um formulário que você começou e não concluiu (projeto de dosagem, não conformidade, descarga, saída de carga, aplicação, ensaio de campo, cadastro de obra e convite de usuário), até o fim do dia seguinte, para você não perder o que digitou. O rascunho não é enviado ao servidor, não inclui fotos, arquivos nem localização, e o aplicativo só o mostra a você. Ao sair (logout), limpamos o aparelho, inclusive os seus rascunhos. A saída automática por inatividade mantém o rascunho até o fim do dia seguinte ao último salvamento. Se houver item não enviado, avisamos e só liberamos depois de sincronizar. |
| Localização do aparelho | Ler o GPS no momento em que você grava um registro (saída, descarga, campo, fresagem, jazida, RAP). O navegador pede sua permissão. |

Não usamos cookies de publicidade, analytics, pixel nem gravação de sessão. Por isso não há banner de preferências.

## 5. Com quem compartilhamos

Só com fornecedores que tratam dados **em nome da operadora e da controladora** (suboperadores), sob contrato:

| Fornecedor | Para quê | País |
|---|---|---|
| Neon | Banco de dados e login | Brasil (São Paulo) |
| Render | Servidor da aplicação | Estados Unidos |
| Cloudflare (R2 e rede) | Guardar fotos, anexos e a cópia de segurança; entregar o site com segurança | Fora do Brasil; rede global |
| GitHub | Cópia de segurança diária cifrada (15 dias) | Fora do Brasil, principalmente Estados Unidos |
| Resend | Envio de e-mails | Fora do Brasil |
| Sentry | Registro de erros | Estados Unidos |
| MapTiler | Mapas exibidos na tela | Fora do Brasil |

**Outros que não são operadores:**

- **BrasilAPI**: consultamos dados públicos de CNPJ. Enviamos só o número do CNPJ ou do CEP.
- **WhatsApp (Meta)**: o fiscal envia o link do ticket ao motorista pelo WhatsApp do próprio celular. A plataforma não se conecta ao WhatsApp.
- **Autoridades**: quando a lei ou ordem judicial exigir (Art. 7º, II e VI).

## 6. Transferência internacional (Arts. 33 a 36)

O banco de dados e o login ficam no **Brasil** (São Paulo). Durante a fase beta, o servidor da aplicação, os arquivos e o envio de e-mails ficam fora do Brasil, principalmente nos **Estados Unidos**. Os Estados Unidos não têm decisão de adequação da ANPD. Por isso, a Exemplo formaliza com cada fornecedor as **Cláusulas-Padrão Contratuais aprovadas pela Resolução CD/ANPD nº 19/2024** (LGPD, Art. 33, II, b). Somamos criptografia em trânsito e em armazenamento.

## 7. Seus direitos (Art. 18)

Você pode pedir, de graça, à controladora:

1. Confirmar se tratamos seus dados.
2. Acessar seus dados.
3. Corrigir dados incompletos, errados ou desatualizados.
4. Anonimizar, bloquear ou eliminar dados desnecessários, excessivos ou tratados fora da lei.
5. Portabilidade, observados os segredos comercial e industrial.
6. Saber com quem compartilhamos.
7. Se opor a um tratamento feito com base em legítimo interesse, se ele descumprir a lei (Art. 18, § 2º).
8. Pedir revisão de decisão tomada só por tratamento automatizado (Art. 20). Exemplo: a não conformidade aberta sozinha quando a saída fica longe da usina. Uma pessoa sempre analisa essa NC.

**Como pedir:** cancelar sua conta, no app, em **Perfil**. Os outros pedidos, com **Acme Rodovias S.A.** (procure o setor responsável da empresa contratante). Podemos pedir dados para confirmar sua identidade. A Exemplo ajuda a controladora a atender (Art. 18, § 6º; Art. 39). Você também pode reclamar à ANPD: https://www.gov.br/anpd.

## 8. Segurança (Art. 46) e incidentes (Art. 48)

- Conexão cifrada (HTTPS/TLS) e armazenamento cifrado pelos provedores.
- Cada empresa cliente só vê os próprios dados (isolamento por cliente no banco, testado a cada mudança).
- Senha guardada só em hash. Limite de tentativas de login.
- Links de arquivo temporários (até 7 dias).
- Cópia de segurança diária, cifrada, com teste de restauração.
- Cada acesso da equipe da Exemplo ao ambiente de um cliente é registrado com início, fim e motivo.

Se um incidente de segurança puder causar risco ou dano relevante, a Exemplo avisa Acme Rodovias S.A. em até 24 horas, e a controladora comunica a ANPD e as pessoas afetadas, nos termos da **Resolução CD/ANPD nº 15/2024**.

## 9. Se você é motorista, fiscal ou outra pessoa citada pela empresa {#motorista}

- Quem decide sobre seus dados é **Acme Rodovias S.A.**. A Exemplo trata os dados só por instrução dela.
- **Motorista**: a empresa guarda seu nome e WhatsApp para saber quem leva cada carga e para o fiscal enviar o link do ticket. O ticket público não mostra seu nome, sua foto nem a localização.
- **Fiscal**: a plataforma lê a localização do seu celular **só** no momento em que você grava um registro (saída, descarga, ponto de campo, fresagem, jazida ou RAP). Não acompanha você o tempo todo. A foto e a localização servem de prova da carga.
- Para exercer seus direitos, fale com **Acme Rodovias S.A.** (procure o setor responsável da empresa contratante).

## 10. Crianças e adolescentes

A plataforma é **só para maiores de 18 anos**. No aceite, o usuário declara ter 18 anos ou mais. Se soubermos de conta de menor, suspendemos a conta e avisamos Acme Rodovias S.A..

## 11. Mudanças nesta política

Quando Acme Rodovias S.A. mudar algo relevante, a versão sobe e você aceita de novo na próxima entrada. Pode pedir as versões anteriores ao canal da seção 2.

## 12. Lei aplicável

Lei nº 13.709/2018 (LGPD) e normas da ANPD.
