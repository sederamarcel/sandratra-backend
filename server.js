// ===== server.js =====
import express from "express";
import mongoose from "mongoose";
import dotenv from "dotenv";
import jwt from "jsonwebtoken";
import fs from "fs";
import path from "path";
import bcrypt from "bcryptjs";
import nodemailer from "nodemailer";
import { fileURLToPath } from "url";

dotenv.config();
const app = express();
app.use(express.json());

// ===== ES Module __dirname fix =====
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ===== Constants =====
const CENTRAL_KEY = process.env.PACKAGE_CENTRAL_KEY || "SANDRATRA-MINISTERE-2025";
const JSON_PATH = path.join(__dirname, "assets", "data", "licences.json");
const JWT_SECRET = process.env.JWT_SECRET || "e84586ead6e1817d6446db05261a4661c8b6140665d0037e45d0b0c12b6e2f54";

// ===== Package validity mapping (days) =====
const PACKAGE_VALIDITY = {
  Basic: parseInt(process.env.PACKAGE_BASIC_DAYS) || 90,
  Standard: parseInt(process.env.PACKAGE_STANDARD_DAYS) || 180,
  Premium: parseInt(process.env.PACKAGE_PREMIUM_DAYS) || 365,
  National: parseInt(process.env.PACKAGE_NATIONAL_DAYS) || 730,
  Centralized: null,
};

// ===== MongoDB Connection =====
const connectDB = async () => {
  try {
    await mongoose.connect(process.env.MONGO_URI, { dbName: "sandratra" });
    console.log("✅ MongoDB connected");
  } catch (err) {
    console.error("❌ MongoDB connection error:", err.message);
  }
};
connectDB();

// ===== License Schema =====
const licenseSchema = new mongoose.Schema({
  code: { type: String, required: true, unique: true },
  package: { type: String, required: true },
  deviceId: { type: String, default: null },
  email: { type: String, default: null },
  activatedAt: { type: Date, default: null },
  expiresAt: { type: Date, default: null },
}, { timestamps: true });
const License = mongoose.model("License", licenseSchema);

// ===== User Schema =====
const userSchema = new mongoose.Schema({
  nom: { type: String, required: true, unique: true },
  prenom: { type: String, required: true },
  passwordHash: { type: String, required: true },
}, { timestamps: true });

// Method to compare password
userSchema.methods.comparePassword = async function(password) {
  return bcrypt.compareSync(password, this.passwordHash);
};

export const User = mongoose.model("User", userSchema);

// ===== Utility Functions =====
const loadLicensesFromJSON = () => {
  if (!fs.existsSync(JSON_PATH)) return [];
  try {
    return JSON.parse(fs.readFileSync(JSON_PATH, "utf-8"));
  } catch (err) {
    console.error("❌ Error reading licences.json:", err.message);
    return [];
  }
};

const saveLicensesToJSON = (licenses) => {
  try {
    fs.writeFileSync(JSON_PATH, JSON.stringify(licenses, null, 2));
  } catch (err) {
    console.error("❌ Error saving licences.json:", err.message);
  }
};

// ===== NodeMailer Setup =====
const transporter = nodemailer.createTransport({
  service: "gmail",
  auth: {
    user: process.env.GMAIL_USER,
    pass: process.env.GMAIL_APP_PASSWORD,
  },
});
transporter.verify(err =>
  err ? console.error("❌ Mailer not ready:", err) : console.log("✅ Mailer ready")
);

// ===== JWT Middleware =====
function verifyToken(req, res, next) {
  const authHeader = req.headers["authorization"] || req.headers["Authorization"];
  const token = authHeader && authHeader.split && authHeader.split(" ")[1];
  if (!token) return res.status(401).json({ message: "Accès refusé, token manquant" });

  jwt.verify(token, JWT_SECRET, (err, payload) => {
    if (err) return res.status(403).json({ message: "Token invalide" });
    req.user = payload;
    next();
  });
}

// ===== REGISTER =====
app.post("/api/register", async (req, res) => {
  try {
    const { nom, prenom, motdepasse } = req.body;
    if (!nom || !prenom || !motdepasse)
      return res.status(400).json({ message: "Champs manquants" });

    const existing = await User.findOne({ nom });
    if (existing) return res.status(400).json({ message: "Nom déjà utilisé" });

    const passwordHash = await bcrypt.hash(motdepasse, 10);
    const newUser = await User.create({ nom, prenom, passwordHash });

    res.status(201).json({ success: true, message: "Utilisateur créé", nom: newUser.nom, prenom: newUser.prenom });
  } catch (err) {
    console.error("❌ Register error:", err.message);
    res.status(500).json({ message: "Erreur serveur", error: err.message });
  }
});

// ===== LOGIN =====
app.post("/api/login", async (req, res) => {
  try {
    const { nom, motdepasse } = req.body;
    if (!nom || !motdepasse)
      return res.status(400).json({ message: "Champs manquants" });

    const user = await User.findOne({ nom });
    if (!user) return res.status(401).json({ message: "Identifiants invalides" });

    const isMatch = await user.comparePassword(motdepasse);
    if (!isMatch) return res.status(401).json({ message: "Identifiants invalides" });

    const token = jwt.sign({ id: user._id, nom: user.nom }, JWT_SECRET, { expiresIn: "7d" });

    res.status(200).json({
      success: true,
      message: "Connexion réussie",
      token,
      nom: user.nom,
    });
  } catch (err) {
    console.error("❌ Login error:", err.message);
    res.status(500).json({ message: "Erreur serveur", error: err.message });
  }
});

