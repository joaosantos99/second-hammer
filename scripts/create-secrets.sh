#!/usr/bin/env sh
# Cria os Docker secrets da stack. Os que já existirem não são alterados.
#   jwt_secret             chave usada para assinar e validar os tokens JWT
#   cluster_key            chave partilhada entre os nós dos clusters (RabbitMQ, PostgreSQL e MongoDB)
#   <serviço>_db_password  palavra-passe da base de dados de cada serviço
#   rabbitmq_password      palavra-passe do RabbitMQ (RABBITMQ_PASSWORD ou aleatória)
#   admin_password         palavra-passe do administrador inicial (ADMIN_PASSWORD ou aleatória)
set -eu

exists() {
  docker secret inspect "$1" >/dev/null 2>&1
}

# create <nome> [valor]: sem valor, gera um aleatório.
create() {
  if exists "$1"; then
    echo "o secret $1 já existe"
    return
  fi
  printf '%s' "${2:-$(openssl rand -hex 32)}" | docker secret create "$1" - >/dev/null
  echo "secret $1 criado"
}

# Para as palavras-passe usadas por pessoas: se for gerada, é mostrada uma única vez.
create_login() {
  if [ -n "$2" ] || exists "$1"; then
    create "$1" "$2"
    return
  fi
  password="$(openssl rand -hex 12)"
  create "$1" "$password"
  echo "  $1 (guardar, não volta a ser mostrada): $password"
}

create jwt_secret
create cluster_key
for service in users catalog auctions payments notifications; do
  create "${service}_db_password"
done
create_login rabbitmq_password "${RABBITMQ_PASSWORD:-}"
create_login admin_password "${ADMIN_PASSWORD:-}"
