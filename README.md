# Fufa

Anonymous chat rooms. Everyone gets a random Demon Slayer name like `Rengoku-42`.

- **Vanishing rooms**: nothing is saved. Refresh or leave and the chat is gone.
- **Saved rooms**: text messages stay. Anyone who joins with the same code sees the last 200 messages.
  Photos are never saved in either kind of room; they're view-only and vanish.

The same code in each mode is two different rooms: `abc` (vanishing) and `abc` (saved) never mix.

## Run it on your computer

```bash
npm install
npm start
```

Open http://localhost:3000.

## Host it free on Render

1. Put these files on GitHub: `package.json`, `server.js`, `README.md` and the `public` folder with `index.html`.
2. On https://render.com: **New → Web Service**, pick the repository.
3. Build command `npm install`, start command `npm start`, instance type **Free**.

## Make saved rooms permanent (free MongoDB Atlas)

Without a database, saved rooms are kept in server memory, so they're wiped whenever the free server
sleeps (after 15 minutes with nobody on the site) or restarts. To keep them for good:

1. Sign up at https://www.mongodb.com/cloud/atlas/register (free, no card).
2. Create a cluster and choose the **Free** tier. Pick a region near you (for India: Mumbai).
3. When it asks you to create a database user, choose a username and a password with only letters and numbers. Write them down.
4. Go to **Security → Network Access → Add IP Address → Allow access from anywhere** (`0.0.0.0/0`), then confirm.
   Render's free servers don't have a fixed address, so this is needed.
5. Go to **Database → Connect → Drivers**. Copy the connection string. It looks like
   `mongodb+srv://USER:<db_password>@cluster0.xxxxx.mongodb.net/?retryWrites=true&w=majority`.
   Replace `<db_password>` with your password (remove the `< >`).
6. In Render, open your service → **Environment → Add Environment Variable**:
   - Key: `MONGODB_URI`
   - Value: the connection string from step 5
   Click **Save, rebuild and deploy**.
7. In Render's **Logs**, the start line should end with `saved rooms use MongoDB`.
   If it says `memory`, the connection string or password is wrong, or step 4 was skipped.

Never put the connection string in your GitHub files; keep it only in Render's Environment settings.

## Settings you can change (in `server.js`)
- `HISTORY`: how many saved messages load when you join (200).
- `NAMES`: the list of random names.
- `MAX_MSG`: longest message allowed (1000 characters).
