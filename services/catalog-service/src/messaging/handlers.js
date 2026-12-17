const auctionSummary = require('../services/auctionSummary.service');

module.exports = {
  'auction.created': auctionSummary.onAuctionCreated,
  'auction.updated': auctionSummary.onAuctionUpdated,
  'bid.placed': auctionSummary.onBidPlaced,
  'auction.closed': auctionSummary.onAuctionClosed,
  'auction.cancelled': auctionSummary.onAuctionCancelled,
  'order.expired': auctionSummary.onSaleFailed,
  'order.cancelled': auctionSummary.onSaleFailed,
};
