import mongoose, { Schema, Document } from 'mongoose';
import { RoleName, ROLES } from '../../config/permissions.js';

export interface IUser extends Document {
  email: string;
  passwordHash: string;
  firstName: string;
  lastName: string;
  middleName?: string;
  role: RoleName;
  roleId?: mongoose.Types.ObjectId;
  customPermissions: string[];
  institutionId?: mongoose.Types.ObjectId | null;
  status: 'ACTIVE' | 'INACTIVE' | 'SUSPENDED';
  avatarUrl?: string;
  phone?: string;
  lastLoginAt?: Date;
  themePreference: 'dark' | 'light';
  isDeleted: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<IUser>(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true, select: false },
    firstName: { type: String, required: true, trim: true },
    lastName: { type: String, required: true, trim: true },
    middleName: { type: String, trim: true },
    role: {
      type: String,
      enum: Object.values(ROLES),
      required: true,
    },
    roleId: { type: Schema.Types.ObjectId, ref: 'Role' },
    customPermissions: [{ type: String }],
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', default: null },
    status: {
      type: String,
      enum: ['ACTIVE', 'INACTIVE', 'SUSPENDED'],
      default: 'ACTIVE',
    },
    avatarUrl: { type: String },
    phone: { type: String },
    lastLoginAt: { type: Date },
    themePreference: { type: String, enum: ['dark', 'light'], default: 'dark' },
    isDeleted: { type: Boolean, default: false },
  },
  { timestamps: true }
);

userSchema.index({ institutionId: 1, role: 1 });
userSchema.index({ status: 1 });

export const User = mongoose.model<IUser>('User', userSchema);
