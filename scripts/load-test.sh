#!/usr/bin/env bash
# Testes de carga com k6 (em contentor), dentro da rede da stack, que tem de estar a correr:
#   ADMIN_PASSWORD='...' ./scripts/load-test.sh search|bids
# Opções (variáveis de ambiente): VUS (50), DURATION (20s) e AUCTIONS (1, só em bids).
# Cria utilizadores e leilões de teste que ficam na base de dados: não correr sobre dados reais.
set -euo pipefail

cd "$(dirname "$0")/.."
: "${ADMIN_PASSWORD:?definir ADMIN_PASSWORD com a palavra-passe do administrador}"
export ADMIN_PASSWORD

test="${1:?indicar o teste: search ou bids}"
[ -f "tests/load/$test.js" ] || { echo "teste desconhecido: $test" >&2; exit 2; }

# A palavra-passe passa pelo ambiente, para não aparecer na linha de comandos.
docker run --rm --network "${STACK:-secondhammer}_secondhammer_net" \
  -v "$PWD/tests/load:/tests:ro" \
  -e BASE_URL="${BASE_URL:-http://gateway}" -e ADMIN_PASSWORD -e ADMIN_EMAIL \
  -e VUS="${VUS:-50}" -e DURATION="${DURATION:-20s}" -e AUCTIONS="${AUCTIONS:-1}" \
  grafana/k6:2.4.0 run --quiet "/tests/$test.js"
