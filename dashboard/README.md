# Meuapp: Dashboard & Automação Pessoal

Roda no **Windows** (Node 20+, Python 3.11+, Chrome). O código-fonte fica nesta pasta (WSL) e é copiado para `C:\Users\<você>\dashboard` pelo script de sync.

## Instalar / atualizar

```powershell
powershell -ExecutionPolicy Bypass -File "\\wsl.localhost\Ubuntu\home\userkaue\meuapp\dashboard\setup-windows.ps1"
```

Copia o código, instala dependências, gera o build, cria o `.venv` do Spotify e o atalho **Meuapp** na Área de Trabalho. Pode rodar de novo a qualquer momento: `server\data` (tarefas e cache) e `server\logs` nunca são apagados.

## Chave do Gemini

1. Coloque a chave em `GEMINI_API_KEY=` no `.env` desta pasta.
2. Rode o `setup-windows.ps1` de novo (copia o `.env` quando ele é mais novo que o instalado).

## Uso

- Clique no atalho: sobe o backend (se ainda não estiver rodando), abre o Chrome em modo `--app` com o dashboard, **em tela cheia** (como um jogo). F11 entra e sai; ALT+TAB troca de janela; ALT+F4 fecha a janela. Para abrir em janela comum, ponha `APP_FULLSCREEN=0` no `.env`. O app não abre nenhuma página externa sozinho (Trello, etc.): só por clique seu.
- O backend fica residente. Para encerrar: botão **Fechar o app por hoje** (barra inferior).
- Tela de carregamento: `BOOT_MAX_WAIT_MS=20000` libera o painel em até 20 s (testes). Use `0` na versão final para esperar tudo.

## Testes

```powershell
cd C:\Users\<você>\dashboard
npm test
```

## Logs

`server\logs\app.log` (rotação em 1 MB) e `server\logs\stdout.log`.
