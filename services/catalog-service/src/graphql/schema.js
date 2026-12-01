// O GraphQL complementa o REST na pesquisa: o cliente escolhe num só pedido
// os campos do artigo, a categoria e o resumo do leilão de que precisa.
module.exports = `#graphql
  enum ItemCondition {
    new
    like_new
    good
    fair
    for_parts
  }

  enum ItemStatus {
    available
    in_auction
    sold
  }

  type Category {
    id: ID!
    name: String!
    slug: String!
    description: String
  }

  type AuctionSummary {
    auctionId: ID!
    status: String!
    startingPrice: Float
    currentPrice: Float
    endsAt: String
    bidCount: Int
  }

  type Item {
    id: ID!
    sellerId: Int!
    title: String!
    description: String
    condition: ItemCondition!
    status: ItemStatus!
    photos: [String!]!
    attributes: String
    category: Category
    auction: AuctionSummary
    createdAt: String
  }

  type ItemPage {
    data: [Item!]!
    page: Int!
    limit: Int!
    total: Int!
  }

  input ItemFilter {
    q: String
    category: ID
    condition: ItemCondition
    status: ItemStatus
    minPrice: Float
    maxPrice: Float
    sellerId: Int
  }

  type Query {
    items(filter: ItemFilter, page: Int = 1, limit: Int = 20): ItemPage!
    item(id: ID!): Item
    categories: [Category!]!
  }
`;
