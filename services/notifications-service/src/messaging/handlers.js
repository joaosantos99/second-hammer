const events = require('../services/events.service');

module.exports = {
  'user.registered': events.onUserRegistered,
  'bid.placed': events.onBidPlaced,
  'auction.closed': events.onAuctionClosed,
  'auction.cancelled': events.onAuctionCancelled,
  'payment.completed': events.onPaymentCompleted,
  'order.expired': events.onOrderExpired,
};
