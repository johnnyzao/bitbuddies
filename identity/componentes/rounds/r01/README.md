# BitBuddies · Componentes em movimento · R01

Ronda aprovada do item `V2-COMPONENTES-MOTION`. A Doca é contexto histórico da demonstração, com sessões fictícias e sem API, gravação, som ou efeitos no escritório. A [biblioteca](../index.html) distingue a demonstração dos controlos aplicados no cliente.

## Experimentar

Abre `index.html` diretamente ou, na raiz do BitBuddies, executa:

```powershell
python -m http.server 5877 --bind 127.0.0.1 --directory identity/componentes/rounds/r01
```

Na Doca, experimenta roda, toque, teclado, arrasto da pega e clique na calha. O filtro «À espera de resposta» produz uma lista curta e oculta a barra. O menu aceita setas, Home/End, Enter/Espaço, Escape e Tab. «Marcar como lido» não altera o estado da sessão e «Repor aviso» permite repetir. «Fixar Doca» apenas muda o estado da prévia.

Na mesa de motion, escolhe a família, arrasta a linha de tempo ou salta para uma fase. Podes pausar, repetir e abrandar. O inspetor não aciona a Doca. Os gestos mantêm o movimento ativo em Dia e Noite, independentemente da preferência do Windows.

## Contratos e timing desta proposta

| Família | Acontecimento | Movimento aprovado em R01 |
| --- | --- | --- |
| Barra de scroll | Agarrar, arrastar, largar | Face comprime 20% na largura e recupera em 80 ms. A pega e a lista seguem a posição real, sem interpolação adicional. |
| Dropdown | Abrir, focar, escolher, fechar | Entrada de 170 ms desde −5 px, com passagem a +1 px e assentamento. Saída de 110 ms. O foco e a escolha não aguardam o fim do efeito. |
| Botão / toggle | Premir, confirmar ou fixar | Pressão de 2 px em 65 ms e recuperação em 105 ms. A marca do toggle percorre a calha em 135 ms. |

Os controlos frequentes não usam partículas, luz de impacto ou som. A especificação e a amostra de timing estão em `motion-model.js`. Os eventos da Doca e a reprodução da mesa estão em `preview.js`. O CSS e os recursos necessários estão nesta pasta. O teste autónomo executa-se com `node --test motion-model.test.cjs`.

## Referências

- BitBuddies `identity/DESIGN.md` e `identity/componentes/README.md`, incluindo o Quadro de despacho e a pega de três ranhuras. O desenho desta pega usa CSS, sem copiar o sprite do estudo antigo.
- Quinas `docs/Identity/componentes/scroll-bar/README.md` e `docs/Identity/componentes/dropdowns/README.md` para comportamento e organização, sem usar os estilos ou o código do Quinas.
- Os ficheiros em `assets/` são cópias dos recursos de marca aprovados e das fontes locais do BitBuddies. As licenças OFL acompanham as fontes.
