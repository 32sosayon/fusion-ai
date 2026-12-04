# Fusion AI

Un solo chat para **ChatGPT**, **Claude** y **modelos gratuitos**. Envía tu pregunta a varios
modelos a la vez para **compararlos**, o deja que uno de ellos **fusione** sus respuestas en una sola.

- **Sin dependencias**: solo Node.js. Ocupa muy poca memoria y no necesita instalar nada más.
- **PC y Android**: corre en tu PC, o en tu teléfono con Termux, y se abre desde el navegador.
- **Gratis de verdad**: Ollama (local, sin internet ni claves), y los planes gratuitos de Gemini, Groq y OpenRouter.
- **Tus claves no salen de tu equipo**: se guardan en tu carpeta de usuario y el navegador nunca las recibe completas.
- **Instalable** como app (PWA) en el móvil y en el PC.

## Modos

| Modo | Qué hace |
| --- | --- |
| **Comparar** | Envía la pregunta a los modelos marcados y muestra cada respuesta en su tarjeta. |
| **Fusionar** | Hace lo mismo y, además, el modelo que elijas escribe **una respuesta final** combinando lo correcto de todas. |

Puedes marcar hasta **5 modelos** a la vez. Si uno falla, los demás siguen funcionando.

## Descargas listas (sin instalar Node)

En la página **Releases** de GitHub:

- `fusion-ai-windows.exe`: para Windows. Doble clic y abre <http://127.0.0.1:8787>.
- `FusionAI-android.apk`: para Android 7 o superior. Instálalo (activa "instalar apps desconocidas").

En el APK, los modelos locales funcionan contra un Ollama que corra en el propio teléfono (Termux) o en tu PC. En Termux:

```bash
pkg update -y && pkg install -y ollama
OLLAMA_ORIGINS="*" ollama serve &
```

Y en la app, **Ajustes → URL de Ollama**: `http://127.0.0.1:11434/v1` (en el teléfono) o `http://IP-DEL-PC:11434/v1` (Ollama en tu PC, con `OLLAMA_HOST=0.0.0.0`).

Limitaciones del APK: no incluye Ollama ni Node dentro; los proveedores se llaman directo desde la app y OpenAI puede bloquear la petición por CORS en el navegador embebido.

## Modelos abiertos locales (sin pagar, sin clave)

Pulsa **Modelos locales** en la barra superior. Desde ahí:

- Ves si **Ollama** está instalado y activo (en Windows lo puede instalar con `winget`).
- Descargas con un clic **3 modelos recomendados para PC** o **3 ligeros para Android**.
- Descargas cualquier otro modelo de Ollama escribiendo su nombre (ej. `mistral:7b`).
- Ves el progreso y puedes borrar modelos para liberar espacio.

Catálogo inicial: Qwen 2.5 (1.5B/3B/0.5B), Llama 3.2 (1B/3B), DeepSeek R1 (1.5B), Gemma 2 (2B), Qwen 2.5 Coder (3B), Phi-3 Mini.

## Instalación en PC (Windows, macOS, Linux)

