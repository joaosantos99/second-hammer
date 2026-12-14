#!/usr/bin/env sh
# Cria os Docker secrets da stack:
#   jwt_secret      chave usada para assinar e validar os tokens JWT
#   admin_password  palavra-passe da conta de administrador inicial
#                   (usa ADMIN_PASSWORD, se definida, ou gera uma aleatória)
#   cluster_key     chave partilhada entre os nós dos clusters (RabbitMQ, PostgreSQL e MongoDB)
set -eu

if docker secret inspect jwt_secret >/dev/null 2>&1; then
  echo "o secret jwt_secret já existe"
else
  openssl rand -base64 48 | tr -d '\n' | docker secret create jwt_secret - >/dev/null
  echo "secret jwt_secret criado"
fi

if docker secret inspect cluster_key >/dev/null 2>&1; then
  echo "o secret cluster_key já existe"
else
  openssl rand -hex 32 | tr -d '\n' | docker secret create cluster_key - >/dev/null
  echo "secret cluster_key criado"
fi

if docker secret inspect admin_password >/dev/null 2>&1; then
  echo "o secret admin_password já existe"
else
  password="${ADMIN_PASSWORD:-$(openssl rand -hex 12)}"
  printf '%s' "$password" | docker secret create admin_password - >/dev/null
  echo "secret admin_password criado"
  if [ -z "${ADMIN_PASSWORD:-}" ]; then
    echo "palavra-passe do administrador (guardar, não volta a ser mostrada): $password"
  fi
fi
