#!/bin/sh
# Forma o replica set e cria um utilizador por serviço, com acesso apenas à sua base de dados.
# Pode correr várias vezes; em caso de erro termina e o Swarm volta a tentar.
set -eu

key="$(cat /run/secrets/cluster_key)"

mongosh --quiet "mongodb://root:$key@mongo-1/admin?directConnection=true" --eval '
  try { rs.status(); } catch (err) {
    if (err.codeName !== "NotYetInitialized") throw err;
    rs.initiate({ _id: "rs0", members: [1, 2, 3].map((n) => ({ _id: n, host: `mongo-${n}:27017` })) });
    print("replica set iniciado");
  }'

mongosh --quiet "mongodb://root:$key@mongo-1,mongo-2,mongo-3/admin?replicaSet=rs0" --eval '
  const { readFileSync } = require("fs");
  for (const name of ["catalog", "notifications"]) {
    const database = db.getSiblingDB(`${name}_db`);
    if (database.getUser(`${name}_service`)) continue;
    database.createUser(
      { user: `${name}_service`, pwd: readFileSync(`/run/secrets/${name}_db_password`, "utf8").trim(), roles: ["readWrite"] },
      { w: "majority" },
    );
    print(`utilizador ${name}_service criado`);
  }'
