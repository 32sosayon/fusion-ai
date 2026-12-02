#!/bin/sh
set -eu
cd "$(dirname "$0")"
P=python3
test ! -x .venv/bin/python || P=.venv/bin/python
"$P" -c 'import PIL, numpy, tkinter' 2>/dev/null || { printf '%s\n' 'Faltan Python/Tk, Pillow o NumPy. Debian/Ubuntu: sudo apt install python3-tk python3-pil python3-pil.imagetk python3-numpy fonts-dejavu-core ffmpeg'; exit 1; }
command -v ffmpeg >/dev/null 2>&1 || { printf '%s\n' 'Falta FFmpeg. Instálalo desde tu gestor de paquetes.'; exit 1; }
exec "$P" app.py "$@"
