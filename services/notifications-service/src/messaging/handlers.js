const events = require('../services/events.service');

module.exports = {
  'user.registered': events.onUserRegistered,
  'auction.created': events.onAuctionCreated,
  'bid.placed': events.onBidPlaced,
  'auction.closed': events.onAuctionClosed,
  'auction.cancelled': events.onAuctionCancelled,
  'payment.completed': events.onPaymentCompleted,
  'order.expired': events.onOrderExpired,
  'order.cancelled': events.onOrderCancelled,
};
