#!/bin/sh
# Arranca um nó do cluster RabbitMQ: instala o cookie Erlang partilhado e, na primeira
# execução, faz os nós 2 e 3 esperarem pelo nó 1 para não se formarem clusters separados.
set -eu

cookie=/var/lib/rabbitmq/.erlang.cookie
rm -f "$cookie"
cp /run/secrets/cluster_key "$cookie"
chown rabbitmq:rabbitmq "$cookie"
chmod 400 "$cookie"

if [ ! -d /var/lib/rabbitmq/mnesia ] && [ "$(hostname)" != rabbitmq-1 ]; then
  until su-exec rabbitmq rabbitmqctl -q -n rabbit@rabbitmq-1 await_startup --timeout 10 >/dev/null 2>&1; do
    echo "à espera de rabbitmq-1"
    sleep 2
  done
fi

RABBITMQ_DEFAULT_PASS="$(cat /run/secrets/rabbitmq_password)"
export RABBITMQ_DEFAULT_PASS

exec docker-entrypoint.sh rabbitmq-server
