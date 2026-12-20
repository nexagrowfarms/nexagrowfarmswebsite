import { Schema, model, models } from 'mongoose';
import { kinds, roles } from '@/lib/roles';

const schema = new Schema({
  kind: { type: String, enum: kinds, required: true },
  title: { type: String, required: true, maxlength: 140 },
  body: { type: String, maxlength: 24000 },
  image: String, instagram: String,
  author: { type: String, required: true },
  state: { type: String, enum: ['pending','approved','removed'], default: 'pending' },
  reviewer: { type: String, enum: roles },
  history: [{ by: String, role: String, at: Date, action: String }],
}, { timestamps: true });
schema.index({ kind: 1, state: 1, updatedAt: -1 });
export const Publication = models.Publication || model('Publication', schema);
