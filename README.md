# SecondHammer

Plataforma de leilões online de artigos em segunda mão, baseada numa arquitetura de
microserviços. Projeto final da unidade curricular **Serviços e Interfaces para a Cloud**
(Licenciatura em Tecnologias e Desenvolvimento Web, 2026/2027).

**Grupo**

- João Filipe Sousa Santos – 40240263
- João Carlos Gonçalves Rego – 40240259

## Contexto de negócio

A SecondHammer é uma plataforma onde particulares e pequenos comerciantes vendem artigos
em segunda mão através de leilões com duração definida. O vendedor define um preço base, um
incremento mínimo entre licitações e a data de fim. Os compradores licitam até ao fim do
prazo e o artigo é vendido a quem tiver a licitação mais alta nesse momento.

Para evitar licitações no último segundo (_sniping_), qualquer licitação feita nos dois
minutos finais prolonga o leilão por mais dois minutos. Quando o leilão termina, é criada
automaticamente uma encomenda para o vencedor, que tem 48 horas para a pagar (pagamento
simulado). Ao longo do processo os utilizadores são notificados dos acontecimentos que lhes
dizem respeito.

### Atores

| Ator          | Descrição                                                                 |
| ------------- | ------------------------------------------------------------------------- |
| Visitante     | Consulta o catálogo, pesquisa artigos, acompanha leilões e cria conta.    |
| Comprador     | Licita, segue leilões, paga as encomendas que ganhou e recebe notificações. |
| Vendedor      | Publica artigos, cria e gere leilões e marca encomendas como enviadas.    |
| Administrador | Gere categorias, suspende contas e anula encomendas em situações excecionais. |

### Operações principais

1. **Registo e autenticação** – criação de conta e login com token JWT.
2. **Publicação de um artigo** – título, descrição, categoria, estado, fotografias e atributos.
3. **Criação de um leilão** – preço base, incremento mínimo e data de fim.
4. **Pesquisa e consulta** – por texto, categoria, preço e estado (REST e GraphQL).
5. **Licitação** – validação do valor, registo, atualização do preço e aviso ao ultrapassado.
6. **Fecho do leilão** – encerramento automático, vencedor e criação da encomenda.
7. **Pagamento** – pagamento simulado, aviso ao vendedor e marcação como enviada.
8. **Notificações** – consulta, marcação como lidas e preferências.

### Requisitos funcionais

| ID   | Requisito                                                                                  | Serviço      |
| ---- | ------------------------------------------------------------------------------------------ | ------------ |
| RF01 | O visitante pode registar uma conta com nome, email e palavra-passe.                       | Utilizadores |
| RF02 | O utilizador pode autenticar-se e receber um token JWT com validade limitada.              | Utilizadores |
| RF03 | O utilizador pode consultar, atualizar e eliminar o seu perfil.                            | Utilizadores |
| RF04 | O administrador pode listar utilizadores e suspender ou reativar contas.                   | Utilizadores |
| RF05 | O vendedor pode criar, consultar, atualizar e eliminar os seus artigos.                    | Catálogo     |
| RF06 | O administrador pode criar, atualizar e eliminar categorias.                               | Catálogo     |
| RF07 | Qualquer visitante pode pesquisar artigos e leilões por texto, categoria, preço e estado (REST e GraphQL). | Catálogo |
| RF08 | O vendedor pode criar um leilão para um artigo seu, com preço base, incremento mínimo e data de fim. | Leilões |
| RF09 | O vendedor pode alterar ou cancelar um leilão enquanto este não tiver licitações.          | Leilões      |
| RF10 | O comprador pode licitar num leilão ativo com valor ≥ preço atual + incremento mínimo; o vendedor não pode licitar nos seus leilões. | Leilões |
| RF11 | Qualquer visitante pode consultar o histórico de licitações e a licitação mais alta.       | Leilões      |
| RF12 | Uma licitação nos dois minutos finais prolonga o leilão por mais dois minutos.             | Leilões      |
| RF13 | O leilão é encerrado automaticamente na data de fim, sendo determinado o vencedor.         | Leilões      |
| RF14 | O utilizador pode seguir e deixar de seguir leilões.                                       | Leilões      |
| RF15 | Quando um leilão termina com vencedor é criada uma encomenda com prazo de 48 horas; sem pagamento, expira. | Pagamentos |
| RF16 | O vencedor pode pagar a encomenda (simulado); o vendedor pode marcá-la como enviada.       | Pagamentos   |
| RF17 | O utilizador é notificado quando é ultrapassado, ganha, um leilão seguido termina, vende ou recebe um pagamento. | Notificações |
| RF18 | O utilizador pode listar, marcar como lidas e eliminar notificações e definir preferências. | Notificações |

