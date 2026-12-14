// Fufa: anonymous temporary chat server.
// Messages and photos are only relayed live to people in the room. Nothing is ever saved.
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const crypto = require("crypto");

const app = express();
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 3e6 }); // ~3 MB max per packet (photos)

app.use(express.static("public"));
app.get("/health", (_req, res) => res.send("ok"));

const ROOM_RE = /^[a-zA-Z0-9_-]{3,32}$/;
const MAX_MSG = 1000;
const MAX_PHOTO = 2.6e6; // characters of base64 (~1.9 MB image)
const PHOTO_RE = /^data:image\/(jpeg|webp);base64,[A-Za-z0-9+/=]+$/;

// Random Demon Slayer names, with a number so two people rarely match.
const NAMES = [
  "Tanjiro", "Nezuko", "Zenitsu", "Inosuke", "Kanao", "Genya",
  "Giyu", "Shinobu", "Rengoku", "Tengen", "Mitsuri", "Obanai",
  "Sanemi", "Gyomei", "Muichiro", "Urokodaki", "Tamayo", "Yushiro",
  "Muzan", "Akaza", "Douma", "Kokushibo", "Gyutaro", "Daki",
  "Rui", "Enmu", "Hantengu", "Gyokko", "Kaigaku", "Yoriichi",
  "Murata", "Aoi", "Sumi", "Kiyo", "Naho"
];

function anonName() {
  const n = NAMES[crypto.randomInt(NAMES.length)];
  return n + "-" + crypto.randomInt(10, 100); // e.g. Rengoku-42
}

function roomCount(room) {
  return io.sockets.adapter.rooms.get(room)?.size || 0;
}

io.on("connection", (socket) => {
  let room = null;
  let name = null;
  let lastSent = 0;
  let lastPhoto = 0;

  socket.on("join", (roomId, ack) => {
    if (typeof roomId !== "string" || !ROOM_RE.test(roomId)) {
      return ack?.({ ok: false, error: "Room code must be 3–32 letters, numbers, - or _" });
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

  socket.on("photo", (data, ack) => {
    if (!room) return ack?.({ ok: false, error: "Join a room first" });
    if (typeof data !== "string" || data.length > MAX_PHOTO || !PHOTO_RE.test(data)) {
      return ack?.({ ok: false, error: "That photo couldn't be sent. Try a smaller one." });
    }
    const now = Date.now();
    if (now - lastPhoto < 3000) return ack?.({ ok: false, error: "Wait a few seconds between photos." });
    lastPhoto = now;

    const id = crypto.randomBytes(6).toString("hex");
    io.to(room).emit("photo", { id, from: name, data, time: now });
    ack?.({ ok: true });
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
server.listen(PORT, () => console.log(`Fufa running on http://localhost:${PORT}`));
