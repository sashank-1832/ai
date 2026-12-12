
import express from "express";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import dotenv from "dotenv";
import { GoogleGenAI } from "@google/genai";
import path from "path";
import { fileURLToPath } from "url";

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();

app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "../public")));

// ===============================
// DATABASE CONNECTION
// ===============================

let dbReady = false;

mongoose.connection.on("connected", () => {
  dbReady = true;
  console.log("MongoDB connected successfully");
});

mongoose.connection.on("disconnected", () => {
  dbReady = false;
  console.log("MongoDB disconnected");
});

mongoose.connection.on("error", (err) => {
  dbReady = false;
  console.error("MongoDB error:", err.message);
});

async function connectDatabase() {
  if (!process.env.MONGODB_URI) {
    console.error("MONGODB_URI is missing");
    return;
  }

  try {
    await mongoose.connect(process.env.MONGODB_URI, {
      serverSelectionTimeoutMS: 10000
    });
  } catch (err) {
    dbReady = false;
    console.error("MongoDB connection failed:", err.message);
  }
}

connectDatabase();

// ===============================
// DATABASE MODELS
// ===============================

const userSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true,
    maxlength: 80
  },
  email: {
    type: String,
    required: true,
    unique: true,
    lowercase: true,
    trim: true
  },
  passwordHash: {
    type: String,
    required: true
  }
}, { timestamps: true });

const noteSchema = new mongoose.Schema({
  title: {
    type: String,
    required: true,
    trim: true,
    maxlength: 120
  },
  content: {
    type: String,
    required: true,
    maxlength: 20000
  },
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true
  }
}, { timestamps: true });

const taskSchema = new mongoose.Schema({
  title: {
    type: String,
    required: true,
    trim: true,
    maxlength: 240
  },
  completed: {
    type: Boolean,
    default: false
  },
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true
  }
}, { timestamps: true });

const User = mongoose.model("User", userSchema);
const Note = mongoose.model("Note", noteSchema);
const Task = mongoose.model("Task", taskSchema);

// ===============================
// AUTHENTICATION HELPERS
// ===============================

function tokenFor(user) {
  if (!process.env.JWT_SECRET) {
    throw new Error("JWT_SECRET is not configured");
  }

  return jwt.sign(
    { sub: user._id.toString() },
    process.env.JWT_SECRET,
    { expiresIn: "7d" }
  );
}

function publicUser(user) {
  return {
    id: user._id,
    name: user.name,
    email: user.email
  };
}

async function requireAuth(req, res, next) {
  try {
    const header = req.headers.authorization || "";
    const token = header.startsWith("Bearer ")
      ? header.slice(7)
      : "";

    if (!token) {
      return res.status(401).json({
        error: "Please sign in to continue."
      });
    }

    if (!process.env.JWT_SECRET) {
      return res.status(500).json({
        error: "Authentication is not configured."
      });
    }

    const payload = jwt.verify(token, process.env.JWT_SECRET);

    const user = await User.findById(payload.sub)
      .select("_id name email");

    if (!user) {
      return res.status(401).json({
        error: "Your session is invalid. Please sign in again."
      });
    }

    req.user = user;
    next();

  } catch (err) {
    return res.status(401).json({
      error: "Your session has expired. Please sign in again."
    });
  }
}

// ===============================
// HEALTH CHECK
// ===============================

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    database: dbReady ? "connected" : "disconnected",
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    jwtConfigured: Boolean(process.env.JWT_SECRET)
  });
});

// ===============================
// REGISTER
// ===============================

app.post("/api/auth/register", async (req, res) => {
  try {
    if (!dbReady) {
      return res.status(503).json({
        error: "Database is not connected. Please try again."
      });
    }

    const name = String(req.body?.name || "").trim();
    const email = String(req.body?.email || "")
      .trim()
      .toLowerCase();

    const password = String(req.body?.password || "");

    if (name.length < 2) {
      return res.status(400).json({
        error: "Please enter your name."
      });
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({
        error: "Enter a valid email address."
      });
    }

    if (password.length < 8) {
      return res.status(400).json({
        error: "Password must contain at least 8 characters."
      });
    }

    if (await User.findOne({ email })) {
      return res.status(409).json({
        error: "This email is already registered. Please sign in."
      });
    }

    const passwordHash = await bcrypt.hash(password, 12);

    const user = await User.create({
      name,
      email,
      passwordHash
    });

    return res.status(201).json({
      token: tokenFor(user),
      user: publicUser(user)
    });

  } catch (err) {
    console.error("Registration error:", err.message);

    if (err.code === 11000) {
      return res.status(409).json({
        error: "This email is already registered."
      });
    }

    return res.status(500).json({
      error: "Could not create your account."
    });
  }
});

// ===============================
// LOGIN
// ===============================

app.post("/api/auth/login", async (req, res) => {
  try {
    if (!dbReady) {
      return res.status(503).json({
        error: "Database is not connected."
      });
    }

    const email = String(req.body?.email || "")
      .trim()
      .toLowerCase();

    const password = String(req.body?.password || "");

    const user = await User.findOne({ email });

    if (!user || !(await bcrypt.compare(
      password,
      user.passwordHash
    ))) {
      return res.status(401).json({
        error: "Email or password is incorrect."
      });
    }

    return res.json({
      token: tokenFor(user),
      user: publicUser(user)
    });

  } catch (err) {
    console.error("Login error:", err.message);

    return res.status(500).json({
      error: "Could not sign in right now."
    });
  }
});

// ===============================
// CURRENT USER
// ===============================

app.get("/api/auth/me", requireAuth, (req, res) => {
  res.json({
    user: publicUser(req.user)
  });
});

