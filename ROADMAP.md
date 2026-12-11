# BitBuddies · Roadmap

Este roadmap acompanha o BitBuddies na pasta `bitbuddies`.

## Tarefas do BitBuddies

| ID | Trabalho | Estado | Notas |
| --- | --- | --- | --- |
| V2-DOTS-DISTRIBUICAO | Publicar a ligação do Dot para novas instalações | Aguarda decisão de alojamento | Alojar o serviço em HTTPS, configurar OAuth e submeter o plugin a revisão no ChatGPT. Após aprovação, publicar e testar com duas contas reais e duas instalações limpas. Confirmar que cada pessoa liga o seu Dot sem terminal, vê o seu próprio visual e recebe o resultado de um pedido no projeto certo. [Guia de publicação e verificação](docs/DOT-ONBOARDING.md) |
| V1.1.0 | Fazer a build do BitBuddies v1.1.0 | Por iniciar | A validação do Centro de chats na live 5847 está concluída. |
| V2-CLAUDE-CODE-MACOS | Suportar sessões externas do Claude Code em macOS | Futuro | Implementar e verificar num Mac o encerramento e a retoma de uma sessão externa de teste. Validar a identidade do processo, a recusa de registos desatualizados e a continuação do mesmo histórico. |
| V2-SERVIDOR-REMOTO | Circuit · Aceder ao escritório de outra máquina e alojá-lo num servidor | Fase 1 implementada · Fases 2 e 3 verificadas em laboratório | O acesso de dono usa a conta Circuit ligada localmente, sem palavra-passe separada. Próximo ensaio no segundo PC com agentes reais. Piloto pessoal só com Codex. [Validações e próximos passos](#v2-servidor-remoto--escritório-remoto-e-alojado) |

## V2-SERVIDOR-REMOTO · Escritório remoto e alojado

- **Fase 1 · acesso remoto.** Acesso de dono com HTTPS ou túnel, previews estáticas e de servidor por proxy, links ligados ao navegador autenticado e ações de host adaptadas. O segundo Windows já confirmou ligação e login na LAN. Falta o dono repetir o fluxo completo de outra máquina por HTTPS e SSH, com agentes reais, terminal, ficheiros, Circuit e previews com atualização. A live 5847 mantém-se local.
- **Fase 2 · executores.** Piloto Codex com perfil próprio por executor, seleção de máquina, encaminhamento de chat, terminal, entregas e preview, e revogação por executor. O laboratório confirmou isolamento e falha sem redirecionamento. Falta a aceitação com dois executores reais e confirmação do consumo na conta correta. Claude Code e Antigravity continuam desligados no modo pessoal até a credencial do executor estar garantida em todos os caminhos.
- **Fase 3 · alojamento.** Contentores e estado separados, SSO com identidades de teste, Circuit privado e cópia/importação do estado e dos históricos Codex verificados em laboratório. Falta escolher servidor e fornecedor SSO, verificar com contas reais, migrar uma cópia real de ida e volta e medir duas builds representativas em paralelo.

[Guião do segundo computador](docs/RUST-PORT.md#ensaio-a-partir-de-outro-computador) · [Piloto alojado e limites](docs/ESCRITORIO-ALOJADO.md) · [Histórico, decisões e ensaios](docs/HISTORICO-PREVIEWS-E-ESCRITORIO-REMOTO.md#v2-servidor-remoto--escritório-remoto-e-alojado)
