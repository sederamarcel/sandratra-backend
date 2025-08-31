// generateSecrets.js
import fs from 'fs';
import crypto from 'crypto';

const randomSecret = (length = 32) => crypto.randomBytes(length).toString('hex');

const envTemplate = `
# ===== Production-ready .env template =====
PORT=3000
MONGO_URI=mongodb+srv://<USER>:<PASSWORD>@<CLUSTER>.mongodb.net/<DBNAME>?retryWrites=true&w=majority
JWT_SECRET=${randomSecret()}
CENTRAL_KEY=SANDRATRA-MINISTERE-2025
LICENSE_VALIDITY_DAYS=30
GMAIL_USER=<YOUR_GMAIL>
GMAIL_APP_PASSWORD=<GENERATE_FROM_GMAIL_2FA>
`;

fs.writeFileSync('.env', envTemplate.trim());
console.log('✅ .env file generated (with placeholders, edit MONGO & Gmail values)');