## Arquitetura

![Arquitetura de microserviços da SecondHammer](docs/arquitetura.png)

| Componente            | Responsabilidade                                               | Tecnologias                          | Base de dados |
| --------------------- | -------------------------------------------------------------- | ------------------------------------ | ------------- |
| gateway               | Ponto de entrada único, encaminhamento por prefixo do URI       | NGINX                                | —             |
| users-service         | Registo, autenticação, emissão de JWT, perfis e papéis         | Node.js, Express                     | PostgreSQL    |
| catalog-service       | Artigos, categorias e pesquisa                                 | Node.js, Express, Apollo (GraphQL)   | MongoDB       |
| auctions-service      | Leilões, licitações, anti-sniping, fecho automático, seguidores | **Go, Gin**                          | PostgreSQL    |
| payments-service      | Encomendas, pagamento simulado, prazos e envio                 | Node.js, Express                     | PostgreSQL    |
| notifications-service | Notificações e preferências                                    | Node.js, Express                     | MongoDB       |
| rabbitmq-1 a 3        | Comunicação assíncrona por eventos (exchange `topic`)          | RabbitMQ (cluster, quorum queues)    | —             |
| postgres-1 e 2        | Bases de dados relacionais, com réplica síncrona e failover    | PostgreSQL, Patroni, etcd (3 nós)    | —             |
| postgres              | Encaminha as ligações para o líder PostgreSQL                  | HAProxy                              | —             |
| mongo-1 a 3           | Bases de dados de documentos                                   | MongoDB (replica set)                | —             |

Cada serviço é dono dos seus dados (_database per service_): tem a sua própria base de dados e um
utilizador que só tem acesso a essa. As bases de dados do mesmo tipo partilham um cluster, para
não multiplicar por cinco o número de contentores necessários à replicação.

O código de cada serviço está organizado em camadas: **routes → controllers → services → models**.

### Comunicação

- **Cliente → serviços**: todos os pedidos entram pelo gateway (`/api/*` e `/graphql`).
- **Síncrona entre serviços**: apenas `auctions-service → catalog-service`, ao criar um leilão,
  para confirmar o artigo (tempo limite curto; responde `503` se o catálogo não responder).
- **Assíncrona**: eventos na exchange `secondhammer.events`, cada consumidor com a sua fila durável.
  Quem publica grava o evento na tabela `outbox`, na mesma transação que os dados, e só o apaga
  depois de o broker o confirmar. Quem consome repete o tratamento em caso de falha e ignora
  eventos repetidos (entrega "pelo menos uma vez"). Ao fim de 20 tentativas, o
  evento passa para a fila `<serviço>.events.dead`, para análise.

| Evento              | Publicado por | Consumido por                          |
| ------------------- | ------------- | -------------------------------------- |
| `user.registered`   | Utilizadores  | Notificações                           |
| `auction.created`   | Leilões       | Catálogo, Notificações                 |
| `auction.updated`   | Leilões       | Catálogo                               |
| `bid.placed`        | Leilões       | Catálogo, Notificações                 |
| `auction.closed`    | Leilões       | Pagamentos, Catálogo, Notificações     |
| `auction.cancelled` | Leilões       | Catálogo, Notificações                 |
| `payment.completed` | Pagamentos    | Leilões, Notificações                  |
| `order.expired`     | Pagamentos    | Leilões, Catálogo, Notificações        |
| `order.cancelled`   | Pagamentos    | Leilões, Catálogo, Notificações        |

## Estrutura do repositório

```
secondhammer/
├── gateway/                    configuração do NGINX
├── services/
│   ├── users-service/          Node.js | Express | PostgreSQL
│   ├── catalog-service/        Node.js | Express | Apollo | MongoDB
│   ├── auctions-service/       Go | Gin | PostgreSQL
│   ├── payments-service/       Node.js | Express | PostgreSQL
│   └── notifications-service/  Node.js | Express | MongoDB
├── infra/                      configuração dos clusters RabbitMQ, PostgreSQL e MongoDB
├── docker-stack.yml            serviços do Docker Swarm
├── postman/                    coleção Postman
├── scripts/                    construção das imagens, criação dos secrets e testes
├── tests/e2e/                  teste de ponta a ponta
├── tests/load/                 testes de carga (k6)
└── docs/                       diagrama de arquitetura (PNG e SVG editável)
```

