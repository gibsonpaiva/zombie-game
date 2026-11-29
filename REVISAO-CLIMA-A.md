# Revisão A: chuva e postes de luz

Escopo: `js/render3d/rain3d.js`, `js/render3d/lamps3d.js` e os pontos de integração (`renderer3d.js` linhas 10-11, 41-46, 115-119; `game.js` 1269; `settings.js` 13). Só leitura, nada executado. Não revisei `effects.js`, `game.js` (fora da opção Chuva), `enemy.js` nem `fx3d.js` (li só o `QuadBatch`, o modo 3 do shader e o trecho que chama `lamps.glow`).

**Veredito**: NEEDS_CHANGES (nenhum achado crítico ou alto; os itens médios são pequenos e de correção rápida).

## Crítico
Nenhum.

## Alto
Nenhum.

## Médio

1. **README e SPEC sem chuva nem postes** (confirmado). `grep` por chuva/rain3d/lamps3d/poste dá 0 em `README.md` e `SPEC.md`. A regra do projeto pede atualizar os dois quando a funcionalidade muda. Correção: acrescentar a opção Vídeo › Chuva (e que a quantidade segue Partículas 100/60/30%), os postes da cidade (aceso/apagado 25%/falhando 15%, só 3 viram luz de ponto, sem colisão) e os dois arquivos novos na lista de arquitetura do SPEC.

2. **Limite de brilho de 40 postes corta por ordem da lista, não por distância** (provável). `lamps3d.js:282-286`: `glow()` percorre `list` na ordem de criação e faz `break` no 41º poste visível. A área `v` vem de `cam.view(60)`, que é o retângulo envolvente do trapézio de chão; em zoom baixo (0,62) ou janela grande pode haver mais de 40 postes dentro dele. Os que ficam de fora perdem halo e poça, e quais ficam muda conforme a câmera anda, então aparecem e somem. Não confirmei a contagem de postes nem o tamanho da área, porque o total depende do `planLamps`. Correção: ordenar por `l.d` (já calculada em `update`) antes do corte, ou guardar no `update` uma lista de visíveis ordenada por distância e usar `maxGlow` sobre ela, ou subir `maxGlow` (o lote aditivo tem 6000 vagas; 5 quadrados por poste).

## Baixo

3. **Poste falhando ocupa vaga de luz real enquanto está apagado** (confirmado, lamps3d.js:249 e 271). `elig` só exclui `kind === 1`; um poste `kind === 2` no meio do apagão (`level` 0) continua escolhido entre os 3 e fica sem luz, e o poste aceso vizinho pode ficar sem vaga. Correção: considerar `l.base > 0` em `elig`, mantendo a histerese `keep`, ou aceitar como está (só afeta 15% dos postes).

4. **Pop-in da poça no limite da tela** (provável, lamps3d.js:~249). A visibilidade usa a posição da lâmpada com margem 60, mas a poça tem 190 de diâmetro (raio 95). Perto da borda a poça entra de repente; como a borda dela é quase transparente, o efeito é fraco. Correção: usar `cam.view(100)` só para o brilho, ou aceitar.

5. **Piscada irregular a 16 Hz** (confirmado, lamps3d.js:234). Nas "tremidas rápidas" (14% do ciclo do poste falhando, cerca de 1 s) o brilho e a luz de ponto alternam 0/1 até 16 vezes por segundo. É uma luz pequena numa cena escura, mas é a única parte do jogo com piscada tão rápida. Correção sugerida: limitar a ~8 Hz (`t * 8`) ou escalar a luz de ponto do poste falhando em vez de ligar e desligar.

6. **`Rain3D.dispose()` nunca é chamado** (confirmado: `grep dispose` em `renderer3d.js` e `game.js` não acha nada). Como `Renderer3D` vive durante toda a página, não vaza na prática. `Lamps3D` nem tem `dispose`. Correção: só se um dia houver recriação do renderer; senão, ignorar.

7. **Precisão da fase em sessões muito longas** (possível, rain3d.js:238 + `STREAK_VERT`). `phase` cresce sem parar e vai como `float` para o shader; depois de várias horas (fase ~1e5) a queda dos riscos passa a andar em degraus de ~1/64 de ciclo. Não é perceptível em partidas normais; recomendo ignorar (um wrap da fase mudaria `k` e faria todos os riscos pularem de uma vez).

8. **`rainHash` com `sin` de argumento grande** (possível, rain3d.js `LIGHT_GLSL`). O argumento chega a ~1e4; em GPUs móveis ou integradas antigas a `sin` perde precisão e a posição dos riscos pode ganhar padrão visível. Não confirmável sem rodar. Correção, se aparecer: trocar por hash sem `sin` (como `fHash` de `fire.js`).

