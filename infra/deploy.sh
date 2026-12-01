#!/usr/bin/env bash
# Despliega Vocatio en Azure desde cero, o actualiza lo que ya exista
# (se puede ejecutar varias veces sin romper nada).
#
# Uso, desde la raíz del repositorio (Git Bash, Mac o Linux):
#     N=12345 ./infra/deploy.sh
#
# Requisitos:
#   - az login hecho, con la suscripción correcta activa (az account show)
#   - ser Owner de la suscripción: el script da roles a las managed identities
#   - Docker abierto para construir la imagen. Si no lo tienes:
#       SKIP_IMAGE=1 N=12345 ./infra/deploy.sh   y luego otro ejecuta infra/push-image.sh
#     (az acr build no sirve: ACR Tasks está bloqueado en Azure for Students)
set -euo pipefail
cd "$(dirname "$0")/.."
source infra/config.sh
comprobar_n

SUB_NAME=$(tsv account show --query name)
paso "Suscripción: $SUB_NAME · región $REGION · número $N"
if [ "$SUB_NAME" != "${EXPECTED_SUBSCRIPTION:-Azure for Students}" ]; then
  echo "La suscripción activa no es 'Azure for Students'. Cámbiala con:"
  echo "  az account set --subscription \"Azure for Students\""
  echo "(o EXPECTED_SUBSCRIPTION=\"<nombre>\" si usáis otra a propósito)"
  exit 1
fi

paso "0/8 Registrando proveedores (rápido si ya lo están)"
for P in Microsoft.ContainerRegistry Microsoft.Web Microsoft.Storage Microsoft.DocumentDB Microsoft.ManagedIdentity; do
  az provider register --namespace $P --wait
done

paso "1/8 Resource group $RG"
az group create -n $RG -l $REGION --tags $TAGS -o none

paso "2/8 Storage account $ST (cola 'informes' y PDFs)"
az storage account create -g $RG -n $ST -l $REGION --sku Standard_LRS \
  --allow-blob-public-access false --min-tls-version TLS1_2 --tags $TAGS -o none

paso "3/8 Cosmos DB $COSMOS (serverless, sin claves: solo identidades)"
if ! az cosmosdb show -g $RG -n $COSMOS -o none 2>/dev/null; then
  echo "   creando la cuenta (2-5 minutos)..."
  az cosmosdb create -g $RG -n $COSMOS --locations regionName=$COSMOS_REGION \
    --capabilities EnableServerless --disable-local-auth --tags $TAGS -o none
fi
az cosmosdb sql database show -g $RG -a $COSMOS -n vocatio -o none 2>/dev/null \
  || az cosmosdb sql database create -g $RG -a $COSMOS -n vocatio -o none
az cosmosdb sql container show -g $RG -a $COSMOS -d vocatio -n resultados -o none 2>/dev/null \
  || az cosmosdb sql container create -g $RG -a $COSMOS -d vocatio -n resultados \
       --partition-key-path /codigoClase -o none

paso "4/8 Container Registry $ACR"
az acr show -n $ACR -o none 2>/dev/null \
  || az acr create -g $RG -n $ACR -l $REGION --sku Basic --tags $TAGS -o none

paso "5/8 Imagen de la API ($IMAGE)"
if [ "${SKIP_IMAGE:-0}" = "1" ]; then
  echo "   SKIP_IMAGE=1: no construyo la imagen. Súbela después con infra/push-image.sh"
else
  az acr login -n $ACR
  docker build --platform linux/amd64 -t $IMAGE src/api
  docker push $IMAGE
fi

paso "6/8 App Service $APP, con managed identity y sus roles"
az appservice plan show -g $RG -n $PLAN -o none 2>/dev/null \
  || az appservice plan create -g $RG -n $PLAN -l $REGION --is-linux --sku B1 --tags $TAGS -o none
az webapp show -g $RG -n $APP -o none 2>/dev/null \
  || az webapp create -g $RG -p $PLAN -n $APP --container-image-name $IMAGE --tags $TAGS -o none
az webapp identity assign -g $RG -n $APP -o none
PRINCIPAL=$(tsv webapp identity show -g $RG -n $APP --query principalId)

# Da un rol de Azure a la identidad de la API, solo si no lo tiene ya.
dar_rol() {
  local rol="$1" scope="$2" quien="${3:-$PRINCIPAL}"
  local hay
  hay=$(tsv role assignment list --scope "$scope" \
        --query "length([?principalId=='$quien' && roleDefinitionName=='$rol'])")
  if [ "$hay" = "0" ]; then
    az role assignment create --assignee-object-id "$quien" --assignee-principal-type ServicePrincipal \
      --role "$rol" --scope "$scope" -o none
  fi
  echo "   $rol: OK"
}
ST_ID=$(tsv storage account show -g $RG -n $ST --query id)
dar_rol "AcrPull" "$(tsv acr show -n $ACR --query id)"   # descargar la imagen, nada más
dar_rol "Storage Queue Data Contributor" "$ST_ID"          # dejar mensajes en la cola
dar_rol "Storage Blob Data Reader" "$ST_ID"                # leer los PDFs

