# BitBuddies · Roadmap

Este roadmap acompanha o BitBuddies na pasta `bitbuddies`.

> [!IMPORTANT]
> **Em destaque · Dots no BitBuddies.** O Salazar tem um posto fixo junto à entrada. Recebe o novo agente na Receção e entrega-lhe o pedido, antes de o agente seguir para a sala do projeto. Está afixado no topo do Circuito de bits. [Contexto da integração](docs/DOTS.md#dot--escritório-na-live)

> [!NOTE]
> **README em dia.** Quando uma tarefa altera algo que o [README](README.md) descreve ou mostra (texto, tabelas ou capturas), a tarefa só fica concluída depois de o README ser atualizado. Por exemplo, se a aparência da Sala ou da Central de Inteligência mudar, substituir a captura `docs/images/readme/inteligencia.png` e rever a descrição da secção «Sala de Inteligência».

## Tarefas do BitBuddies

| ID | Trabalho | Estado | Notas |
| --- | --- | --- | --- |
| V2-TESTE-DOT-ROADMAP | [TESTE] Confirmar a edição do roadmap pelo Salazar | Validado pelo Salazar | Entrada fictícia para testar a edição pelo Dot; sem trabalho de implementação. |
| V2-DOTS | Integrar o Salazar no escritório | Personagem e entrega no escritório local (5847) · falta repetir a partir do telemóvel | O Salazar fica na entrada, sinaliza o pedido e entrega-o ao novo Codex na Receção. O Circuito de bits fixa-o no topo e agrupa abaixo as sessões e subagentes ligados. O painel do agente e o Histórico mantêm a indicação de origem. A conversa centrada continua em mock. [Especificação e provas](docs/DOTS.md#dot--escritório-na-live) |
| V2-DOTS-PERSONALIZACAO | Estudar o acesso, a ligação e a personalização do Dot no escritório | Estudo concluído · implementação por fazer | Direção recomendada: atalho na barra, configuração nas Definições e Receção para a personagem. Reutilizar peças e o render do Camarim sem gravar no perfil do jogador do Circuito. Manter a aparência independente da ligação e o Salazar como opção. [Estudo](docs/DOTS.md#acesso-ligação-e-personalização-do-dot) |
| V2-DOTS-DISTRIBUICAO | Facilitar a ligação do Dot para quem usa o BitBuddies | Direção definida · hostname fixo por configurar | Para uso pessoal, substituir o quick tunnel por um túnel com hostname fixo. Para distribuição, reservar o plugin público com emparelhamento no escritório para uma fase própria. [Decisão de distribuição](docs/DOTS.md#dot--escritório-na-live) |
| V2-DOTS-COAUTORIA | Creditar o Dot como coautor do trabalho que pediu | Consulta explícita implementada e verificada | `dot:link -- --coauthor` devolve o trailer só para uma sessão com vínculo registado. Confirmado com uma sessão real do Salazar e recusado para uma sessão normal. Sem hook global, alterações ao autor Git ou commits automáticos. |
| V2-CHAT-PREVIEW-LIVE | Pré-visualização web interativa no Centro de chats | Base entregue e verificada na live 5847 | HMR, HTML estático, pedidos de alteração e comparação manual já funcionam. Restam o URL elegível, o diagnóstico de compilação e evoluções de revisão. [Estado e próximos passos](#v2-chat-preview-live--pré-visualização-web-interativa) |
| V1.1.0 | Fazer a build do BitBuddies v1.1.0 | Por iniciar | A validação do Centro de chats na live 5847 está concluída. |
| V2-CLAUDE-CODE-MACOS | Suportar sessões externas do Claude Code em macOS | Futuro | Implementar e verificar num Mac o encerramento e a retoma de uma sessão externa de teste. Validar a identidade do processo, a recusa de registos desatualizados e a continuação do mesmo histórico. |
| V2-SERVIDOR-REMOTO | Usar o escritório de outra máquina e alojá-lo num servidor | Fase 1 implementada · Fases 2 e 3 verificadas em laboratório | Próximo ensaio no segundo PC com agentes reais. Piloto pessoal só com Codex. [Validações e próximos passos](#v2-servidor-remoto--escritório-remoto-e-alojado) |

## V2-CHAT-PREVIEW-LIVE · Pré-visualização web interativa

**Base entregue.** A preview publicada pelo agente abre pelo cartão no Centro de chats, ligada ao projeto e à sessão. O painel aceita páginas interativas, servidores de desenvolvimento com HMR e cópias estáticas com CSS, imagens e JavaScript relativos, sem servidor do projeto. Republicar a cópia atualiza a preview aberta. A Sala de Revisão já abre entregas web, compila Sass quando referenciado no HTML e aceita builds publicados pelo agente.

**Verificado na live 5847.** O Chrome abriu a página pelo proxy real, marcou um elemento HTML e uma área de canvas, conservou rascunhos na troca de sessão e juntou as marcações num só pedido para a sessão certa, com entrega simulada. Passaram também a retirada de uma captura antes do envio, os ajustes reversíveis e a comparação manual por sobreposição e píxeis. O ensaio anterior em Vite confirmou HMR sem perda de estado e a indicação de indisponibilidade quando o servidor para.

- **Por concluir.** Permitir colar um URL elegível e apresentar no painel um erro de compilação quando existir um diagnóstico fiável. Os overlays do servidor de desenvolvimento continuam a aparecer na própria página.
- **Histórico de revisão.** A comparação manual está entregue. Já há código local para guardar capturas manualmente neste navegador por projeto, sessão e preview, mas ainda não está na live 5847. Isto não inclui captura automática, recuperação de marcações depois de recarregar ou ligar uma revisão escolhida à TV.
- **Evoluções separadas.** Separadores por conversa, tamanhos de ecrã de teste, controlo partilhado e navegador para outras origens ficam fora da entrega base.

[Histórico, decisões e ensaios](docs/HISTORICO-PREVIEWS-E-ESCRITORIO-REMOTO.md#v2-chat-preview-live--pré-visualização-web-interativa) · [Operação das previews](docs/RUST-PORT.md#integrações-opcionais)

## V2-SERVIDOR-REMOTO · Escritório remoto e alojado

- **Fase 1 · acesso remoto.** Acesso de dono com HTTPS ou túnel, previews estáticas e de servidor por proxy, links ligados ao navegador autenticado e ações de host adaptadas. O segundo Windows já confirmou ligação e login na LAN. Falta o dono repetir o fluxo completo de outra máquina por HTTPS e SSH, com agentes reais, terminal, ficheiros, Circuit e previews com atualização. A live 5847 mantém-se local.
- **Fase 2 · executores.** Piloto Codex com perfil próprio por executor, seleção de máquina, encaminhamento de chat, terminal, entregas e preview, e revogação por executor. O laboratório confirmou isolamento e falha sem redirecionamento. Falta a aceitação com dois executores reais e confirmação do consumo na conta correta. Claude Code e Antigravity continuam desligados no modo pessoal até a credencial do executor estar garantida em todos os caminhos.
- **Fase 3 · alojamento.** Contentores e estado separados, SSO com identidades de teste, Circuit privado e cópia/importação do estado e dos históricos Codex verificados em laboratório. Falta escolher servidor e fornecedor SSO, verificar com contas reais, migrar uma cópia real de ida e volta e medir duas builds representativas em paralelo.

[Guião do segundo computador](docs/RUST-PORT.md#ensaio-a-partir-de-outro-computador) · [Piloto alojado e limites](docs/ESCRITORIO-ALOJADO.md) · [Histórico, decisões e ensaios](docs/HISTORICO-PREVIEWS-E-ESCRITORIO-REMOTO.md#v2-servidor-remoto--escritório-remoto-e-alojado)

## External

Tarefas de outros projetos, sem alterações previstas no BitBuddies.

| ID | Trabalho | Estado | Notas |
| --- | --- | --- | --- |
| EXT-SKILLS-PARTILHADAS | Partilhar as skills próprias entre Claude Code, Codex e Antigravity (`agy`) | Concluído · verificado nos três agentes locais | 34 skills próprias em `~/.agents/skills/`. Codex e `agy` descobrem a fonte comum diretamente e o Claude Code usa ligações NTFS. As adaptações ficaram na fonte comum e os plugins mantiveram-se separados. Os três motores listaram o mesmo catálogo sem duplicados e invocaram a mesma skill de teste. Inventário e manutenção em `~/.agents/skills-catalog.md`. Sem alterações ao produto BitBuddies. |
| EXT-VIDEO-FUNNY-MOMENTS | Testar faster-whisper e DeepFilterNet nos funny moments do Johnny | Por fazer | Escolher um excerto em PT-PT com duas pessoas e som de jogo. Reaproveitar o faster-whisper do VoiceStudio e comparar com o fluxo atual o tempo até ter legendas utilizáveis. Se houver uma faixa de microfone separada, comparar o áudio original com DeepFilterNet e confirmar que a fala e as reações continuam naturais. Só testar WhisperX se o alinhamento ou a distinção de falantes ainda der trabalho. Manter a seleção dos cortes e o timing da piada manuais. [Publicação original](https://x.com/0xnicc0/status/2129576707933749582?s=19) |
| EXT-MOTION-TEASER | Rever a skill `/motion-teaser` do Claude Code | Encerrado no BitBuddies · fora de âmbito | A primeira demo de 12 s do Quinas, «Juntos, fazemos história.», teve feedback positivo. A revisão continua fora deste roadmap: testar a passagem do logótipo para o traço com uma segunda marca e confirmar a entrega de prévia navegável, fonte editável e MP4 com o renderer de `motion-design-docs`. [Referência visual](https://www.tiktok.com/@_rx1_18/video/7714895841546292510) |
