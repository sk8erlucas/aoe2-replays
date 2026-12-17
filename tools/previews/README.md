<!-- coderabbit-ai-generated:v1 -->

# Capturas y video del visor

Abrí una partida anonimizada en la vista previa. Quitá perfiles, nombres originales y chat antes de grabar. No publiques el replay de origen ni sus datos JSON. Estos comandos requieren Python, FFmpeg con WebP y H.264, y un navegador ya abierto con `coderabbit-agent-browser` o `agent-browser` (opción `--browser`).

## Capturas

1. Con una ventana de 1600 × 1000, guardá `home.png`, `viewer.png` y `analysis.png` desde la portada, el visor y la pestaña de análisis.
2. Del canvas del mapa, guardá `close-canvas.png` en una vista cercana, `map-canvas.png` al pulsar **Mapa** y `farms-canvas.png` con la cámara sobre un poblado con granjas. Para tomar solo el canvas desde la página actual:

   ```sh
   coderabbit-agent-browser eval 'document.querySelector(".stage canvas").toDataURL("image/png")' |
     python -c 'import base64,json,sys; sys.stdout.buffer.write(base64.b64decode(json.load(sys.stdin).split(",")[1]))' > map-canvas.png
   ```

3. Corré `python tools/previews/media.py pack-images <carpeta-de-capturas>` desde el repo. Conserva las dimensiones de las variantes de portada, documentación y vista previa en redes. Revisá el encuadre y los tamaños antes de subir los archivos. `python tools/previews/media.py resource-icons` recorta las cuatro insignias de recursos desde el atlas de sprites del repo.

## Video

Con la misma página y el idioma ya configurados, grabá el recorrido en el navegador:

```sh
python tools/previews/media.py record-start /tmp/aoe2-demo.webm
# Pasá por la portada, el visor, el mapa entero y el análisis.
python tools/previews/media.py record-stop
python tools/previews/media.py encode-video /tmp/aoe2-demo.webm /tmp/aoe2-demo.mp4
```

El MP4 queda listo para previsualizar. Los títulos localizados o la música son una edición posterior. Mantené el crédito del arte en [CREDITS](../../apps/web/public/images/CREDITS.md).
