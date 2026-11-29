# Revisão B: tiros (traçante) e sangue

Escopo: `js/game.js` (drawBullets3d, constantes, damageEnemy, killEnemy, botShoot), `js/effects.js` (blood, rayStain, pool, impact, cacos), `js/render3d/fx3d.js` (hitStar, bloodRay, bloodCore, kit médico). Só leitura, nada rodou. Parte A (chuva, clima, postes) não foi revisada.

**Veredito: NEEDS_CHANGES.** Não achei bug crítico nem erro que quebre o jogo. Há um efeito colateral provável (rastro de raios nos Runners) e a poça que não cresce nem poupa alocação. São correções pequenas.

## Resumo do que está certo (confirmado lendo o código)

- Dano, cadência, velocidade, alcance e perfuração não aparecem alterados: os números de `config.js` (rifle 14 de dano, 3,4 tiros/s, `projSpeed` 860; aliado 7, 1,7 tiros/s) batem com o SPEC. `damageEnemy` do tiro usa `{crit:true, kb:150}` (jogador) e `{crit:false, kb:90, quiet:true}` (aliado). Não há git para comparar com a versão anterior, então "não mudou" vale só como coerência com SPEC/config.
- `_bp` cresce quando falta espaço (`bs.length*4` testado, `bs.length*8` alocado) e os índices `i*4+3` ficam dentro do limite.
- `darker()`: o cache só recebe chaves `hex+0.4` e os chamadores só passam hex de 7 caracteres (`BLOOD_*`, `'#a01830'`, `'#3a1a1a'` etc.). Fica em ~15 entradas, não cresce.
- Todas as cores que chegam a `ctx.fillStyle` e a `Fx3D.rgb` são hex ou rgba aceitos. As poças `POOL_*` usam rgba só em `fillStyle` de canvas.
- `star`, `bray` e `bcore` passam por `add()`, então `o.ph` e `o.max` existem. `hash01(ph, i)` roda na CPU em double, sem fase float32 crescente.
- `Effects.clear()` limpa `p`, `pools`, `drops`, `plumes`, `flashes` e é chamado em `startRun` (game.js:1457) e `toTitle` (game.js:1426). `drops` volta a 0 junto com `p`, sem vazamento de contador.
- Sangue do Tank continua verde (`BLOOD_TANK`, `BLOOD_TANK_DEATH`, `POOL_TANK`, miolo `#9acd32`).
- Nenhuma luz de ponto nova: os clarões entram em `collectLights` como antes e o limite de 8 continua em `lights3d`. O kit médico adiciona 1 quad aditivo por kit (`fx3d.js` ~587-591), com alpha mínimo 0,12.
- Traçante: largura 1,3 px (halo 3,4 px) em px de tela com `ctx` em `dpr`; não depende da escala 1/3 da cena porque é desenhado depois do `drawImage` do WebGL (game.js:2060-2063). Cauda de 0,06 s × 860 = ~52 unidades, de ~32 a ~77 px conforme o zoom (0,62 a 1,5). Nem invisível nem largo demais.
- A poça pintada é alinhada à grade do mapa (`ox`, `oy` múltiplos de 4; 1 célula = 1 px do canvas de 1024), então `drawImage` vai 1:1, sem borrar.

## Crítico

Nenhum.

## Alto

Nenhum.

## Médio

