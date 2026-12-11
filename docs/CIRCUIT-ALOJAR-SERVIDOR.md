# Circuit · Alojar servidor

Em **Entrar no Circuit → Alojar servidor**, o BitBuddies abre a página do anfitrião neste computador. Escolhe **Abrir servidor neste PC**, entra com Google e dá um nome à rua. A rua corre nesse computador, que tem de ficar ligado para receber convidados. **Parar servidor** invalida o convite e encerra essa rua, sem parar as outras. Reabrir gera um convite novo.

Quem recebe o convite só abre o link no browser e entra com Google. Escolhe um nome de Circuit uma vez. A mesma conta, o visual e o guarda-roupa acompanham a pessoa entre anfitriões. Cada anfitrião mantém as moradas e processa movimentos e presença da própria rua. A autoridade comum guarda identidade e convites e encaminha tráfego de rua por uma ligação iniciada pelo anfitrião. O anfitrião só recebe ID, nome e visual. Não recebe sessão Google, cookies de conta, e-mail ou guarda-roupa. Uma conta de um Circuit independente antigo não é importada automaticamente.

Não há comandos, aplicações, certificados ou configuração de router para os convidados. O serviço de rua não oferece escritórios privados, terminais, ficheiros, conversas ou agentes. O acesso remoto ao próprio escritório é outro produto.

## Preparar a autoridade uma vez

1. Escolhe uma origem HTTPS estável dedicada ao Circuit. No projeto Google OAuth, cria ou seleciona um cliente **Aplicação web** e regista exatamente `https://<origem>/circuit/google/` nas URIs de redirecionamento autorizadas. Uma app em testes externos só pode aceitar as contas admitidas pelo projeto Google. A instalação habitual não precisa de credenciais Google no browser.
2. Na máquina do serviço, define `BITBUDDIES_CIRCUIT_HUB_ORIGIN`, `BITBUDDIES_CIRCUIT_GOOGLE_CLIENT_ID` e `BITBUDDIES_CIRCUIT_GOOGLE_CLIENT_SECRET` num ficheiro de ambiente privado, fora do Git. A origem não leva caminho nem barra final. Não uses o ficheiro de dados de uma autoridade antiga como volume do serviço web. O login web usa somente Google, sem remetente de e-mail.
3. Arranca `docker compose --env-file <ficheiro-privado> -f hosting/compose.circuit-web.yml up -d --build`. Expõe a porta interna indicada pelo Compose (por omissão `127.0.0.1:5920`) através de um proxy ou túnel HTTPS. O proxy deve preservar o cabeçalho `Host` da origem pública. Não encaminhes as portas do escritório. O serviço não deriva o callback de cabeçalhos encaminhados. Em `GET /health`, espera `{"ok":true,"service":"circuit-web-host"}`.
## Preparar um computador anfitrião

1. Numa instalação nova, `npm run docker:up` instala e inicia o alojador local, liga-o ao portal Circuit predefinido e ativa o botão no BitBuddies. O alojador escuta no loopback, usa uma ligação de saída e dispensa a chave Google. Para usar outro portal, define `BITBUDDIES_CIRCUIT_RELAY_ORIGIN` com a origem HTTPS. `BITBUDDIES_CIRCUIT_LOCAL_HOST=0` desativa a instalação do alojador. Uma instalação antiga com `BITBUDDIES_CIRCUIT_LOCAL_HOST=1` e sem origem definida continua a usar o alojador que já corre no computador. Sem Docker, o alojador também pode correr com `node circuit/local-street-host.mjs`, a origem do portal e `BITBUDDIES_CIRCUIT_LOCAL_STREETS` a apontar para uma pasta de dados local.
2. **Alojar servidor** abre o alojador deste PC. Para entrar, abre diretamente o convite recebido ou usa **Entrar por convite**. A partir do BitBuddies podes levar o visual e os conjuntos locais e guardá-los numa conta que ainda não tenha boneco. As contas com visual guardado mantêm o visual da conta.

