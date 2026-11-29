# DEADLIGHT: histórico de mudanças

A mais nova fica em cima. As datas não estavam registradas; troque os títulos pela data real quando souber.

## Mais recente: 8 cartas novas de level up
As 10 cartas antigas continuam iguais. Agora há 18 no total, e as novas aparecem no sorteio normal de cada level up. Cartas com vários níveis mostram "NV n → n+1".
- **Balas Incendiárias** (ofensiva, até 4 níveis): cada bala tem 15%, 30%, 45% ou 60% de chance de incendiar o zumbi (queimadura da torreta: 10 de dano por segundo, 3 s). Só as balas do seu rifle. A bala fica laranja com ponta amarela, o clarão do cano fica mais quente e o zumbi solta chamas e brasas ao pegar fogo.
- **Ricochete** (ofensiva, até 3): depois de atravessar o que podia, a bala salta para o zumbi mais próximo (até 260 de distância, sem prédio no meio). Cada salto causa 60% do dano do anterior, e o crítico é herdado. Bala que bate em parede não ricocheteia. Aparece um traço laranja-claro entre os alvos.
- **Frenesi** (ofensiva, até 4): cada abate (seu, do drone, do fogo, da granada) dá +2%, 3%, 4% ou 5% de cadência do rifle, até 10 abates seguidos (+20% a +50%). Se ficar 3 s sem matar, tudo zera. Um indicador "FRENESI x7" aparece acima da barra de itens e anéis laranja giram nos seus pés. No menu Status a Cadência mostra o bônus.
- **Escudo Regenerativo** (defesa, até 5): uma bolha ciano absorve o próximo golpe de zumbi (inclusive a investida do rinoceronte, mas o empurrão continua). Você começa com ele carregado. A recarga é de 25 s e cai para 22, 19, 16 e 13 s nos níveis seguintes. Um arco embaixo dos pés mostra a recarga. Depois de quebrar, você fica 0,3 s sem levar dano.
- **Segunda Chance** (defesa, só 1 nível, aparece menos que as outras): na primeira vez que você morrer na partida, revive com 40% da vida, 2 s invencível, e uma explosão dourada empurra os zumbis e causa 30 de dano. Só vale uma vez por partida. Não é game over e não grava recorde.
- **Munição de Granada** (habilidade, até 2): +1 carga por nível, ou seja, 3 e depois 4 granadas seguidas. A recarga continua de 6 s e só começa quando você gasta a última. Os indicadores do slot encolhem (3 cargas) ou viram uma grade 2×2 (4 cargas).
- **Torreta Gêmea** (habilidade, 1 nível): 2 cargas e 2 torretas ao mesmo tempo. A recarga de 25 s só começa depois da segunda. A segunda torreta tem uma faixa amarelo-esverdeada para você distinguir. O fantasma de colocação mostra qual das duas você está posicionando ("1/2", "2/2"). Zumbis atacam a torreta mais próxima, uma por vez.
- **Explosão do Jetpack** (habilidade, até 3): no fim da investida, uma explosão empurra os zumbis: raio 90, 110 ou 130, empurrão 380, 440 ou 500 e dano 20, 40 ou 60. Não machuca você nem o aliado. Se você bater na parede e a recarga voltar, não há explosão.
- Bom saber: o escudo é gasto por qualquer contato, inclusive o encostão do rinoceronte, e a invencibilidade de 0,3 s é curta: um rinoceronte em investida pode acertar de novo logo depois. A explosão do jetpack pode errar zumbis que acabaram de nascer.
- Também corrigido na revisão: dois zumbis encostados nas duas torretas já não batem em dobro; a bolha do escudo não treme mais no chão; a coluna de luz da Segunda Chance fica reta com vento; o indicador do Frenesi sobe em janelas estreitas para não cobrir o aviso de pausa; o ricochete respeita a opção Partículas.
- Nada foi testado no navegador nem medido. Custos de desenho são estimativas. Em janelas muito estreitas (menos de ~700 px) as cartas quebram em duas fileiras. A luz do estouro do escudo sai âmbar em vez de ciano.

## Antes: clarão de tiro novo
- **Clarão no cano:** ao atirar, sai do cano uma chama de sprite pixel art (um "SMG burst"), com fumaça que sobe. Dura uns 0,23 s e some aos poucos. Vale para você, para o aliado (um pouco menor) e para o drone (pequeno e azul-ciano, em metade dos tiros). Ele aparece por cima de prédios e árvores.
- **Rastro da bala:** o tiro do rifle (seu e do aliado) solta brasinhas que esfriam de amarelo a vermelho escuro e fiapos de fumaça cinza clara, só nos primeiros metros do voo. O drone continua com o traço ciano, sem rastro.
- **Partículas** em Vídeo: Alta mostra o clarão inteiro, em todos os tiros, com rastro completo e fumaça; Média encurta o clarão e reduz o rastro; Baixa encurta mais, mostra o clarão em um tiro de cada dois e deixa o rastro bem mais leve, sem fumaça.
- O clarão laranja antigo ficou só como reserva: volta sozinho se a imagem não carregar. Abra o jogo pelo servidor local (`start.command` ou `python3 -m http.server`), senão a imagem não carrega.
- Só a aparência mudou: dano, cadência, velocidade da bala, alcance, perfuração, mira e abates são os mesmos. Nada foi testado no navegador nem medido. Se o fogo parecer nascer dentro da arma, avise: o ponto de saída do clarão foi estimado.

