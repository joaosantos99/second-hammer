#!/usr/bin/env sh
# Cria o Docker secret com a chave usada para assinar e validar os tokens JWT.
set -eu

if docker secret inspect jwt_secret >/dev/null 2>&1; then
  echo "o secret jwt_secret já existe"
  exit 0
fi

openssl rand -base64 48 | tr -d '\n' | docker secret create jwt_secret -
echo "secret jwt_secret criado"
