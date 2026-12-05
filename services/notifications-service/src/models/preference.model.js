const mongoose = require('mongoose');
const { TYPES } = require('./notification.model');

const preferenceSchema = new mongoose.Schema(
  {
    userId: { type: Number, required: true, unique: true },
    // Tipos de notificação que o utilizador não quer receber.
    mutedTypes: { type: [{ type: String, enum: TYPES }], default: [] },
    email: { type: Boolean, default: false },
  },
  { timestamps: true },
);

preferenceSchema.set('toJSON', {
  versionKey: false,
  transform: (doc, ret) => {
    delete ret._id;
    return ret;
  },
});

module.exports = mongoose.model('Preference', preferenceSchema);