## Conferido sem problema

- **(a) GLSL**: `rainHash` e `rainLit` vêm antes de `main` nos dois vertex shaders; todos os floats têm ponto; uniforms (`uPL[8]`, `uPC[8]`) têm tamanho 8 e são preenchidos nos 8 índices a cada quadro (`P.set(0,-999,0,0)` para luz vazia); varying `vColor` igual no vertex e no fragment; atributos `position` (3), `aA` (4), `aB` (2) batem com os `BufferAttribute`; buffers `N*6` e `N*8` (riscos, 2 vértices) e `M*3`, `M*2` (respingos) estão no tamanho certo, e o `setDrawRange` máximo é `900*2` e `300`. Os dois materiais compartilham o mesmo objeto de uniforms; uniforms declarados num e não no outro são inofensivos. Comentários do GLSL são ASCII. `frustumCulled = false` nas duas malhas da chuva e no `QuadBatch`. `uLampCos`: `x < y` porque a penumbra do holofote é 0,5, então o `smoothstep` não degenera.
- **(b) Cobertura**: a caixa é `cam.view(110)` (largura constante, vem do `_foot` calculado no resize) mais 260 ao sul, o que cobre o deslocamento de 0,7 × altura (~161) dos riscos altos na tela e a deriva de até 115 para a esquerda (margem 110; só falta ~5 unidades na rajada máxima). As posições são `x0 + mod(fx*W - x0, W)`, ou seja, fixas no mundo e a caixa só desliza, então a chuva acompanha a câmera sem tremer. O quad de poça (modo 3 do shader do `QuadBatch`) mapeia `(x, y)` para `(x, -y)` no plano XZ, mantendo o sentido anti-horário visto de cima, então o culling não o descarta. Os respingos ficam a 1,2 do chão.
- **(c)** Sem índices fora do limite, sem NaN óbvio (`dt` clampado a 0 fora de (0; 0,25), `max(…, 1.0)` nos divisores, `uLampDir` normalizado). Fases em `[0,1)` e `k` limitado a 1024 mantêm o hash estável.
- **(d)** `game.fog.t` só avança fora de `paused`/`levelup`/`gameover` (`game.js` ~1701) e fica mais lento em `dying`, então a chuva para na pausa. Com `settings.rain` OFF, `update` retorna logo depois de `visible = false`: não toca em uniforms, nem calcula nada, e as duas malhas não são desenhadas. Ao religar após pausa longa, `dt` fora da faixa vira 0, sem salto.
- **(e)** A escolha dos 3 postes usa só distância (com `keep` 80 de histerese), sem tremor; `sel = 42 - d*0.003` (entre 40,4 e 42) fica acima das balas (39,6) e abaixo de zumbi queimando (44,7), torreta e clarões; a intensidade entra e sai com `w` (fade 5/s). Postes que estão saindo continuam na lista, mas `Lights3D` mantém só 8 (`MAX_DYN`), então o total nunca passa de 8 e a quantidade de luzes do shader não muda (sem recompilação). `renderer3d.js`: `lamps.update` roda depois de `collectLights` e antes de `lights.update`, e `rain.update` depois de `lights.update`, então a chuva lê as luzes já escolhidas do quadro.
- **(f)** Sem alocação em laço quente além de 1 objeto de `cam.view` por quadro e dos `L.push` (no máximo ~5). `fx.rgb` usa cache.
- **(g)** `load()` faz `{ ...DEFAULTS, ...salvo }`, então preferência antiga sem `rain` herda `true`. A opção `toggle('Chuva', 'rain', ...)` existe em `game.js:1269`. `settings.particles` ausente cai em `RAIN.mul[...] ?? 1`.
- **(h)** `planLamps` usa `mulberry32(90417)` próprio e só chama métodos de leitura do mapa (`riverY`, `roadDist`, `isBlockedRaw`, `treesNear`); `treesNear` apenas monta o cache `treeGrid` (sem sorteio) e o `Lamps3D` é criado depois do `World3D`, que preenche `_cm`. Os postes não entram em `map.buildings`, no flow field nem na colisão, e o mapa 2D e a ordem dos sorteios não mudam. A rotação `atan2(-az, ax)` leva o braço (+X local) para a direção certa.

## Não confirmado

- Quantidade total de postes e se mais de 40 ficam visíveis ao mesmo tempo (afeta o item 2). Exige rodar o jogo.
- Desempenho real da chuva em GPU integrada (o laço de 8 luzes roda por vértice: ~1800 + 300 vértices por quadro, deve ser barato, mas não foi medido).
- Posicionamento visual dos postes (nada foi testado no navegador, como pedido): vale olhar se algum fica em cima de entrada de casa ou de entulho.
