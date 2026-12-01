const mongoose = require('mongoose');

const CONDITIONS = ['new', 'like_new', 'good', 'fair', 'for_parts'];
const STATUSES = ['available', 'in_auction', 'sold'];

// Resumo do leilão mantido a partir dos eventos do auctions-service (modelo de leitura).
const auctionSummarySchema = new mongoose.Schema(
  {
    auctionId: { type: String, required: true },
    status: { type: String, enum: ['active', 'closed', 'cancelled'], default: 'active' },
    startingPrice: Number,
    currentPrice: Number,
    endsAt: Date,
    bidCount: { type: Number, default: 0 },
  },
  { _id: false },
);

const itemSchema = new mongoose.Schema(
  {
    sellerId: { type: Number, required: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 140 },
    description: { type: String, default: '' },
    category: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', required: true },
    condition: { type: String, enum: CONDITIONS, required: true },
    photos: { type: [String], default: [] },
    // Atributos próprios de cada categoria (tamanho, marca, especificações, ...).
    attributes: { type: mongoose.Schema.Types.Mixed, default: {} },
    status: { type: String, enum: STATUSES, default: 'available', index: true },
    auction: { type: auctionSummarySchema, default: null },
  },
  { timestamps: true, minimize: false },
);

itemSchema.index({ title: 'text', description: 'text' });
itemSchema.index({ 'auction.currentPrice': 1 });

itemSchema.set('toJSON', {
  versionKey: false,
  transform: (doc, ret) => {
    ret.id = ret._id.toString();
    delete ret._id;
    return ret;
  },
});

module.exports = mongoose.model('Item', itemSchema);
module.exports.CONDITIONS = CONDITIONS;
module.exports.STATUSES = STATUSES;
