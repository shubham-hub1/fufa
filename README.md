# Fufa

Temporary, anonymous chat rooms. You join with a room ID and get a random name like `Anon-3F9A`.
No database: messages are only passed live between the people in the room. If you refresh or leave, your chat is gone, and you come back with a new name.

## Run it on your computer

You need Node.js 18 or newer (https://nodejs.org).

```bash
npm install
npm start
```

Open http://localhost:3000 in two browser tabs, enter the same room ID in both, and chat.

## Host it free on Render

1. Make a free GitHub account and create a new repository. Upload these files to it
   (`package.json`, `server.js`, `README.md`, and the `public` folder with `index.html`).
2. Sign up at https://render.com with GitHub. You don't need a credit card.
3. Click **New → Web Service** and pick your repository.
4. Use these settings:
   - Name: **fufa** (this becomes your link: fufa.onrender.com, if the name is free)
   - Runtime: **Node**
   - Build command: `npm install`
   - Start command: `npm start`
   - Instance type: **Free**
5. Click **Deploy**. After a minute or two you get a link like `https://fufa.onrender.com`. Share it.

### Things to know about the free plan
- If nobody uses the site for 15 minutes it goes to sleep. The next visitor waits about 30–60 seconds while it wakes up. After that it's fast.
- Render can restart the server at any time. That only disconnects people who are in a room; there's no saved data to lose.

## How to use it
- **Join**: type a room ID and press Join. Anyone who uses the same ID is in the same room.
- **New room**: makes a random room ID. Press **Copy link** and send it to friends; the link opens that room.
- **Leave**, refresh or close the tab: the chat is wiped and you leave the room.

## Settings you can change (in `server.js`)
- `MAX_MSG`: longest message allowed (1000 characters).
- `ROOM_RE`: which room IDs are allowed (3–32 letters, numbers, `-` or `_`).
- The spam limit is one message per 300 ms per person.
