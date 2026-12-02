N="${N:-34190}"

export RG="${RG:-rg-vocatio-cloud}"
export REGION="${REGION:-italynorth}"
export COSMOS_REGION="${COSMOS_REGION:-$REGION}"

export ST="stvocatio$N"
export COSMOS="cosmos-vocatio-$N"
export ACR="crvocatio$N"
export PLAN="plan-vocatio"
export APP="app-vocatio-$N"
export FUNC="func-vocatio-$N"

export TAG="${TAG:-v1}"
export IMAGE="$ACR.azurecr.io/vocatio-api:$TAG"
export TAGS="project=vocatio-cloud"

export GITHUB_REPO="${GITHUB_REPO:-VocatioCompany/vocatio-cloud}"
export GH_IDENTITY="id-github-vocatio"
export GITHUB_SUBJECT="${GITHUB_SUBJECT:-repo:VocatioCompany@272565578/vocatio-cloud@1479309849:ref:refs/heads/main}"

export MSYS_NO_PATHCONV=1

tsv() { az "$@" -o tsv | tr -d '\r'; }
paso() { echo; echo "==> $*"; }
comprobar_n() {
  if [ -z "$N" ]; then
    echo "Falta vuestro número. Ejecuta así: N=12345 $0   (o cambia N en infra/config.sh)"
    exit 1
  fi
}
