import mongoose from 'mongoose';

import { roles, type Role } from './roles';
export type UserRole = Role;

export interface IUser {
  _id?: mongoose.Types.ObjectId;
  email: string;
  password?: string; // hashed; set for credentials or after password reset
  name?: string | null;
  image?: string | null;
  provider: 'credentials' | 'google' | 'yahoo';
  emailVerified?: boolean;
  role?: UserRole;
  accessVersion?: number;
  accessHistory?: { by: string; at: Date; previous: string; next: string }[];
  providerSubject?: string;
  mfaSetupAllowed?: boolean;
  mfaSecret?: string;
  mfaPending?: string;
  mfaExpires?: Date;
  lastStep?: number;
  lastAttempt?: Date;
  resetPasswordTokenHash?: string | null;
  resetPasswordExpires?: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
}

const userSchema = new mongoose.Schema<IUser>(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    password: {
      type: String,
      required: function (this: IUser) {
        return this.provider === 'credentials';
      },
    },
    name: { type: String, default: null },
    image: { type: String, default: null },
    provider: {
      type: String,
      enum: ['credentials', 'google', 'yahoo'],
      required: true,
    },
    emailVerified: { type: Boolean, default: false },
    providerSubject: String,
    mfaSetupAllowed: { type: Boolean, default: false },
    mfaSecret: { type: String, select: false },
    mfaPending: { type: String, select: false },
    mfaExpires: { type: Date, select: false },
    lastStep: Number,
    lastAttempt: Date,
    accessVersion: { type: Number, default: 0 },
    accessHistory: [{ by: String, at: Date, previous: String, next: String }],
    role: {
      type: String,
      enum: roles,
      default: 'user',
    },
    resetPasswordTokenHash: { type: String, default: null },
    resetPasswordExpires: { type: Date, default: null },
  },
  { timestamps: true }
);

export default mongoose.models.User || mongoose.model<IUser>('User', userSchema);
