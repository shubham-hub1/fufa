// Anonymous temporary chat server.
// Messages are only relayed live to people in the room — nothing is ever saved.
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const crypto = require("crypto");

const app = express();
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 1e4 }); // ~10 KB max per packet

app.use(express.static("public"));
app.get("/health", (_req, res) => res.send("ok"));

const ROOM_RE = /^[a-zA-Z0-9_-]{3,32}$/;
const MAX_MSG = 1000;

function anonName() {
  return "Anon-" + crypto.randomBytes(2).toString("hex").toUpperCase(); // e.g. Anon-3F9A
}

function roomCount(room) {
  return io.sockets.adapter.rooms.get(room)?.size || 0;
}

io.on("connection", (socket) => {
  let room = null;
  let name = null;
  let lastSent = 0;

  socket.on("join", (roomId, ack) => {
    if (typeof roomId !== "string" || !ROOM_RE.test(roomId)) {
      return ack?.({ ok: false, error: "Room ID must be 3–32 letters, numbers, - or _" });
    }
    if (room) return ack?.({ ok: false, error: "Already in a room" });

    room = roomId.toLowerCase();
    name = anonName(); // new anonymous ID every time you join
    socket.join(room);

    ack?.({ ok: true, name, room, online: roomCount(room) });
    socket.to(room).emit("system", { text: `${name} joined`, online: roomCount(room) });
  });

  socket.on("message", (text) => {
    if (!room || typeof text !== "string") return;
    text = text.trim().slice(0, MAX_MSG);
    if (!text) return;

    const now = Date.now();
    if (now - lastSent < 300) return; // simple spam guard
    lastSent = now;

    io.to(room).emit("message", { from: name, text, time: now });
  });

  socket.on("typing", () => {
    if (room) socket.to(room).emit("typing", name);
  });

  // Closing the tab, refreshing, or pressing Leave all end here.
  socket.on("disconnect", () => {
    if (!room) return;
    io.to(room).emit("system", { text: `${name} left`, online: roomCount(room) });
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Chat running on http://localhost:${PORT}`));
