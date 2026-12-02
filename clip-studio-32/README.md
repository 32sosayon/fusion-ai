# Clip Studio 32 · v1.0.0

Editor local en español para material propio de 32sosayon. El software no incluye tus fotografías, audios, claves ni videos privados.

## PC Linux

Extrae el ZIP y ejecuta:
```sh
cd Clip-Studio-32/linux
./Clip-Studio-32.sh
```
Si el gestor de archivos deshabilita el bit ejecutable: `sh Clip-Studio-32.sh`.

Requisitos en Debian/Ubuntu:
```sh
sudo apt install ffmpeg python3 python3-tk python3-numpy python3-pil python3-pil.imagetk fonts-dejavu-core
```
El programa no necesita sudo, CUDA, GPU ni Internet para componer.

1. Elige un MP3/WAV/M4A/FLAC o MP4 con tu audio y un retrato autorizado.
2. Escribe, por ejemplo, «Haz un Short nocturno de 15 segundos con mi canción».
3. Pulsa **Crear automáticamente**. El modo Auto busca un tramo en los primeros 3 minutos usando el arranque, la energía y los cambios de volumen. Puedes fijar el inicio manualmente.
4. Guarda un MP4 H.264/AAC 9:16 (720×1280 por defecto, 24 fps), un plan JSON y dos JPG 1080×1920. A destaca el rostro; B usa un recuadro editorial y ambiente. Selecciona «Solo portadas» para ejecutarlo sin renderizar. Para fuentes MP4 se puede recortar en vertical o escribir «horizontal» en el modo Recortar.
5. Opcional: si ya tienes Ollama local, escribe el nombre exacto del modelo. Solo se le dan tu consigna y las características numéricas del tramo, no la foto, el audio ni el MP4. Sin modelo, se usan sugerencias por reglas. Ollama no interpreta la letra ni toma decisiones de publicación.

Es un **visualizador musical**: usa el retrato de entrada, cambia el encuadre y mueve efectos y espectro con el audio original. No inventa otra voz, no genera metraje de actores y no sincroniza labios. No convierte video plano en 360°.

## Radar con datos reales

Exporta un CSV de Studio para **el mismo período** de comparación. Columnas mínimas: `Título del video`, `Vistas` y `Formato` (Short o Video); añade `Duración`, `Impresiones`, `Tasa de clics de las impresiones`, `Se quedaron para mirar` y `Porcentaje promedio visto` si están disponibles. Si la exportación no trae «Formato», añade esa columna. El botón **Radar CSV** guarda los resultados sin compartirlos. Compara por formato y rango de duración. Exige 3 filas por grupo para interpretar una mediana y 100 impresiones como mínimo para sugerir cambios por CTR. Es una comparativa descriptiva, no predice viralidad ni analiza causas automáticamente.

## Subida oficial a YouTube (opcional, Linux)

El editor no usa cookies ni descarga videos de YouTube. Para editar tu canción, usa tu máster local o el MP4 original descargado desde Studio.

1. Activa YouTube Data API en tu proyecto de Google Cloud y crea un cliente OAuth **de escritorio**; si Google lo requiere, agrega tu cuenta como usuario de prueba. Guarda el JSON localmente y no lo compartas.
2. Ejecuta `./instalar-youtube.sh` una vez para instalar las dependencias opcionales en un entorno local.
3. Selecciona el JSON en la app, marca **Subir … como PRIVADO** y confirma el permiso de Google en el navegador. La app confirma el canal de 32sosayon y no sube a otro canal. Google aplica cuotas y puede limitar interfaces de proyectos no auditados.
4. Revisa el enlace y el estado devuelto en `Subida-YouTube.json`. Si quedó una operación incierta, comprueba Studio antes de volver a intentarlo. No se programa ni se cambia la visibilidad pública por sí solo.
5. Los JPG A/B son alternativas creativas. YouTube no admite pruebas A/B nativas de Shorts. Para una prueba nativa de videos largos, usa YouTube Studio. La app no activa esa prueba.

Sin claves pagadas para renderizar o usar el radar. Los servicios opcionales tienen sus propias condiciones, cuotas y requisitos. No publiques material del que no tengas derechos.

## Android

Instala el APK aparte en Android **9 o más reciente**. El paquete **Clip Studio 32** funciona sin Internet y solo accede a los archivos que selecciones. Usa audio propio y retrato; escoge un tramo, genera un visualizador vertical y dos diseños de portada. También ofrece recorte de MP4 en el límite de los fotogramas clave y exportar un ZIP. El modo por consigna interpreta palabras de paleta y utiliza reglas de energía seleccionada; el APK **no** incluye Ollama, radar CSV ni subida automática.
La firma del APK y su estructura han sido comprobadas. No se probó la reproducción ni la exportación en un teléfono o emulador en esta versión. Si falla el códec, conserva tus archivos y prueba otro origen.

## Referencias de diseño, sin copiar código

- [FFmpeg: filtros](https://www.ffmpeg.org/ffmpeg-filters.html)
- [Android: edición de medios](https://developer.android.com/media/implement/editing-app)
- [OpenCut Mobile](https://github.com/Inexra/opencut-mobile) y [Lucid Creations](https://github.com/Haidra-Org/Lucid-Creations): referencias de producto. Este paquete no incluye sus fuentes.
- [API oficial de subida de YouTube](https://developers.google.com/youtube/v3/guides/uploading_a_video)
- [Pruebas de miniaturas en Studio](https://support.google.com/youtube/answer/16391400?hl=es)

## Pruebas

```sh
python3 -m unittest discover -s tests -v
```

Las pruebas Linux comprueban el render H.264/AAC, correspondencia de audio, dos portadas distintas, selección de tramo, cancelación, silencio, comparación de CSV y subida privada simulada con protección contra duplicados. No se hizo una subida real. El test visual adjunto usa arte y audio de demostración, no obras del canal.
