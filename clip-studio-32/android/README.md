# Clip Studio 32 — Android

APK independiente, Android 9 o superior (API 28), sin cuenta, permisos generales de almacenamiento ni acceso a internet. Solo abre los archivos que eliges con el selector de Android. No descarga ni sube nada a YouTube.

## Para probar en tu Android

1. Abre el APK y, si Android lo solicita, permite temporalmente que **la aplicación desde la que abriste el APK** instale aplicaciones. Puedes revocar ese permiso después. El APK está firmado para instalación directa.
2. Escoge **Elegir canción** y selecciona un MP3, WAV o M4A/AAC que admita tu teléfono; también puedes seleccionar el MP4 autorizado que contiene la canción. Escoge un retrato JPG/PNG si harás un videoclip. Rellena el título y una consigna, como «neón» o «ámbar».
3. Pulsa **Crear paquete con mi consigna**. Usa el tramo de mayor energía de los primeros 35 segundos y prepara un ZIP con **un video y dos portadas**. La elección sigue reglas de volumen y paleta, no un modelo de IA; no inventa letras ni reemplaza el audio por música generada.
4. Pulsa **Guardar archivo…** y selecciona la carpeta de destino. Abre el ZIP y comprueba el resultado. Si quieres decidir el inicio a mano, usa **Videoclip con mi canción**.
5. **Recortar mi video MP4** conserva formato/sonido sin recomprimir y comienza en un fotograma clave anterior. Requiere formato H.264 o HEVC con AAC o sin audio. Las dos portadas también se pueden guardar por separado.

### Salidas

- Vídeo vertical MP4 576×1024 a 24 fps, H.264 con el sonido original seleccionado reencodificado a AAC 128 kbps. La foto responde a la energía del audio con movimiento leve y barras; no hace sincronización labial ni genera escenas.
- Dos JPG 1080×1920 distintos: A con retrato a pantalla completa; B con recorte editorial enmarcado.
- Duración solicitada de 5 a 24 s. Se acorta si la canción acaba antes. En portadas sin retrato se toma el fotograma del segundo elegido y se le aplica un diseño nuevo.
- El APK no contiene canciones, retratos, claves de YouTube ni archivos del canal.

### Compilar y comprobar

Requiere JDK, SDK Android 35, Build Tools 35.0.1, Python 3 y ZIP. Configura `ANDROID_SDK_ROOT` y luego:

```sh
./check.sh
./build-apk.sh
```

El script crea localmente una llave de prueba en la carpeta ignorada `.local-sign`; nunca la incluyas en el repositorio. Conserva tu llave para instalar actualizaciones sin desinstalar. Puedes indicar otra carpeta de firma mediante `CLIPSTUDIO_KEYS`. Si el entorno solo tiene JRE, acepta un compilador ECJ local mediante `ECJ_JAR`.

Validado en compilación y con nueve casos JVM de selección de tramo y paleta, integración de DEX, manifest (API mínima 28 sin permisos de red), firma y alineación APK. No se conectó un Android ni emulador para probar aperturas reales y códecs; MP4 depende del codificador del teléfono. Para diagnosticar, prueba primero un proyecto de 5 s y una canción AAC o MP3 estéreo.

Referencias de implementación (sin copiar código): documentación Android de [MediaExtractor](https://developer.android.com/reference/android/media/MediaExtractor), [MediaCodec](https://developer.android.com/reference/android/media/MediaCodec), [MediaMuxer](https://developer.android.com/reference/android/media/MediaMuxer) y [Storage Access Framework](https://developer.android.com/training/data-storage/shared/documents-files).
