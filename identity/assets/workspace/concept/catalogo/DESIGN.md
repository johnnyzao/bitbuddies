# Catálogo do escritório BitBuddies

O catálogo reúne a arte do **prédio antigo adaptado** no bairro português. O desenho das peças partilha a escala do interior e dos robôs. [Abrir catálogo](index.html) · [Direção do escritório](../../../../docs/design/ESCRITORIO.md)

## Grelha e materiais

- Desenhar à resolução nativa e rever a 1× no chão da divisão. Usar vizinho mais próximo na ampliação e preservar as áreas vazadas dos pés, cavaletes e travessas.
- A luz vem de cima e da esquerda. O tampo fica claro, a frente em tom médio e a aresta direita em sombra. Os brilhos de um píxel marcam materiais como o latão e o esmalte.
- A madeira de pinho, o calcário, a cal e o barro ligam o interior ao prédio. O tecido azul-cinza, as portadas verdes e o azulejo discreto dão cor sem competir com os robôs.
- Dar a cada peça uma silhueta e um detalhe que indiquem o uso. Deixar os papéis e a régua na mesa de revisão, as chávenas na copa e a fechadura na porta reaproveitada.

## Famílias

| Família | Peças |
| --- | --- |
| Mesas e balcões | Balcão da receção, secretária de cavaletes, mesa de revisão, mesa de apoio e mesa da copa |
| Assentos | Banco estofado e banco baixo |
| Arrumação e exposição | Gaveteira, estante, mostruário, quadro de amostras e armário da copa |
| Equipamento | Impressora e bancada da copa |
| Plantas | Vaso de barro |
| Revestimentos | Soalho, calcário do corredor e da receção, cerâmica, azulejo, tapete e passeio |
| Arquitetura | Parede de cal, janela com portadas, soleira e capacho |

As fichas incluem a nota de design e os tamanhos em uso. O PNG de um objeto tem uma margem de quatro píxeis para a sombra e as saliências. A origem da base no PNG está em `(4, 4)`. A base de colisão tem o tamanho indicado na ficha. As superfícies aproveitam toda a imagem e os limites de circulação arquitetónicos vêm da planta. [Manifesto dos PNGs](manifest.json) · [Inventário e amostras](inventory.js) · [Desenho das peças](pieces.js)

## Revisão de detalhe

O GPT-6.2 Astra desenhou as 25 fichas do catálogo. O utilizador aprovou primeiro o balcão, a secretária, a mesa de revisão, a gaveteira, a bancada da copa e a mesa de apoio. Numa segunda passagem, o Astra aplicou a mesma grelha e a mesma direção de luz aos nove tipos de objeto restantes e aos dez elementos de superfície e arquitetura. [Seis peças aprovadas](astra-pieces.js) · [Restantes objetos](astra-objects.js) · [Superfícies e arquitetura](astra-surfaces.js)

Os materiais distinguem-se à escala de jogo pelo perfil, pela luz e pelos encaixes. O banco tem almofadas costuradas e braços de pinho. O mostruário distingue madeira, azulejo, vidro e burel. As juntas e as lascas separam o calcário da cerâmica, e os nós do soalho aparecem com contraste baixo. A prévia do prédio antigo e os 33 PNGs usam as mesmas matrizes e rotinas de desenho.

No estudo «Escritório atual», a caixa do móvel é pintada em faixas a partir do perfil e da paleta BitBuddies.
