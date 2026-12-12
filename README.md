# Learnly AI — Pro

A polished, responsive AI study companion built with HTML/CSS/JavaScript, Express, MongoDB Atlas and Google Gemini.

## Features
- Professional responsive dashboard and sidebar navigation
- Sign up, sign in, and logout with hashed passwords and JWT authentication
- Gemini-powered AI study chat
- Save, view and delete study notes in MongoDB
- Create and track study tasks in MongoDB
- API health endpoint and friendly error states
- API keys kept on the server (never in browser JavaScript)

## Requirements
- Node.js 18+
- MongoDB Atlas database (or local MongoDB)
- Google Gemini API key from Google AI Studio

## Run locally
1. Extract the ZIP and open the project folder in a terminal.
2. Install packages:
   ```bash
   npm install
   ```
3. Copy `.env.example` to `.env`.
4. Edit `.env` and set `MONGODB_URI` and `GEMINI_API_KEY`.
5. Start:
   ```bash
   npm start
   ```
6. Open http://localhost:5000

## MongoDB Atlas setup
1. Create a free cluster at https://www.mongodb.com/atlas.
2. Create a database user and password.
3. In Network Access, allow your development IP (avoid `0.0.0.0/0` for production unless you understand the exposure).
4. Choose Connect → Drivers → Node.js and copy the connection URI.
5. Replace the username, password and cluster host in `MONGODB_URI`. URL-encode special characters in the password.

## Gemini API key
Create a key in Google AI Studio: https://aistudio.google.com/app/apikey
Put it only in the server-side `.env` as `GEMINI_API_KEY`. Do not paste it into `public/app.js`, commit it to GitHub, or share it in a ZIP. This ZIP intentionally contains a safe placeholder, not a real secret.

## Deploy
Deploy to Render or another Node host:
- Build command: `npm install`
- Start command: `npm start`
- Add `MONGODB_URI`, `GEMINI_API_KEY`, `JWT_SECRET`, and optionally `GEMINI_MODEL` as environment variables in the hosting dashboard.
- The app serves the frontend and API from the same service.

## API
- `POST /api/auth/register` with `{ "name": "Student", "email": "student@example.com", "password": "at-least-8-chars" }`
- `POST /api/auth/login` with `{ "email": "student@example.com", "password": "..." }`
- `GET /api/auth/me` (Bearer token)
- `GET /api/health`
- `POST /api/chat` with `{ "message": "Explain photosynthesis simply" }`
- `GET /api/notes`
- `POST /api/notes` with `{ "title": "...", "content": "..." }`
- `DELETE /api/notes/:id`
- `GET /api/tasks`
- `POST /api/tasks` with `{ "title": "Revise DAA" }`
- `PATCH /api/tasks/:id` with `{ "completed": true }`
- `DELETE /api/tasks/:id`