A distribuição usa `https://bitbuddies-circuit.tail7bcfd5.ts.net` como portal comum. Os anfitriões ligam-se a essa origem sem abrir um túnel próprio. Os convidados entram pelo browser.
3. O anfitrião confirma a abertura local, autentica-se no portal e usa o convite obtido. O agente local abre as ligações de saída ao relay, sem portas no router. Um servidor dedicado usa o mesmo agente e volume, com gestão local por parte do operador.

O volume central `circuit-web-state` guarda contas e registo dos convites. O volume de cada anfitrião `circuit-local-state` guarda as suas moradas. A presença só vive na memória do anfitrião. O portal não consegue continuar uma rua se a máquina desligar. Uma saída normal encerra o convite imediatamente. Uma falha de ligação é detetada pela expiração da ligação. Se o relay reiniciar, abre novamente a rua no anfitrião para emitir um convite novo. Faz cópias dos volumes com os serviços parados e não partilhes um volume entre dois processos em escrita.

O `/health` confirma o processo, não a aceitação do callback na Google. Antes de disponibilizar fora de um piloto, valida autenticação real com duas contas e configura limites de tráfego na entrada pública de acordo com o uso esperado.

## Piloto pessoal sem comprar domínio

Usa uma máquina tua sempre ligada durante o ensaio. Um Tailscale Funnel dá-lhe um endereço público HTTPS estável do tipo `https://<máquina>.<rede>.ts.net`. O operador instala e autentica o ponto de entrada uma vez. Os convidados não instalam ou autenticam o Tailscale. O registo Google usa o endereço público completo e a rota `/circuit/google/`.

Publica só o portal Circuit. No piloto local, o Funnel encaminha unicamente para a porta `5920`. O anfitrião abre `http://127.0.0.1:5921/` no seu próprio PC e partilha o convite HTTPS obtido. Nunca encaminhes para a porta `5921` nem para a live `5847`. Os pedidos públicos a `/api/snapshot`, `/api/remote/login` e `/api/previews` devem devolver `404`. Este percurso não ativa a rua oficial nem publica o escritório. Se desligar o PC que faz de ponto de entrada, os convites deixam de responder enquanto estiver desligado.

Um Cloudflare Quick Tunnel permite verificar a ligação HTTPS temporária sem domínio. O URL muda ao reiniciar, por isso o teste de autenticação Google e os convites do piloto usam o endereço estável.

## Verificação

`node --test circuit/web-host.test.mjs circuit/accounts.test.mjs circuit/google.test.mjs circuit/service.test.mjs circuit/protocol.test.mjs` cobre o fluxo OAuth com um emissor simulado, duas ligações de anfitrião com volumes próprios, ausência de um mundo no relay, encerramento ao perder a ligação, perfil em duas ruas, isolamento de presença, revogação de convites, logout e recusa de origens e hosts diferentes. Usa `BITBUDDIES_FIXTURE_CHROME=1` para repetir o fluxo pelo Chrome.

Para a aceitação pública, abre o convite num PC fora da rede do anfitrião e num perfil de browser limpo. Regista a segunda conta com Google, define uma cor no boneco, entra na primeira rua, abre o convite para a segunda e confirma que a mesma conta e o mesmo visual aparecem sem novo registo. Para a primeira rua e confirma que o convite antigo deixa de funcionar, sem afetar a segunda. Este teste exige uma origem HTTPS e um cliente Google com o callback público registado.

No ensaio público de 11 de dezembro de 2026, o Cloudflare Quick Tunnel serviu a página de teste e foi removido após a prova. O endereço estável via Funnel aceitou o callback Google. Duas contas Google reais apareceram na mesma rua e o registo das duas moradas ficou no anfitrião. O relay não guardou moradas. As rotas do escritório e da rua oficial devolveram `404` no endereço público. A troca entre duas ruas com o mesmo visual e a revogação de um convite sem afetar outra rua foram testadas em laboratório.
