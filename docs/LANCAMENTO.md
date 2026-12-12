# Lançamento do BitBuddies

Estado do ciclo 3 · ensaio local. Os endereços públicos abaixo descrevem o destino depois de publicar. A publicação do site, a distribuição do escritório e a atualização do Circuit são operações separadas.

## Mensagem e demonstração

Conservar a abertura «Os teus agentes de Claude, Codex e Antigravity ganharam um escritório» e «Dois bits, um beat.». A demonstração deve responder à pergunta que surge a seguir. Quando volto ao computador, onde preciso de intervir?

**Texto para divulgação em português**

> Os teus agentes de Claude, Codex e Antigravity ganharam um escritório. Abre cinco sessões simuladas, descobre quem está à tua espera e recusa um pedido. O recibo mostra o que aconteceu. Experimenta no navegador, sem conta nem instalação. [Abrir a demo](https://johnnyzao.github.io/bitbuddies/demo/?mock=1&sessions=5&seed=9&via=site&lang=pt)

**English announcement**

> Your Claude, Codex and Antigravity agents just got an office. Explore five simulated sessions, find the agent waiting for you and decline a request. Check the receipt to see what happened. [Try it in your browser](https://johnnyzao.github.io/bitbuddies/demo/?mock=1&sessions=5&seed=9&via=site&lang=en). No account or installation needed.

**Guião para 30 segundos** · Mostrar o escritório com cinco sessões. Abrir o aviso de decisão simulada, ler em voz alta o projeto e a ação, recusar com o motivo «Confirma primeiro a pasta do projeto» e mostrar o recibo. Terminar em «Liga o teu primeiro agente». Se o simulador já mudou de estado, reabrir a ligação. Deixar visível a indicação de simulação durante toda a gravação.

Na instalação real, o núcleo local é gratuito. A pessoa instala e configura um motor, que pode contactar o respetivo fornecedor e ter custos próprios. A demonstração pública usa dados simulados. A continuidade exige um anfitrião ligado, configuração de acesso remoto e autenticação. Um convite para a rua não dá acesso ao escritório privado.

## Verificação antes de anunciar

- [ ] Executar `npm ci`, `npm run typecheck`, `npm run i18n:check`, `npm test`, `cargo check --locked --workspace` e `cargo test --locked --workspace -- remote::`.
- [ ] Reproduzir o build de [.github/workflows/pages.yml](../.github/workflows/pages.yml). Depois de montar o diretório, executar `node --test scripts/launch.test.mjs` com `PAGES_ARTIFACT=_site`. Para uma compilação local isolada, usar `DEMO_BUILD` com a pasta da demo compilada e o site em `website/`.
- [ ] Verificar PT e EN, computador e ecrã estreito, em navegação privada. Conferir título e ícones originais, Experimentar, decisão, recibo, guia, regresso e GitHub. Abrir também a instalação direta sem oferta. Confirmar que a demo estática não depende de um servidor de agentes.
- [ ] Numa máquina limpa, seguir cada guia que será anunciado. Ligar uma sessão real própria e verificar a primeira resposta no motor. Anotar tempo e ajuda necessária.
- [ ] Executar o ensaio físico abaixo antes de promover continuidade. Confirmar que a versão instalada contém o botão para copiar a ligação.
- [ ] Rever o conjunto de alterações a publicar. Um envio para `main` com alterações em `website/**` aciona Pages. Verificar os endereços públicos depois do deploy e só então divulgar. Publicar a entrada do Circuit depois de o destino estar funcional.
- [ ] Perante uma falha de privacidade, decisão na sessão errada ou acesso depois da revogação, interromper o ensaio e desativar o acesso remoto. Suspender convites e repor a última versão verificada do componente afetado.

## Continuidade em dois dispositivos

O teste Rust `owner_browser_decides_once_and_local_office_keeps_the_receipt_after_logout` usa dois clientes no mesmo ambiente. Cobre a decisão remota única, o conflito da repetição, o fim da sessão e o recibo local. Falta comprovar o trajeto físico, incluindo autenticação, rede e retoma.

1. No PC de origem, criar uma tarefa inofensiva num projeto descartável e deixar um pedido compatível pendente. Manter um segundo projeto aberto para detetar confusões. Registar o tempo de preparação separado do tempo de resposta.
2. Ativar o acesso remoto configurado e copiar a ligação privada para um segundo aparelho do mesmo titular. Abrir noutra rede e autenticar com a conta associada. Confirmar que se reconhecem projeto, sessão e ação antes de responder.
3. Recusar no segundo aparelho e observar o recibo no primeiro e o efeito no motor. Tentar responder pelo cartão antigo. Deve haver apenas uma decisão. Interromper e retomar a rede, sem repetir o pedido.
4. Sair da sessão remota e confirmar que o conteúdo protegido exige nova autenticação. Voltar a entrar, desativar o acesso na origem e verificar que o endereço desaparece e os navegadores remotos perdem acesso. Confirmar que o trabalho local continua disponível.
5. Conservar apenas resultado por etapa, tipo de dispositivo, duração e indicação de ajuda. Apagar o projeto descartável do ensaio. Nunca registar o endereço privado.

## Aquisição e regresso

Comparar o [site direto](https://johnnyzao.github.io/bitbuddies/?via=site&lang=pt) e a [entrada do Circuit](https://johnnyzao.github.io/bitbuddies/?via=circuit&lang=pt). O rodapé da conta do Circuit aponta para a segunda ligação. O parâmetro `via` identifica o percurso declarado e pode ser alterado. O site não conta visitas ou instalações. Para medir aquisição, convidar grupos comparáveis com consentimento, registar manualmente o denominador de convidados por origem e observar a mesma tarefa. Separar convites de visitas espontâneas e distinguir uma etapa observada de uma resposta declarada.

| Origem | Convidados | Abriram | Viram recibo | Instalaram | Ligaram agente | Avançaram | Regressaram com avanço |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Site | — | — | — | — | — | — | — |
| Circuit | — | — | — | — | — | — | — |

Um avanço exige uma ação numa sessão real própria e evidência posterior do motor no mesmo trabalho até 30 minutos depois. Excluir cliques, login, demo e recibos sem consequência observada. Marcar casos duvidosos como não verificáveis. Acompanhar a percentagem de convidados com avanço em dois dias distintos, pelo menos um entre D8 e D14. Reportar em separado quem precisou de ajuda. Só ampliar o Circuit se trouxer utilizadores que regressem. Uma diferença entre canais com públicos distintos é descritiva.

## Ensaio de preço por convite

Adicionar um único valor de `pilot` à ligação do site e conservar a origem. Por exemplo, `?lang=pt&via=circuit&pilot=9`. O guia mostra uma proposta opcional. A pessoa indica a etapa alcançada, aceita propor uma data ou recusa e prepara uma resposta que pode copiar. Nada é enviado automaticamente. Sem cartão, reserva, pagamento ou promessa de serviço.

| Convite | Participantes | Decisão proposta |
| --- | --- | --- |
| `pilot=9` ou `pilot=15` · acesso gerido por mês | 10 utilizadores habituais de dois dispositivos por preço, distribuídos de forma equilibrada por origem | Exigir pelo menos 3 compromissos com preço e data num grupo, confirmar uso real e estimar custo de tráfego e suporte antes de investir em cobrança. |
| `pilot=39` · instalação assistida uma vez | 10 pessoas interessadas em ajuda para instalar | Se ninguém marcar, parar. Havendo procura, medir o tempo de uma instalação acompanhada antes de automatizar. |

Contar apenas respostas comunicadas voluntariamente e confirmadas com o facilitador. Uma cópia para a área de transferência não conta. Distinguir recusa de ausência de resposta. A amostra serve para decidir se vale a pena continuar a testar. Não estima o preço ótimo.

Com consentimento, usar apenas código aleatório, origem, oferta, dia relativo, etapa, ajuda e resultado. Separar contactos e datas de marcação das métricas. Excluir mensagens, nomes, caminhos, ficheiros, identificadores reais e credenciais. Permitir desistência e apagar registos individuais até 30 dias depois da análise.
