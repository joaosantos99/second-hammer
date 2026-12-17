#!/bin/sh
# Corre uma única vez, quando o cluster é criado. Cada serviço recebe a sua base de dados e um
# utilizador que só consegue ligar-se a essa (database per service).
set -eu

for name in users auctions payments; do
  password="$(cat "/run/secrets/${name}_db_password")"
  psql -v ON_ERROR_STOP=1 -d "$1" <<SQL
CREATE ROLE ${name}_service LOGIN PASSWORD '${password}';
CREATE DATABASE ${name}_db OWNER ${name}_service;
REVOKE CONNECT ON DATABASE ${name}_db FROM PUBLIC;
SQL
done
