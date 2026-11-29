# Revisão A: regras e números das 8 cartas novas

Escopo: `config.js`, `upgrades.js`, `game.js`, `entities/player.js`, `entities/enemy.js`, `ui/hud.js`, `index.html` (só leitura). Visual (cardfx, shaders, CSS, ícones) fica com a revisão B. Nada foi executado (regra "sem testes"); tudo vem de leitura do código. Confiança: **confirmado** = li as linhas citadas.

**Veredito: APPROVED** para as regras e os números. Nenhum defeito crítico ou alto encontrado. Pendência de documentação (médio 1) deve ser fechada antes de encerrar a tarefa.

## Crítico
Nenhum.

## Alto
Nenhum.

## Médio

1. **SPEC.md, README.md e CHANGELOG.md não mencionam as 8 cartas** (confirmado: 0 ocorrências de Ricochete, Frenesi, Segunda Chance, Torreta Gêmea, Explosão do Jetpack). A regra do projeto manda atualizar README/SPEC quando a funcionalidade muda. Correção: SPEC §9 (lista de cartas, hoje na linha 118), §13 (granada com 3/4 cargas, torreta com `game.turrets`, jetpack com explosão), §3 (`Segunda Chance` fora do fluxo `dying`), §2 (`js/cardfx.js`) e README.
2. **Um zumbi encostado em duas torretas ataca com o dobro da frequência** (confirmado, `entities/enemy.js` 246-261). `this.atkT` é um só e é decrementado uma vez por torreta no laço, então com a Torreta Gêmea o intervalo efetivo cai de ~0,8 s para ~0,4 s quando o zumbi toca as duas. Só acontece com a carta e com torretas coladas (`minGap` 6). Correção: decrementar `atkT` uma vez por quadro fora do laço, ou parar no primeiro ataque do quadro (`break` depois do golpe).

## Baixo

3. **`fire()` foi alterado, ao contrário do que o resumo diz** (confirmado, `game.js` 2010-2035). Acrescenta `inc`, `rico`, `fc`, o sorteio de incendiária e o 6º argumento de `effects.muzzle`. Sem as cartas o resultado é idêntico: `incChance > 0 &&` evita o `Math.random()`, `rico` é 0, e `muzzle(..., false)` mantém o comportamento. Dano, cadência, perfuração e alcance não mudaram. Só vale ajustar a descrição/SPEC.
4. **Explosão do Jetpack consulta o `enemyHash` do quadro anterior** (confirmado, `game.js` 1873-1885 e 707; `Player.update` roda antes do `clear/insert`). A margem de +40 cobre o deslocamento normal por quadro. Zumbis que nasceram ou foram reposicionados neste quadro, ou jogados por empurrões muito fortes, podem escapar da explosão. Efeito pequeno. Correção opcional: reconstruir o hash antes de `p.update` ou chamar `jetBlast` depois do `enemyHash.insert`.
5. **O escudo é gasto por qualquer contato** (confirmado, `enemy.js` 331-333). Inclui o encostão do Rhino (20) fora da investida. É o descrito ("qualquer golpe"), mas o encostão gasta 25 s de recarga. Depois de quebrar, a invencibilidade é de só 0,3 s (contra 0,55 s do dano normal): um Rhino em investida pode acertar 45 após o empurrão. Decisão de design, não defeito.
6. **`UPG.shield.cooldownMin: 10` nunca é atingido** (`config.js` 242): o nível 5 dá 13 s. Inofensivo.
7. **Menu de estatísticas** (`game.js` 1412): "Cadência" mostra a base sem o Frenesi (a linha do Frenesi mostra o bônus à parte). Cosmético.
8. **`toTitle` não zera `grenade` nem `turretItem`** (`game.js` 1493-1525). Já era assim; `startRun` zera os dois (1558-1568) e o HUD está oculto no título. Sem efeito.
9. **Laço das balas percorre `near` enquanto a morte de um Tank reescreve `near`** (`game.js` 2058-2072 com `killEnemy` 2174). Anterior à mudança. O Ricochete usa `nearR` justamente para não piorar isso.

## Verificações pedidas (resultado)

**(a) Sem cartas, jogo idêntico: confirmado.** Uma torreta (`turretMax()` = 1, `charges` 1, recarga de 25 s começa ao colocar, como antes), granada com 2 cargas (`gmax` = `GRENADE.charges`), `jetBlast` sai logo (`!lvl`), `shieldReady` falso, `frenzyMul()` = 1, `rico`/`inc` não agem.

**(b) Torreta/API: ok.**
- Não há mais nenhum `game.turret` fora do getter (`game.js` 158). Nenhuma atribuição a `this.turret` (que quebraria o getter sem setter). `bot.js`, minimapa, `groundctx.js`, `gamepad.js` e áudio não usam torreta; a chama contínua varre `game.turrets` (1834).
- `damageTurret(t, amount, from)`: os 2 chamadores (`enemy.js` 259 e 349) usam a ordem nova.
- Recarga: `charges--`, e `cd` só ao zerar (1090-1092). Com a carta pega na recarga, `max` sobe e as cargas voltam juntas no fim; fora da recarga ganha +1 na hora (1104-1111). Expirar ou morrer remove só aquela torreta (1123-1136).
- Fantasma, barricada sobre torreta (`SOBRE A TORRETA`), `minGap`, R2 e marcador do controle (349 chama o mesmo `placeTurret`) coerentes. Resets em `startRun` (1567-1568) e `toTitle` (1499).

