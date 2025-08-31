import mongoose from "mongoose";
import dotenv from "dotenv";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

dotenv.config();

// ===== ES Module __dirname fix =====
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ===== Paths =====
const MONGO_URI = process.env.MONGO_URI;
const LICENCES_JSON_PATH = path.join(__dirname, "assets", "data", "licences.json");

// ===== Packages Configuration =====
const packages = [
  { name: "Basic", validityDays: parseInt(process.env.PACKAGE_BASIC_DAYS) || 90 },
  { name: "Standard", validityDays: parseInt(process.env.PACKAGE_STANDARD_DAYS) || 180 },
  { name: "Premium", validityDays: parseInt(process.env.PACKAGE_PREMIUM_DAYS) || 365 },
  { name: "National", validityDays: parseInt(process.env.PACKAGE_NATIONAL_DAYS) || 730 },
];


const TOTAL_LICENCES = parseInt(process.env.TOTAL_LICENCES) || 4000;

const CENTRAL_KEY = process.env.PACKAGE_CENTRAL_KEY || "SANDRATRA-MINISTERE-2025";

// ===== License Schema =====
const licenseSchema = new mongoose.Schema({
  code: { type: String, required: true, unique: true },
  package: { type: String, required: true },
  username: { type: String, default: null },
  deviceId: { type: String, default: null },
  email: { type: String, default: null },
  activatedAt: { type: Date, default: null },
  expiresAt: { type: Date, default: null },
}, { timestamps: true });

const License = mongoose.model("License", licenseSchema);

// ===== Helper: generate random license key =====
function generateKey() {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let key = "";
  for (let i = 0; i < 8; i++) {
    key += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return `FanabeazanaMada-${key}`;
}

// ===== Main function =====
async function main() {
  try {
    await mongoose.connect(MONGO_URI, { dbName: "sandratra" });
    console.log("✅ MongoDB connected");

    const licences = [];
    const packagesCount = packages.length;
    const perPackage = Math.floor(TOTAL_LICENCES / packagesCount);

    for (const pkg of packages) {
      for (let i = 0; i < perPackage; i++) {
        licences.push({
          code: generateKey(),
          package: pkg.name,
          username: null,
          deviceId: null,
          email: null,
          activatedAt: null,
          expiresAt: null,
        });
      }
    }

    // Add central key
    licences.push({
      code: CENTRAL_KEY,
      package: "Centralized",
      username: null,
      deviceId: null,
      email: null,
      activatedAt: null,
      expiresAt: null,
    });

    // Ensure folder exists
    const dirPath = path.dirname(LICENCES_JSON_PATH);
    if (!fs.existsSync(dirPath)) fs.mkdirSync(dirPath, { recursive: true });

    // Save JSON
    fs.writeFileSync(LICENCES_JSON_PATH, JSON.stringify(licences, null, 2));
    console.log(`📄 licences.json saved at ${LICENCES_JSON_PATH} (${licences.length} licences)`);

    // Insert into MongoDB
    await License.deleteMany({});
    const inserted = await License.insertMany(licences);
    console.log(`✅ Inserted ${inserted.length} licences into MongoDB`);

    await mongoose.disconnect();
    console.log("🔌 MongoDB disconnected");
    process.exit(0);
  } catch (err) {
    console.error("❌ Error generating licences:", err);
    process.exit(1);
  }
}

main();
