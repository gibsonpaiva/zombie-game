# Revisão: clarão do cano em sprite (muzzle-smg) e rastro das balas

Revisão só de leitura. Nada foi rodado no navegador (regra "sem testes"). Os nomes reais da API são `loadMuzzle`, `muzzleReady`, `spawnMuzzle`, `trailBullets`, `updateMuzzle`, `drawMuzzle` e `clearMuzzle`.

**Veredito**: APPROVED

Nenhum achado crítico, alto ou médio. Os pontos abaixo são de gravidade baixa ou são pendências de documentação.

## Crítico
Nenhum.

## Alto
Nenhum.

## Médio
Nenhum.

## Baixo

1. **SPEC desatualizado** (`SPEC.md:179`). O texto ainda descreve o clarão laranja de raio 52 e raio 22 com 4 faíscas como o clarão do cano. Agora, com o sprite carregado, `Effects.muzzle` (`js/effects.js:240`) faz outra coisa: desenha o sprite e deixa só um ponto de raio 2 para a luz de 160 (110 no aliado). O jogador solta 2 faíscas em vez de 4, e o aliado solta nenhuma. O clarão antigo só vale como reserva. Faltam também o item `js/muzzle.js` na árvore de arquivos (§2), a descrição do rastro de brasa e fumaça (§15) e uma linha no README. A regra do projeto pede atualizar SPEC e README quando a funcionalidade muda. Correção: atualizar §2 e §15 (e o README, em "Clima, chuva e postes de luz", onde já se descrevem os tiros).

2. **Salto do sprite ao mirar quase na vertical** (`js/muzzle.js:242`). Com `cos(a) >= 0` o sprite é espelhado, e com `cos(a) < 0` ele só gira. O jato aponta para o lado certo nos dois casos, mas a fumaça muda de lado quando o tiro cruza a vertical (mirando para cima a fumaça vai para a esquerda, mirando para baixo vai para a direita). Com mira automática trocando de alvo, pode aparecer um pulo de 1 a 2 quadros (cada clarão dura ~0,23 s). Só visual. Correção opcional: manter o espelhamento do instante do disparo (`o.mirror`, definido em `spawnMuzzle`) em vez de recalcular por quadro.

3. **Escala do sprite menor que o pixel da cena** (`js/muzzle.js:237`). O comentário diz "3 = um pixel da cena", mas a conta dá `s` = 2 com zoom ~1 (valor mínimo 2, ou 1 no drone e no aliado). Os pixels do sprite ficam mais finos que os 3 px da cena, que é ampliada. Pode ser a intenção (mais detalhe, como o traçante em resolução cheia), então só o comentário precisa de ajuste. Com `dpr` fracionário (1,25, 1,5) o recorte pode ter pixels desiguais, porque o contexto está com `setTransform(dpr...)`. Aparência apenas.

4. **Ponto de saída do cano estimado** (`js/muzzle.js:18`). Olhando a prancha 560×432 (miniatura), em todos os quadros o jato brilhante fica na faixa x≈50 a 80 do quadro, y≈38 a 42, apontando para a esquerda, com a fumaça acima e à direita. A ponta de trás do jato (onde nasce) fica perto de x≈78. `OX=72, OY=40` põe o cano uns 6 px (12 px de tela com `s`=2) para dentro do jato, o que parece certo: o brilho sai à frente do cano e não da ponta errada. O `pivot` do JSON é `[56, 66]` (centro de baixo do quadro) e não foi usado, o que também está certo: com ele o jato ficaria ~26 px acima do cano. Confiança: provável, não medida. Quem for jogar deve conferir: se o fogo parecer nascer dentro da arma, subir `OX` para ~78 em `js/muzzle.js:18`.

5. **Cobertura do sprite sem profundidade** (`js/game.js:2071`). O clarão e o rastro são desenhados em 2D por cima da cena, então aparecem por cima de prédios e árvores que ficam na frente do jogador. O traçante já era assim (`drawBullets3d`), então fica coerente. Só vale saber.

6. **Contador `skip` não é zerado em `clearMuzzle`** (`js/muzzle.js:82`, `189`). Só alterna tiros em Partículas: Baixa; sem efeito prático.

## Confirmado sem problema (por item do briefing)

