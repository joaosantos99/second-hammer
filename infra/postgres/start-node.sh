#!/bin/sh
# Define a identidade do nó e as palavras-passe internas do cluster e arranca o Patroni.
set -eu

node="$(hostname)"
key="$(cat /run/secrets/cluster_key)"

export PATRONI_NAME="$node"
export PATRONI_RESTAPI_CONNECT_ADDRESS="$node:8008"
export PATRONI_POSTGRESQL_CONNECT_ADDRESS="$node:5432"
export PATRONI_SUPERUSER_USERNAME=postgres
export PATRONI_SUPERUSER_PASSWORD="$key"
export PATRONI_REPLICATION_USERNAME=replicator
export PATRONI_REPLICATION_PASSWORD="$key"

chown postgres:postgres /var/lib/postgresql/data
exec gosu postgres patroni /etc/patroni.yml
