require("dotenv").config();
const path = require("path");
const fs = require("fs");
const express = require("express");
const session = require("express-session");
const SQLiteStore = require("connect-sqlite3")(session);
const bcrypt = require("bcryptjs");
const Database = require("better-sqlite3");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const multer = require("multer");

const app = express();
const PORT = process.env.PORT || 3000;
const root = __dirname;
const uploadDir = process.env.UPLOAD_DIR || path.join(root, "public", "uploads");
const dbPath = process.env.DB_PATH || path.join(root, "data", "site.sqlite");
fs.mkdirSync(path.dirname(dbPath), { recursive: true });
fs.mkdirSync(uploadDir, { recursive: true });

const db = new Database(dbPath);
db.pragma("journal_mode = WAL");
db.exec(`
CREATE TABLE IF NOT EXISTS users (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 username TEXT UNIQUE NOT NULL,
 password_hash TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS categories (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 name TEXT NOT NULL UNIQUE,
 slug TEXT NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS games (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 title TEXT NOT NULL,
 provider TEXT DEFAULT '',
 category_id INTEGER,
 thumbnail_url TEXT DEFAULT '',
 game_url TEXT DEFAULT '',
 status TEXT NOT NULL DEFAULT 'active',
 created_at TEXT DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(category_id) REFERENCES categories(id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS banners (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 title TEXT DEFAULT '',
 image_url TEXT NOT NULL,
 link_url TEXT DEFAULT '',
 sort_order INTEGER DEFAULT 0
);
`);
const adminName = process.env.ADMIN_USERNAME || "admin";
const adminPass = process.env.ADMIN_PASSWORD;
if (!db.prepare("SELECT id FROM users WHERE username=?").get(adminName)) {
  if (!adminPass || adminPass === "change-this-to-a-strong-password") {
    console.warn("Set ADMIN_PASSWORD in .env before using the admin panel.");
  } else {
    db.prepare("INSERT INTO users(username,password_hash) VALUES(?,?)")
      .run(adminName, bcrypt.hashSync(adminPass, 12));
  }
}
if (!db.prepare("SELECT id FROM categories LIMIT 1").get()) {
  const add = db.prepare("INSERT INTO categories(name,slug) VALUES(?,?)");
  [["Popular","popular"],["New Games","new-games"],["Arcade","arcade"]]
    .forEach(x => add.run(...x));
}

app.set("view engine", "ejs");
app.set("views", path.join(root, "views"));
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.urlencoded({ extended: true, limit: "1mb" }));
app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(root, "public")));
app.use(session({
  store: new SQLiteStore({ db: "sessions.sqlite", dir: path.dirname(dbPath) }),
  secret: process.env.SESSION_SECRET || "development-only-change-this-secret",
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 8 * 60 * 60 * 1000 }
}));
app.use((req,res,next) => { res.locals.isAdmin = !!req.session.adminId; next(); });

