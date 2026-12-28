#!/usr/bin/env bash
# Corre os testes de todos os serviços, com bases de dados temporárias em contentores.
# Requisitos: Docker, Node.js 22+ e Go 1.25+. Não usa nem altera a stack do Swarm.
set -euo pipefail

cd "$(dirname "$0")/.."

pg=secondhammer-test-postgres
mongo=secondhammer-test-mongo
logs="$(mktemp -d)"
cleanup() {
  docker rm -f "$pg" "$mongo" >/dev/null 2>&1 || true
  rm -rf "$logs"
}
trap cleanup EXIT

docker run -d --rm --name "$pg" -e POSTGRES_PASSWORD=test -p 127.0.0.1::5432 postgres:16-alpine >/dev/null
docker run -d --rm --name "$mongo" -p 127.0.0.1::27017 mongo:7 >/dev/null
pg_port="$(docker port "$pg" 5432 | head -1 | cut -d: -f2)"
mongo_port="$(docker port "$mongo" 27017 | head -1 | cut -d: -f2)"

# Com -h, só responde depois de terminar a inicialização da imagem.
until docker exec "$pg" pg_isready -q -h 127.0.0.1 -U postgres; do sleep 0.5; done
for name in users payments auctions; do
  docker exec "$pg" psql -q -h 127.0.0.1 -U postgres -c "CREATE DATABASE ${name}_test" "postgresql://postgres:test@127.0.0.1/postgres"
done

run_node() {
  cd "services/$1-service"
  [ -d node_modules ] || npm ci --no-audit --no-fund --silent
  npm test --silent
}

run_go() {
  cd services/auctions-service
  go vet ./...
  go test -v -race -count=1 ./...
}

services=(users catalog auctions payments notifications)
pids=()
for name in "${services[@]}"; do
  (
    export TEST_DATABASE_URL="postgres://postgres:test@127.0.0.1:$pg_port/${name}_test"
    export TEST_MONGO_URL="mongodb://127.0.0.1:$mongo_port/${name}_test"
    if [ "$name" = auctions ]; then run_go; else run_node "$name"; fi
  ) >"$logs/$name.log" 2>&1 &
  pids+=("$!")
done

failed=0
for i in "${!services[@]}"; do
  name="${services[$i]}"
  if wait "${pids[$i]}"; then
    # O Node resume no fim ("pass N"); no Go contam-se as linhas "--- PASS".
    count="$(sed -nE 's/^(ℹ|#) pass ([0-9]+)$/\2/p' "$logs/$name.log" | tail -1)"
    [ -n "$count" ] || count="$(grep -cE '^ *--- PASS' "$logs/$name.log")"
    echo "ok     $name: $count testes"
  else
    failed=1
    echo "FALHOU $name"
    cat "$logs/$name.log"
  fi
done
exit "$failed"
