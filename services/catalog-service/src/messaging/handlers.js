const auctionSummary = require('../services/auctionSummary.service');

module.exports = {
  'auction.created': auctionSummary.onAuctionCreated,
  'bid.placed': auctionSummary.onBidPlaced,
  'auction.closed': auctionSummary.onAuctionClosed,
  'auction.cancelled': auctionSummary.onAuctionCancelled,
};
