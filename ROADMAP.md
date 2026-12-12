# BitBuddies · Roadmap

Este roadmap acompanha o BitBuddies na pasta `bitbuddies`.

## Central de Projetos

Direção aprovada a 11 de dezembro de 2026. A Central combina a organização por grupos e a densidade de informação do GitLab com a identidade BitBuddies em Dia e Noite. A árvore mantém-se à esquerda e a área principal alterna entre galeria, lista, árvore e detalhe. A Central associa pastas aos repositórios pela origem Git. O quadro pessoal é local ao navegador e a delegação abre um rascunho no Centro de chats para revisão. [Integração e limites](docs/RUST-PORT.md#central-de-projetos).

## Tarefas do BitBuddies

| ID | Trabalho | Estado | Notas |
| --- | --- | --- | --- |
| V2-CLAUDE-CODE-MACOS | Suportar sessões externas do Claude Code em macOS | Futuro | Implementar e verificar num Mac o encerramento e a retoma de uma sessão externa de teste. Validar a identidade do processo, a recusa de registos desatualizados e a continuação do mesmo histórico. |
| V2-SERVIDOR-REMOTO | Circuit · Aceder ao escritório de outra máquina e alojá-lo num servidor | Fase 1 implementada · Fases 2 e 3 verificadas em laboratório | O acesso de dono usa a conta Circuit ligada localmente, sem palavra-passe separada. Próximo ensaio no segundo PC com agentes reais. Piloto pessoal só com Codex. [Validações e próximos passos](#v2-servidor-remoto--escritório-remoto-e-alojado) |

## V2-SERVIDOR-REMOTO · Escritório remoto e alojado

- **Fase 1 · acesso remoto.** Acesso de dono com HTTPS ou túnel, previews estáticas e de servidor por proxy, links ligados ao navegador autenticado e ações de host adaptadas. O segundo Windows já confirmou ligação e login na LAN. Falta o dono repetir o fluxo completo de outra máquina por HTTPS e SSH, com agentes reais, terminal, ficheiros, Circuit e previews com atualização. A live 5847 mantém-se local.
- **Fase 2 · executores.** Piloto Codex com perfil próprio por executor, seleção de máquina, encaminhamento de chat, terminal, entregas e preview, e revogação por executor. O laboratório confirmou isolamento e falha sem redirecionamento. Falta a aceitação com dois executores reais e confirmação do consumo na conta correta. Claude Code e Antigravity continuam desligados no modo pessoal até a credencial do executor estar garantida em todos os caminhos.
- **Fase 3 · alojamento.** Contentores e estado separados, SSO com identidades de teste, Circuit privado e cópia/importação do estado e dos históricos Codex verificados em laboratório. Falta escolher servidor e fornecedor SSO, verificar com contas reais, migrar uma cópia real de ida e volta e medir duas builds representativas em paralelo.

[Guião do segundo computador](docs/RUST-PORT.md#ensaio-a-partir-de-outro-computador) · [Piloto alojado e limites](docs/ESCRITORIO-ALOJADO.md) · [Histórico, decisões e ensaios](docs/HISTORICO-PREVIEWS-E-ESCRITORIO-REMOTO.md#v2-servidor-remoto--escritório-remoto-e-alojado)