// ===============================
// GEMINI AI TUTOR
// ===============================

app.post("/api/chat", async (req, res) => {
  try {
    const message = String(req.body?.message || "").trim();

    if (!message) {
      return res.status(400).json({
        error: "Please enter a message."
      });
    }

    if (!process.env.GEMINI_API_KEY) {
      return res.status(503).json({
        error: "Gemini API key is missing."
      });
    }

    const ai = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY
    });

    const response = await ai.models.generateContent({
      model: process.env.GEMINI_MODEL || "gemini-2.5-flash",
      contents: `You are Learnly, a friendly expert AI study tutor.

Your responsibilities:
- Explain difficult topics in simple language.
- Give step-by-step solutions.
- Provide examples for students.
- Help with mathematics, programming and science.
- Use headings and bullet points where useful.
- Be friendly, clear and educational.

Student question:
${message}`
    });

    const reply = response.text;

    if (!reply) {
      throw new Error("Gemini returned an empty response.");
    }

    return res.json({ reply });

  } catch (err) {
    console.error("Gemini API error:", {
      message: err.message,
      status: err.status,
      details: err.errorDetails
    });

    return res.status(502).json({
      error: "AI Tutor could not generate a response.",
      details: err.message
    });
  }
});

// ===============================
// NOTES
// ===============================

app.get("/api/notes", requireAuth, async (req, res) => {
  try {
    if (!dbReady) {
      return res.status(503).json({
        error: "MongoDB is disconnected."
      });
    }

    const notes = await Note.find({
      userId: req.user._id
    }).sort({ createdAt: -1 }).lean();

    res.json(notes);

  } catch (err) {
    console.error("Fetch notes error:", err.message);
    res.status(500).json({
      error: "Could not load notes."
    });
  }
});

app.post("/api/notes", requireAuth, async (req, res) => {
  try {
    if (!dbReady) {
      return res.status(503).json({
        error: "MongoDB is disconnected."
      });
    }

    const title = String(req.body?.title || "").trim();
    const content = String(req.body?.content || "").trim();

    if (!title || !content) {
      return res.status(400).json({
        error: "Title and note content are required."
      });
    }

    const note = await Note.create({
      title,
      content,
      userId: req.user._id
    });

    res.status(201).json(note);

  } catch (err) {
    console.error("Create note error:", err.message);
    res.status(500).json({
      error: "Could not save note."
    });
  }
});

app.delete("/api/notes/:id", requireAuth, async (req, res) => {
  try {
    if (!dbReady) {
      return res.status(503).json({
        error: "MongoDB is disconnected."
      });
    }

    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        error: "Invalid note ID."
      });
    }

    await Note.findOneAndDelete({
      _id: req.params.id,
      userId: req.user._id
    });

    res.json({ ok: true });

  } catch (err) {
    console.error("Delete note error:", err.message);
    res.status(500).json({
      error: "Could not delete note."
    });
  }
});

// ===============================
// STUDY TASKS
// ===============================

app.get("/api/tasks", requireAuth, async (req, res) => {
  try {
    if (!dbReady) {
      return res.status(503).json({
        error: "MongoDB is disconnected."
      });
    }

    const tasks = await Task.find({
      userId: req.user._id
    }).sort({ createdAt: -1 }).lean();

    res.json(tasks);

  } catch (err) {
    console.error("Fetch tasks error:", err.message);
    res.status(500).json({
      error: "Could not load tasks."
    });
  }
});

app.post("/api/tasks", requireAuth, async (req, res) => {
  try {
    if (!dbReady) {
      return res.status(503).json({
        error: "MongoDB is disconnected."
      });
    }

    const title = String(req.body?.title || "").trim();

    if (!title) {
      return res.status(400).json({
        error: "Task title is required."
      });
    }

    const task = await Task.create({
      title,
      userId: req.user._id
    });

    res.status(201).json(task);

  } catch (err) {
    console.error("Create task error:", err.message);
    res.status(500).json({
      error: "Could not create task."
    });
  }
});

app.patch("/api/tasks/:id", requireAuth, async (req, res) => {
  try {
    if (!dbReady) {
      return res.status(503).json({
        error: "MongoDB is disconnected."
      });
    }

    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        error: "Invalid task ID."
      });
    }

    const task = await Task.findOneAndUpdate(
      {
        _id: req.params.id,
        userId: req.user._id
      },
      {
        completed: Boolean(req.body?.completed)
      },
      {
        new: true,
        runValidators: true
      }
    );

    if (!task) {
      return res.status(404).json({
        error: "Task not found."
      });
    }

    res.json(task);

  } catch (err) {
    console.error("Update task error:", err.message);
    res.status(500).json({
      error: "Could not update task."
    });
  }
});

app.delete("/api/tasks/:id", requireAuth, async (req, res) => {
  try {
    if (!dbReady) {
      return res.status(503).json({
        error: "MongoDB is disconnected."
      });
    }

    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        error: "Invalid task ID."
      });
    }

    await Task.findOneAndDelete({
      _id: req.params.id,
      userId: req.user._id
    });

    res.json({ ok: true });

  } catch (err) {
    console.error("Delete task error:", err.message);
    res.status(500).json({
      error: "Could not delete task."
    });
  }
});

// ===============================
// FRONTEND FALLBACK
// ===============================

app.get("*", (_req, res) => {
  res.sendFile(path.join(__dirname, "../public/index.html"));
});

// ===============================
// START SERVER
// ===============================

const port = process.env.PORT || 5000;

app.listen(port, () => {
  console.log(`Learnly running on port ${port}`);
});
