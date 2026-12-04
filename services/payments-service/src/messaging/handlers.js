const ordersService = require('../services/orders.service');

module.exports = {
  'auction.closed': ordersService.createFromAuction,
};
