#!/data/data/com.termux/files/usr/bin/sh
# Instala y lanza Fusion AI dentro de Termux (Android). Sin root.
# Uso:  sh scripts/termux-install.sh          -> solo este teléfono
#       sh scripts/termux-install.sh --lan    -> también desde tu PC en la misma Wi-Fi
set -e

echo "==> Instalando Node.js y git (solo la primera vez)"
pkg update -y
pkg install -y nodejs-lts git

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$APP_DIR"

# Evita que Android duerma Termux mientras el servidor corre.
if command -v termux-wake-lock >/dev/null 2>&1; then
  termux-wake-lock || true
fi

echo "==> Arrancando Fusion AI"
echo "    Abre en el navegador del teléfono: http://127.0.0.1:8787"
exec node bin/fusion-ai.js --port 8787 "$@"
