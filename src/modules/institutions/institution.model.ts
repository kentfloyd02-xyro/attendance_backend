import mongoose, { Schema, Document } from 'mongoose';

export interface IInstitution extends Document {
  name: string;
  code: string;
  shortName?: string;
  address: string;
  city: string;
  province: string;
  email: string;
  phone?: string;
  website?: string;
  logoUrl?: string;
  status: 'ACTIVE' | 'INACTIVE' | 'SUSPENDED';
  subscriptionPlan: string;
  isDeleted: boolean;
}

const institutionSchema = new Schema<IInstitution>(
  {
    name: { type: String, required: true, trim: true },
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    shortName: { type: String, trim: true },
    address: { type: String, required: true },
    city: { type: String, default: 'Quezon City' },
    province: { type: String, default: 'Metro Manila' },
    email: { type: String, required: true, lowercase: true, trim: true },
    phone: { type: String },
    website: { type: String },
    logoUrl: { type: String },
    status: { type: String, enum: ['ACTIVE', 'INACTIVE', 'SUSPENDED'], default: 'ACTIVE' },
    subscriptionPlan: { type: String, default: 'ENTERPRISE' },
    isDeleted: { type: Boolean, default: false },
  },
  { timestamps: true }
);

export const Institution = mongoose.model<IInstitution>('Institution', institutionSchema);
