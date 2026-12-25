import { Request, Response } from "express";
import { generateToken } from "../lib/utils.js";
import User from "../models/user.model.js";
import PendingUser from "../models/pendingUser.model.js"; // Nouveau modèle pour les utilisateurs en attente
import bcrypt from "bcryptjs";
import cloudinary from "../lib/cloudinary.js";
import crypto from "crypto";
import nodemailer from "nodemailer";
import dotenv from "dotenv";
dotenv.config();

const escapeHtml = (unsafe: string): string =>
  unsafe
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");

const buildVerificationEmailHtml = (
  recipientName: string,
  verificationLink: string,
  baseUrl: string
): string => {
  const safeName = escapeHtml(recipientName);
  const safeLink = escapeHtml(verificationLink);
  const safeBaseUrl = escapeHtml(baseUrl);
  const currentYear = new Date().getFullYear();

  return [
    "<html>",
    "<head>",
    "<style>",
    `body { background-image: url("${safeBaseUrl}/avatar.png"); background-repeat: no-repeat; background-size: cover; font-family: Arial, sans-serif; color: #333; margin: 0; padding: 0; }`,
    ".container { background-color: rgba(255, 255, 255, 0.9); padding: 20px; max-width: 600px; margin: 40px auto; border-radius: 5px; box-shadow: 0 2px 5px rgba(0,0,0,0.1); }",
    ".header { text-align: center; font-size: 24px; margin-bottom: 20px; font-weight: bold; }",
    ".content { font-size: 16px; line-height: 1.5; }",
    ".button { display: inline-block; margin-top: 20px; padding: 10px 20px; background-color: #007bff; color: #fff; text-decoration: none; border-radius: 4px; font-weight: bold; }",
    ".footer { margin-top: 30px; font-size: 14px; text-align: center; color: #777; }",
    "</style>",
    "</head>",
    "<body>",
    '<div class="container">',
    '<div class="header">Confirmation de votre adresse email</div>',
    '<div class="content">',
    `Bonjour ${safeName},<br/><br/>`,
    "Pour activer votre compte sur <strong>ACHRAF &amp; IKRAM Chat App</strong>, veuillez confirmer votre adresse email en cliquant sur le bouton ci-dessous :<br/><br/>",
    `<a href="${safeLink}" class="button">Confirmer mon email</a><br/><br/>`,
    "Ce lien expirera dans 24 heures.<br/><br/>",
    "Merci,<br/>L'équipe ACHRAF &amp; IKRAM",
    "</div>",
    `<div class="footer">ACHRAF &amp; IKRAM Chat App &copy; ${currentYear}</div>`,
    "</div>",
    "</body>",
    "</html>",
  ].join("\n");
};

