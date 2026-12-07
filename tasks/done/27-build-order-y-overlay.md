# 27 · Build order paso a paso y exportación a AoE2 Overlay

> Movido a `done/` el 06/12/2026: lo que quedaba abierto pasó a [`PENDIENTES.md`](../PENDIENTES.md) y lo que hay que probar a mano, a `PRUEBAS.md` (eliminado el 06/12/2026).

Objetivo: una pestaña **Build order** en el panel derecho del visor que muestre la apertura de un jugador como guía (qué hacían sus aldeanos cada X segundos y qué ordenó), sincronizada con la reproducción, y un botón para llevarla a [AoE2 Overlay](https://github.com/sk8erlucas/aoe2-overlay) (repo hermano, `age_overlay` en local) y practicarla encima del juego.

## Cómo quedó

```text
Replay (motor) ──► buildOrderSteps(replay, jugador, { every, untilMs, military })   packages/viewer/src/buildOrder.js
                       │
                       ├──► BuildOrderPanel (pestaña "Build order")                  apps/web/src/components/BuildOrderPanel.tsx
                       │
                       └──► toOverlayStrategy + encodeStrategy                       apps/web/src/lib/overlayStrategy.ts
                                   │  link: <overlay>/estrategias/importar#bo=1.<base64url(deflate-raw(JSON))>
                                   ▼
                     AoE2 Overlay: /estrategias/importar → vista previa → editor → publicar
```

- **Motor** (`buildOrder.js`, sin DOM): un paso cada 15/30/60 s o cada vez que cambia la cantidad de aldeanos. Cada paso trae los aldeanos por tarea (`villagerJobsAt`: comida, madera, oro, piedra, construyendo y "sin tarea", que junta parados, caminando, peleando y en guarnición), los cambios contra el paso anterior, la edad y las órdenes desde el paso anterior agrupadas (4 aldeanos encolados seguidos son una línea). Las órdenes y los clics son exactos; las tareas de los aldeanos y las llegadas a cada edad sin los avisos del juego, estimados.
- **Pestaña**: jugador, intervalo, mostrar u ocultar unidades militares; la hora de cada paso salta a ese momento; el paso actual se resalta y el panel lo sigue (solo se desplaza la barra lateral, no la página).
- **Exportación**: "Hasta" llegar a Feudal / Castillos, minuto 10 / 15 / 20 o el final. "Abrir en AoE2 Overlay" abre su página de importación en otra pestaña; también "Copiar JSON" y "Descargar JSON". El formato es el de la comunidad (Build Order Guide / RTS Overlay) que usa el overlay: `villager_count`, `age`, `time` (segundos de juego, igual que el reloj del overlay), `resources` con `builder`, y las órdenes como `notes` en el idioma de la interfaz. Los pasos sin cambios se omiten. La fuente (`source`) es el link a la partida solo si es online (`/m/<id>`, públicas); los replays subidos pueden ser privados.
- **Por qué el fragmento**: la estrategia viaja en `#bo=...`, así no llega al servidor del overlay ni a sus logs, no hace falta una API compartida ni cuentas vinculadas, y nada se guarda hasta que el usuario lo publica. La página de importación valida con el esquema del overlay y corta lo que descomprimido pasa 256 KB.
- **Overlay** (rama `feat/importar-desde-replays` de `age_overlay`): `apps/web/src/lib/transfer.ts` (decodificar y validar, con tests), `/estrategias/importar` (vista previa, "Editar y publicar", "Descargar JSON") y `?importada=1` en `/estrategias/nueva`: el editor arranca con la estrategia, que espera en `sessionStorage` si hay que iniciar sesión. Documentado en su `strategies/README.md`.

## Pendiente
- [→] Probar el recorrido completo en producción (aoe2replays → aoe2overlay) cuando se despliegue el overlay; antes, a mano con las dos webs en local (`OVERLAY_SITE` está fijo en `overlayStrategy.ts`).
- [→] App de escritorio: abrir la estrategia directo con `ageoverlay://` (hoy el link solo sabe `ageoverlay://strategy/<slug>`, para estrategias publicadas: el camino es publicarla en la web y abrirla desde ahí). Necesitaría guardar estrategias locales en el overlay.
- [→] Íconos del juego en las insignias de recursos (hoy son texto): usar los de `tools/sprites` si se extraen los íconos de recursos.
- [→] Pasos más "de guía": detectar "atraer jabalí", "ovejas → madera", etc. Hoy los cambios se dicen por recurso ("+2 madera, −2 comida").
- [→] Recortar el aviso de recursos que no suman: el overlay avisa cuando `food + wood + gold + stone + builder` no da `villager_count`, y acá no suman los que están sin tarea (caminando o parados). Se dejó así a propósito: el total de aldeanos es lo que mira quien sigue la guía.
