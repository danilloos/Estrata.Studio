/**
 * Modelo dos Termos de Serviço com DPA. O operador dos dados (identificação, fornecedores, local dos dados) NÃO
 * vive aqui: entra pela configuração da instalação (`lib/instalacao/config.ts`). O texto é um modelo do produto;
 * cada operador deve submetê-lo à própria revisão jurídica. Subconjunto de Markdown lido por
 * `components/legal/TextoLegal.tsx`. Mudou o texto de forma relevante? Suba `TERMOS_VERSAO` (lib/lgpd/termos.ts).
 */
import { NOME_PRODUTO_LEGAL } from "../termos";
import type { InstalacaoConfigurada } from "@/lib/instalacao/config";

export function termosServico(inst: InstalacaoConfigurada): string {
  const o = inst.operador;
  const v = o.nomeCurto;
  const exterior = inst.suboperadores.some((s) => !/^brasil\b/i.test(s.pais));
  const eua = inst.suboperadores.some((s) => s.pais.includes("Estados Unidos"));
  const nota = inst.notaTransferencia ? ` ${inst.notaTransferencia}` : "";
  const clausula12 = !exterior
    ? `1. Os Dados do Cliente ficam no Brasil. Esta instalação não transfere dados pessoais ao exterior.`
    : `1. O tratamento dos Dados do Cliente fora do Brasil, nos países do Anexo II${eua ? " (principalmente **Estados Unidos**)" : ""}, depende de **autorização prévia e escrita** do Cliente.${nota}
2. ${eua ? "Os Estados Unidos não têm decisão de adequação da ANPD. " : "Há países do Anexo II sem decisão de adequação da ANPD. "}A ${v} está formalizando com os suboperadores as **Cláusulas-Padrão Contratuais da Res. CD/ANPD nº 19/2024** (LGPD, Art. 33, II, b).`;
  const linhasAnexo = inst.suboperadores.map((s) => `| ${s.nome} | ${s.servico} | ${s.pais} |`).join("\n");
  return `
Este documento tem dois públicos. A **Parte A** vale para a empresa cliente (contratante). A **Parte B** vale para cada usuário convidado. O **Anexo** (DPA) vale entre a empresa cliente (controladora) e a ${v} (operadora).

## Definições {#definicoes}

- **${v}**: ${o.nome}, CNPJ ${o.cnpj}, ${o.cidade}. Contato: ${o.contato}.
- **Cliente**: a empresa que contrata a Plataforma e aceita estes Termos (ex.: concessionária de rodovia).
- **Plataforma**: o ${NOME_PRODUTO_LEGAL}, sistema web de controle tecnológico de obras rodoviárias.
- **Usuário**: pessoa convidada pelo Cliente ou pela ${v}, com conta na Plataforma.
- **Dados do Cliente**: dados que o Cliente e seus Usuários lançam na Plataforma, inclusive dados pessoais de terceiros (motoristas, fiscais, contatos de empresas).
- **Master**: administrador da plataforma da ${v}, que pode entrar no ambiente de um Cliente para suporte.
- **LGPD**: Lei nº 13.709/2018.

---

## PARTE A: Termos para o Cliente {#parte-a}

### A1. Aceite

1. O Cliente aceita estes Termos e o Anexo DPA quando o administrador dele ativa a conta e aceita o texto na Plataforma. A Plataforma registra a versão, a data e a pessoa.
2. Quem aceita declara ter poderes para representar o Cliente.
3. Estes Termos são o acordo entre as partes sobre a Plataforma.

### A2. Objeto

A ${v} disponibiliza a Plataforma ao Cliente para registro e consulta de ensaios, lotes, saídas de carga, campo, não conformidades e relatórios. As condições comerciais (preço, plano, prazo e forma de pagamento) são combinadas à parte.

### A3. Obrigações da ${v}

1. Manter a Plataforma disponível com esforço razoável.
2. Tratar os Dados do Cliente só conforme o Anexo DPA.
3. Manter as medidas de segurança do Anexo I do DPA.
4. Avisar o Cliente de mudança relevante nos Termos com antecedência razoável.

### A4. Obrigações do Cliente

1. Convidar só pessoas **maiores de 18 anos**.
2. Manter os dados de acesso dos Usuários seguros e retirar o acesso de quem sair da equipe.
3. Lançar só dados lícitos e necessários para a finalidade.
4. Ter base legal para os dados pessoais que lança e **informar os titulares**, em especial motoristas e fiscais (LGPD, Art. 9º). A ${v} fornece um modelo de política de privacidade, que o Cliente pode usar ou trocar pela própria em **Administração > Privacidade**.
5. Prever, no contrato com as empreiteiras, a informação aos motoristas sobre o tratamento dos dados deles.

### A5. Propriedade dos dados

Os Dados do Cliente pertencem ao Cliente. A ${v} não os vende nem os usa para finalidade própria.

### A6. Responsabilidade

1. Perante os titulares, a responsabilidade segue os Arts. 42 a 45 da LGPD.
2. A ${v} responde solidariamente quando descumprir a LGPD ou não seguir as instruções lícitas do Cliente (Art. 42, § 1º, I).
3. Fica assegurado o direito de regresso.

### A7. Fim do uso

1. O Cliente pode encerrar o uso a qualquer tempo, por aviso por escrito.
2. A ${v} pode suspender o acesso por uso ilícito ou por falta de pagamento, quando houver cobrança.
3. No fim, aplica-se a Cláusula 9 do Anexo DPA.

### A8. Lei aplicável

Lei brasileira.

---

## PARTE B: Termos para o Usuário {#parte-b}

### B1. Quem pode usar

1. Só pessoa **maior de 18 anos**, convidada pelo Cliente ou pela ${v}.
2. No aceite, o Usuário marca que leu e aceita a **Política de Privacidade do Cliente** e declara ter 18 anos ou mais. A Plataforma grava o Cliente, a versão da política aceita e a data e hora do aceite, como operadora.
3. Se houver indício de que o Usuário é menor de 18 anos, a ${v} suspende a conta e avisa o Cliente.

### B2. Conta

1. A conta é pessoal. Não compartilhe a senha.
2. Avise o administrador do Cliente ou a ${v} se suspeitar de uso indevido.
3. Você pode cancelar a conta em **Perfil**.

### B3. Uso correto

1. Use a Plataforma só para o trabalho do Cliente.
2. Não tente acessar dados de outro Cliente nem burlar limites de segurança.
3. Ao fotografar a saída de carga, enquadre o caminhão e a placa, evitando pessoas.

### B4. Localização e fotos

1. Na saída de carga e no registro de campo, a Plataforma lê a localização do celular **uma vez**, no momento do registro. Não acompanha você o tempo todo.
2. Se a saída ficar longe da usina ou sem localização, a Plataforma abre uma não conformidade (NC). Uma pessoa sempre analisa a NC. Você pode pedir revisão (LGPD, Art. 20).

### B5. Celular sem internet

A Plataforma guarda no aparelho as saídas e fotos ainda não enviadas. Guarda também, só no aparelho, o rascunho de um formulário que você começou e não concluiu (projeto de dosagem, não conformidade, descarga, saída de carga, aplicação, ensaio de campo, cadastro de obra e convite de usuário), até o fim do dia seguinte, para você não perder o que digitou. O rascunho não é enviado ao servidor, não inclui fotos, arquivos nem localização, e o aplicativo só o mostra a você. Ao sair (logout), o aparelho é limpo, inclusive os seus rascunhos. A saída automática por inatividade mantém o rascunho até o fim do dia seguinte ao último salvamento. Se houver item não enviado, a Plataforma avisa e só libera a saída depois de sincronizar. Em aparelho compartilhado, saia ao terminar.

### B6. Privacidade

O tratamento dos seus dados segue a **Política de Privacidade do Cliente** que o convidou (/privacidade/nome-do-cliente). A ${v} explica o papel dela em /privacidade.

---

## ANEXO: Acordo de Tratamento de Dados Pessoais (DPA) {#dpa}

Entre o **Cliente**, como **Controlador**, e a **${v}**, como **Operadora**, para os Dados do Cliente. Regido pela LGPD e pelas normas da ANPD.

### Cláusula 1. Papéis

1. O Cliente é **controlador** dos Dados do Cliente: decide finalidade e elementos essenciais do tratamento.
2. A ${v} é **operadora** (LGPD, Art. 39): trata em nome do Cliente e segundo as instruções dele. Não trata para finalidade própria.
3. Isso vale também para os dados da conta de acesso e do uso da Plataforma (nome, e-mail, cargo, senha, registros de acesso): o Cliente é o controlador e a ${v} é operadora de **todos** os dados. O Encarregado e o canal do titular são do Cliente (T-269, DECISÃO-102).

### Cláusula 2. Objeto, dados e titulares

- **Finalidade**: executar a Plataforma: controle tecnológico, rastreabilidade de carga, campo, não conformidades e relatórios.
- **Titulares**: Usuários do Cliente; motoristas terceirizados; fiscais; donos de veículo pessoa física; pessoas em fotos ou documentos; representantes e sócios de pessoas jurídicas cadastradas.
- **Dados**: dados da conta de acesso (nome, e-mail, cargo, senha em hash, aceite); nome e WhatsApp do motorista; localização do celular, hora e autoria na saída de carga e no campo; fotos com estampa; placa; comentários e menções; histórico de alterações; contatos de empresas; dados públicos de CNPJ (só razão social, endereço, situação e CNAE).
- **Dados sensíveis (Art. 11) ou de menores (Art. 14)**: **não**.
- **Duração**: enquanto o Cliente usar a Plataforma, observada a Cláusula 9.

### Cláusula 3. Instruções do Controlador (Art. 39)

Ao aceitar estes Termos, o Cliente dá à ${v} as seguintes **instruções documentadas**:

- (a) ler o GPS do celular **uma vez**, no ato da emissão da saída de carga, da descarga e do registro de campo, e ao salvar registros de fresagem, jazida e RAP (local do registro, para auditoria);
- (b) guardar só a foto **com estampa** de data, hora e coordenada, sem a original;
- (c) abrir NC automática quando a saída ficar a mais de 500 m da usina, sem GPS ou com usina sem coordenada; a NC é resolvida por pessoa;
- (d) montar a mensagem "Enviar ao motorista" com o link do ticket e a linha de privacidade, para o fiscal enviar pelo próprio WhatsApp;
- (e) mostrar no ticket público só dados da carga, sem motorista, foto ou coordenada;
- (f) guardar as saídas de carga e os dados do motorista pelo prazo definido pelo Cliente (em regra, o da concessão mais a garantia da obra) e depois **anonimizar** a localização e os dados do motorista, inclusive no histórico de alterações;
- (g) tratar e guardar os dados nos países e com os suboperadores da Cláusula 6 e do Anexo II;
- (h) permitir o acesso do Master conforme a Cláusula 4;
- (i) **não inserir** Dados do Cliente em ferramentas de inteligência artificial de uso público.

Outras instruções valem se forem por escrito (e-mail do administrador do Cliente ao canal da ${v}).

A ${v} avisa o Cliente se entender que uma instrução viola a LGPD ou norma da ANPD. Se a lei obrigar a ${v} a tratar de outra forma, a ${v} avisa antes, salvo se a lei proibir o aviso.

### Cláusula 4. Confidencialidade e acesso da equipe da ${v}

1. Só pessoas da ${v} com dever de sigilo acessam os Dados do Cliente, e só no necessário.
2. **Acesso do Master**: o Master pode entrar no ambiente do Cliente para suporte, correção de dados ou configuração. Cada acesso fica registrado com **início, fim e motivo**. O Cliente pode pedir esse registro a qualquer tempo.

### Cláusula 5. Segurança (Art. 46)

A ${v} mantém as medidas do **Anexo I**.

### Cláusula 6. Suboperadores

1. Ao aceitar estes Termos, o Cliente **autoriza por escrito** os suboperadores do **Anexo II**.
2. Inclusão ou troca de suboperador, inclusive de nuvem, só com **autorização prévia e escrita** do Cliente (e-mail do administrador ou do Encarregado do Cliente). Sem essa autorização, a ${v} não usa o novo suboperador.
3. A ${v} exige dos suboperadores proteção equivalente a este DPA, por contrato ou pelos termos públicos de DPA deles, e responde perante o Cliente pelos atos deles.

### Cláusula 7. Direitos dos titulares (Art. 18)

1. A ${v} encaminha ao Cliente, **em até 2 dias úteis**, todo pedido de titular ou da ANPD sobre Dados do Cliente. Não responde diretamente.
2. A ${v} ajuda o Cliente a atender: confirmar, dar acesso, corrigir, anonimizar, bloquear, eliminar e informar compartilhamento, inclusive propagar a correção ou eliminação a quem recebeu o dado (Art. 18, § 6º). Hoje, a ${v} atende por procedimento manual.

### Cláusula 8. Incidentes (Art. 48; Res. CD/ANPD nº 15/2024)

1. A ${v} avisa o Cliente de incidente confirmado ou suspeito com Dados do Cliente **em até 24 horas** da ciência ou da suspeita, para que o Cliente cumpra o prazo da Res. CD/ANPD nº 15/2024 (3 dias úteis, Art. 6º).
2. O aviso traz: data e hora do incidente e da ciência, natureza e categoria dos dados, número de titulares afetados, riscos prováveis, medidas tomadas e propostas, e contato. O que ainda não se sabe é completado **em até 10 dias**.
3. A ${v} não comunica a ANPD nem os titulares sobre Dados do Cliente sem instrução do Cliente, salvo obrigação legal própria.

### Cláusula 9. Fim do tratamento: devolução e eliminação (Arts. 15 e 16)

1. No fim do uso, ou a pedido do Cliente, a ${v} **devolve** os Dados do Cliente em formato aberto e os **elimina** do banco e do armazenamento de arquivos **em até 15 dias**.
2. As cópias de segurança expiram sozinhas em até **15 dias**; até lá ficam cifradas e não são usadas, salvo para restaurar falha. Assim, nenhuma cópia passa dos 15 dias.
3. A ${v} entrega **declaração de eliminação** assinada pelo representante legal.
4. Guarda além desse prazo só quando a lei exigir, comunicada por escrito ao Cliente e sob este DPA.
5. O Cliente pode instruir a ${v} a manter os dados até o fim do prazo da Cláusula 3, item (f), se precisar da prova depois do fim do uso.

### Cláusula 10. Demonstração e auditoria

1. A ${v} entrega ao Cliente, a pedido, um relatório das medidas do Anexo I e dos suboperadores do Anexo II.
2. O Cliente pode pedir auditoria documental ou técnica, com aviso prévio, sem expor dados de outros clientes.
3. A ${v} não tem certificação ISO 27001 ou SOC 2; usa os relatórios dos suboperadores.

### Cláusula 11. Responsabilidade (Arts. 42 a 45)

Segue a Cláusula A6.

### Cláusula 12. Transferência internacional (Arts. 33 a 36)

${clausula12}

### Cláusula 13. Retenção

1. Prazos por instrução do Cliente (Cláusula 3, item (f)).
2. Ao fim do prazo, a ${v} anonimiza ou elimina, conforme a instrução.

---

### Anexo I. Medidas de segurança

| Medida | Estado |
|---|---|
| Conexão cifrada (HTTPS/TLS) | Em uso |
| Armazenamento cifrado pelos provedores | Em uso |
| Isolamento por Cliente com Row Level Security em todas as tabelas, testado a cada mudança | Em uso |
| Senha só em hash; limite de tentativas de login, de recuperação de senha e de consulta ao ticket público | Em uso |
| Links de arquivo assinados, válidos por até 7 dias | Em uso |
| Ticket público sem motorista, foto ou coordenada | Em uso |
| Cópia de segurança diária com teste de restauração | Em uso |
| Cópia de segurança sempre cifrada | Em implantação |
| Expiração das cópias de segurança em 15 dias | Em implantação |
| Registro de início, fim e motivo do acesso do Master | Em implantação |
| Limpeza do celular no logout | Em implantação |
| Prazo de guarda, anonimização e mascaramento no histórico | Em implantação |

### Anexo II. Suboperadores autorizados

| Suboperador | Serviço | País / região |
|---|---|---|
${linhasAnexo}

### Anexo III. Cláusulas-Padrão Contratuais

As Cláusulas-Padrão da Res. CD/ANPD nº 19/2024 estão sendo formalizadas com cada suboperador. A ${v} informa o Cliente quando concluir.
`;
}