1. Instala [Node.js LTS](https://nodejs.org) (versión 18 o superior).
2. Descarga este repositorio (botón **Code → Download ZIP**) y descomprímelo.
3. En Windows, haz doble clic en `scripts/start-windows.bat`. En otros sistemas:

```bash
node bin/fusion-ai.js
```

4. Abre <http://127.0.0.1:8787> en el navegador.

## Instalación en Android (Termux)

1. Instala **Termux desde F-Droid** (la versión de Play Store está descontinuada).
2. Dentro de Termux:

```bash
pkg install -y git
git clone https://github.com/32sosayon/fusion-ai.git
cd fusion-ai
sh scripts/termux-install.sh
```

3. Abre <http://127.0.0.1:8787> en el navegador del teléfono.

Mientras el servidor corre, Termux debe seguir abierto (el script activa un bloqueo de suspensión).

### Usar el teléfono como servidor para tu PC

Si quieres usar la app desde el PC con el teléfono como servidor (misma Wi-Fi):

```bash
sh scripts/termux-install.sh --lan
```

La consola muestra un **token de acceso** y una dirección `http://IP-DEL-TELEFONO:8787`. Ábrela en el PC
y escribe el token la primera vez. Nunca expongas este modo a internet: usa solo redes de confianza.

## Modelos gratuitos: cómo obtener la clave

| Proveedor | Gratis | Cómo obtener la clave |
| --- | --- | --- |
| **Ollama** | Sí, 100% local | Instala [Ollama](https://ollama.com) y ejecuta `ollama pull llama3.2:1b`. No necesita clave. |
| **Gemini** | Plan gratuito con límites | [Google AI Studio](https://aistudio.google.com/apikey) |
| **Groq** | Plan gratuito con límites | [console.groq.com](https://console.groq.com/keys) |
| **OpenRouter** | Modelos marcados `:free` | [openrouter.ai/keys](https://openrouter.ai/keys) |
| **ChatGPT** | De pago | [platform.openai.com](https://platform.openai.com/api-keys) |
| **Claude** | De pago | [console.anthropic.com](https://console.anthropic.com/settings/keys) |

Los límites y nombres de modelos de los planes gratuitos cambian con el tiempo: si un modelo da error,
edita su nombre en la lista de modelos de la app.

Las claves se introducen en **Ajustes**, o pueden venir de variables de entorno
(`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`).

## 32 Sosayon Central (opcional)

En la versión Node (incluido Termux), puedes elegir **32 Sosayon Central
(propio)** en modo **Comparar**, sin marcar otros modelos. La tarjeta
queda desmarcada al abrir la app. Configura en el proceso del servidor
`FUSION_CENTRAL_URL` con tu dirección, sin rutas distintas de `/v1`,
y `FUSION_CENTRAL_KEY` con tu clave privada si corresponde:

- Local: un servicio propio en `http://127.0.0.1:11632/v1` (puerto de ejemplo)
  que anuncia el alias exacto `32-sosayon`. Verifica el alias antes de enviar.
  El endpoint local sin alias no se acepta.
- Remoto: solo HTTPS hacia **tu propio gateway Central**, no un Ollama genérico
  ni una URL con token en parámetros. Requiere una clave privada de gateway
  y una respuesta que confirme tanto `32-sosayon` como `exact_model: true`.
  No copies credenciales en comandos compartidos, en el navegador ni en Git.

Central recibe **solo el mensaje actual**, no el historial de otros servicios;
su respuesta no se agrega al historial de los otros proveedores. Esta opción
no sintetiza ni activa modelos externos, no sigue redirecciones y no repite
un envío incierto. No inicia, instala ni publica un servidor. La página de
ajustes no recibe la dirección o clave de Central. El APK nativo anterior no
se recompiló y no recibe esta integración.

## Configuración y datos

- Configuración: `~/.fusion-ai/config.json` (en Windows, `C:\Users\TU_USUARIO\.fusion-ai\`). En Unix se crea con permisos `600`.
- Cambiar la carpeta: `--data-dir <ruta>` o la variable `FUSION_AI_HOME`.
- El historial de la charla vive solo en la pestaña del navegador; se pierde al recargar. No hay base de datos.

## Opciones de línea de comandos

```
--port <n>         Puerto (por defecto 8787)
--host <ip>        Dirección de escucha (por defecto 127.0.0.1, solo este equipo)
--lan              Escucha en la red local y exige token
--token <texto>    Token de acceso (o variable FUSION_TOKEN)
--data-dir <ruta>  Carpeta de configuración
```

## Seguridad

- Por defecto el servidor solo escucha en **127.0.0.1**. Solo tu equipo puede conectarse.
- Con `--lan` se exige token y se usa comparación en tiempo constante.
- Se rechazan cabeceras `Host` ajenas en modo local (protección contra *DNS rebinding*).
- Las respuestas incluyen cabeceras de seguridad (CSP estricta, `nosniff`, `frame-ancestors none`).
- El texto de los modelos se muestra como texto plano: nunca se interpreta como HTML.
- Los errores de los proveedores se filtran para no devolver la clave.

## Desarrollo

```bash
npm test      # 34 pruebas con proveedores simulados (no gastan créditos)
npm start     # arranca el servidor
```

Sin dependencias: no hay `npm install` que hacer.

Estructura:

```
bin/fusion-ai.js        CLI
src/server.js           HTTP, API y archivos estáticos
src/providers.js        Adaptadores: OpenAI-compatible y Anthropic
src/fusion.js           Modo comparar y modo fusionar
src/config.js           Configuración local
src/public/             Interfaz PWA (HTML, CSS, JS sin frameworks)
scripts/                Arranque en Windows y Termux
test/                   Pruebas (node:test)
```

## Limitaciones honestas

- Las pruebas usan proveedores simulados. Comprueba cada proveedor con tu propia clave antes de confiar en él.
- El modo fusionar consume tokens de todos los modelos marcados más uno extra.
- Los modelos locales en un teléfono son lentos; Ollama en Termux solo sirve para modelos muy pequeños.
- La respuesta llega completa, sin streaming: es más simple y ligera, pero se ve con una pausa.
- En modo comparar, el historial de la conversación guarda solo la primera respuesta válida.

## Contribuir

Los issues y pull requests son bienvenidos. Antes de enviar cambios, ejecuta `npm test`.

## Licencia

MIT. Ver [LICENSE](LICENSE).