## Executar com Docker Swarm

Requisitos: Docker 24+ com o modo Swarm ativo.

```sh
# 1. iniciar o Swarm (apenas na primeira vez)
docker swarm init

# 2. construir as imagens de todos os componentes
./scripts/build-images.sh

# 3. criar os segredos (as restantes palavras-passe são geradas automaticamente)
ADMIN_PASSWORD='escolher-uma' RABBITMQ_PASSWORD='escolher-outra' ./scripts/create-secrets.sh

# 4. implementar a stack
docker stack deploy -c docker-stack.yml secondhammer

# 5. acompanhar o estado
docker stack services secondhammer
```

No primeiro arranque, os clusters demoram cerca de um minuto a formar-se; até lá, os serviços
podem reiniciar. `mongo-init` é uma tarefa única que configura o replica set e termina, pelo que
`0/1` é o estado esperado.

Na primeira execução é criada a conta de administrador `admin@secondhammer.local`, com a
palavra-passe definida no passo 3 (sem `ADMIN_PASSWORD`, o script gera uma e mostra-a). O
registo público cria apenas contas com papel `user`.

Se a porta 8080 estiver ocupada, indicar outra no passo 4:
`GATEWAY_PORT=8088 docker stack deploy -c docker-stack.yml secondhammer`.

A aplicação fica disponível em `http://localhost:8080`. A consola do RabbitMQ fica em
`http://localhost:15672` (nó 1), `:15673` (nó 2) e `:15674` (nó 3), com o utilizador
`secondhammer` e a palavra-passe `RABBITMQ_PASSWORD` definida no passo 3.

### Escalar um serviço

```sh
docker service scale secondhammer_auctions-service=5
```

O gateway resolve os nomes dos serviços através do DNS do Swarm, pelo que as novas réplicas
recebem pedidos sem alterações à configuração.

### Simular uma falha

```sh
docker ps --filter name=secondhammer_auctions-service -q | head -1 | xargs docker kill
docker service ps secondhammer_auctions-service
```

O Swarm deteta o contentor em falha e cria uma nova réplica; entretanto as restantes
continuam a responder.

### Alta disponibilidade

| Componente       | Réplicas                 | Se um nó falhar                                                       |
| ---------------- | ------------------------ | --------------------------------------------------------------------- |
| Gateway e serviços | 2 ou mais              | As outras réplicas continuam a responder.                             |
| RabbitMQ         | 3 nós                    | Os serviços ligam-se a outro nó; as filas têm cópia nos 3.            |
| PostgreSQL       | líder e réplica síncrona | A réplica é promovida em cerca de 20 segundos, sem perder dados confirmados. |
| etcd             | 3 nós                    | Os outros dois mantêm a maioria.                                      |
| MongoDB          | 3 nós                    | É eleito um novo primário em segundos.                                |

Para ver o estado dos clusters:

```sh
docker exec $(docker ps -q -f name=secondhammer_postgres-1) patronictl -c /etc/patroni.yml list
docker exec $(docker ps -q -f name=secondhammer_rabbitmq-1) rabbitmqctl cluster_status
```

Para simular a perda de um nó, desligá-lo e voltar a ligá-lo:

```sh
docker service scale -d secondhammer_postgres-1=0
docker service scale -d secondhammer_postgres-1=1
```

**Limitação:** num Swarm com uma única máquina, essa máquina continua a ser um ponto único de
falha. Com várias, é preciso publicar as imagens num registo e fixar cada nó dos clusters a uma
máquina diferente (`placement.constraints`), porque os volumes são locais.

### Remover a stack

```sh
docker stack rm secondhammer
```

## Documentação da API (Swagger/OpenAPI)

| Serviço       | URL                                              |
| ------------- | ------------------------------------------------ |
| Utilizadores  | http://localhost:8080/api/users/docs             |
| Catálogo      | http://localhost:8080/api/catalog/docs           |
| GraphQL       | http://localhost:8080/graphql (Apollo Sandbox)   |
| Leilões       | http://localhost:8080/api/auctions/docs/index.html |
| Pagamentos    | http://localhost:8080/api/orders/docs            |
| Notificações  | http://localhost:8080/api/notifications/docs     |

A documentação do serviço de Leilões é gerada com swaggo a partir das anotações no código
(`make docs` em `services/auctions-service`).

Um token JWT continua válido até expirar (1 hora). Se a conta for suspensa ou eliminada entretanto,
o `users-service` recusa-o de imediato, mas os outros serviços só validam a assinatura e o prazo,
para não dependerem do `users-service` em cada pedido.

