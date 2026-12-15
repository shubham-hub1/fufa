// Fufa: anonymous chat server.
// Two kinds of rooms:
//   Vanishing rooms: messages and photos are only relayed live. Nothing is ever saved.
//   Saved rooms:     text messages are stored, so they're still there after refresh or leaving.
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
const HISTORY = 200;     // how many saved messages to load when you join
const MAX_CALL = 4;      // people per video call (each phone sends video to every other)

/* ---------------- Video calls ----------------
   Video goes directly between people's devices (WebRTC). This server only passes the
   connection setup messages, so calls don't use Render bandwidth.
   STUN finds a direct route. On strict networks (some mobile data / office Wi-Fi) a TURN
   relay is needed: set TURN_URLS, TURN_USERNAME and TURN_CREDENTIAL (see README). */
const calls = new Map(); // room key -> Map(socket id -> name)

function iceServers() {
  const list = [{ urls: ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"] }];
  if (process.env.TURN_URLS) {
    list.push({
      urls: process.env.TURN_URLS.split(",").map((u) => u.trim()).filter(Boolean),
      username: process.env.TURN_USERNAME,
      credential: process.env.TURN_CREDENTIAL,
    });
  }
  return list;
}
const callSize = (key) => calls.get(key)?.size || 0;

/* ---------------- Storage for saved rooms ----------------
   With MONGODB_URI set (see README), messages go to MongoDB and survive restarts.
   Without it, they're kept in server memory and are lost when the server sleeps or restarts. */
let store;
async function setupStore() {
  const uri = process.env.MONGODB_URI;
  if (uri) {
    const { MongoClient } = require("mongodb");
    const client = new MongoClient(uri);
    await client.connect();
    const col = client.db("fufa").collection("messages");
    await col.createIndex({ room: 1, time: -1 });
    store = {
      kind: "MongoDB",
      async add(m) { await col.insertOne(m); },
      async recent(room) {
        const rows = await col.find({ room }, { projection: { _id: 0, room: 0 } })
          .sort({ time: -1 }).limit(HISTORY).toArray();
        return rows.reverse();
      },
    };
  } else {
    const mem = new Map();
    store = {
      kind: "memory (lost on restart: set MONGODB_URI to keep messages)",
      async add(m) {
        const list = mem.get(m.room) || [];
        list.push({ from: m.from, text: m.text, time: m.time });
        if (list.length > HISTORY) list.shift();
        mem.set(m.room, list);
      },
      async recent(room) { return mem.get(room) || []; },
    };
  }
}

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

function roomCount(key) {
  return io.sockets.adapter.rooms.get(key)?.size || 0;
}

io.on("connection", (socket) => {
  let key = null;    // internal room key, e.g. "live:abc" or "saved:abc"
  let saved = false;
  let name = null;
  let lastSent = 0;
  let lastPhoto = 0;
  let inCall = false;

  socket.on("join", async (opts, ack) => {
    // accepts "roomId" (old pages) or { room, saved }
    const roomId = typeof opts === "string" ? opts : opts?.room;
    const wantSaved = typeof opts === "object" && opts?.saved === true;
    if (typeof roomId !== "string" || !ROOM_RE.test(roomId)) {
      return ack?.({ ok: false, error: "Room code must be 3–32 letters, numbers, - or _" });
    }
    if (key) return ack?.({ ok: false, error: "Already in a room" });

    const room = roomId.toLowerCase();
    saved = wantSaved;
    key = (saved ? "saved:" : "live:") + room; // same code in each mode = two different rooms
    name = anonName();
    socket.join(key);

    let history = [];
    if (saved) {
      try { history = await store.recent(key); }
      catch (e) { console.error("history load failed:", e.message); }
    }

    ack?.({ ok: true, name, room, saved, online: roomCount(key), history, call: callSize(key) });
    socket.to(key).emit("system", { text: `${name} joined`, online: roomCount(key) });
  });

  socket.on("message", async (text) => {
    if (!key || typeof text !== "string") return;
    text = text.trim().slice(0, MAX_MSG);
    if (!text) return;

    const now = Date.now();
    if (now - lastSent < 300) return; // simple spam guard
    lastSent = now;

    const msg = { from: name, text, time: now };
    io.to(key).emit("message", msg);
    if (saved) {
      try { await store.add({ room: key, ...msg }); }
      catch (e) { console.error("save failed:", e.message); }
    }
  });

  // Photos are always view-only and never saved, in both kinds of room.
  socket.on("photo", (data, ack) => {
    if (!key) return ack?.({ ok: false, error: "Join a room first" });
    if (typeof data !== "string" || data.length > MAX_PHOTO || !PHOTO_RE.test(data)) {
      return ack?.({ ok: false, error: "That photo couldn't be sent. Try a smaller one." });
    }
    const now = Date.now();
    if (now - lastPhoto < 3000) return ack?.({ ok: false, error: "Wait a few seconds between photos." });
    lastPhoto = now;

    const id = crypto.randomBytes(6).toString("hex");
    io.to(key).emit("photo", { id, from: name, data, time: now });
    ack?.({ ok: true });
  });

  /* ---- video call signalling ---- */
  socket.on("call-join", (ack) => {
    if (!key) return ack?.({ ok: false, error: "Join a room first" });
    if (inCall) return ack?.({ ok: false, error: "You're already in the call" });
    const c = calls.get(key) || new Map();
    if (c.size >= MAX_CALL) return ack?.({ ok: false, error: `This call is full (${MAX_CALL} people max).` });
    const peers = [...c].map(([id, n]) => ({ id, name: n }));
    c.set(socket.id, name);
    calls.set(key, c);
    inCall = true;
    ack?.({ ok: true, peers, iceServers: iceServers() });
    io.to(key).emit("call-count", c.size);
    io.to(key).emit("system", { text: `${name} joined the video call`, online: roomCount(key) });
  });

  function leaveCall() {
    if (!inCall) return;
    inCall = false;
    const c = calls.get(key);
    if (!c) return;
    c.delete(socket.id);
    for (const id of c.keys()) io.to(id).emit("call-peer-left", socket.id);
    if (c.size === 0) calls.delete(key);
    io.to(key).emit("call-count", c.size);
  }
  socket.on("call-leave", () => {
    if (!inCall) return;
    leaveCall();
    io.to(key).emit("system", { text: `${name} left the video call`, online: roomCount(key) });
  });

  // Pass connection setup messages (offers, answers, network candidates) between two people in the call.
  socket.on("call-signal", (msg) => {
    if (!inCall || !msg || typeof msg.to !== "string") return;
    const c = calls.get(key);
    if (!c || !c.has(msg.to)) return;
    if (JSON.stringify(msg.data || {}).length > 20000) return;
    io.to(msg.to).emit("call-signal", { from: socket.id, name, data: msg.data });
  });

  socket.on("typing", () => {
    if (key) socket.to(key).emit("typing", name);
  });

  socket.on("disconnect", () => {
    if (!key) return;
    leaveCall();
    io.to(key).emit("system", { text: `${name} left`, online: roomCount(key) });
  });
});

const PORT = process.env.PORT || 3000;
setupStore()
  .catch((e) => {
    console.error("Couldn't connect to MongoDB, using memory instead:", e.message);
    delete process.env.MONGODB_URI;
    return setupStore();
  })
  .then(() => {
    server.listen(PORT, () => console.log(`Fufa running on http://localhost:${PORT} · saved rooms use ${store.kind}`));
  });
