import mongoose, { Schema, Document } from 'mongoose';

export interface IPermission extends Document {
  code: string;
  name: string;
  module: string;
  description?: string;
}

const permissionSchema = new Schema<IPermission>(
  {
    code: { type: String, required: true, unique: true, trim: true },
    name: { type: String, required: true, trim: true },
    module: { type: String, required: true, trim: true },
    description: { type: String },
  },
  { timestamps: true }
);

export const Permission = mongoose.model<IPermission>('Permission', permissionSchema);
