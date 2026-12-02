#!/bin/sh
set -eu
cd "$(dirname "$0")"
python3 -m venv --system-site-packages .venv
.venv/bin/pip install 'google-auth-oauthlib>=1.2,<2' 'google-api-python-client>=2.100,<3'
printf 'Complemento instalado. Abre ./Clip-Studio-32.sh\n'
