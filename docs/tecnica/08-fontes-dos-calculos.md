# 8. Fontes dos cálculos

Esta parte registra de onde saiu cada tabela externa que entra num cálculo do sistema. Ela serve a quem audita um resultado e a quem precisa refazer a coleta.

Os arquivos das fontes não ficam neste repositório. O resumo digital (SHA-256) permite conferir se uma cópia é a mesma que foi usada.

## Correção do volume de ligante para 20 °C (migration `0253`)

**Cálculo.** toneladas = volume medido × fator × densidade a 20 °C ÷ 1.000, com 3 casas. O fator tem 4 casas. A conta mora em `fn_ligante_calcular_tanques`.

### Fontes usadas

| | CAP | Emulsão |
|---|---|---|
| Documento | Tabela II, "Correção de volume para 20 °C", da Resolução ANP nº 894, de 18/11/2022 | SOP SA II-3-11, "Volume Correction for Bituminous Materials", em vigor desde 01/07/2005 |
| Quem publica | Agência Nacional do Petróleo, Gás Natural e Biocombustíveis | Office of State Aid Road Construction, Mississippi, EUA |
| Endereço | <https://www.gov.br/anp/pt-br/assuntos/qualidade-de-produtos/arquivos/res-894-2022-02.pdf> | <https://www.osarc.ms.gov/Docs/sops/2005/II-3-11.pdf> |
| Coletado em | 29/12/2026 | 29/12/2026 |
| Tamanho | 173 páginas, 4.697.277 bytes | 15 páginas, 115.498 bytes |
| SHA-256 | `492f9b33b5b234605a2a0735405411f985fd535e7585f5f3070dc0534d6eb491` | `97d5b81de1c24be107655e3e265089f0d6c04405e92dd7f26942eb716208c54c` |
| O que foi usado | Fatores para densidade de 980 a 1.098 kg/m³ e temperatura de 0 a 200 °C | Página 14, tabela "Temperature - Volume Corrections for Emulsified Asphalt", de 50 a 175 °F |
| Onde está no código | `fn_ligante_fator_anp` | `fn_ligante_fator_emulsao` |

O texto da Resolução foi lido em <https://www.lex.com.br/resolucao-anp-no-894-de-18-de-novembro-de-2022/>. O artigo 1º fixa os coeficientes "para uso na comercialização dos derivados do petróleo", com referência a 20 °C.

### Como os números foram tratados

- **CAP.** O PDF é uma imagem digitalizada. Os valores foram lidos nas páginas, não extraídos por texto. O banco guarda 8 densidades e 9 temperaturas e interpola entre elas.
- **CAP, conferência.** 37 valores impressos são comparados com o resultado da função. A maior diferença aceita é 0,0001 (caso C1573 da suíte de acesso).
- **CAP, limite de 150 °C.** Abaixo de 1.000 kg/m³ a tabela não passa de 150 °C. O sistema também não.
- **CAP, valor trocado.** A página 143 do PDF repete outra tabela no lugar da correta. O valor de 1.020 kg/m³ a 25 °C é a média dos vizinhos.
- **Emulsão, fórmula.** A tabela segue 1 − 0,00025 × (°F − 60). A base dela é 60 °F.
- **Emulsão, base de 20 °C.** O sistema divide o fator por 0,998, que é o valor da própria tabela a 68 °F (20 °C). Casos C1574 e C1576.
- **Fora da tabela.** O sistema não estima. A medição fica registrada sem toneladas. A medição que abre a conta é recusada, porque precisa delas.

### O que as fontes não dizem

- A Resolução ANP nº 894/2022 fala em "derivados do petróleo" e não cita asfalto pelo nome. A tabela cobre a densidade e a temperatura do CAP; usá-la para o CAP é decisão do projeto.
- A tabela da emulsão não é norma brasileira. A tela avisa isso ao lado do resultado.
- Para o asfalto diluído, nenhuma tabela foi adotada. As toneladas continuam digitadas.
- O texto oficial da Resolução ANP nº 897/2022, que especifica o CAP, não foi lido: o endereço oficial recusou a leitura automática. **Revisão do responsável:** confirmar que o certificado do CAP traz a densidade a 20 °C.

### Fontes procuradas e não usadas

| Fonte | Motivo |
|---|---|
| ASTM D4311/D4311M | Norma paga. A amostra pública não estava mais no ar |
| Iowa DOT, IM T108 e IM 509 | O servidor recusou o acesso |
| Nebraska DOT, redução de volume para 60 °F | O endereço não respondeu |
| Colunas de cimento asfáltico da SOP SA II-3-11 | Têm erros de impressão. Só a tabela da emulsão foi usada |
