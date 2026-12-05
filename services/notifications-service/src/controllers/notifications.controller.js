const mongoose = require('mongoose');
const notificationsService = require('../services/notifications.service');
const { TYPES } = require('../models/notification.model');
const HttpError = require('../utils/httpError');

function parseId(id) {
  if (!mongoose.isValidObjectId(id)) throw HttpError.badRequest('id inválido');
  return id;
}

async function list(req, res, next) {
  try {
    const page = Math.max(Number(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(Number(req.query.limit) || 20, 1), 100);
    const unread = req.query.unread === 'true';
    res.json(await notificationsService.list(req.user.id, { unread, page, limit }));
  } catch (err) {
    next(err);
  }
}

async function markRead(req, res, next) {
  try {
    res.json(await notificationsService.markRead(req.user.id, parseId(req.params.id)));
  } catch (err) {
    next(err);
  }
}

async function markAllRead(req, res, next) {
  try {
    res.json(await notificationsService.markAllRead(req.user.id));
  } catch (err) {
    next(err);
  }
}

async function remove(req, res, next) {
  try {
    await notificationsService.remove(req.user.id, parseId(req.params.id));
    res.status(204).end();
  } catch (err) {
    next(err);
  }
}

async function getPreferences(req, res, next) {
  try {
    res.json(await notificationsService.getPreferences(req.user.id));
  } catch (err) {
    next(err);
  }
}

async function updatePreferences(req, res, next) {
  try {
    const { mutedTypes, email } = req.body || {};
    if (mutedTypes !== undefined) {
      if (!Array.isArray(mutedTypes) || mutedTypes.some((t) => !TYPES.includes(t))) {
        throw HttpError.badRequest(`mutedTypes deve conter apenas: ${TYPES.join(', ')}`);
      }
    }
    if (email !== undefined && typeof email !== 'boolean') {
      throw HttpError.badRequest('email deve ser booleano');
    }
    res.json(await notificationsService.updatePreferences(req.user.id, { mutedTypes, email }));
  } catch (err) {
    next(err);
  }
}

module.exports = { list, markRead, markAllRead, remove, getPreferences, updatePreferences };
