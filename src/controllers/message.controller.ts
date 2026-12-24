import { Request, Response } from "express";
import User from "../models/user.model.js";
import Message from "../models/message.model.js";
import cloudinary from "../lib/cloudinary.js";
import { getReceiverSocketId, io } from "../lib/socket.js";
import { getAIResponse } from "../services/ai.service.js";
import { encrypt, decrypt } from "../lib/crypto.util.js"; // Mise à jour : ajout des fonctions de crypto

export const getUsersForSidebar = async (req: Request, res: Response): Promise<void> => {
  try {
    const loggedInUserId = (req as any).user._id;
    const filteredUsers = await User.find({ _id: { $ne: loggedInUserId } }).select("-password");

    res.status(200).json(filteredUsers);
    return;
  } catch (error: any) {
    console.error("Error in getUsersForSidebar: ", error.message);
    res.status(500).json({ error: "Internal server error" });
    return;
  }
};

export const getMessages = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id: userToChatId } = req.params;
    const myId = (req as any).user._id;

    const messages = await Message.find({
      $or: [
        { senderId: myId, receiverId: userToChatId },
        { senderId: userToChatId, receiverId: myId },
      ],
    });

    // Décrypter le champ text de chaque message avant de le renvoyer
    const plainMessages = messages.map((msg) => {
      const obj = msg.toObject();
      if (obj.text) {
        try {
          obj.text = decrypt(String(obj.text));
        } catch (e) {
          console.error("Erreur de décryptage pour le message", obj._id, e);
        }
      }
      return obj;
    });

    res.status(200).json(plainMessages);
    return;
  } catch (error: any) {
    console.log("Error in getMessages controller: ", error.message);
    res.status(500).json({ error: "Internal server error" });
    return;
  }
};

export const sendMessage = async (req: Request, res: Response): Promise<void> => {
  try {
    const { text, image } = req.body;
    const { id: receiverId } = req.params;
    const senderId = (req as any).user._id;
    const aiUserId = process.env.AI_USER_ID || "";

    // Si le message n'est pas destiné à l'utilisateur AI, traiter normalement
    if (!aiUserId || receiverId.toString() !== aiUserId) {
      let imageUrl;
      if (image) {
        const uploadResponse = await cloudinary.uploader.upload(image);
        imageUrl = uploadResponse.secure_url;
      }

      // Crypter le texte avant de l'enregistrer (si présent)
      const encryptedText = typeof text === "string" && text.length > 0 ? encrypt(text) : undefined;
      const newMessage = new Message({
        senderId,
        receiverId,
        text: encryptedText,
        image: imageUrl,
      });

      await newMessage.save();

      // Préparer le message décrypté pour l'émission et la réponse
      const plainMessage = newMessage.toObject();
      if (plainMessage.text) {
        plainMessage.text = decrypt(String(plainMessage.text));
      }

      const receiverSocketId = getReceiverSocketId(receiverId);
      if (receiverSocketId) {
        io.to(receiverSocketId).emit("newMessage", plainMessage);
      }

      res.status(201).json(plainMessage);
      return;
    }

    // Traitement pour un message destiné à l'utilisateur AI
    let imageUrl: string | undefined;
    if (image) {
      const uploadResponse = await cloudinary.uploader.upload(image);
      imageUrl = uploadResponse.secure_url;
    }

    // Crypter le texte de l'utilisateur avant de l'enregistrer
    const encryptedUserText = typeof text === "string" && text.length > 0 ? encrypt(text) : undefined;
    const userMessageDoc = new Message({
      senderId,
      receiverId,
      text: encryptedUserText,
      image: imageUrl,
    });
    const userMessage = userMessageDoc.toObject();
    if (userMessage.text) {
      userMessage.text = decrypt(String(userMessage.text));
    }

    const senderSocketId = getReceiverSocketId(senderId.toString());
    if (senderSocketId) {
      // Émettre le message utilisateur pour qu'il soit affiché côté client
      io.to(senderSocketId).emit("newMessage", userMessage);
    }

    // Envoyer immédiatement la réponse HTTP avec le message utilisateur décrypté
    res.status(201).json(userMessage);

    // Ensuite, en tâche asynchrone, générer et envoyer la réponse AI
    (async () => {
      try {
        const aiResponseText = await getAIResponse(typeof text === "string" ? text : "");
        // Crypter la réponse AI avant de l'enregistrer
        const encryptedAIText = encrypt(aiResponseText);
        const aiMessageDoc = new Message({
          senderId: aiUserId,     // ID de l'utilisateur AI
          receiverId: senderId,   // La réponse va à l'expéditeur
          text: encryptedAIText,
        });
        const aiMessage = aiMessageDoc.toObject();
        if (aiMessage.text) {
          aiMessage.text = decrypt(String(aiMessage.text));
        }

        if (senderSocketId) {
          // Émettre le message AI pour qu'il soit affiché côté client
          io.to(senderSocketId).emit("newMessage", aiMessage);
        }
      } catch (error) {
        console.error("Error generating AI response:", error);
      }
    })();

    return;
  } catch (error: any) {
    console.log("Error in sendMessage controller: ", error.message);
    res.status(500).json({ error: "Internal server error" });
    return;
  }
};
