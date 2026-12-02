#!/bin/sh
# Creates one shortcut. It leaves the extracted app where you put it.
set -eu
here="$(CDPATH='' cd -- "$(dirname "$0")" && pwd)"
case "$here" in *'"'*|*'%'*|*'\'*|*'$'*|*'`'*) echo 'Usa una ruta normal sin comillas, %, barras invertidas ni variables.';exit 1;;esac
dest="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
mkdir -p "$dest"
cat > "$dest/clip-studio-32.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Clip Studio 32
Comment=Crea videoclips y portadas con contenido propio
Exec="$here/Clip-Studio-32.sh"
Path=$here
Icon=applications-multimedia
Terminal=false
Categories=AudioVideo;Video;
EOF
echo 'Acceso creado en el menú Multimedia.'
