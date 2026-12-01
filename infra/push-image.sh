#!/usr/bin/env bash
# Construye la imagen de la API, la sube al ACR y hace que App Service la use.
# Lo ejecuta quien tenga Docker (persona B). No necesita ser Owner.
#
# Uso, desde la raíz del repositorio:  N=12345 ./infra/push-image.sh [etiqueta]
#   (etiqueta por defecto: v1. Para una versión nueva: ... push-image.sh v2)
set -euo pipefail
cd "$(dirname "$0")/.."
export TAG="${1:-v1}"
source infra/config.sh
comprobar_n

paso "Construyendo $IMAGE"
az acr login -n $ACR
docker build --platform linux/amd64 -t $IMAGE src/api   # linux/amd64: obligatorio en Mac con chip M
docker push $IMAGE

paso "App Service $APP pasa a usar $IMAGE"
az webapp config container set -g $RG -n $APP --container-image-name $IMAGE -o none
az webapp restart -g $RG -n $APP -o none
echo "Listo: https://$APP.azurewebsites.net (puede tardar ~1 min en arrancar)"
