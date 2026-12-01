const mongoose = require('mongoose');
const itemsService = require('../services/items.service');
const categoriesService = require('../services/categories.service');

// Os resolvers reutilizam a camada de serviços, tal como os controladores REST.
module.exports = {
  Query: {
    items: (_, { filter = {}, page, limit }) =>
      itemsService.search(filter, { page: Math.max(page, 1), limit: Math.min(Math.max(limit, 1), 100) }),
    item: async (_, { id }) => {
      if (!mongoose.isValidObjectId(id)) return null;
      try {
        return await itemsService.getById(id);
      } catch (err) {
        if (err.status === 404) return null;
        throw err;
      }
    },
    categories: () => categoriesService.list(),
  },
  Item: {
    id: (item) => item._id.toString(),
    attributes: (item) => JSON.stringify(item.attributes || {}),
    createdAt: (item) => item.createdAt && item.createdAt.toISOString(),
  },
  Category: {
    id: (category) => category._id.toString(),
  },
  AuctionSummary: {
    endsAt: (auction) => auction.endsAt && auction.endsAt.toISOString(),
  },
};
