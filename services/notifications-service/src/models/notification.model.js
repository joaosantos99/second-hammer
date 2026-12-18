const mongoose = require('mongoose');

const TYPES = [
  'welcome',
  'auction_created',
  'outbid',
  'auction_won',
  'auction_ended',
  'auction_cancelled',
  'item_sold',
  'payment_received',
  'order_expired',
  'order_cancelled',
];

const notificationSchema = new mongoose.Schema(
  {
    userId: { type: Number, required: true },
    // Evento que deu origem à notificação.
    eventId: { type: String },
    type: { type: String, enum: TYPES, required: true },
    title: { type: String, required: true },
    message: { type: String, required: true },
    data: { type: mongoose.Schema.Types.Mixed, default: {} },
    read: { type: Boolean, default: false },
  },
  { timestamps: true },
);

notificationSchema.index({ userId: 1, createdAt: -1 });
notificationSchema.index({ userId: 1, read: 1 });
// Um evento entregue mais do que uma vez não cria notificações repetidas.
notificationSchema.index(
  { eventId: 1, userId: 1, type: 1 },
  { unique: true, partialFilterExpression: { eventId: { $exists: true } } },
);

notificationSchema.set('toJSON', {
  versionKey: false,
  transform: (doc, ret) => {
    ret.id = ret._id.toString();
    delete ret._id;
    delete ret.eventId;
    return ret;
  },
});

module.exports = mongoose.model('Notification', notificationSchema);
module.exports.TYPES = TYPES;
