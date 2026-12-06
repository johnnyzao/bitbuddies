# BitBuddies

@AGENTS.md

Segue o guia [CONTRIBUTING.md](CONTRIBUTING.md). O backend é Rust, o frontend é TypeScript e as traduções ficam em `shared/locales/`.

No Claude Code, usa `/pixel-character-art` e `/pixel-sprite-animation` para as duas skills de arte referidas nas instruções do projeto.

A regra do modelo Astra em `AGENTS.md` aplica-se apenas ao Codex. No Claude Code, sempre que o pedido envolver direção artística ou gerar uma preview, perguntar ao utilizador antes de começar se autoriza o uso do modelo `Claude Opus 5.5` com esforço `high` para esse trabalho. Usar `Claude Opus 5.5` com esforço `high` só após confirmação explícita. Em pedidos mistos, aplicar esta regra apenas à parte de direção artística ou de preview.
