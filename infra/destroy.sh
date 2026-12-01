#!/usr/bin/env bash
# Borra TODO el proyecto de Azure (el resource group entero), para no gastar crédito.
# Uso: ./infra/destroy.sh
set -euo pipefail
cd "$(dirname "$0")/.."
source infra/config.sh

echo "Esto BORRA el resource group '$RG' y todo lo que hay dentro."
read -r -p "Escribe '$RG' para confirmar: " respuesta
[ "$respuesta" = "$RG" ] || { echo "Cancelado."; exit 1; }
az group delete -n $RG --yes --no-wait
echo "Borrando en segundo plano (unos minutos). Compruébalo con: az group exists -n $RG"
