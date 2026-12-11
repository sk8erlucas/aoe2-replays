# Fixtures

Replays de prueba. Los `.aoe2record` y los `.json` generados **no se suben al repo** (traen nombres y perfiles de jugadores), están en `.gitignore`.

Los tests del parser esperan:

| Archivo | Versión | Partida |
|---|---|---|
| `AgeIIDE_Replay_516585531.aoe2record` | VER 9.4, save 68.9, build 185872 | 4v4, mapa 220×220, ~51 s (abandonos tempranos) |
| `AgeIIDE_Replay_516586396.aoe2record` | save 68.9 | 4v4 Black Forest, 48 min, partida completa. Se descarga con `https://aoe.ms/replay/?gameId=516586396&profileId=5675276` (ZIP) |
| `AgeIIDE_Replay_519012025.aoe2record` | save 68.9, build 188329 | 1v1 Arabia, ~23 min. `https://aoe.ms/replay/?gameId=519012025&profileId=199325` (ZIP) |
| `AgeIIDE_Replay_520532792.aoe2record` | save 68.9 | 4v4 Black Forest, 54 min: murallas canceladas, jabalíes y granjas en cola (reporte de [17](../tasks/done/17-murallas-jabalies-granjas.md)). `https://aoe.ms/replay/?gameId=520532792&profileId=3172411` (ZIP) |
| `AgeIIDE_Replay_521966600.aoe2record` | save 68.9 | 3v3 Highland, 57 min: unidades que faltaban y mejoras que no se veían (reporte de [20](../tasks/done/20-aldeanos-parados-y-visor.md)). La copia de `profileId=5675276` no está; se baja con `https://aoe.ms/replay/?gameId=521966600&profileId=5702269` (ZIP) |
| `AgeIIDE_Replay_522164674.aoe2record` | save 68.9, build 188329 | 4v4 Arena, 48 min: puertas del mapa, rendiciones al final y recursos de los `sync` (reporte de [22](../tasks/done/22-puertas-abandonos-y-pestanas.md)). `https://aoe.ms/replay/?gameId=522164674&profileId=397671` (ZIP) |
| `AgeIIDE_Replay_522363603.aoe2record` | save 68.9 | 4v4 Black Forest, 68 min: cancelaciones de la cola, colas llenas y recursos por tipo ([23](../tasks/done/23-recursos-cancelaciones-y-exactitud.md)). `https://aoe.ms/replay/?gameId=522363603&profileId=5675276` (ZIP) |
| `AgeIIDE_Replay_522595678.aoe2record` | save 68.9 | 4v4 Black Forest, 78 min: arbustos de ananá, gallinas y jabalinas ([24](../tasks/done/24-niebla-viajes-y-video.md)). `https://aoe.ms/replay/?gameId=522595678&profileId=397671` (ZIP) |
| `AgeIIDE_Replay_525175086.aoe2record` | save 68.9 | 3v3 Black Forest (bambú), 41 min: tapires (se cazan como jabalíes), cerdos que se llevan a casa y comen minutos después, y peleas para las barras de vida. `https://aoe.ms/replay/?gameId=525175086&profileId=5675276` (ZIP) |

| `AgeIIDE_Replay_526764330.aoe2record` | save 68.9 | 4v4 Michi (bosque cerrado y nieve), 49 min: onagros que abren el bosque, alces y morsas que se cazan como jabalíes, y las granjas de Dekaryn ([39](../tasks/done/39-onagros-caza-y-granjas.md)). `https://aoe.ms/replay/?gameId=526764330&profileId=5675276` (ZIP) |
| `AgeIIDE_Replay_526965921.aoe2record` | save 68.9 | 4v4 Michi, 94 min: onagros que abren caminos en el bosque ([40](../tasks/done/40-onagros-y-caminos-en-el-bosque.md)). `https://aoe.ms/replay/?gameId=526965921&profileId=397671` (ZIP) |

Si falta un archivo, los tests que lo usan se saltean.
