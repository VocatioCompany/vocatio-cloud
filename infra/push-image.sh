#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
export TAG="${1:-v1}"
source infra/config.sh
comprobar_n

paso "Construyendo $IMAGE"
az acr login -n $ACR
docker build --platform linux/amd64 -t $IMAGE src/api
docker push $IMAGE

paso "App Service $APP pasa a usar $IMAGE"
az webapp config container set -g $RG -n $APP --container-image-name $IMAGE -o none
az webapp restart -g $RG -n $APP -o none
echo "Listo: https://$APP.azurewebsites.net (puede tardar ~1 min en arrancar)"
