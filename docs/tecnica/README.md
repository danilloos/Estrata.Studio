# Documentação técnica do PaviTrack.Studio

Esta pasta descreve o sistema como o código está hoje. Ela serve a quem audita, instala, mantém ou contribui.

| Parte | O que responde |
|---|---|
| [1. Visão geral](01-visao-geral.md) | O que o sistema faz, para quem e com quais palavras |
| [2. Arquitetura](02-arquitetura.md) | Como as peças se ligam e quais escolhas foram feitas |
| [3. Dados](03-dados.md) | Quais tabelas existem e como se relacionam |
| [4. Rotas e integrações](04-rotas-e-integracoes.md) | Quais rotas, ações, rotinas e serviços externos existem |
| [5. Acesso e privacidade](05-acesso-e-privacidade.md) | Quem pode ver e fazer o quê, e como os dados pessoais são tratados |
| [6. Operação](06-operacao.md) | Como verificar, publicar, copiar e diagnosticar |
| [7. Limites e dívida técnica](07-limites-e-divida.md) | O que falta, o que é frágil e o que medir |
| [8. Fontes dos cálculos](08-fontes-dos-calculos.md) | De onde saiu cada tabela externa usada num cálculo |

## Como ler

- Cada afirmação cita o arquivo de onde saiu. Em caso de diferença, o código vale.
- As contagens (tabelas, rotas, casos de teste) são de 29/12/2026.
- O aviso "Revisão do responsável" marca o que o código não prova e uma pessoa precisa confirmar.
- Os guias de instalação e de atualização ficam em [`docs/`](../), não aqui.

## Como manter

Quem muda uma regra, uma tabela ou uma rota atualiza a parte correspondente no mesmo pedido de mudança.