# Cosmos DB tiene sus propios roles de datos, separados de los de Azure.
if [ "$(tsv cosmosdb sql role assignment list -g $RG -a $COSMOS --query "length([?principalId=='$PRINCIPAL'])")" = "0" ]; then
  az cosmosdb sql role assignment create -g $RG -a $COSMOS --scope "/" \
    --role-definition-name "Cosmos DB Built-in Data Contributor" --principal-id $PRINCIPAL -o none
fi
echo "   Cosmos DB Built-in Data Contributor: OK"

# Que App Service descargue la imagen con su identidad (sin usuario ni contraseña del ACR).
az resource update --ids "$(tsv webapp show -g $RG -n $APP --query id)/config/web" \
  --set properties.acrUseManagedIdentityCreds=true -o none
if [ "${SKIP_IMAGE:-0}" != "1" ]; then
  az webapp config container set -g $RG -n $APP --container-image-name $IMAGE -o none
fi
# Always On: la app no se "duerme" tras ~20 min sin visitas (sin coste extra en B1).
az webapp config set -g $RG -n $APP --always-on true -o none
# Solo direcciones, ninguna clave:
az webapp config appsettings set -g $RG -n $APP -o none --settings \
  WEBSITES_PORT=8000 \
  COSMOS_ENDPOINT="$(tsv cosmosdb show -g $RG -n $COSMOS --query documentEndpoint)" \
  STORAGE_ACCOUNT=$ST QUEUE_NAME=informes

paso "6b/8 Identidad para GitHub Actions ($GITHUB_REPO): construye la imagen sin Docker local"
az identity show -g $RG -n $GH_IDENTITY -o none 2>/dev/null \
  || az identity create -g $RG -n $GH_IDENTITY -l $REGION --tags $TAGS -o none
GH_PRINCIPAL=$(tsv identity show -g $RG -n $GH_IDENTITY --query principalId)
GH_CLIENT_ID=$(tsv identity show -g $RG -n $GH_IDENTITY --query clientId)
# Credenciales federadas: Azure acepta tokens de GitHub SOLO de la rama main de ese repo
# (dos formatos de "subject": el clásico y el nuevo con IDs numéricos).
crear_federada() {
  az identity federated-credential show -g $RG --identity-name $GH_IDENTITY -n "$1" -o none 2>/dev/null \
    || az identity federated-credential create -g $RG --identity-name $GH_IDENTITY -n "$1" \
         --issuer https://token.actions.githubusercontent.com \
         --subject "$2" --audiences api://AzureADTokenExchange -o none
}
crear_federada github-main "repo:$GITHUB_REPO:ref:refs/heads/main"
crear_federada github-main-ids "$GITHUB_SUBJECT"
dar_rol "AcrPush" "$(tsv acr show -n $ACR --query id)" "$GH_PRINCIPAL"
dar_rol "Website Contributor" "$(tsv webapp show -g $RG -n $APP --query id)" "$GH_PRINCIPAL"

paso "7/8 Function $FUNC (Flex Consumption, se dispara con la cola)"
az functionapp show -g $RG -n $FUNC -o none 2>/dev/null \
  || az functionapp create -g $RG -n $FUNC --storage-account $ST \
       --flexconsumption-location $REGION --runtime python --runtime-version 3.12 \
       --instance-memory 512 --disable-app-insights --tags $TAGS -o none
PY=python3; $PY -c "" 2>/dev/null || PY=python
(cd src/informes && $PY -m zipfile -c ../../informes.zip function_app.py informe_pdf.py host.json requirements.txt)
echo "   subiendo el código (1-2 minutos)..."
az functionapp deployment source config-zip -g $RG -n $FUNC --src informes.zip --build-remote true -o none
rm -f informes.zip

paso "8/8 Esperando a que se activen los permisos y reiniciando la API"
sleep 60
az webapp restart -g $RG -n $APP -o none

echo
echo "LISTO"
echo "  Cuestionario:  https://$APP.azurewebsites.net        (la primera carga tarda ~1 min)"
echo "  Panel clase:   https://$APP.azurewebsites.net/clase/1BACH-A"
echo "  Demo de fallo: https://$APP.azurewebsites.net/demo"
echo "  Estado:        N=$N ./infra/estado.sh"
echo
echo "IDs para .github/workflows/build-api.yml (no son secretos; si cambian, actualiza el workflow):"
echo "  AZURE_CLIENT_ID=$GH_CLIENT_ID"
echo "  AZURE_TENANT_ID=$(tsv account show --query tenantId)"
echo "  AZURE_SUBSCRIPTION_ID=$(tsv account show --query id)"
