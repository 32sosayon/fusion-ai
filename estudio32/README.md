# Estudio 32 · Creador para @32sosayon

Prototipo Godot 4 + motor local Python. Parte de los visuales nocturnos del canal, con acción desde el primer plano, una anomalía visual y un giro claro. Las referencias son públicas; no hay métricas privadas, credenciales, material del canal ni modelos incluidos.

## PC Linux

Instala Godot 4 (probado con 4.7.2), Python 3.10+, Pillow y FFmpeg/ffprobe. En Debian: `sudo apt install python3-pil ffmpeg`. Pon `godot` en tu PATH.

```sh
./iniciar.sh
```

- **Guion y 3 portadas:** guion de cuatro planos, tres ideas diferenciadas y criterios de medición. Trabaja sin un modelo.
- **Crear MP4 original:** ejemplo de microhistoria animada de reflejos, exporta H.264/AAC vertical a 24 fps y la deja en revisión. Esta versión tiene un solo esquema de animación; el tema personaliza la paleta y el guion, pero no genera video libre desde texto. No lo repitas en serie como si fueran videos distintos.
- **Ayudante IA:** inicia Ollama en el PC, instala un modelo ligero de tu elección y escribe su nombre. No pide cuenta.
- **Imágenes locales:** inicia ComfyUI en el mismo PC (127.0.0.1:8188), guarda un flujo API de texto a imagen como `workflow_api.json` junto a `project.godot`, y selecciona el ID del nodo con entrada de texto. ComfyUI y sus modelos no se incluyen.
- **AI Horde:** botón opcional con confirmación explícita. Se envía solo el prompt escrito en esa sección al servicio comunitario externo, no el canal, guion, archivos o token. Puede haber fila, límites o indisponibilidad. No pegues información privada.

## Android

La misma interfaz Godot tiene modo móvil: guion local, copia del texto, tres direcciones de portada, enlaces a las guías y opción externa AI Horde. No usa Python/FFmpeg, ComfyUI ni la cola en Android y no publica desde el teléfono. El perfil móvil se probó en Godot en modo de prueba; una prueba en teléfono real requiere el APK.

Instala las plantillas de exportación **de tu misma versión de Godot**, Android SDK y JDK según [la guía oficial](https://docs.godotengine.org/en/stable/tutorials/export/exporting_for_android.html). Usa el preset **Android** (arm64) o exporta con:

```sh
mkdir -p build
godot --headless --path . --export-debug Android build/Estudio32-Android-debug.apk
```

## Cola y YouTube

La cola es local y no sube nada por defecto. Ajusta la fecha a tu calendario real de Studio; el límite local inicial es 48 horas entre piezas (estrategia editorial, no regla de YouTube). Antes de aprobar, revisa los derechos de imagen, música y voces, y la etiqueta de contenido sintético. Los trabajos del demo se marcan sintéticos por precaución.

```sh
python3 studio.py queue
python3 studio.py approve ID --at '2030-01-05T20:00:00-03:00' --rights-reviewed --disclosure-reviewed
python3 studio.py submit ID
```

`submit` y `tick` requieren un token OAuth obtenido localmente para el proyecto autorizado de Google, con acceso de lectura y subida, en la variable `ESTUDIO32_YOUTUBE_TOKEN`. **No pegues el token en el repositorio, Android ni en chats.** La app valida que el canal autenticado sea el de 32sosayon, sube como privado con fecha y comprueba la fecha devuelta. Un proyecto API no auditado puede quedar restringido a privado según [YouTube](https://developers.google.com/youtube/v3/docs/videos/insert). Si se interrumpe tras arrancar la transferencia, comprueba el resultado en Studio antes de intentar otra vez. Se hicieron pruebas con respuestas simuladas; no se ha conectado esta app a una cuenta real. Para automatizar, programa `tick` en tu PC después de configurar OAuth y revisar qué trabajos has aprobado. El proceso no escribe tokens en el disco.

## Referencias técnicas y del canal

- [Lucid-Creations](https://github.com/Haidra-Org/Lucid-Creations): app Godot de generación de imágenes mediante AI Horde.
- [Godot-Comfy-AI](https://github.com/arigbs/Godot-Comfy-AI): interfaz de ejemplo para ComfyUI. Ninguno de estos repos está copiado en esta app.
- [Descubrimiento en Shorts](https://support.google.com/youtube/answer/11914225) y [pruebas de portadas](https://support.google.com/youtube/answer/16391400). Sugerencias distintas de reglas de publicación. No hay promesa de viralidad ni automatización de vistas.
- Perfil editorial en `perfil-32sosayon.json`. Las portadas propuestas describen contenido que tiene que existir en el video.

## Pruebas

```sh
python3 -m unittest -v
./iniciar.sh --headless -- --smoke
./iniciar.sh --headless -- --smoke-render
godot --headless --path . -- --android-smoke
```
