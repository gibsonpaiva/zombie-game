# Revisão: segunda rodada do fogo (poça de luz, bola de fogo, rajada, gotas)

Revisão somente leitura de `fire.js`, `render3d/fx3d.js`, `effects.js`, `jetfx.js`, `game.js`, `render3d/actors3d.js` e `destruction.js`. Nada foi executado no navegador (regra do usuário). Todos os arquivos passam em `node --input-type=module --check`. Não há `git` na pasta, então não foi possível ver o diff; o estado anterior foi comparado com o SPEC/CHANGELOG.

O fogo novo troca os quadrados do Fx3D por um shader com quatro formas (língua, poça de luz no chão, bola de fogo, quadrado/redondo), acrescenta rajada de vento, inclinação pela velocidade, gotas de fogo que viram poças de chama e chamas nas pedras da granada. O GLSL está sintaticamente correto (ordem das funções, `float` vs `int`, nomes de varyings e uniforms, `aFx` com 4 componentes em todos os pontos), e nenhuma regra de jogo mudou (dano, queimadura de 3 s a 10/s, alcance e cone da torreta, rastro e ignição do jetpack estão iguais ao `config.js`). O problema principal é que a poça de luz no chão provavelmente não aparece: o quad é desenhado com a face virada ao contrário e o material só desenha a face da frente.

Watch for: (1) **poça de luz no chão culada pelo material** (confirmado por leitura, `fx3d.js:46` e `:128`); (2) fase `ph` grande em `burningZombies` pode cintilar as fagulhas no shader (possível); (3) corpo do zumbi escurece e volta ao normal de uma vez ao fim da queimadura (confirmado, `actors3d.js:754`); (4) fogo das pedras da granada ignora o menu Partículas (confirmado, `destruction.js:269-270`).

**Verdict**: NEEDS_CHANGES

## High-level view

O shader dos quads foi estendido sem quebrar o contrato com o JS: os atributos e uniforms batem entre vértice, fragmento e `QuadBatch`, e as funções de `FIRE_GLSL` vêm antes do `main`. Não encontrei nada que impeça a compilação. O único erro de GLSL possível é de comportamento, não de sintaxe.

A poça de luz achatada (modo 3) é o item que não funciona como escrito. O quad deita no plano XZ com `position.y` indo para +Z, que na câmera olhando para o norte aponta para baixo na tela. Isso inverte o sentido dos vértices, e como o `ShaderMaterial` dos quads não define `side`, a face é descartada. As poças dos zumbis queimando, do jato da torreta e dos clarões com `flick` ficam invisíveis.

A simulação de partículas respeita os limites (1800 partículas, 380 bolotas, 6000 quads aditivos) e todos os estados novos são zerados em `Effects.clear()` e `Destruction.reset()`. As exceções são visuais: o fogo das pedras da granada não passa por `fx.count()`, e o escurecimento do zumbi queimado tem um salto no fim.

Imports e exports entre os módulos estão coerentes e `fire.js` não importa ninguém, então não há ciclo. SPEC, README e CHANGELOG não descrevem a segunda rodada e têm dois números defasados.

<details>
<summary>Issues (10)</summary>

1. **Poça de luz no chão culada (alto, confirmado)** — em `fx3d.js:46` use `-position.y * s` no deslocamento em Z (preserva o sentido dos vértices) ou ponha `side: THREE.DoubleSide` no material em `fx3d.js:128`.
2. **Fase `ph` grande nos zumbis queimando (médio, possível)** — `fx3d.js:475` e `:494` usam `e.id * 1.93` e `e.id`, que crescem sem limite; reduza com `% 64` antes de enviar ao shader para a camada de fagulhas (`fHash(g + vec2(ph, …))`) não cintilar por perda de precisão na interpolação.
3. **Escurecimento do zumbi com salto no fim (médio, confirmado)** — `actors3d.js:754` só escurece nos últimos 3 s e volta a 0 quando `burnT` zera; guarde um acúmulo `e.scorch` (só visual) que sobe enquanto queima e decai devagar depois.
4. **Fogo das pedras ignora Partículas (médio, confirmado)** — `destruction.js:269-270` chama `fireEmber` e `tongue` sem `fx.count(1)`; envolva ambos em `if (fx.count(1))`.
5. **Luzes de ponto saltando entre zumbis (médio, provável)** — `game.js:2230` e `lights3d.js:128` ordenam por `a * r` e `a` inclui o tremor (`flicker`), então com mais de 8 candidatas parecidas o conjunto das 8 escolhidas troca todo quadro; ordene por intensidade sem tremor, ou aplique o tremor só depois da escolha.
6. **Rajada dessincronizada (baixo, confirmado)** — `Fx3D` usa `performance.now()` (`fx3d.js:310`) e `Effects` usa `this.t` acumulado (`effects.js` `update`), então a inclinação das chamas e o empurrão das partículas não coincidem apesar do comentário; passe o `gust` de um só lugar (por exemplo `game.effects.t`).
7. **Fase da brasa instável (baixo, confirmado)** — `fx3d.js:449` mistura `o.x * 0.05` na fase, e `o.x` muda a cada quadro; use `o.ph`, que `Effects.add` já sorteia.
8. **Taxa de brasas por zumbi subiu (baixo, confirmado)** — `game.js:1109` sorteia `dt * 5` (o SPEC diz 3,5/s); com 80 zumbis queimando são ~400 brasas por segundo disputando as 1800 vagas. Volte para 3,5 ou documente 5.
9. **Comentário não ASCII no GLSL (baixo, possível)** — `fx3d.js:96` tem "níveis de transparência" dentro do fragment shader; o comentário de `fire.js` diz "só ASCII". Comentários aceitam isso na especificação, mas remova os acentos para ficar coerente e seguro.
10. **Documentação defasada (baixo, confirmado)** — SPEC §15/§18, README e CHANGELOG não citam poça de luz (`aSoft` 3), bola de fogo (`aSoft` 4), `uGust`/`gust01`, `FIRE_TUNE`, `fireDrip`/`puddle`, nem o escurecimento do zumbi; o SPEC diz `FIRE_SHAPE tall 1.9` (o código usa 2.3) e brasas a 3,5/s (o código usa 5).

