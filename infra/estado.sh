#!/usr/bin/env bash
# Muestra cómo va el sistema: informes generados y mensajes fallidos.
# Uso: N=12345 ./infra/estado.sh
set -uo pipefail
cd "$(dirname "$0")/.."
source infra/config.sh
comprobar_n

# --auth-mode key: usa la clave de la cuenta solo dentro de tu terminal, para mirar. No se guarda en ningún sitio.
S="--account-name $ST --auth-mode key"
echo "Web:                     https://$APP.azurewebsites.net  ($(tsv webapp show -g $RG -n $APP --query state))"
echo "PDFs generados:          $(tsv storage blob list -c informes $S --query 'length(@)' 2>/dev/null || echo 0)"
echo "Pendientes en la cola:   $(tsv storage message peek -q informes --num-messages 32 $S --query 'length(@)' 2>/dev/null || echo 0)"
echo "En informes-poison:      $(tsv storage message peek -q informes-poison --num-messages 32 $S --query 'length(@)' 2>/dev/null || echo 0)"
echo
echo "Para ver un mensaje fallido:"
echo "  az storage message peek -q informes-poison $S --query '[0].content' -o tsv | base64 -d"
