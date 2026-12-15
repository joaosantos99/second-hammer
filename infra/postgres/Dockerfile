# PostgreSQL gerido pelo Patroni: replicação e failover automático, com o etcd a decidir o líder.
FROM postgres:16-bookworm

RUN apt-get update \
  && apt-get install -y --no-install-recommends patroni python3-etcd \
  && rm -rf /var/lib/apt/lists/*

COPY patroni.yml /etc/patroni.yml
COPY start-node.sh create-databases.sh /usr/local/bin/
RUN chmod +x /usr/local/bin/start-node.sh /usr/local/bin/create-databases.sh

EXPOSE 5432 8008
ENTRYPOINT ["start-node.sh"]