## Antes: mais sombrio, chuva, postes, tiros e sangue
- **Aviso: a noite ficou bem mais escura.** O céu, o chão e a lua estão mais fechados e frios, a lanterna ficou azul-prateada e as bordas da tela escurecem mais (vinheta azul-marinho). O crepúsculo e o dia ficaram nublados, com cores menos vivas. A neblina ficou mais baixa e mais densa. As bordas escuras podem esconder zumbis que chegam de lado: fique atento. Se ficar escuro demais, troque a **Iluminação** em Vídeo.
- **Chuva:** riscos de chuva caem na diagonal, com respingos no chão. De vez em quando vem uma rajada de vento que inclina, acelera e alonga a chuva. A chuva clareia perto da lanterna e das luzes, e fica avermelhada perto de fogo. É mais forte à noite e mais fraca de dia. Liga e desliga em **Vídeo › Chuva** (ligada por padrão); a quantidade segue **Partículas** (Alta 100%, Média 60%, Baixa 30%).
- **Postes de luz** na cidade (MARLAND): uns 40, na praça e ao longo das ruas. Alguns estão apagados, alguns falham e piscam, alguns estão tortos. Os mais próximos de você iluminam o chão de verdade; os outros só brilham. Não bloqueiam o caminho e não quebram.
- **Tiros:** o rastro da bala é um traço vermelho-alaranjado fino, com cauda mais longa que esfria para vermelho escuro (o do aliado é mais fino e escuro; o do drone continua ciano). O clarão do cano é laranja. Quando a bala acerta, sai uma estrela de faíscas brancas e laranja.
- **Sangue:** agora é feito de pixels duros, vermelho-escuro a quase preto. Ao acertar, saem pixels e raios finos de pixels que deixam respingos no chão. Na morte, sai uma explosão maior de pixels, pedaços escuros que quicam, raios para os lados e um clarão curto laranja (verde no Tank). A poça aparece na hora, granulada, em vez de crescer devagar. Quando há muito sangue no ar, cada morte solta menos pixels, e o sangue é reduzido em **Partículas** Média e Baixa.
- **Kit médico:** ganhou um brilho vermelho suave, para continuar visível no escuro.
- Só a aparência mudou: nenhuma regra, dano, cadência, velocidade, alcance, nascimento de zumbis ou colisão mudou. Nada foi testado no navegador nem medido: se pesar, desligue a **Chuva** ou reduza **Partículas** no menu Vídeo.

## Antes: fogo ainda mais vivo
- **Chamas recortadas:** o fogo agora tem borda dura em camadas (borda vermelho-escura, corpo e miolo quase branco), contorno irregular que sobe, pontas separadas em "dedos" de alturas diferentes e fagulhas soltas acima do topo. As chamas são mais altas.
- **Vento:** uma rajada irregular inclina as chamas altas e empurra o fogo e as brasas. As chamas também se inclinam para trás quando a fonte está correndo.
- **Luz no chão:** o fogo deixa uma poça de luz laranja no chão, que treme. Aparece sob zumbis queimando, ao longo do jato da torreta, nas explosões e no rastro do jetpack.
- **Torreta:** o jato tem um fio fino e quente no meio, um corpo de chamas e um leque no fim do alcance. Pinga fogo que cai no chão e vira poça de chama por cerca de 1 s. O bico fica incandescente enquanto ela atira.
- **Zumbis queimando:** chamas na cabeça, nas costas e nos braços (uma a mais nos Tanks e rinocerontes), que esticam e se inclinam para trás quando correm. Saem fiapos de fumaça escura da cabeça, e o corpo vai escurecendo (chamuscado) enquanto queima e clareia devagar depois que o fogo apaga. A luz de cada um varia de tamanho e de tom com a chama. Perto de você saem mais brasas do que longe.
- **Jetpack:** o rastro virou uma parede baixa de fogo com lambidas irregulares, algumas bem mais altas. No fim, a fumaça fica cinza clara e rala. A saída solta línguas altas e fagulhas quentes.
- **Granada:** a bola de fogo tem forma de cogumelo (pé que rola no chão, haste estreita e cabeça que abre), com fagulhas mais longas e quentes, uma terceira onda de choque mais fina e distante e uma poça de luz grande no chão. O fogo no chão depois da explosão fica 30% mais frequente, e as pedras grandes voam em chamas.
- **Tank e torreta destruída:** a explosão roxa ganhou luz laranja no chão, fagulhas em arco e três raios curtos.
- **Brasas:** metade sobe com o calor e metade sobe em arco, perde força e cai apagando. Todas balançam de lado.
- Só a aparência mudou: dano, queimadura (3 s, 10 por segundo), alcance, cone, recarga, rastro e ignição são os mesmos. Nada foi testado no navegador nem medido: o fogo usa menos quadrados na tela, mas o desenho de cada chama ficou mais pesado (custo estimado). Se pesar, reduza **Partículas** no menu Vídeo.

