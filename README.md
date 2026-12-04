# Anglo ChromeControl — Setor de TI (Colégio Anglo Emílio Ribas)

Aplicação web responsiva (PWA) para gerenciamento de Chromebooks e carregadores (etiquetas numeradas de **001 a 500**) do **Colégio Anglo Emílio Ribas — Anglo Pindamonhangaba**.

## Acesso Inicial da TI
- **E-mail:** `ti@anglopinda.com.br`
- **Senha:** `***REMOVIDO***`

## Como Instalar e Executar

1. Acesse a pasta do projeto:
```bash
cd C:\Users\Interno\.gemini\antigravity\scratch\anglo-chromecontrol
```

2. Instale as dependências:
```bash
npm install
```

3. Inicie o servidor de desenvolvimento:
```bash
npm run dev
```

4. Para gerar a versão de produção PWA e testar:
```bash
npm run build
npm run preview
```

> **Dica para celular (PWA):** Ao iniciar com `npm run dev` (que já usa `--host`), acesse pelo celular o endereço `Network` exibido no terminal (ou publique em HTTPS) para instalar na tela inicial. Para usar a câmera de QR Code no celular via rede local, o navegador exige HTTPS ou `localhost`.