**(c) Segunda Chance: ok.** `beginDeath` chama `trySecondChance` antes de `dying` (1724-1725); é a única entrada de morte (`takeDamage` só em `enemy.js` 333). Uma vez por partida (`secondChanceUsed`, reset em `startRun` 1570 e `toTitle` 1507). Não passa por `showGameOver`, então não grava recorde. `dash` cortado, rastros param de crescer, `iframes` 2 s cobre o resto da horda no mesmo quadro, estado continua `playing` (item equipado, mira, câmera, pausa e controle intactos; `deathT` não é tocado). Zumbis são mortos/empurrados via `near.slice()`, sem mutar o array de inimigos durante `Enemy.update`. Aliado e spawner não são tocados.

**(d) Escudo: ok.** O único caminho de dano é `takeDamage` (inclui investida do Rhino). `iframes` é testado antes do escudo, então os 2 s da Segunda Chance não gastam o escudo. Recarga corre em `Player.update` com o `dt` do jogo (para na pausa). `onShieldCard` dá o escudo carregado no nível 1 e limita `shieldT` ao novo tempo nos níveis seguintes. `shieldBroke` é consumido em `onPlayerHit` na mesma chamada. Reset: novo `Player` no `startRun`; `resetCardState` no `toTitle`.

**(e) Ricochete: ok, sem laço infinito.** Cada salto gasta `rico`, e `o.hits` impede repetir zumbi. Perfuração é consumida antes (`pierce` vira negativo, e cada acerto seguinte tenta novo salto até `rico` acabar). N saltos = N acertos extras. Balas de leque têm `hits` próprio. Aliado não tem `rico` (`undefined > 0` é falso) e o drone usa acerto imediato. `lineClear` garante que não atravessa prédio. Custo: 1 consulta de hash (raio 260, ~80 células) por fim de perfuração; `lineClear` só para candidatos que melhoram o melhor; sem alocação (usa `nearR`).

**(f) Frenesi: ok.** Máximo 1 + 10×0,05 = ×1,5, multiplicativo com a Cadência, só em `updateFiring`. Expira com `dt` de jogo (1888-1892), reset nos dois lugares. Soma por qualquer abate (rifle, drone, fogo, granada, explosões).

**(g) Incendiárias: ok.** `igniteEnemy` reproduz a regra da torreta (`burnTick` só se não queimava, `burnT = TURRET.burnDuration`, renova sem somar). Sorteio por bala, inclusive do leque. Abate por fogo passa por `fireDamage`/`killEnemy`.

**(h) Granada: ok.** 3 e 4 cargas (`gmax` = 2 + nível). Carta fora da recarga soma as cargas na hora, dentro da recarga volta cheia no fim. HUD refaz os indicadores só quando `max` muda.

**(i) Jetpack: ok.** `dash = null` antes de `jetBlast`, então dispara uma vez por investida; `jetBlocked` devolve `true` só ao devolver a recarga, e nesse caso não explode. Ignora jogador e aliado. Dano 20/40/60, raio 90/110/130, empurrão 380/440/500 conferem com `config.js` e com `desc()`. Ver baixo 4.

**(j) Números e `desc`: ok.** Todos os `desc(lvl)` leem de `config.js` e batem com os valores do briefing (15/30/45/60 %; saltos 1-3; +2/3/4/5 %; recarga 25/22/19/16/13 s; 40 % da vida; 3 e 4 cargas). `secondchance` tem `weight` 0,5 e `max` 1; cartas com `max` 1 saem do sorteio ao pegar. `FALLBACK` só entra com menos de 3 cartas disponíveis.

**(k) Resets: ok.** `startRun`: `frenzy`, `secondChanceUsed`, `turrets`, `turretItem`, `grenade`, `jetItem`, novo `Player`. `toTitle`: `turrets`, `frenzy`, `secondChanceUsed`, `resetCardState`, `dash`. A explosão do jetpack não guarda estado.

**(l) Cartas antigas: ok (sem git para comparar com o original; confere com os valores do SPEC §9).** `UPGRADES[0..9]` batem com o SPEC (+18 %, +20 %, +8 %/+35 %, etc.). `fire()` mudou de forma aditiva (baixo 3).

**(m) Desempenho: ok.** Nenhum laço novo por zumbi por quadro além de: Enemy.update (até 2 torretas, trivial), Segunda Chance e Jetpack (consulta de hash pontual). Sem alocação por quadro nas regras novas (`near.slice()` pontual). Partículas e luzes dependem da revisão B.

## Não confirmado
- Comportamento visual e áudio do revive e do escudo (fica com B).
- Contagem real de partículas/luzes com 2 torretas, jetblast e rastros ao mesmo tempo (limite de 8 luzes tratado por `sel`, não medido).
- Nada foi testado no navegador.
