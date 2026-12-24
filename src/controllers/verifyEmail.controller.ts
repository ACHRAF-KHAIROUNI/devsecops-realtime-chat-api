// backend/src/controllers/verifyEmail.controller.ts
import { Request, Response } from "express";
import PendingUser from "../models/pendingUser.model.js";
import User from "../models/user.model.js";

export const verifyEmail = async (req: Request, res: Response): Promise<void> => {
  const { token, email } = req.query;
  if (typeof token !== "string" || typeof email !== "string" || !token || !email) {
    res.status(400).json({ message: "Invalid verification link." });
    return;
  }
  try {
    // Trouver le PendingUser correspondant
    const pendingUser = await PendingUser.findOne({ email, verificationToken: token });
    if (!pendingUser) {
      res.status(400).json({ message: "Invalid or expired verification link." });
      return;
    }
    if (pendingUser.tokenExpires < new Date()) {
      await PendingUser.deleteOne({ email, verificationToken: token });
      res.status(400).json({ message: "Verification link has expired." });
      return;
    }

    // Créer le nouvel utilisateur dans la collection User
    const newUser = new User({
      fullName: pendingUser.fullName,
      email: pendingUser.email,
      password: pendingUser.password,
      profilePic: pendingUser.profilePic,
    });
    await newUser.save();

    // Supprimer l'enregistrement PendingUser
    await PendingUser.deleteOne({ email, verificationToken: token });

    res.status(200).json({ message: "Email verified successfully. You can now log in." });
  } catch (error: any) {
    console.error("Error in verifyEmail:", error.message);
    res.status(500).json({ message: "Internal server error" });
  }
};
