import { Server } from "socket.io";
import http from "http";
import express from "express";
import dotenv from "dotenv";
import { socketConnectedClients } from "./metrics.js";

dotenv.config();

const app = express();
const server = http.createServer(app);

const allowedOrigins = process.env.CORS_ORIGINS
  ? process.env.CORS_ORIGINS.split(",").map((origin) => origin.trim()).filter(Boolean)
  : ["http://localhost:5173"];

const io = new Server(server, {
  cors: {
    origin: allowedOrigins,
    methods: ["GET", "POST"],
    credentials: true,
  },
});

const userSocketMap: { [key: string]: string } = {};

export function getReceiverSocketId(userId: string): string | undefined {
  return userSocketMap[userId];
}

io.on("connection", (socket) => {
  console.log("A user connected", socket.id);
  socketConnectedClients.inc();

  const userId = socket.handshake.query.userId;
  if (userId && typeof userId === "string") {
    userSocketMap[userId] = socket.id;
  }

  io.emit("getOnlineUsers", Object.keys(userSocketMap));

  // Gestion de l'événement "typing"
  socket.on("typing", ({ userId, isTyping }) => {
    console.log("Server received typing:", userId, isTyping);
    // Réémet à tous les clients sauf celui qui a tapé
    socket.broadcast.emit("userTyping", { userId, isTyping });
  });
  

  // Gestion des messages de groupe
  socket.on("groupMessage", (message) => {
    console.log("Received group message:", message);
    io.emit("newGroupMessage", message);
  });

  socket.on("disconnect", () => {
    console.log("A user disconnected", socket.id);
    socketConnectedClients.dec();
    if (userId && typeof userId === "string") {
      delete userSocketMap[userId];
    }
    io.emit("getOnlineUsers", Object.keys(userSocketMap));
  });
});

export { io, app, server };
