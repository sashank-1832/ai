import express from "express";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import dotenv from "dotenv";
import { GoogleGenerativeAI } from "@google/generative-ai";
import path from "path";
import { fileURLToPath } from "url";

dotenv.config();
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "../public")));

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true }
}, { timestamps: true });
const User = mongoose.model("User", userSchema);

const noteSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true, maxlength: 120 },
  content: { type: String, required: true, maxlength: 20000 },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  createdAt: { type: Date, default: Date.now }
});
const taskSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true, maxlength: 240 },
  completed: { type: Boolean, default: false },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  createdAt: { type: Date, default: Date.now }
});
const Note = mongoose.model("Note", noteSchema);
const Task = mongoose.model("Task", taskSchema);

let dbReady = false;
mongoose.connect(process.env.MONGODB_URI || "")
  .then(() => { dbReady = true; console.log("MongoDB connected"); })
  .catch(err => console.error("MongoDB connection failed:", err.message));


const tokenFor = user => jwt.sign({ sub: user._id.toString() }, process.env.JWT_SECRET || "development-only-change-this-secret", { expiresIn: "7d" });
const publicUser = user => ({ id: user._id, name: user.name, email: user.email });
async function requireAuth(req, res, next) {
  try {
    const header = req.headers.authorization || "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : "";
    if (!token) return res.status(401).json({ error: "Please sign in to continue." });
    const payload = jwt.verify(token, process.env.JWT_SECRET || "development-only-change-this-secret");
    const user = await User.findById(payload.sub).select("_id name email");
    if (!user) return res.status(401).json({ error: "Your session is no longer valid. Please sign in again." });
    req.user = user;
    next();
  } catch {
    return res.status(401).json({ error: "Your session has expired. Please sign in again." });
  }
}

app.post("/api/auth/register", async (req, res) => {
  try {
    if (!dbReady) return res.status(503).json({ error: "Database is not connected yet. Please try again." });
    const name = String(req.body?.name || "").trim();
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");
    if (name.length < 2) return res.status(400).json({ error: "Please enter your name." });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: "Enter a valid email address." });
    if (password.length < 8) return res.status(400).json({ error: "Password must be at least 8 characters." });
    if (await User.findOne({ email })) return res.status(409).json({ error: "An account with this email already exists. Sign in instead." });
    const passwordHash = await bcrypt.hash(password, 12);
    const user = await User.create({ name, email, passwordHash });
    res.status(201).json({ token: tokenFor(user), user: publicUser(user) });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ error: "An account with this email already exists." });
    console.error("Registration error:", err.message);
    res.status(500).json({ error: "Could not create your account." });
  }
});

app.post("/api/auth/login", async (req, res) => {
  try {
    if (!dbReady) return res.status(503).json({ error: "Database is not connected yet. Please try again." });
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");
    const user = await User.findOne({ email });
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      return res.status(401).json({ error: "Email or password is incorrect." });
    }
    res.json({ token: tokenFor(user), user: publicUser(user) });
  } catch (err) {
    console.error("Login error:", err.message);
    res.status(500).json({ error: "Could not sign in right now." });
  }
});

app.get("/api/auth/me", requireAuth, (req, res) => res.json({ user: publicUser(req.user) }));

app.get("/api/health", (_req, res) => res.json({
  ok: true, database: dbReady ? "connected" : "disconnected",
  geminiConfigured: Boolean(process.env.GEMINI_API_KEY)
}));

app.post("/api/chat", async (req, res) => {
  try {
    const message = String(req.body?.message || "").trim();
    if (!message) return res.status(400).json({ error: "Please enter a message." });
    if (!process.env.GEMINI_API_KEY) return res.status(503).json({ error: "Gemini is not configured. Add GEMINI_API_KEY to your server .env file." });
    const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
    const model = genAI.getGenerativeModel({ model: process.env.GEMINI_MODEL || "gemini-2.0-flash" });
    const result = await model.generateContent({
      contents: [{ role: "user", parts: [{ text: `You are Learnly, a friendly expert study tutor. Explain clearly, use examples, and structure answers for students.\n\n${message}` }] }]
    });
    res.json({ reply: result.response.text() });
  } catch (err) {
    console.error("Gemini error:", err.message);
    res.status(502).json({ error: "The AI could not answer right now. Check your Gemini key, model access, and server logs." });
  }
});

app.get("/api/notes", requireAuth, async (_req, res) => {
  if (!dbReady) return res.status(503).json({ error: "MongoDB is not connected." });
  res.json(await Note.find({ userId: req.user._id }).sort({ createdAt: -1 }).lean());
});
app.post("/api/notes", requireAuth, async (req, res) => {
  try {
    if (!dbReady) return res.status(503).json({ error: "MongoDB is not connected." });
    const title = String(req.body?.title || "").trim();
    const content = String(req.body?.content || "").trim();
    if (!title || !content) return res.status(400).json({ error: "Title and note content are required." });
    res.status(201).json(await Note.create({ title, content, userId: req.user._id }));
  } catch { res.status(500).json({ error: "Could not save note." }); }
});
app.delete("/api/notes/:id", requireAuth, async (req, res) => {
  if (!dbReady) return res.status(503).json({ error: "MongoDB is not connected." });
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: "Invalid note ID." });
  await Note.findOneAndDelete({ _id: req.params.id, userId: req.user._id }); res.json({ ok: true });
});

app.get("/api/tasks", requireAuth, async (_req, res) => {
  if (!dbReady) return res.status(503).json({ error: "MongoDB is not connected." });
  res.json(await Task.find({ userId: req.user._id }).sort({ createdAt: -1 }).lean());
});
app.post("/api/tasks", requireAuth, async (req, res) => {
  if (!dbReady) return res.status(503).json({ error: "MongoDB is not connected." });
  const title = String(req.body?.title || "").trim();
  if (!title) return res.status(400).json({ error: "Task title is required." });
  res.status(201).json(await Task.create({ title, userId: req.user._id }));
});
app.patch("/api/tasks/:id", requireAuth, async (req, res) => {
  if (!dbReady) return res.status(503).json({ error: "MongoDB is not connected." });
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: "Invalid task ID." });
  const task = await Task.findOneAndUpdate({ _id: req.params.id, userId: req.user._id }, { completed: Boolean(req.body?.completed) }, { new: true });
  if (!task) return res.status(404).json({ error: "Task not found." });
  res.json(task);
});
app.delete("/api/tasks/:id", requireAuth, async (req, res) => {
  if (!dbReady) return res.status(503).json({ error: "MongoDB is not connected." });
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: "Invalid task ID." });
  await Task.findOneAndDelete({ _id: req.params.id, userId: req.user._id }); res.json({ ok: true });
});

app.get("*", (_req, res) => res.sendFile(path.join(__dirname, "../public/index.html")));
const port = process.env.PORT || 5000;
app.listen(port, () => console.log(`Learnly running on http://localhost:${port}`));
