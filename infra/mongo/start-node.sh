#!/bin/sh
# Arranca um membro do replica set. O keyFile autentica os membros entre si.
set -eu

cp /run/secrets/cluster_key /tmp/keyfile
chown mongodb:mongodb /tmp/keyfile
chmod 400 /tmp/keyfile

exec docker-entrypoint.sh mongod --replSet rs0 --keyFile /tmp/keyfile --bind_ip_all --wiredTigerCacheSizeGB 0.25