## Antes: fogo novo
- Todo fogo do jogo tem o mesmo visual agora: chamas em forma de língua, que sobem, balançam e esfriam de branco-amarelo a laranja, vermelho e brasa escura. As luzes do fogo tremem mais.
- **Torreta:** o jato virou um feixe de línguas de fogo, com a boca mais clara e a ponta vermelha, subindo um pouco no fim do alcance. Solta brasas e um sopro de fumaça. Parada, mantém uma chama-piloto pequena no bico.
- **Zumbis queimando:** têm chamas no corpo (3, ou 4 nos grandes) que balançam e encolhem quando a queimadura está acabando. O corpo pisca em laranja junto com a luz.
- **Jetpack:** o rastro, a saída, o jato e a chegada usam o fogo novo, com brasas que esfriam e piscam.
- **Granada:** a bola de fogo ganhou línguas em volta, e o chão onde ela explodiu solta chamas pequenas e brasas por uns 9 s.
- **Tank e torreta destruída:** a explosão continua roxa, mas agora tem um miolo de fogo laranja.
- Só a aparência mudou: dano, queimadura, alcance, recarga e os outros números são os mesmos. Nada foi medido ainda; o fogo deve pesar o mesmo ou menos que antes (estimado).

## Antes: zumbis redesenhados
- Walker, Runner, Tank e Rinoceronte ganharam um visual novo, mais arredondado e com mais detalhe: roupa rasgada com manchas de sangue, botas escuras, mãos pálidas, olhos fundos e boca escura.
- **Walker:** ombros caídos e cabeça menor com cabelo. **Runner:** magro, curvado, com o pescoço esticado e a boca aberta. **Tank:** peito largo, colete nas costas, ombreiras com ponta e sobrancelha pesada. **Rinoceronte:** corpo em barril com placas de couro nas costas e nos lados, focinho largo e dois chifres (um grande e um pequeno).
- Só a aparência mudou: vida, velocidade, tamanho, dano e comportamento são os mesmos. O piscar branco ao levar tiro ficou um pouco mais forte.
- Cada zumbi tem mais detalhes na tela, então em computador fraco o jogo pode pesar mais com hordas grandes (nada foi medido ainda). Se acontecer, reduza **Sombras** ou **Partículas** no menu Vídeo.

## Antes: Jetpack
- Novo item: **Shift** (ou **○** no controle) dá uma investida curta na direção em que você corre. Parado, vai na direção da mira.
- Deixa um **rastro de fogo** do ponto de saída até onde você chega. Ele dura uns 4 s e queima os zumbis que passam, com a mesma queimadura da torreta.
- Não atravessa prédios nem casas. Barricadas você continua passando por cima.
- Recarga de 8 s. Se você bater de frente numa parede logo no começo, a recarga volta.
- Não troca o item na mão: o rifle atira durante a investida.
- O chão fica chamuscado onde o rastro passou, e o personagem ganhou bicos de jato na mochila que acendem na investida.
- Novo slot JETPACK na barra de itens, depois do drone, e nova linha nos menus de controles. No Windows, apertar Shift 5 vezes abre o aviso de Teclas de Aderência e pausa o jogo.
- Kits médicos de walkers e runners caem um pouco menos (3% em vez de 4%).

## Antes do jetpack (datas não registradas)
- **Destruição:** casas, celeiros, prédios de concreto e árvores quebram em blocos. Tiro lasca pouco, granada arranca rombos e derruba prédios, que deixam entulho que atrasa todo mundo.
- **Rinoceronte:** a partir da AMEAÇA 4 aparece, raramente, um rinoceronte lento e muito forte. Uma faixa no chão mostra o caminho da investida dele.
- **Explosão da granada:** agora tem fogo, coluna de fumaça com cabeça de cogumelo, terra e pedra voando, cratera no chão e som mais forte. O som abafa quando a explosão é perto.
- **Zumbis nascem mais perto se você fica parado:** depois de uns 3 s quase sem andar, o ritmo de nascimento sobe até o dobro e os zumbis surgem logo fora da tela, pelos 4 lados. Andar alivia a pressão.
