# DEADLIGHT

Horde survival em **3D estilo pixel art (voxel)** com zumbis, em JavaScript ES6 + WebGL (Three.js, incluído na pasta `js/vendor`), sem arquivos de áudio. Câmera de cima, inclinada a 55°, como em jogos de sobrevivência isométricos: o jogo é o mesmo de antes (mesma simulação, mesmos números e controles), só o desenho é 3D.

## Rodar
Precisa de um navegador com **WebGL** (Chrome, Edge, Firefox ou Safari atuais, com a aceleração de vídeo ligada). Sem WebGL a tela de carregamento mostra o motivo.
O jogo usa módulos ES, que não carregam via `file://`. Escolha uma opção:
- Dê dois cliques em `start.command` (macOS), ou
- Rode `python3 -m http.server 8000` nesta pasta e abra http://localhost:8000

## Controles
| Ação | Tecla |
|---|---|
| Mover | WASD / setas |
| Equipar rifle (arma principal) | 1 |
| Equipar granada (2 cargas; 3 ou 4 com a carta Munição de Granada) | 2 |
| Equipar torreta de fogo (2 torretas com a carta Torreta Gêmea) | 3 |
| Construir barricadas (liga e desliga o modo de construção) | Q |
| Chamar o drone (20 s, depois recarga) | E |
| Jetpack: investida na direção em que você corre (recarga de 8 s) | Shift |
| Arremessar granada / posicionar torreta / posicionar barricada (com o item equipado) | Clique esquerdo |
| Alternar mira auto/manual | Espaço |
| Menu de configurações (abre no cursor, pausa) | Botão direito / Esc |
| Mapa grande | M |
| Escolher carta de upgrade | 1 2 3 ou clique |

## Jogar com controle (DualSense / PS5)
O jogo funciona com o controle do PS5 pela Gamepad API do navegador (Chrome, Edge ou Firefox).
**Como conectar:** por cabo USB-C, ou por Bluetooth (segure **PS + Create** até a luz piscar e pareie em Ajustes do sistema). Abra o jogo e aperte qualquer botão: o navegador só enxerga o controle depois do primeiro botão. Aparece o aviso "CONTROLE CONECTADO".
O jogo usa o último aparelho que você mexeu. Mexeu no mouse ou no teclado, volta a mostrar as teclas; apertou um botão do controle, mostra os ícones do PlayStation.
| Ação | Botão |
|---|---|
| Mover | Analógico esquerdo |
| Mirar e atirar com o rifle | Analógico direito (o rifle só atira com o analógico inclinado) |
| Marcar o destino da granada, torreta ou barricada | Analógico direito (a marca fica onde você soltou) |
| Usar o item equipado (arremessar / posicionar) | R2 |
| Item anterior / próximo | L1 / R1 |
| Rifle / Granada / Torreta | ← / ↑ / → (direcional) |
| Barricadas (liga e desliga o modo de construção) | □ |
| Chamar o drone | △ |
| Jetpack (investida) | ○ |
| Alternar mira analógica / automática | L3 (clique no analógico esquerdo) |
| Mapa grande | Touchpad (clique) |
| Pausa e menu | OPTIONS |
| Menus e cartas: navegar | Direcional ou analógico esquerdo |
| Menus e cartas: confirmar / voltar | ✕ / ○ |
**Vibração:** tiro (leve), dano (média), colocar item (toque), jetpack (média), explosão (forte, cai com a distância) e morte (longa). Liga e desliga em Menu › **DualSense** › **Vibração**. Ali também ficam o status do controle e a **Mira no controle** (Analógico ou Automática).
Se o controle desconectar durante a partida, o jogo pausa e avisa.
Se algum botão ou analógico não responder, abra Menu › **DualSense** › **Mostrar leitura**: aparece na tela o nome do controle, o tipo de mapeamento e os valores dos analógicos em tempo real.
Limites do navegador: a luz colorida, os gatilhos adaptativos e a superfície do touchpad não são acessíveis (só o clique do touchpad). A vibração depende do navegador expor o atuador do controle (Chrome e Edge expõem).
## Jetpack
**Shift** (ou **○** no controle) dá uma investida curta de uns 260 de distância na direção em que você corre (parado, na direção da mira). Não é voo: você continua no chão e não atravessa prédios nem casas; barricadas você passa por cima, como sempre. Do ponto de saída até onde você chega fica um **rastro de fogo** que dura uns 4 s e **queima os zumbis** que passam por ele (10 de dano por segundo, como a torreta). O fogo não machuca você nem o aliado. A recarga é de 8 s. O jetpack não troca o item na mão: o rifle continua atirando durante a investida. Se você bater de frente numa parede logo no começo, a recarga volta e o botão pode ser usado de novo.
No Windows, apertar Shift 5 vezes seguidas abre o aviso de Teclas de Aderência do sistema, que tira o foco do jogo e o pausa. Se acontecer, feche o aviso e continue.