</details>

<details>
<summary>Details</summary>

## Poça de luz no chão (modo 3 do shader)

No vértice, o ramo `aSoft` entre 2,5 e 3,5 desloca o quad por `vec3(position.x * s, 0.0, position.y * s)` (`fx3d.js:46`). A câmera fica em `cam.y + pz` olhando para `cam.y` (`renderer3d.js:93-95`), ou seja, para o norte, que é −Z. Um `position.y` positivo vira +Z e aparece mais abaixo na tela. O quad original (`PlaneGeometry`) tem os vértices em sentido anti-horário vistos de +Z; ao refletir Y, ele passa a ser horário na tela. O material de `QuadBatch` (`fx3d.js:128`) não define `side`, então vale `FrontSide` e a face é descartada. Os anéis do mesmo arquivo usam `DoubleSide` (`:238`), o que mostra que o autor já tratou disso lá.

O efeito: as três poças da torreta (`fx3d.js` em `world()`), as poças sob cada zumbi queimando (`:494`) e as dos clarões com `flick` (`flashes()`) não aparecem. Nada quebra e o custo é zero, mas o visual novo não existe. Correção mínima: `position.y` com sinal trocado no ramo do chão. A forma de `groundGlow` é simétrica, então o sinal não muda o desenho. `DoubleSide` também resolve e custa nada de relevante nos quads pequenos, mas desenharia as duas faces dos billboards sem necessidade.

## Contrato JS/GLSL dos quads

Conferido linha a linha:
- Atributos no vértice: `aPos`, `aSize`, `aColor`, `aSoft`, `aFx` (vec4). No JS: `aPos` 3, `aSize` 1, `aColor` 4, `aSoft` 1, `aFx` 4 (`fx3d.js:111-120`). O array `fxs` tem `max * 4` e `push` escreve os 4 índices (`:157`). Todos os chamadores usam a ordem `soft, tall, sway, ph, lean`.
- Varyings `vUv`, `vColor`, `vSoft`, `vPh` têm o mesmo tipo nos dois estágios. `uTime` é `float` nos dois e tem o mesmo valor em `normal` e `add`. `uGust` e `uFocal` só existem no vértice; `uTint` só no fragmento.
- `FIRE_GLSL` é incluído antes do `main`, e as funções são declaradas na ordem de uso (`fHash`, `fNoise`, depois `flameLevel`, `ballLevel`, `groundGlow`, `fireColor`). Todos os caminhos retornam valor. Nenhuma conversão implícita `int`→`float`. Nenhum nome colide com o que o Three injeta; o `#define varying/attribute/gl_FragColor` do GLSL 3.00 ES cobre a sintaxe usada.
- Os limiares `vSoft > 3.5`, `> 2.5`, `> 1.5`, `> 0.5` são seguros contra o erro de interpolação dos varyings constantes.

Um único ponto frágil de precisão: `vPh` é interpolado. Para chamas de partícula a fase vai de 0 a 60 (`Effects.add`), sem problema. Para `burningZombies` a fase é `e.id * 1.93 + i * 2.4`, e `e.id` cresce a cada spawn. Perto de 20 000, o passo de `float32` é ~0,002, e a camada de fagulhas usa `fHash(g + vec2(ph, ph * 0.5))`, que é descontínua no argumento. A interpolação pode produzir variações de 1 ulp entre pixels do mesmo quad e as fagulhas piscarem em granulação. Reduzir `ph` com módulo antes de enviar elimina o risco. A mesma redução vale para `groundPool(..., e.id)`.