1. **Rastro de raios de sangue nos Runners (provável).** `js/entities/enemy.js:138` chama `blood(x, y, ang, 1, ['#3a1a1a'])` com 50% de chance por quadro durante o dash (0,62 s, ~18 chamadas por investida). A função agora sempre cria 1 raio (`rays = 1` em effects.js:119) com 6 quads normais por 0,32 a 0,5 s, e cada raio ao fim solta ~2 respingos no chão (`rayStain`). Antes era 1 gota por chamada. Com 15 Runners investindo: ~1000 quads normais e ~450 raios por segundo de respingos, contra `NORMAL_MAX = 2600` (fx3d.js:11) que também atende fumaça e gotas. Quando enche, `QuadBatch.push` descarta em silêncio. Correção: dar a `blood()` uma opção `o.noRay` (ou pular raios quando `n <= 1`) e usá-la em enemy.js:138; o mesmo vale para enemy.js:352 (rinoceronte esmaga zumbi) se o raio extra não for desejado.
2. **Poça: canvas criado por morte e crescimento invisível (confirmado).** `Effects.pool` (effects.js:147-164) faz `document.createElement('canvas')` + `getContext('2d')` a cada morte (23×23 px, até 44×44 no Tank/Rinoceronte). Em 200 mortes em 5 s são ~40 canvases e contextos por segundo para o coletor de lixo. Além disso `drawPoolInto` só roda em `bakePool` com `k = 1`; nada desenha a poça enquanto "cresce" (grep: `pools` não aparece em `fx3d.js`/`game.js`). Resultado: a poça surge de uma vez 0,9 a 1,2 s depois da morte, e a lista `pools` + `MAX_POOLS` só servem para atrasar. Correção: pintar na hora (`drawPoolInto(o, 1)` + `paintCanvas`) usando um único canvas de rascunho de 44×44 reaproveitado (clearRect a cada uso), e remover `pools`/`MAX_POOLS`. Se o crescimento for desejado, desenhar a poça parcial no chão pelo Fx3D.
3. **`MAX_DROPS = 450` satura numa horda morrendo (provável).** Por morte comum: 8 gotas do golpe final + 31 da morte + 3 cacos ≈ 42 contadas (Tank/Rinoceronte: ~85). Gotas vivem ~0,4 s (cacos até ~1 s com quiques). 40 mortes/s × 42 × 0,4 s ≈ 670 simultâneas > 450. As mortes seguintes perdem gotas e cacos (o `break` das linhas 96 e 109 corta justamente os cacos, que vêm depois), restando raios, miolo e poça. Não quebra nada, só empobrece o sangue no pico. Correção opcional: reservar vagas para cacos (testar cacos antes das gotas pequenas) ou subir o limite para ~700 (custo: 1 quad normal por gota, cabe em `NORMAL_MAX`).
4. **Efeitos novos que ignoram o menu Partículas (confirmado).** `impact()` adiciona o `star` sempre (effects.js:239, 23 quads aditivos por acerto) e `blood()` adiciona o `bcore` sempre que há morte/crítico (linha 131, 12 quads); `pool()` não é reduzida. Em "Baixa" o acerto continua custando 23 quads. Correção: `if (this.count(1))` no `star` (em Baixa fica 25%, ou reduzir só o número de raios) e no `bcore` de crítico.
5. **Clarão do acerto disputa as 8 luzes (possível).** `impact()` cria `flash(..., lr 46)` (effects.js:238), com `sel` inicial 41. Isso supera as luzes de bala (a×r = 39,6) e fica próximo das de zumbi queimando (~44,7). Com 30+ acertos por segundo, o conjunto das 8 luzes pode trocar a cada poucos quadros durante a vida de 0,07 s. Não recompila shader (SPEC §18), mas pode piscar. Para confirmar: ver em `lights3d.js` como `sel` ordena. Correção se piscar: passar `lr = 0` no clarão do acerto (continua o brilho aditivo, sem luz).

## Baixo

