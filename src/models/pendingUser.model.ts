// backend/src/models/pendingUser.model.ts
import mongoose, { Document, Schema } from "mongoose";

export interface IPendingUser extends Document {
  email: string;
  fullName: string;
  password: string;
  profilePic?: string;
  verificationToken: string;
  tokenExpires: Date;
}

const PendingUserSchema: Schema = new Schema(
  {
    email: { type: String, required: true, unique: true },
    fullName: { type: String, required: true },
    password: { type: String, required: true, minlength: 6 },
    profilePic: { type: String, default: "" },
    verificationToken: { type: String, required: true },
    tokenExpires: { type: Date, required: true },
  },
  { timestamps: true }
);

export default mongoose.model<IPendingUser>("PendingUser", PendingUserSchema);