O relógio `% 3600` em `Fx3D.update` (`fx3d.js:310`) causa um salto de fase das chamas uma vez por hora.

## Limites do menu Partículas e taxa de brasas

Os estados novos reiniciam corretamente (campos novos vivem dentro das partículas, que `Effects.clear()` apaga; `Destruction.reset()` esvazia `pieces`). Os buffers não estouram (80 zumbis queimando usam no máximo ~8 quads aditivos e 2 normais cada, contra 6000 e 2600) e não achei divisão por zero nem vetor nulo nos caminhos novos. Dois pontos escapam dos limites do menu: as pedras em chamas (`destruction.js:269-270`) chamam `fireEmber` e `tongue` direto, sem `fx.count(1)`, então com Partículas em Baixa (×0,25) continuam gerando tudo. Cada pedra grande dá ~14 pulsos, e uma granada solta ~8 pedras grandes, ou seja, ~100 brasas e ~45 línguas por explosão sem filtro. Cabe nas 1800 vagas, mas contraria a regra do menu. E `updateBurn` subiu a taxa de brasas de 3,5 para 5 por segundo por zumbi (`game.js:1109`); com 80 queimando são ~400 por segundo.

## Zumbi queimando: corpo escurecido e luzes

`actors3d.js:754` calcula `char = 0.42 * (1 - min(1, burnT / 3))` só quando `burnT > 0`. Enquanto o zumbi está no fogo, `burnT` é renovado para 3 s a cada pulso e `char` fica em 0. Só quando ele sai do fogo, `burnT` desce de 3 a 0 e `char` sobe de 0 a 0,42; no quadro em que `burnT` zera, `char` volta a 0 e o corpo clareia de uma vez. O resultado é o contrário do descrito no comentário ("escurece conforme a queimadura passa"): escurece na hora de apagar e dá um pulo. Um campo visual acumulado (sobe com `dt` enquanto `burnT > 0`, decai devagar depois) resolve; precisa ser zerado ao reiniciar, já que os zumbis são recriados em `startRun`.

Em `collectLights` (`game.js:2230-2231`), cada zumbi queimando entra com `a = 0.58 * fl`, e `lights3d.js:128` ordena por `a * r`. Como `fl` varia de 0,68 a 1,0 com fase própria, os scores de vários zumbis ficam entrelaçados e o conjunto das 8 vagas muda a cada quadro quando há mais de 8 candidatos de força parecida. Cada vaga é uma `PointLight` reposicionada e recolorida por quadro, então a luz pula de um zumbi para outro. Ordenar por intensidade sem o tremor e aplicar o tremor depois (ou manter o escolhido por alguns quadros) estabiliza.

## Rajada de vento em dois relógios

`Fx3D` calcula `gust01(performance.now() / 1000 % 3600)` (`fx3d.js:310-312`) e `Effects.update` calcula `gust01(this.t)` com `t` acumulando `dt` (`effects.js`, início de `update`). Os dois divergem de início (o tempo do navegador não é zero na partida), e `Effects.t` para na pausa enquanto o relógio do navegador segue. A inclinação das chamas (shader) e o empurrão das partículas (simulação) deixam de coincidir; o comentário em `fx3d.js:312` diz o contrário. É só estético. Uma fonte única resolve (por exemplo ler `game.effects.t` no Fx3D).

## Documentação

O SPEC §15 (`FIRE_SHAPE {tall 1.9, …}`, brasas a "3,5 por segundo") e §18 (descreve os modos de `aSoft` só até 2) não refletem o código (`tall` 2.3, `dt * 5`, modos 3 e 4, `aFx` com 4 componentes, `uGust`). README e CHANGELOG não mencionam rajada, poças de luz, gotas de fogo, poças de chama e pedras em chamas. O usuário pediu que README/SPEC sejam atualizados quando a funcionalidade mudar.

</details>

<details>
<summary>Mapa de arquivos</summary>

- `js/fire.js`: receita (paleta, `FIRE_TUNE`, `gust01`, `FIRE_GLSL` com língua, bola, poça e cor por camada).
- `js/render3d/fx3d.js`: shader de quads com modos 0 a 4, `aFx` vec4, `uTime`/`uGust`, `fireBlob`, `fireEmber`, `groundPool`, `burningZombies`.
- `js/effects.js`: `tongue`, `fireEmber`, `fireDrip`, `puddle`, `fireBurst`, `flameJet`, vento e turbulência em `update`, fuligem em fração.
- `js/jetfx.js`: rastro, saída, jato e chegada com línguas e brasas.
- `js/game.js`: luzes de fogo e taxa de `flameBit` (regras inalteradas).
- `js/render3d/actors3d.js`: zumbi queimado escurece e pisca em laranja.
- `js/destruction.js`: pedras grandes da granada soltam brasa e língua.

Diff completo: não disponível (a pasta não é um repositório git).

</details>
