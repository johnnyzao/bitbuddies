# BitBuddies · Janelas e popups · R03

Referência aplicada da moldura `.bb-popup` (`PopupShell`) e da caixa flutuante «Renomear sala» (`.ui-rename`, combinando superfície R03 com campo R02 `.bb-field`). Esta prévia funciona de forma autónoma e não altera dados do escritório.

## Experimentar

- **Popup modal** · Abre Definições, Histórico de sessões ou Ajuda centrados com véu `#0f191ed0`. No Histórico, o primeiro `Esc` limpa a pesquisa e o segundo fecha a janela, devolvendo o foco ao botão original.
- **Reprodução do dia** · Abre a mesma moldura R03 junto ao rodapé sem véu, mantendo os controlos da página acessíveis.
- **Caixa flutuante** · Testa o foco animado de 110 ms, a confirmação com `Enter`, a reposição com `Esc` e o estado de erro com `aria-invalid="true"`.

## Contratos

| Elemento | Regra aplicada |
| --- | --- |
| Superfície e moldura | `--bitbuddies-color-surface`, contorno `1px solid --bitbuddies-color-structure`, raio `5px` e sombra dura `0 9px`. |
| Entrada e saída | Entrada em `230 ms` (`8px → -1px → 0`, escala `0.98 → 1`) e saída em `125 ms` (`0 → 4px`), sempre ativas. |
| Campo R02 | `--bitbuddies-color-field`, raio `4px`, barra de foco de `110 ms` e barra de erro em `--bitbuddies-color-state-blocked`. |
