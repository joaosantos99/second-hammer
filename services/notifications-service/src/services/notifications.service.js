const Notification = require('../models/notification.model');
const Preference = require('../models/preference.model');
const HttpError = require('../utils/httpError');

async function list(userId, { unread, page, limit }) {
  const filter = { userId };
  if (unread) filter.read = false;
  const [data, total, unreadCount] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit),
    Notification.countDocuments(filter),
    Notification.countDocuments({ userId, read: false }),
  ]);
  return { data, page, limit, total, unread: unreadCount };
}

async function markRead(userId, id) {
  const notification = await Notification.findOneAndUpdate({ _id: id, userId }, { read: true }, { new: true });
  if (!notification) throw HttpError.notFound('notificação não encontrada');
  return notification;
}

async function markAllRead(userId) {
  const result = await Notification.updateMany({ userId, read: false }, { read: true });
  return { updated: result.modifiedCount };
}

async function remove(userId, id) {
  const result = await Notification.deleteOne({ _id: id, userId });
  if (result.deletedCount === 0) throw HttpError.notFound('notificação não encontrada');
}

async function getPreferences(userId) {
  const preferences = await Preference.findOne({ userId });
  return preferences || { userId, mutedTypes: [] };
}

function updatePreferences(userId, { mutedTypes }) {
  return Preference.findOneAndUpdate({ userId }, { mutedTypes }, {
    new: true,
    upsert: true,
    runValidators: true,
    setDefaultsOnInsert: true,
  });
}

// Cria a notificação respeitando as preferências do utilizador.
async function notify(eventId, userId, { type, title, message, data = {} }) {
  if (!userId) return null;
  const preferences = await Preference.findOne({ userId });
  if (preferences && preferences.mutedTypes.includes(type)) return null;
  try {
    return await Notification.create({ eventId, userId, type, title, message, data });
  } catch (err) {
    if (err.code === 11000) return null; // evento repetido
    throw err;
  }
}

module.exports = { list, markRead, markAllRead, remove, getPreferences, updatePreferences, notify };