// ===== PROFILE (protected) =====
app.get("/api/profile", verifyToken, async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select("-passwordHash -__v");
    if (!user) return res.status(404).json({ message: "Utilisateur introuvable" });
    res.json({ success: true, user });
  } catch (err) {
    console.error("❌ Profile error:", err.message);
    res.status(500).json({ message: "Erreur serveur" });
  }
});

// ===== LICENSE ACTIVATION (frontend /validate-license) =====
app.post("/api/validate-license", verifyToken, async (req, res) => {
  let { key, deviceId, email } = req.body;
  if (!key || !deviceId) return res.status(400).json({ valid: false, message: "Clé ou deviceId manquants" });

  key = key.trim().toUpperCase();  // Normalize key
  deviceId = deviceId.trim();

  try {
    // 1️⃣ Search in MongoDB
    let license = await License.findOne({ code: { $regex: new RegExp(`^${key}$`, "i") } });
    let fromJSON = false;

    // 2️⃣ Fallback JSON
    if (!license) {
      const licencesJson = loadLicensesFromJSON();
      license = licencesJson.find(l => l.code?.trim().toUpperCase() === key);
      if (!license) return res.status(404).json({ valid: false, message: "Licence non trouvée" });
      fromJSON = true;
    }

    const now = new Date();

    // 3️⃣ Expiration check
    if (license.expiresAt && new Date(license.expiresAt) < now && key !== CENTRAL_KEY) {
      return res.status(403).json({ valid: false, message: "Licence expirée" });
    }

    // 4️⃣ DeviceId check
    if (license.deviceId && license.deviceId !== deviceId && key !== CENTRAL_KEY) {
      return res.status(403).json({ valid: false, message: "Licence déjà utilisée sur un autre appareil" });
    }

    // 5️⃣ Calculate expiration
    const validityDays = key === CENTRAL_KEY ? null : PACKAGE_VALIDITY[license.package] || 30;
    const expiresAt = validityDays ? new Date(Date.now() + validityDays * 24*60*60*1000) : null;
    const nowISO = now.toISOString();

    let updatedLicense;
    if (!fromJSON && license._id) {
      updatedLicense = await License.findOneAndUpdate(
        { code: license.code },
        { $set: { deviceId, email: email || license.email, activatedAt: now, expiresAt } },
        { new: true }
      );
    } else {
      const licencesJson = loadLicensesFromJSON();
      const index = licencesJson.findIndex(l => l.code?.trim().toUpperCase() === key);
      if (index >= 0) {
        licencesJson[index] = { ...license, deviceId, email: email || license.email, activatedAt: nowISO, expiresAt };
      } else {
        licencesJson.push({ ...license, deviceId, email, activatedAt: nowISO, expiresAt });
      }
      saveLicensesToJSON(licencesJson);
      updatedLicense = licencesJson.find(l => l.code?.trim().toUpperCase() === key);
    }

    // 6️⃣ Generate JWT token for licence
    const licenceToken = jwt.sign(
      { code: updatedLicense.code, deviceId, package: updatedLicense.package },
      JWT_SECRET,
      { expiresIn: "365d" }
    );

    res.json({
      valid: true,
      token: licenceToken,
      package: updatedLicense.package,
      activatedAt: updatedLicense.activatedAt,
      expiresAt: updatedLicense.expiresAt,
      deviceId: updatedLicense.deviceId
    });

  } catch (err) {
    console.error("❌ Activation error:", err.message);
    res.status(500).json({ valid: false, message: "Erreur serveur" });
  }
});

// ===== VALIDATE DEVICE =====
app.get("/api/license/validate/:deviceId", verifyToken, async (req, res) => {
  const { deviceId } = req.params;
  try {
    let license = await License.findOne({ deviceId });
    let fromJSON = false;

    if (!license) {
      const licencesJson = loadLicensesFromJSON();
      license = licencesJson.find(l => l.deviceId === deviceId);
      if (!license) return res.json({ valid: false });
      fromJSON = true;
    }

    const now = new Date();
    if (license.expiresAt && new Date(license.expiresAt) < now && license.code !== CENTRAL_KEY) {
      if (!fromJSON && license._id) {
        await License.findOneAndUpdate({ code: license.code }, { $set: { activatedAt: null, expiresAt: null, deviceId: null, email: null } });
      } else {
        const licencesJson = loadLicensesFromJSON();
        const index = licencesJson.findIndex(l => l.deviceId === deviceId);
        if (index >= 0) {
          licencesJson[index].activatedAt = null;
          licencesJson[index].expiresAt = null;
          licencesJson[index].deviceId = null;
          licencesJson[index].email = null;
          saveLicensesToJSON(licencesJson);
        }
      }
      return res.json({ valid: false });
    }

    res.json({
      valid: true,
      package: license.package,
      activatedAt: license.activatedAt,
      expiresAt: license.expiresAt,
      deviceId: license.deviceId,
    });
  } catch (err) {
    console.error("❌ Validation error:", err.message);
    res.status(500).json({ valid: false });
  }
});

// ===== SEND MAIL (Contact Page) =====
app.post("/send-mail", async (req, res) => {
  const { name, email, message } = req.body;
  try {
    await transporter.sendMail({
      from: process.env.GMAIL_USER,
      to: process.env.GMAIL_USER,
      subject: `📩 Contact from ${name}`,
      text: `From: ${name} (${email})\n\n${message}`,
    });
    res.json({ success: true, message: "Message envoyé" });
  } catch (err) {
    console.error("❌ Mail error:", err.message);
    res.status(500).json({ error: "Impossible d'envoyer le mail" });
  }
});

// ===== START SERVER =====
const PORT = process.env.PORT || 3000;
app.listen(PORT, "0.0.0.0", () => console.log(`🚀 Server running at http://localhost:${PORT}`));