const requireAdmin = (req,res,next) => {
  if (!req.session.adminId) return res.redirect("/admin/login");
  next();
};
const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false });
const storage = multer.diskStorage({
  destination: (_req,_file,cb) => cb(null, uploadDir),
  filename: (_req,file,cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${Date.now()}-${Math.random().toString(36).slice(2)}${ext}`);
  }
});
const upload = multer({
  storage,
  limits: { fileSize: 3 * 1024 * 1024 },
  fileFilter: (_req,file,cb) => {
    if (/^image\/(jpeg|png|webp|gif)$/.test(file.mimetype)) cb(null,true);
    else cb(new Error("Only JPG, PNG, WEBP or GIF images are allowed."));
  }
});
function safeImage(value) {
  if (!value) return "";
  if (value.startsWith("/uploads/")) return value;
  try { const u = new URL(value); return ["http:","https:"].includes(u.protocol) ? value : ""; }
  catch { return ""; }
}
function slugify(s) {
  return String(s || "").toLowerCase().trim().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"") || `category-${Date.now()}`;
}

app.get("/", (req,res) => {
  const games = db.prepare(`SELECT games.*, categories.name AS category_name
    FROM games LEFT JOIN categories ON categories.id=games.category_id
    WHERE games.status='active' ORDER BY games.id DESC`).all();
  const categories = db.prepare("SELECT * FROM categories ORDER BY name").all();
  const banners = db.prepare("SELECT * FROM banners ORDER BY sort_order,id DESC").all();
  res.render("home", { games, categories, banners, selectedCategory: "" });
});
app.get("/category/:slug", (req,res) => {
  const category = db.prepare("SELECT * FROM categories WHERE slug=?").get(req.params.slug);
  if (!category) return res.status(404).render("404");
  const games = db.prepare(`SELECT games.*, categories.name AS category_name
    FROM games LEFT JOIN categories ON categories.id=games.category_id
    WHERE games.status='active' AND games.category_id=? ORDER BY games.id DESC`).all(category.id);
  const categories = db.prepare("SELECT * FROM categories ORDER BY name").all();
  const banners = db.prepare("SELECT * FROM banners ORDER BY sort_order,id DESC").all();
  res.render("home", { games, categories, banners, selectedCategory: category.slug });
});
app.get("/admin/login", (req,res) => {
  if (req.session.adminId) return res.redirect("/admin");
  res.render("admin/login", { error: "" });
});
app.post("/admin/login", loginLimiter, (req,res) => {
  const user = db.prepare("SELECT * FROM users WHERE username=?").get(String(req.body.username || ""));
  if (!user || !bcrypt.compareSync(String(req.body.password || ""), user.password_hash)) {
    return res.status(401).render("admin/login", { error: "Incorrect username or password." });
  }
  req.session.regenerate(err => {
    if (err) return res.status(500).send("Could not create session.");
    req.session.adminId = user.id;
    res.redirect("/admin");
  });
});
app.post("/admin/logout", requireAdmin, (req,res) => req.session.destroy(() => res.redirect("/")));

app.get("/admin", requireAdmin, (req,res) => {
  const games = db.prepare(`SELECT games.*, categories.name AS category_name FROM games
    LEFT JOIN categories ON categories.id=games.category_id ORDER BY games.id DESC`).all();
  const categories = db.prepare("SELECT * FROM categories ORDER BY name").all();
  const banners = db.prepare("SELECT * FROM banners ORDER BY sort_order,id DESC").all();
  const stats = {
    games: db.prepare("SELECT COUNT(*) n FROM games").get().n,
    active: db.prepare("SELECT COUNT(*) n FROM games WHERE status='active'").get().n,
    categories: categories.length,
    banners: banners.length
  };
  res.render("admin/dashboard", { games, categories, banners, stats, message: req.query.msg || "" });
});
app.post("/admin/games", requireAdmin, upload.single("thumbnail"), (req,res) => {
  const { title, provider, category_id, game_url, status } = req.body;
  if (!title || !title.trim()) return res.redirect("/admin?msg=Game%20title%20is%20required");
  const image = req.file ? `/uploads/${req.file.filename}` : safeImage(req.body.thumbnail_url);
  db.prepare(`INSERT INTO games(title,provider,category_id,thumbnail_url,game_url,status)
    VALUES(?,?,?,?,?,?)`).run(title.trim(), provider || "", category_id || null, image,
      safeImage(game_url), status === "inactive" ? "inactive" : "active");
  res.redirect("/admin?msg=Game%20added");
});
app.post("/admin/games/:id/update", requireAdmin, upload.single("thumbnail"), (req,res) => {
  const old = db.prepare("SELECT * FROM games WHERE id=?").get(req.params.id);
  if (!old) return res.redirect("/admin?msg=Game%20not%20found");
  const image = req.file ? `/uploads/${req.file.filename}` : (safeImage(req.body.thumbnail_url) || old.thumbnail_url);
  db.prepare(`UPDATE games SET title=?,provider=?,category_id=?,thumbnail_url=?,game_url=?,status=? WHERE id=?`)
    .run((req.body.title || old.title).trim(), req.body.provider || "", req.body.category_id || null,
      image, safeImage(req.body.game_url), req.body.status === "inactive" ? "inactive" : "active", old.id);
  res.redirect("/admin?msg=Game%20updated");
});
app.post("/admin/games/:id/delete", requireAdmin, (req,res) => {
  db.prepare("DELETE FROM games WHERE id=?").run(req.params.id);
  res.redirect("/admin?msg=Game%20deleted");
});
app.post("/admin/categories", requireAdmin, (req,res) => {
  const name = String(req.body.name || "").trim();
  if (!name) return res.redirect("/admin?msg=Category%20name%20required");
  try { db.prepare("INSERT INTO categories(name,slug) VALUES(?,?)").run(name,slugify(name)); }
  catch { return res.redirect("/admin?msg=Category%20already%20exists"); }
  res.redirect("/admin?msg=Category%20added");
});
app.post("/admin/categories/:id/delete", requireAdmin, (req,res) => {
  db.prepare("DELETE FROM categories WHERE id=?").run(req.params.id);
  res.redirect("/admin?msg=Category%20deleted");
});
app.post("/admin/banners", requireAdmin, (req,res) => {
  const image = safeImage(req.body.image_url);
  if (!image) return res.redirect("/admin?msg=Valid%20banner%20image%20URL%20required");
  db.prepare("INSERT INTO banners(title,image_url,link_url,sort_order) VALUES(?,?,?,?)")
    .run(req.body.title || "", image, safeImage(req.body.link_url), Number(req.body.sort_order) || 0);
  res.redirect("/admin?msg=Banner%20added");
});
app.post("/admin/banners/:id/delete", requireAdmin, (req,res) => {
  db.prepare("DELETE FROM banners WHERE id=?").run(req.params.id);
  res.redirect("/admin?msg=Banner%20deleted");
});

app.use((err,req,res,next) => {
  console.error(err.message);
  if (err instanceof multer.MulterError || err.message.includes("image")) {
    return res.status(400).send(err.message);
  }
  res.status(500).send("Something went wrong. Please try again.");
});
app.use((_req,res) => res.status(404).render("404"));

app.listen(PORT, () => console.log(`678BD showcase running on port ${PORT}`));
