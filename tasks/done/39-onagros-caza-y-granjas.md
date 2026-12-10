# 39: Onagros que abren el bosque, caza con arco y granjas que desaparecían

Reporte de Lucas del 10/12/2026 sobre la partida [526764330](https://aoe2replays.sitemaster.com.ar/m/526764330?p=5675276), 4v4 en Michi (mapa de bosque cerrado y nieve). El replay está en `fixtures/` (fuera de git).

> "El onagro tira árboles, lo cual es muy importante en este tipo de mapa. El jabalí o su variante no se ve que lo ataquen los aldeanos: los aldeanos lo cazan con arco y flecha y acá comienzan a comerlo directo. Al jugador Dekaryn se le ven aldeanos trabajando sobre granjas pero las granjas no se ven."

## Onagros
- [x] **Atacar el suelo** (`ATTACK_GROUND`): el motor no lo mandaba a cada unidad (faltaba en `MOVING_COMMANDS`), así que el asedio ni caminaba. Ahora camina hasta tener el punto a su alcance y dispara ahí cada recarga del juego hasta la próxima orden (`#groundFire`, `#fireAtGround`). Las piedras se dibujan hacia el punto (`shotsAt`). No busca otros blancos mientras tanto (`#autoFight` lo saltea).
- [x] **Árboles que caen**: la explosión con nivel 1 o menos (dato del juego: Onagro y Onagro de asedio; el Mangonel tiene 2 y no tira árboles) voltea los árboles a su radio del punto: 1,25 casillas el Onagro y 1,5 el de asedio (`#fellAround`). La casilla queda libre para caminar y deja tocón. La madera de esos árboles se pierde (estimado).
- [x] **Tipo mejorado durante la simulación** (`#upgradedType`): las mejoras de unidad (Mangonel → Onagro) se aplican recién al final (`#applyUpgrades`), así que durante la simulación un onagro seguía siendo mangonel. Por ahora solo lo usa el disparo al suelo; las peleas siguen con el tipo base mientras simulan.
- [x] **Soldados sobre un árbol**: cualquier unidad de tierra a la que mandaban sobre un recurso se ponía a recolectar (en la partida, los onagros de Pablo talando). Ahora solo los aldeanos; el resto camina hasta ahí.
- En la partida, Pablo tenía mangoneles a los 27 min (no tiran árboles), onagros desde los 31:31 y de asedio desde los 35:03. Caen 50 de los 127 árboles alrededor de los puntos donde disparó.
- No se modela el daño a unidades y edificios del disparo al suelo (los edificios los sigue estimando `#estimateRazed`), ni los árboles que tira un onagro al disparar a otra cosa.

## Caza
- [x] **Primero se lo mata, después se come**: un animal con datos del juego (`animals` en `game-data.json`: vida y armaduras) se baja antes de comerlo. Los cazadores le disparan desde su alcance (3 casillas) con el ataque del cazador del juego (3 cada 2 s contra armadura 0 en un jabalí de 75: unos 25 s con dos, 8 con seis); recién cuando cae empiezan a comerlo (`#huntDamage`). Las ovejas también (7 de vida), cuerpo a cuerpo.
- [x] **Arco y cadáver en el mapa**: mientras el animal vive el cazador usa la animación de ataque del juego (con arco; `villagers.py` extrae ahora `hunter_attackA`), y el animal caído se dibuja con el cadáver del juego (`dead` del animal: `BOARX_D` y los demás) (`shootsPreyAt`, `carcassOf`).
- [x] **Centro urbano que le dispara al animal**: la orden del centro urbano sobre el jabalí (con aldeanos adentro para tener más flechas) le baja vida con el ataque del juego, y las flechas se ven hasta que cae.
- [x] **Aldeanos que salen sobre el punto de reunión**: al sacarlos del centro urbano, los que tenían el punto de reunión sobre un animal, un recurso o un edificio van a eso, como los recién entrenados (`#ungarrison`). En la partida Pablo mete 6 aldeanos (2:10), le dispara al alce con el centro (2:12), le pone el punto de reunión encima y los saca (2:17): quedaban parados al lado del alce.
- [x] **Animales de Michi**: el alce (2737) y la morsa (1924) se cazan como el jabalí (se atraen de a uno: `DANGEROUS_ANIMALS`); la morsa y el oso polar (2090) no tenían nombre (parser y `LEGEND_FIXES`). El oso polar no da comida.

## Granjas
- [x] **Granjas borradas con gente trabajando**: cuando el motor tiene más objetos que los que contó el juego, `#razeMissing` tumba los edificios que ninguna orden vuelve a nombrar, y las granjas nunca se nombran (el granjero sigue solo). Elegía las de Dekaryn (26) y Descomponido (12) con granjeros encima. Ahora una granja que alguien cultiva, entonces o después, está en pie: quedó 1 de 38, sin nadie que la trabaje después.
- [x] **Una granja por constructor**: con 10 aldeanos y 5 granjas encoladas con Shift, los que sobraban al terminar la primera buscaban una granja libre terminada, no había (las otras seguían en construcción) y terminaban los 5 en la misma. Ahora van a ayudar a construir la granja sin terminar más cercana y se quedan con la que esté libre (`#farmTaken`, `#foundationNear` con filtro).
- [x] **Sobre su granja**: el que la construyó caminaba desde el borde; ahora camina hasta ella antes de cultivar. Granjeros fuera de su granja en la partida: del 8,2 % al 2,5 % de las muestras.
- [x] Si una granja cae de verdad (destruida o borrada), su granjero deja de cultivar (`farmWork`, como las trampas para peces).

## Datos del juego
`gamedata.py` exporta además `blast` de cada unidad (radio y nivel), `animals` (vida, armaduras y cadáver de cada animal que da comida) y `hunter` (ataque, recarga y alcance del cazador). Solo se agregaron campos: ningún número existente cambió.

## Medido
Con `tools/measure/objects.mjs` sobre 4 replays con `object_totals` (522164674, 522363603, 525175086 y 526764330), antes y después:

| | Antes | Ahora |
|---|---|---|
| Muertes a tiempo | 91,2 % | 92,1 % |
| Muertes que no llegan | 1,2 % | 1,0 % |
| Posición 30-40 min (p90) | 6,73 casillas | 6,14 casillas |
| Posición pasado el minuto 40 (típica) | 9,86 casillas | 9,78 casillas |

El conteo de objetos no cambia y el motor tarda lo mismo.

## Quedó para después
- Que un onagro que dispara a unidades o edificios también voltee los árboles alrededor, y el daño del disparo al suelo.
- Usar el tipo mejorado (`#upgradedType`) en las peleas mientras se simula: hoy un Caballero pelea como Caballero hasta el final aunque ya sea Paladín.
- El jabalí que persigue al aldeano que lo atrae (hoy solo se mueve con los clics sobre él) y el daño que le hace.

## Correcciones de la revisión de CodeRabbit
- `#upgradedType` cuenta también las investigaciones terminadas antes de que saliera la unidad: las órdenes de cola nombran siempre la unidad base.
- Un onagro que dispara al suelo ya no cuenta como sitiador del último edificio que atacó.
- La carcasa empieza a pudrirse cuando cae el animal (por los arcos o por las flechas de un edificio), no cuando alguien empieza a comerlo.
- El recorte de las granjas y trampas caídas se hace antes de calcular las reservas, y otra vez después de `#razeMissing`; si cambió algo, `#settleRelics` recalcula las reservas.
- El cazador no suma comida (`stockTimeline`) ni hace viajes al centro (`#tripAt`) mientras le dispara al animal: recién desde que cae.
- Una granja cuenta como trabajada solo mientras su granjero vive.
- `#groundFire` ignora puntos fuera del mapa, para que `#fellAround` no recorra una zona sin límite con un replay mal formado.
