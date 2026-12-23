# 49 · Reliquias, comercio, tropas adentro y minimapa

Segunda tanda del pedido del 23/12/2026 ([48](./48-fidelidad-visual.md)): cosas que el motor ya sabía y el visor no mostraba, y los recursos con los que empieza cada jugador.

## En el mapa
- **Reliquias.** Desaparecían cuando el monje las levantaba. Ahora se ven con él hasta que las deja o muere. El cursor sobre el monasterio dice cuántas hay.
- **Carretas.** Usan el gráfico cargado (tipo 204) desde el mercado ajeno hasta el propio, y el vacío (128) a la ida.
- **Tropas adentro.** Una bandera del color del jugador sobre el edificio, como en el juego, y la cantidad al pasar el cursor. Sale de las órdenes, así que es estimada; se corta en lo que entra (15 en el centro urbano, 20 en el castillo, 5 en las torres). Con la niebla de un jugador, la cantidad solo se dice de lo suyo.
- **Cursor.** Un anillo bajo la unidad, o la base del edificio o la mina.

## Minimapa
Marca oro, piedra, arbustos y reliquias, y dibuja los edificios a su tamaño (antes eran todos el mismo punto) y los muros más finos. Con niebla, los recursos aparecen solo en lo explorado. Los huecos de una casilla dentro de un bosque ya no salpican el mapa de lejos.

## Recursos iniciales
El primer total del replay (`resource_totals`, a los 9 a 18 s) es exacto y permite comprobarlo:
- **Sin centro urbano** (Nomad 524507233, Graupel 526507070): 1075 en vez de 700. La diferencia es lo que cuesta un centro urbano: 275 de madera y 100 de piedra.
- **Persas**: 100 más (50 de comida y 50 de madera), en las tres partidas con centro urbano. En las nómades arrancan como el resto.
- **Chinos, mayas, hunos y lituanos**: sus bonus son los conocidos del juego, sin partida para comprobarlos. Por eso ningún bonus se aplica si no acerca la estimación al primer total.
- **Aztecas**: un tercio más de oro por reliquia, también sin comprobar por separado.

En las ocho partidas, el primer total estimado coincide con el del juego en 51 de 52 jugadores (el otro difiere en 10).

## Mediciones
- `stock.mjs`, Graupel, minutos 0 a 10: error medio de 40 a 19; después, casi igual. Las otras dos (526764330 y 522164674), casi iguales.
- `objects.mjs`: igual en 526764330 y 522164674. En las nómades cambia un poco la posición (Graupel, minutos 30 a 40: de 2,49 a 2,53 casillas; Nomad, minutos 20 a 30: de 2,71 a 2,64), porque cambia qué compras se pudieron pagar.
