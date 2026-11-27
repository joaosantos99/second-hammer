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
| rabbitmq              | Comunicação assíncrona por eventos (exchange `topic`)          | RabbitMQ                             | —             |

Cada serviço é dono dos seus dados (_database per service_) e está organizado em camadas:
**routes → controllers → services → models**.

### Comunicação

- **Cliente → serviços**: todos os pedidos entram pelo gateway (`/api/*` e `/graphql`).
- **Síncrona entre serviços**: apenas `auctions-service → catalog-service`, ao criar um leilão,
  para confirmar o artigo (tempo limite curto; responde `503` se o catálogo não responder).
- **Assíncrona**: eventos na exchange `secondhammer.events`, cada consumidor com a sua fila durável.

| Evento              | Publicado por | Consumido por                          |
| ------------------- | ------------- | -------------------------------------- |
| `user.registered`   | Utilizadores  | Notificações                           |
| `auction.created`   | Leilões       | Catálogo                               |
| `bid.placed`        | Leilões       | Catálogo, Notificações                 |
| `auction.closed`    | Leilões       | Pagamentos, Catálogo, Notificações     |
| `auction.cancelled` | Leilões       | Catálogo, Notificações                 |
| `payment.completed` | Pagamentos    | Leilões, Notificações                  |
| `order.expired`     | Pagamentos    | Leilões, Notificações                  |