## Cartas de level up
Ao subir de nível o jogo pausa e você escolhe 1 de 3 cartas (clique, teclas 1 2 3 ou ✕ no controle). Há 18 cartas: as 10 de sempre (cadência, dano, crítico, projéteis, perfuração, aura, velocidade, ímã, vida e regeneração) e 8 que mudam o jeito de jogar. Cada carta mostra "NV n → n+1" e tem um número máximo de níveis. A que só tem 1 nível sai do sorteio depois de escolhida.
| Carta | Níveis | O que faz |
|---|---|---|
| Balas Incendiárias | 4 | Cada bala tem 15%, 30%, 45% ou 60% de chance de incendiar o zumbi (10 de dano por segundo, por 3 s). Só o seu rifle. |
| Ricochete | 3 | A bala salta para outro zumbi perto (até 260 de distância, sem parede no meio). 1 salto por nível, com 60% do dano do anterior. |
| Frenesi | 4 | Cada abate dá +2%, 3%, 4% ou 5% de cadência, até 10 abates seguidos (+20% a +50%). Zera se ficar 3 s sem matar. |
| Escudo Regenerativo | 5 | Absorve o próximo golpe de zumbi e volta depois de 25 s (22, 19, 16 e 13 s nos níveis seguintes). Começa carregado. |
| Segunda Chance | 1 | Na primeira vez que você morrer, revive com 40% da vida e uma explosão que afasta os zumbis. Uma vez por partida; não é game over. Aparece menos que as outras. |
| Munição de Granada | 2 | +1 carga de granada por nível (3 e 4 cargas). |
| Torreta Gêmea | 1 | 2 torretas ao mesmo tempo (2 cargas; a recarga só começa depois da segunda). |
| Explosão do Jetpack | 3 | No fim da investida, uma explosão empurra e fere os zumbis em volta (raio 90, 110 ou 130; dano 20, 40 ou 60). |
No menu (botão direito) › **Status** aparecem as linhas das cartas que você pegou. Os números exatos ficam em `js/config.js › UPG`.

## Aliado (bot)
Em toda partida há um aliado **preso numa gaiola** num lugar aleatório, de 600 a 1000 unidades de onde você nasce. Ele aparece no minimapa como um ponto âmbar pulsando, e uma seta âmbar na borda da tela aponta para ele quando está fora da tela (a gaiola também brilha à noite). **Encoste nela** para libertar.
Depois de solto ele anda perto de você (de uns 90 a 220 de distância, contornando prédios) e atira sozinho no zumbi mais perto, com metade do seu rifle básico (7 de dano, 1,7 tiros/s, sem críticos e sem os seus upgrades). Os abates dele contam no placar e soltam XP como os do drone.
Os zumbis também atacam o aliado quando ele está mais perto que você. Se a vida dele zerar, ele cai e levanta sozinho em cerca de 15 s (cerca de 5 s se você ficar a menos de 120 de distância). Os números ficam em `js/config.js › BOT`.
Os recordes (3 melhores tempos) ficam no menu do título, em **Recordes**.

