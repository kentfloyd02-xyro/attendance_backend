import mongoose, { Schema, Document } from 'mongoose';

export interface IRole extends Document {
  name: string;
  displayName: string;
  description?: string;
  permissions: string[];
  isSystem: boolean;
  institutionId?: mongoose.Types.ObjectId | null;
}

const roleSchema = new Schema<IRole>(
  {
    name: { type: String, required: true, trim: true, uppercase: true },
    displayName: { type: String, required: true, trim: true },
    description: { type: String },
    permissions: [{ type: String, required: true }],
    isSystem: { type: Boolean, default: false },
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', default: null },
  },
  { timestamps: true }
);

roleSchema.index({ name: 1, institutionId: 1 }, { unique: true });

export const Role = mongoose.model<IRole>('Role', roleSchema);
