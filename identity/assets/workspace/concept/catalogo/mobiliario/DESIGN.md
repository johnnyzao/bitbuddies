# Coleção de mobiliário BitBuddies

[Prévia navegável](./) · [Catálogo BitBuddies](catalog-data.js) · [Manifesto de PNGs](manifest.json)

## Direção artística

O GPT-6.2 Astra desenhou os 46 tipos diretamente nos dois módulos Canvas. O pedido de desenho foi manter a perspetiva e a escala do prédio antigo, distinguir pinho, pedra, vidro, cerâmica, metal e têxtil com grupos curtos de cor e dar expressão às peças com detalhes legíveis a 1×. A luz entra do alto à esquerda e as sombras dos módulos de chão mantêm o contacto com o pavimento. [Escritório e plantas](../mobiliario-astra-escritorio.js) · [Copa, sala, receção e sanitários](../mobiliario-astra-comum.js)

- As secretárias combinam veios de madeira, metal pouco saturado e acessórios discretos. Os seis pormenores de frente e os quatro de costas mudam o conteúdo do tampo dentro de cada acabamento.
- Os módulos da copa partilham uma largura nativa de 32 px para se poderem encostar no mesmo alinhamento. O ciclo do café aparece nas duas posições de repouso e serviço.
- O balcão reaproveita o desenho de uma porta almofadada. A campainha, o livro de entradas e a bandeja de chaves distinguem-no de uma mesa de trabalho.
- O elevador tem cinco aberturas. A cabine sanitária tem duas imagens e o interruptor muda de leitura na própria peça. Sofás, poltronas e cadeiras de café têm as orientações do inventário.

## Grelha e exportação

A prévia usa os materiais do prédio antigo e o robô aprovado de 26 × 28 px. É uma amostra modular da escala para cada versão. A grelha de desenho é de 1 px e a prévia fornece ampliações inteiras. A base do PNG usa uma margem nominal de quatro píxeis. O manifesto indica a caixa nativa, os limites efetivamente pintados e a âncora. A âncora de chão fica no meio da base nominal e a de parede no meio do bordo superior. A planta de destino define deslocações e colisões.

Os valores internos `variant`, `state` e `seed` identificam as edições dos modelos BitBuddies. `state` e `seed` começam em zero e o seletor Pormenor começa em um. O gerador de especificações enumera os mesmos 137 PNGs que a interface mostra. [Gerador de desenhos e especificações](collection.js)

## Origem

O catálogo atual foi descrito a partir dos modelos BitBuddies e das edições já exportadas. Os nomes internos e os parâmetros das ligações mantêm-se para que os endereços e os PNGs anteriores continuem a funcionar.