Se o jogo ficar pesado no seu computador, abra o menu (botão direito) › **Vídeo** e mude **Sombras** para *Baixa* (só sol/lua, sem sombra da lanterna) ou *Desligadas*, desligue a **Neblina** e a **Chuva** ou reduza **Partículas** (que também diminui a chuva e o sangue). **Mostrar FPS** exibe os quadros por segundo.
O cenário é desenhado em 1/3 da resolução da tela e ampliado sem suavizar, e é isso que dá o visual de pixels grandes. Prédios e árvores que ficam na frente do personagem ficam pontilhados, e quem está escondido atrás deles aparece como uma silhueta colorida (ciano = você, verde = aliado, vermelho/laranja/roxo = zumbis).

Detalhes técnicos em [SPEC.md](SPEC.md). Fonte: Pixelify Sans (SIL Open Font License). Gráficos 3D: [Three.js](https://threejs.org) r187 (licença MIT, em `js/vendor/three/`).

## Destruição
Casas, celeiros, prédios de concreto e árvores quebram em blocos. Tiro (seu e do aliado) lasca poucos blocos da parede e algumas folhas da copa, e nunca derruba um prédio sozinho. Granada arranca um rombo grande: uma casa cai com 1, o celeiro com 2 e o prédio de concreto com 3 no meio dele; árvores perto da explosão viram toco. O prédio que cai deixa um monte de entulho que atrasa você, o aliado e os zumbis (como a água), some da colisão e aparece no minimapa. Os blocos soltos voam, quicam e ficam no chão por ~25 s. Uma nova partida devolve o mapa inteiro. Tanques de óleo, fonte, ponte e cerca não quebram.

## Rinoceronte
A partir da AMEAÇA 4 aparece, raramente, um rinoceronte: muito lento e muito forte. Ele para, raspa o pé e mostra no chão uma faixa laranja com o caminho da investida; nos últimos instantes a direção trava e a faixa fica vermelha. Saia da faixa. Na corrida ele destrói barricadas, torreta, árvores e qualquer zumbi no caminho, e te acerta com 45 de dano e um empurrão forte. Prédios não quebram: se bater num, fica tonto. Depois de cada investida ele fica cansado alguns segundos, a hora de atirar.

## Clima, chuva e postes de luz
O jogo ficou mais sombrio: a noite é bem escura e fria, com a lanterna azul-prateada e as bordas da tela escurecidas. Fique de olho nas laterais, porque zumbis podem aparecer ali no escuro. Se ficar escuro demais, troque a **Iluminação** em Menu › **Vídeo** (Crepúsculo ou Dia).
Chove na diagonal, com respingos no chão e rajadas de vento de vez em quando. A chuva clareia perto da lanterna e do fogo. Para desligar, vá em Menu › **Vídeo** › **Chuva** (ON/OFF). A quantidade segue **Partículas**.
Na cidade (MARLAND) há **postes de luz** na praça e nas ruas. Alguns estão apagados, outros falham e piscam. Os mais próximos de você iluminam o chão. Eles não bloqueiam o caminho e não quebram.
Os tiros são traços vermelho-alaranjados finos e, ao acertar, soltam uma estrela de faíscas. No cano sai um clarão em pixel art (sprite) com fumaça, e a bala deixa um rastro curto de brasas e fiapos de fumaça (seu, do aliado e, só o clarão, do drone). O clarão e o rastro dependem do menu **Vídeo › Partículas**. O sprite só carrega com o jogo aberto pelo servidor local (veja **Rodar**); sem ele, volta o clarão laranja simples. O sangue é feito de pixels escuros, com raios de pixels e poças granuladas no chão.
