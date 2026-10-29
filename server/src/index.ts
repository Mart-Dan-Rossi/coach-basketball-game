import express from "express";
import http from "http";
import cors from "cors";
import { Server } from "socket.io";
import { ping } from "@basket/shared";

const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN ?? "http://localhost:3000";

const app = express();
app.use(cors({ origin: CLIENT_ORIGIN }));
app.get("/health", (_req, res) => res.send("ok"));

const httpServer = http.createServer(app);
const io = new Server(httpServer, { cors: { origin: CLIENT_ORIGIN } });

io.on("connection", (socket) => {
  console.log("Client connected:", socket.id);
  socket.emit("hello", ping());

  socket.on("disconnect", () => console.log("Client disconnected:", socket.id));
});

const PORT = Number(process.env.PORT ?? 3001);
httpServer.listen(PORT, () =>
  console.log(`Server listening in http://localhost:${PORT}`),
);