- **(a) Carga.** Os caminhos `assets/fx/muzzle-smg.png` e `.json` (`js/muzzle.js:14-15`) são relativos ao documento (`index.html`) e os dois arquivos existem em `assets/fx/` (o PNG é idêntico ao de `reference/`). Cada etapa tem `try/catch`: JSON ruim ou ausente usa a grade padrão 5×6 de 112×72; PNG ausente (o `decode()` rejeita) deixa `ready` falso e devolve `false`; `getImageData` em canvas contaminado cai no `catch` e só deixa `tinted = null` (o drone usa o laranja). Em `main.js:15` a chamada não usa `await` e tem `.catch`, então não trava o boot nem dispara o `unhandledrejection` que escreve ERRO na tela de carregamento. Sob `file://` os módulos nem carregam, então o caso não existe. Os 30 quadros do JSON são todos 112×72 e cabem no sheet de 560×432.
- **(b) Desenho.** Recorte `drawImage(sheet, f.x, f.y, f.w, f.h, ...)` usa as coordenadas do JSON. O índice é `(f0 + frame) % frames.length`, então nunca sai da lista (ao passar de uma linha para outra o clarão continua na sequência de 30 quadros). `save/restore` está balanceado (um externo em `drawMuzzle`, um por clarão; o `continue` de fora da tela vem antes do `save`). `globalAlpha` é restaurado pelo `restore` externo, `globalCompositeOperation` não é alterado e `imageSmoothingEnabled` volta a `true` pelo mesmo `restore`. A conta de espelhamento e rotação foi conferida para os dois lados: o jato sai na direção do tiro e a fumaça fica atrás e para cima.
- **(c) Posição e escala.** Usa `cam.worldToScreen(x, y, o.h)` com altura 19 (a mesma do traçante) e 'd.h - 2' no drone (o modelo 3D do drone fica em `d.h`, `actors3d.js:868`). O ângulo na tela é `atan2(cy*sinT, cx)`; `sinT` e `zoom` (limitado entre 0,62 e 1,5) estão sempre definidos, então não dá NaN. Com `cx = cy = 0` o `atan2` devolve 0, sem erro.
- **(d) Instâncias, pontos e pausa.** São 6 instâncias; se todas estiverem vivas, reaproveita a mais velha (maior `t`). O pool de pontos tem 192 e `addBit` descarta sem exceção quando está cheio. A remoção por troca com o último é correta, porque o laço desce e o elemento trocado já foi processado. `clearMuzzle` é chamado por `Effects.clear` (`effects.js:57`), e este é chamado em `startRun` e `toTitle` (`game.js:1432`, `1463`). O tempo vem de `Effects.update(dt)`, que só roda em `playing` (dt do jogo) e `dying` (dt desacelerado). Em `paused`/`levelup`/`gameover` não há `update` nem `render`, então nada anima. Estimativa de uso: ~10 pontos por tiro (Alta), com vários projéteis ainda abaixo de 192.
- **(e) Alocações.** `spawnMuzzle`, `trailBullets`, `updateMuzzle` e `drawMuzzle` não criam objetos, arrays nem closures por quadro (o ponto projetado reaproveita `_s`).
- **(f) Menu Partículas.** O brilho usa `FRAMES_BY_LEVEL` (7, 5, 4 quadros) e Baixa pula um tiro em cada dois. O rastro usa `PARTICLE_MUL` (1, 0,55, 0,25) e a fumaça só existe com `m > 0.4` (Alta e Média).
- **(g) Campo `tr`.** Só há dois lugares que criam balas (`game.js:783` aliado e `game.js:1869` jogador), e ambos têm `tr: 0`. O leque de projéteis múltiplos está no mesmo laço do jogador, então todas as balas têm `tr`. `trailBullets` ainda ignora balas sem `sx`/`tr`. Não há divisão por zero (`sp || 1`).
- **(h) Regras.** Dano, cadência, velocidade, alcance, perfuração, mira e abates não mudaram. As mudanças em `fire`/`botShoot`/`droneShoot` só acrescentam `tr: 0` e a chamada do clarão. O drone ganha o clarão em metade dos tiros (contador `_droneShotN`), só visual.
- **(i) Duplicação e luzes.** Com o sprite carregado só nasce o ponto de raio 2 (luz de 160 ou 110), no lugar dos dois clarões antigos, então não há clarão duplicado. O número de luzes dinâmicas não aumenta (um clarão por tiro em vez de dois; o limite de 8 em `collectLights` continua valendo). Se o sprite falhar, `spawnMuzzle` devolve `false` e o clarão antigo volta.
- **(j) Imports.** `muzzle.js` importa só `settings.js`. `effects.js`, `game.js` e `main.js` importam `muzzle.js`. Não há ciclo. Todos os nomes importados existem como exports.

## Resumo
Mudança contida e segura. Antes de fechar, atualizar SPEC e README (item 1). O ponto de saída do cano (item 4) deve ser conferido jogando; nada foi testado no navegador.
