import { Schema, model, models } from 'mongoose';

const schema = new Schema({
  _id: String,
  count: Number,
  createdAt: { type: Date, expires: 120 },
});

export const ChatLimit = models.ChatLimit || model('ChatLimit', schema);