## Coleção Postman

Importar `postman/secondhammer.postman_collection.json` e preencher a variável `adminPassword`
com a palavra-passe do administrador (e `baseUrl`, se a porta não for a 8080). Os pedidos estão
organizados pela ordem das operações e guardam automaticamente os tokens (vendedor, comprador e
administrador) e os ids nas variáveis da coleção.

Os leilões criados terminam 6 minutos depois. Executar as pastas 0 a 3, esperar pelo fecho e
executar então as pastas 4 e 5.

## Testes

```sh
./scripts/test.sh
```

Corre os testes de todos os serviços com um PostgreSQL e um MongoDB temporários em Docker, sem
tocar na stack. Requer Node.js 22+ e Go 1.25+. Cobrem as regras de cada serviço, as permissões, os
pedidos inválidos, os pedidos simultâneos (licitações, pagamentos, registos), a gravação dos
eventos na outbox e os eventos repetidos ou fora de ordem.

O teste de ponta a ponta percorre o caminho do registo à venda, através do gateway e com a stack a
correr. Com `E2E_CLOSE=1` espera pelo fecho do leilão (cerca de 6 minutos), paga e envia:

```sh
ADMIN_PASSWORD='...' E2E_CLOSE=1 node --test tests/e2e/flow.test.js
```

Se o gateway não estiver na porta 8080, definir também `BASE_URL`.

### Testes de carga

Os testes usam o [k6](https://k6.io), em contentor e dentro da rede da stack, que tem de estar a
correr. Criam utilizadores e leilões que ficam na base de dados.

```sh
export ADMIN_PASSWORD='...'
./scripts/load-test.sh search              # pesquisa no catálogo, em REST e GraphQL
./scripts/load-test.sh bids                # todos a licitar no mesmo leilão
AUCTIONS=20 ./scripts/load-test.sh bids    # licitações repartidas por 20 leilões
```

Por omissão são 50 utilizadores sem pausas durante 20 segundos (`VUS` e `DURATION`). O teste falha
se houver 1% de erros, se o p95 passar os limites (500 ms nas leituras, 1 s nas licitações) ou se
uma licitação aceite não ficar guardada. No fim confirma também os incrementos, o preço final e que
o catálogo recebeu todos os eventos.

Resultados com 1 e 3 réplicas do serviço testado (50 utilizadores, 10 segundos, duas execuções de
cada):

| Cenário | Medida | 1 réplica | 3 réplicas |
|---|---|---|---|
| Pesquisa | pedidos/s | 740 e 731 | 1256 e 1327 |
| Pesquisa | p95 (o pior entre REST e GraphQL) | 87 e 89 ms | 68 e 62 ms |
| Um leilão disputado | licitações aceites/s | 100 e 102 | 112 e 116 |
| Um leilão disputado | p95 das aceites | 8 e 8 ms | 9 e 9 ms |
| 20 leilões | licitações aceites/s | 643 e 650 | 705 e 692 |
| 20 leilões | p95 das aceites | 23 e 23 ms | 35 e 34 ms |

- Nenhum erro em cerca de 469 mil pedidos e nenhuma licitação aceite perdida.
- Na pesquisa, 3 réplicas atendem cerca de 75% mais pedidos, e mais depressa.
- Nas licitações o ganho é pequeno (cerca de 10%): as do mesmo leilão esperam pela mesma linha da
  base de dados, e todas usam o mesmo líder do PostgreSQL. Aqui as réplicas servem sobretudo para
  a disponibilidade.
- Tudo correu num só portátil (6 CPU para o Docker), incluindo o k6: os valores servem para
  comparar configurações, não para prever a capacidade em produção.
- Os testes revelaram um problema no gateway, já corrigido: abria uma ligação nova por pedido.
  Sob carga, alguns pedidos esperavam 1 a 3 segundos, e depois de passar de 1 para 3 réplicas uma
  delas continuava a receber cerca de 80% dos pedidos. Com as ligações reutilizadas (`keepalive`), os
  pedidos repartem-se por igual.

## Logging

Todos os serviços escrevem logs estruturados em JSON para o `stdout` (pino nos serviços
Node.js, `log/slog` no serviço Go), sempre com o campo `service`. O gateway gera um
`X-Request-Id` por pedido, que é propagado aos serviços e incluído nos logs, permitindo
seguir um pedido entre componentes:

```sh
docker service logs -f secondhammer_auctions-service
```

## Próximos passos

- Diagramas de sequência das operações principais e análise dos requisitos não funcionais.