export const signup = async (req: Request, res: Response): Promise<void> => {
  const { fullName, email, password } = req.body;
  try {
    if (
      typeof fullName !== "string" ||
      typeof email !== "string" ||
      typeof password !== "string" ||
      !fullName.trim() ||
      !email.trim() ||
      !password
    ) {
      res.status(400).json({ message: "All fields are required" });
      return;
    }

    if (password.length < 6) {
      res.status(400).json({ message: "Password must be at least 6 characters" });
      return;
    }

    // Vérifier si l'email existe déjà dans la collection User ou PendingUser
    const existingUser = await User.findOne({ email });
    const existingPending = await PendingUser.findOne({ email });
    if (existingUser || existingPending) {
      res.status(400).json({ message: "Email already exists" });
      return;
    }

    // Générer le hash du mot de passe
    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    // Générer un token de vérification (32 octets en hexadécimal) et définir son expiration (24h)
    const verificationToken = crypto.randomBytes(32).toString("hex");
    const tokenExpires = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 heures

    // Créer le document PendingUser
    const pendingUser = new PendingUser({
      fullName,
      email,
      password: hashedPassword,
      verificationToken,
      tokenExpires,
    });
    await pendingUser.save();

    // Configurer nodemailer (SMTP personnalisé si SMTP_HOST est défini, sinon Gmail)
    const transporter = process.env.SMTP_HOST
      ? nodemailer.createTransport({
          host: process.env.SMTP_HOST,
          port: Number(process.env.SMTP_PORT || 587),
          secure: process.env.SMTP_SECURE === "true",
          auth: {
            user: process.env.EMAIL_USER,
            pass: process.env.EMAIL_PASS,
          },
        })
      : nodemailer.createTransport({
          service: "gmail",
          auth: {
            user: process.env.EMAIL_USER,
            pass: process.env.EMAIL_PASS,
          },
        });

    // Construire le lien de vérification
    const frontendUrl = process.env.FRONTEND_URL || "http://localhost:5173";
    const verificationUrl = new URL("/verify-email", frontendUrl);
    verificationUrl.searchParams.set("token", verificationToken);
    verificationUrl.searchParams.set("email", email);

    const mailOptions = {
      from: process.env.EMAIL_FROM || process.env.EMAIL_USER,
      to: email,
      subject: "Confirmation de votre adresse email - ACHRAF & IKRAM Chat App",
      html: buildVerificationEmailHtml(fullName, verificationUrl.toString(), frontendUrl),
    };

    transporter.sendMail(mailOptions, (err: any, info: { response: any; }) => {
      if (err) {
        console.error("Erreur lors de l'envoi de l'email:", err);
      } else {
        console.log("Email de vérification envoyé:", info.response);
      }
    });

    res.status(201).json({
      message: "Inscription réussie. Veuillez vérifier votre email pour confirmer votre compte.",
    });
    return;
  } catch (error: any) {
    console.log("Error in signup controller", error.message);
    res.status(500).json({ message: "Internal Server Error" });
    return;
  }
};

export const login = async (req: Request, res: Response): Promise<void> => {
  const { email, password } = req.body;
  try {
    if (typeof email !== "string" || typeof password !== "string") {
      res.status(400).json({ message: "Invalid credentials" });
      return;
    }

    const user = await User.findOne({ email });
    if (!user) {
      res.status(400).json({ message: "Invalid credentials" });
      return;
    }

    const isPasswordCorrect = await bcrypt.compare(password, user.password);
    if (!isPasswordCorrect) {
      res.status(400).json({ message: "Invalid credentials" });
      return;
    }

    generateToken(String(user._id), res);

    res.status(200).json({
      _id: user._id,
      fullName: user.fullName,
      email: user.email,
      profilePic: user.profilePic,
    });
    return;
  } catch (error: any) {
    console.log("Error in login controller", error.message);
    res.status(500).json({ message: "Internal Server Error" });
    return;
  }
};

export const logout = (_req: Request, res: Response): void => {
  try {
    res.cookie("jwt", "", {
      maxAge: 0,
      httpOnly: true,
      sameSite: "strict",
      secure: process.env.NODE_ENV === "production",
    });
    res.status(200).json({ message: "Logged out successfully" });
    return;
  } catch (error: any) {
    console.log("Error in logout controller", error.message);
    res.status(500).json({ message: "Internal Server Error" });
    return;
  }
};

export const updateProfile = async (req: Request, res: Response): Promise<void> => {
  try {
    const { profilePic } = req.body;
    const userId = (req as any).user._id;

    if (!profilePic) {
      res.status(400).json({ message: "Profile pic is required" });
      return;
    }

    const uploadResponse = await cloudinary.uploader.upload(profilePic);
    const updatedUser = await User.findByIdAndUpdate(
      userId,
      { profilePic: uploadResponse.secure_url },
      { new: true }
    );

    res.status(200).json(updatedUser);
    return;
  } catch (error: any) {
    console.log("error in update profile:", error);
    res.status(500).json({ message: "Internal server error" });
    return;
  }
};

export const checkAuth = (req: Request, res: Response): void => {
  try {
    res.status(200).json((req as any).user);
    return;
  } catch (error: any) {
    console.log("Error in checkAuth controller", error.message);
    res.status(500).json({ message: "Internal Server Error" });
    return;
  }
};