1. **Alocação por quadro no traçante.** `drawBullets3d` (game.js:2139) chama `worldToScreen` duas vezes por bala e essa função devolve um objeto novo (camera.js:38-45), e `for (const [f0,...] of TRACER)` cria um iterador por camada. `_bp` evita só o Float32Array. Com ≤ 40 balas é desprezível; o comentário "sem alocação por quadro" não é exato.
2. **Cauda nasce atrás do cano.** No primeiro quadro a cauda fica 52 unidades atrás da bala, que já nasce 28 à frente do jogador: o traço cobre o corpo do jogador (e atravessa parede se o tiro sai colado nela). Cosmético; encurtar a cauda com `min(TRACER_TAIL, idade)` exigiria guardar a idade na bala.
3. **Traçante sem teste de profundidade.** É 2D por cima da cena, como as barras. Uma bala atrás de um prédio (do ponto de vista da câmera) aparece por cima dele. Tiros param ao entrar no prédio, então só ocorre em tiros que passam por trás da silhueta de um prédio alto.
4. **Traçante do aliado fino.** 0,8 px com alpha 0,8 a 0,95: em tela 1× e dia claro pode ficar quase invisível. Subir para 1 px se achar fraco (não conferi no navegador).
5. **Raios do sangue pontilhados em morte grande.** 6 quads em até 150 unidades deixam ~25 unidades entre pontos (~8 px da cena). Pode ser o efeito desejado ("raio de pixels"); se quiser linha contínua, aumentar para 10 quads.
6. **Comentário errado.** `bloodCore` diz "11 pixels" (fx3d.js ~485), o laço faz 12.
7. **SPEC desatualizado.** `SPEC.md:175` ainda descreve o traçante com cauda 0,026 s e auréola 3,2 px a 20%; §15 "Sangue (moderado)" não cita raios, cacos, estrela de faíscas nem a poça granulada. A regra do projeto pede atualizar SPEC quando a funcionalidade muda.
8. **Contagem de partículas por morte (estimativa).** Morte comum: ~42 gotas/cacos + 6 raios + 1 miolo ≈ 50 partículas; Tank/Rinoceronte ≈ 90. Quads por morte: ~42 normais (gotas) + 36 normais (raios) + 12 aditivos (miolo). Pico de 200 mortes em 5 s: ≈ 450 gotas (limite) + ~600 quads de raios + ~125 aditivos do miolo + estrelas dos acertos (23 × ~40 acertos/s × 0,12 s ≈ 110): dentro de `NORMAL_MAX` 2600, `ADD_MAX` 6000 e 1800 partículas. Isso sem os Runners do item Médio 1.

## Perguntas respondidas do briefing

- `blood` com `o` novo: chamadas antigas em enemy.js (138, 352) e game.js (795, 1575, 1591) passam 5 ou 6 argumentos, `o = null`; ficam compatíveis (o único efeito é o raio extra, item Médio 1).
- `rayStain`: 3 candidatos por raio com 70% cada (~2,1 respingos). Por morte comum: 6 raios (5 + 1 do golpe final) ≈ 13 respingos; Tank/Rinoceronte ≈ 17. Somados às ~42 gotas que também pintam o chão, ~55 `drip` por morte, cada um em 2 canvases (2D e 3D).
- Mapa reenviado como textura: `renderer3d.js:105-108` limita a ~8 por segundo (120 ms) e o `dirty` é só um booleano. O custo por quadro das novas pinturas é pequeno (poça: 529 a 1936 células, uma vez por morte). O custo real é o reenvio de 1024² em luta contínua, que já existia.
- Estado em `startRun`/`toTitle`: partículas limpas por `clear()`. Poças pendentes são descartadas sem pintar, e `resetDecals()` limpa o chão, então sem resíduo.
- Índices fora do limite e NaN: `QuadBatch.push` testa `n >= max` e `a <= 0.004`; `hash01` e `normalize` não têm divisão por zero; `bloodRay` usa `dx,dy` de cos/sin (nunca nulos); `bray` com `len` positivo. Nenhum NaN encontrado.

## Não deu para confirmar

- Se a aparência bate com o print do usuário (não tenho a imagem).
- Custo real de GC e de GPU (proibido rodar).
- Como `lights3d.js` ordena as luzes com `sel` (para o Médio 5).
- Diferenças em relação à versão anterior de dano/knockback (não há git nem cópia).

## Arquivos e linhas principais

- `js/game.js`: 39-62 (`_bp`, TRACER, BLOOD_*, POOL_*), 772-785 (botShoot), 1925-1946 (damageEnemy, killEnemy), 2129-2162 (drawBullets3d).
- `js/effects.js`: 15-27 (darker), 89-134 (blood), 136-142 (rayStain), 147-195 (pool, drawPoolInto, bakePool), 237-243 (impact), 597-612 (cacos e fim do raio).
- `js/render3d/fx3d.js`: 179 (hash01), 397-399 (switch), 450-504 (hitStar, bloodRay, bloodCore), 587-591 (kit médico).
- `js/entities/enemy.js`: 138 (chamada de `blood` no dash do Runner).
