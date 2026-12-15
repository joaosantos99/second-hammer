#!/usr/bin/env sh
# Constrói as imagens de todos os componentes com as tags usadas no docker-stack.yml.
set -eu

cd "$(dirname "$0")/.."

docker build -t secondhammer/gateway:latest gateway
docker build -t secondhammer/postgres-ha:latest infra/postgres

for service in users-service catalog-service auctions-service payments-service notifications-service; do
  echo "==> a construir $service"
  docker build -t "secondhammer/$service:latest" "services/$service"
done
