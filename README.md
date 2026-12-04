# Anglo ChromeControl - Setor de TI (Colégio Anglo Emílio Ribas)

Aplicação web responsiva (PWA) para gerenciamento de Chromebooks e carregadores (etiquetas numeradas de **001 a 500**) do **Colégio Anglo Emílio Ribas (Anglo Pindamonhangaba)**.

## Requisitos
- Node.js LTS e `pnpm`
- Variáveis de ambiente configuradas a partir de `.env.example` (nenhuma credencial fica versionada neste repositório)

## Como executar localmente

1. Instale as dependências:
```bash
pnpm install --frozen-lockfile
```

2. Configure o arquivo `.env` local (baseado em `.env.example`) e inicie o servidor restrito a `127.0.0.1`:
```bash
pnpm dev
```

3. Para gerar e testar a build de produção:
```bash
pnpm build
pnpm preview
```

> Para testar PWA e leitura de QR Code por câmera no celular com HTTPS, exponha a porta local apenas pela tailnet via `tailscale serve`.
