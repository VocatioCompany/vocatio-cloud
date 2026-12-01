# Configuración común del proyecto. SIN SECRETOS: solo nombres de recursos.
# Todos los scripts de infra/ cargan este archivo.
#
# N = vuestro número de 5 cifras (el mismo para todo el grupo). Los nombres de
# la storage account, el registro y las apps tienen que ser únicos en todo Azure.
N="${N:-34190}"

export RG="${RG:-rg-vocatio-cloud}"
export REGION="${REGION:-italynorth}"              # nuestra suscripción no permite francecentral
export COSMOS_REGION="${COSMOS_REGION:-$REGION}"   # por si Cosmos no estuviera disponible en REGION

export ST="stvocatio$N"            # storage account: cola "informes" + PDFs (solo minúsculas y números)
export COSMOS="cosmos-vocatio-$N"  # Cosmos DB serverless
export ACR="crvocatio$N"           # Azure Container Registry
export PLAN="plan-vocatio"         # plan de App Service (B1 Linux)
export APP="app-vocatio-$N"        # la API -> https://app-vocatio-N.azurewebsites.net
export FUNC="func-vocatio-$N"      # la Function de los informes

export TAG="${TAG:-v1}"
export IMAGE="$ACR.azurecr.io/vocatio-api:$TAG"
export TAGS="project=vocatio-cloud"

# Repositorio de GitHub que construye la imagen (GitHub Actions + OIDC).
export GITHUB_REPO="${GITHUB_REPO:-VocatioCompany/vocatio-cloud}"
export GH_IDENTITY="id-github-vocatio"
# GitHub firma sus tokens OIDC con un "subject". En repos nuevos incluye los IDs
# numéricos de la cuenta y del repo (repo:Cuenta@ID/repo@ID:ref:refs/heads/main).
# Lo podéis ver en el error AADSTS700213 del primer run fallido del workflow.
export GITHUB_SUBJECT="${GITHUB_SUBJECT:-repo:VocatioCompany@272565578/vocatio-cloud@1479309849:ref:refs/heads/main}"

# Git Bash en Windows convierte los argumentos que empiezan por "/" en rutas de
# Windows y rompe comandos como --scope "/". Esto lo desactiva.
export MSYS_NO_PATHCONV=1

# az en Windows puede devolver "\r" al final: lo quitamos.
tsv() { az "$@" -o tsv | tr -d '\r'; }
paso() { echo; echo "==> $*"; }
comprobar_n() {
  if [ -z "$N" ]; then
    echo "Falta vuestro número. Ejecuta así: N=12345 $0   (o cambia N en infra/config.sh)"
    exit 1
  fi
}
