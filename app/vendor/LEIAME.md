# Pacotes guardados no repositório

## xlsx-0.20.3.tgz

- **O que é:** a biblioteca SheetJS Community Edition, que lê a planilha .xlsx enviada pelo usuário (só no servidor).
- **Versão:** 0.20.3.
- **Licença:** Apache-2.0.
- **Origem oficial:** https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz
- **Somas de conferência:**
  - sha512 (formato do npm): `sha512-oLDq3jw7AcLqKWH2AhCpVTZl8mf6X2YReP+Neh0SJUzV/BdZYjth94tG5toiMB1PPrYtxOCfaoUCkvtuH+3AJA==`
  - sha256: `8dc73fc3b00203e72d176e85b50938627c7b086e607c682e8d3c22c02bb99fe8`

### Por que o arquivo está aqui

O pacote `xlsx` do registro do npm parou na versão 0.18.5, que tem falhas de segurança conhecidas. A versão corrigida só existe no site do fabricante. Guardar o arquivo no repositório faz a instalação (`npm ci`) funcionar sem depender desse site.

`package.json` aponta para `file:vendor/xlsx-0.20.3.tgz`. O teste `app/scripts/__tests__/pacote_vendorizado.test.ts` confere que o arquivo existe e que a soma bate com o `package-lock.json`.

### Como atualizar

1. Baixe a nova versão do endereço oficial (https://cdn.sheetjs.com/) e confira a soma publicada pelo fabricante.
2. Salve em `app/vendor/xlsx-<nova versão>.tgz`.
3. Dentro de `app/`, rode `npm install --save ./vendor/xlsx-<nova versão>.tgz`.
4. Apague o arquivo antigo de `app/vendor/`.
5. Atualize este arquivo (versão e somas) e o item do `NOTICE`.
6. Rode a suíte inteira (`npx vitest run --pool=forks`). O teste `pacote_vendorizado` precisa passar.
