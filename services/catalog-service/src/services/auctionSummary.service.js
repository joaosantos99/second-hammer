const Item = require('../models/item.model');
const logger = require('../config/logger');

// Atualiza o modelo de leitura dos leilões a partir dos eventos dos outros serviços. Com várias
// réplicas a consumir, os eventos podem chegar repetidos ou fora de ordem.

async function onAuctionCreated({ auctionId, itemId, startingPrice, endsAt }) {
  // Se o resumo já é deste leilão, o evento é repetido e não pode reabrir o leilão.
  await Item.updateOne(
    { _id: itemId, 'auction.auctionId': { $ne: String(auctionId) } },
    {
      status: 'in_auction',
      auction: { auctionId: String(auctionId), status: 'active', startingPrice, currentPrice: startingPrice, endsAt, bidCount: 0 },
    },
  );
}

async function onAuctionUpdated({ auctionId, itemId, startingPrice, endsAt }) {
  // Só é possível alterar leilões sem licitações; depois da primeira, vale o bid.placed.
  await updateSummary('auction.updated', { auctionId, itemId }, { 'auction.bidCount': 0 }, {
    'auction.startingPrice': startingPrice,
    'auction.currentPrice': startingPrice,
    'auction.endsAt': endsAt,
  });
}

async function onBidPlaced({ auctionId, itemId, amount, endsAt, bidCount }) {
  // O evento traz o total de licitações: repetido ou fora de ordem, não altera o resumo.
  await updateSummary('bid.placed', { auctionId, itemId }, { 'auction.bidCount': { $lt: bidCount } }, {
    'auction.currentPrice': amount,
    'auction.endsAt': endsAt,
    'auction.bidCount': bidCount,
  });
}

async function onAuctionClosed({ auctionId, itemId, winnerId }) {
  await updateSummary('auction.closed', { auctionId, itemId }, { 'auction.status': 'active' }, {
    status: winnerId ? 'sold' : 'available',
    'auction.status': 'closed',
  });
}

async function onAuctionCancelled({ auctionId, itemId }) {
  await updateSummary('auction.cancelled', { auctionId, itemId }, { 'auction.status': 'active' }, {
    status: 'available',
    'auction.status': 'cancelled',
  });
}

// Encomenda expirada ou anulada: a venda não se concretizou e o artigo pode voltar a leilão.
async function onSaleFailed({ auctionId }) {
  await Item.updateOne({ 'auction.auctionId': String(auctionId), status: 'sold' }, { $set: { status: 'available' } });
}

async function updateSummary(event, { auctionId, itemId }, condition, changes) {
  const result = await Item.updateOne({ 'auction.auctionId': String(auctionId), ...condition }, { $set: changes });
  if (result.matchedCount > 0) return;

  const item = await Item.findById(itemId);
  const known = item && item.auction ? Number(item.auction.auctionId) : 0;
  if (item && known < Number(auctionId)) {
    // O auction.created ainda não foi tratado: falhar faz com que o evento seja repetido.
    throw new Error(`${event} recebido antes de auction.created (leilão ${auctionId})`);
  }
  logger.warn({ event, auctionId }, 'evento repetido ou desatualizado ignorado');
}

module.exports = {
  onAuctionCreated,
  onAuctionUpdated,
  onBidPlaced,
  onAuctionClosed,
  onAuctionCancelled,
  onSaleFailed,
};
