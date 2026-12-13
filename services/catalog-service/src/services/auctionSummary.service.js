const Item = require('../models/item.model');
const logger = require('../config/logger');

// Atualiza o modelo de leitura dos leilões a partir dos eventos publicados pelo auctions-service.

async function onAuctionCreated({ auctionId, itemId, startingPrice, endsAt }) {
  await Item.updateOne(
    { _id: itemId },
    {
      status: 'in_auction',
      auction: { auctionId: String(auctionId), status: 'active', startingPrice, currentPrice: startingPrice, endsAt, bidCount: 0 },
    },
  );
}

// O evento traz o total de licitações: repetido ou fora de ordem, não altera o resumo.
async function onBidPlaced({ auctionId, amount, endsAt, bidCount }) {
  const result = await Item.updateOne(
    { 'auction.auctionId': String(auctionId), 'auction.bidCount': { $lt: bidCount } },
    { $set: { 'auction.currentPrice': amount, 'auction.endsAt': endsAt, 'auction.bidCount': bidCount } },
  );
  if (result.matchedCount === 0) {
    logger.warn({ auctionId, bidCount }, 'bid.placed repetido, desatualizado ou de leilão desconhecido');
  }
}

async function onAuctionClosed({ auctionId, winnerId }) {
  await Item.updateOne(
    { 'auction.auctionId': String(auctionId) },
    { status: winnerId ? 'sold' : 'available', 'auction.status': 'closed' },
  );
}

async function onAuctionCancelled({ auctionId }) {
  await Item.updateOne(
    { 'auction.auctionId': String(auctionId) },
    { status: 'available', auction: null },
  );
}

module.exports = { onAuctionCreated, onBidPlaced, onAuctionClosed, onAuctionCancelled };
