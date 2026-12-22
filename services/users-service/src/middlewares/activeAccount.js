const usersService = require('../services/users.service');

// Usado depois de authenticate. Só este serviço o pode fazer, porque é o dono das contas; os
// outros validam apenas o token, para não dependerem do users-service em cada pedido.
module.exports = async function requireActiveAccount(req, res, next) {
  try {
    await usersService.ensureActive(req.user.id);
    next();
  } catch (err) {
    next(err);
  }
};
