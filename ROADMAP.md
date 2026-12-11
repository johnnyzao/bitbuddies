# BitBuddies · Roadmap

Este roadmap acompanha o BitBuddies na pasta `bitbuddies`.

## Tarefas do BitBuddies

| ID | Trabalho | Estado | Notas |
| --- | --- | --- | --- |
| V2-DOTS-DISTRIBUICAO | Publicar a ligação do Dot para novas instalações | Aguarda decisão de alojamento | Alojar o serviço em HTTPS, configurar OAuth e submeter o plugin a revisão no ChatGPT. Após aprovação, publicar e testar com duas contas reais e duas instalações limpas. Confirmar que cada pessoa liga o seu Dot sem terminal, vê o seu próprio visual e recebe o resultado de um pedido no projeto certo. [Guia de publicação e verificação](docs/DOT-ONBOARDING.md) |
| V2-CHAT-PREVIEW-LIVE | Pré-visualização web interativa no Centro de chats | Concluído e verificado na live 5847 | HMR, HTML estático, pedidos de alteração, comparação com histórico manual, abertura por URL elegível e diagnóstico de compilação do Vite. [Entrega e validações](#v2-chat-preview-live--pré-visualização-web-interativa) |
| V1.1.0 | Fazer a build do BitBuddies v1.1.0 | Por iniciar | A validação do Centro de chats na live 5847 está concluída. |
| V2-CLAUDE-CODE-MACOS | Suportar sessões externas do Claude Code em macOS | Futuro | Implementar e verificar num Mac o encerramento e a retoma de uma sessão externa de teste. Validar a identidade do processo, a recusa de registos desatualizados e a continuação do mesmo histórico. |
| V2-SERVIDOR-REMOTO | Usar o escritório de outra máquina e alojá-lo num servidor | Fase 1 implementada · Fases 2 e 3 verificadas em laboratório | Próximo ensaio no segundo PC com agentes reais. Piloto pessoal só com Codex. [Validações e próximos passos](#v2-servidor-remoto--escritório-remoto-e-alojado) |

## V2-CHAT-PREVIEW-LIVE · Pré-visualização web interativa

**Base entregue.** A preview publicada pelo agente abre pelo cartão no Centro de chats, ligada ao projeto e à sessão. O painel aceita páginas interativas, servidores de desenvolvimento com HMR e cópias estáticas com CSS, imagens e JavaScript relativos, sem servidor do projeto. Republicar a cópia atualiza a preview aberta. A Sala de Revisão já abre entregas web, compila Sass quando referenciado no HTML e aceita builds publicados pelo agente.

**Verificado na live 5847.** O Chrome abriu a página pelo proxy real, marcou um elemento HTML e uma área de canvas, conservou rascunhos na troca de sessão e juntou as marcações num só pedido para a sessão certa, com entrega simulada. Passaram também a retirada de uma captura antes do envio, os ajustes reversíveis e a comparação manual por sobreposição e píxeis. O ensaio anterior em Vite confirmou HMR sem perda de estado e a indicação de indisponibilidade quando o servidor para.

- **Abertura por URL.** O Centro de chats abre um endereço já registado na conversa, mantendo a rota, os parâmetros e o fragmento. O Chrome confirmou a abertura pelo proxy e a recusa de um endereço externo ou registado noutra sessão.
- **Diagnóstico de compilação.** O painel mostra um erro de compilação quando o Vite fornece um diagnóstico e não substitui o overlay da página. Na live, corrigir um erro real fez desaparecer o diagnóstico por HMR sem perder o estado da página. Parar o servidor mostrou «Indisponível».
- **Histórico de revisão.** As capturas guardadas manualmente neste navegador são separadas por projeto, sessão e preview. O Chrome guardou duas capturas, recarregou o Centro de chats e voltou a compará-las por píxeis.
- **Evoluções separadas.** Captura automática, recuperação de marcações depois de recarregar, ligação de uma revisão à TV, separadores por conversa, tamanhos de ecrã de teste, controlo partilhado e navegação noutras origens ficam fora desta entrega.

[Histórico, decisões e ensaios](docs/HISTORICO-PREVIEWS-E-ESCRITORIO-REMOTO.md#v2-chat-preview-live--pré-visualização-web-interativa) · [Operação das previews](docs/RUST-PORT.md#integrações-opcionais)

## V2-SERVIDOR-REMOTO · Escritório remoto e alojado

- **Fase 1 · acesso remoto.** Acesso de dono com HTTPS ou túnel, previews estáticas e de servidor por proxy, links ligados ao navegador autenticado e ações de host adaptadas. O segundo Windows já confirmou ligação e login na LAN. Falta o dono repetir o fluxo completo de outra máquina por HTTPS e SSH, com agentes reais, terminal, ficheiros, Circuit e previews com atualização. A live 5847 mantém-se local.
- **Fase 2 · executores.** Piloto Codex com perfil próprio por executor, seleção de máquina, encaminhamento de chat, terminal, entregas e preview, e revogação por executor. O laboratório confirmou isolamento e falha sem redirecionamento. Falta a aceitação com dois executores reais e confirmação do consumo na conta correta. Claude Code e Antigravity continuam desligados no modo pessoal até a credencial do executor estar garantida em todos os caminhos.
- **Fase 3 · alojamento.** Contentores e estado separados, SSO com identidades de teste, Circuit privado e cópia/importação do estado e dos históricos Codex verificados em laboratório. Falta escolher servidor e fornecedor SSO, verificar com contas reais, migrar uma cópia real de ida e volta e medir duas builds representativas em paralelo.

[Guião do segundo computador](docs/RUST-PORT.md#ensaio-a-partir-de-outro-computador) · [Piloto alojado e limites](docs/ESCRITORIO-ALOJADO.md) · [Histórico, decisões e ensaios](docs/HISTORICO-PREVIEWS-E-ESCRITORIO-REMOTO.md#v2-servidor-remoto--escritório-remoto-e-alojado)
