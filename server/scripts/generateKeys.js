import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateEd25519KeyPairBase64 } from '../src/config/crypto.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const envPath = path.resolve(__dirname, '../.env');

const { privateKeyBase64, publicKeyBase64 } = generateEd25519KeyPairBase64();
const accessSecret = crypto.randomBytes(32).toString('hex');
const refreshSecret = crypto.randomBytes(32).toString('hex');

console.log('Generated cryptographic configuration:\n');
console.log(`JWT_ACCESS_SECRET=${accessSecret}`);
console.log(`JWT_REFRESH_SECRET=${refreshSecret}`);
console.log(`QR_ED25519_PRIVATE_KEY=${privateKeyBase64}`);
console.log(`QR_ED25519_PUBLIC_KEY=${publicKeyBase64}`);

if (process.argv.includes('--write')) {
  const examplePath = path.resolve(__dirname, '../.env.example');
  let content = fs.existsSync(envPath)
    ? fs.readFileSync(envPath, 'utf8')
    : fs.readFileSync(examplePath, 'utf8');

  const replacements = {
    JWT_ACCESS_SECRET: accessSecret,
    JWT_REFRESH_SECRET: refreshSecret,
    QR_ED25519_PRIVATE_KEY: privateKeyBase64,
    QR_ED25519_PUBLIC_KEY: publicKeyBase64,
  };

  for (const [key, value] of Object.entries(replacements)) {
    const regex = new RegExp(`^${key}=.*$`, 'm');
    if (regex.test(content)) {
      content = content.replace(regex, `${key}=${value}`);
    } else {
      content += `\n${key}=${value}`;
    }
  }

  fs.writeFileSync(envPath, content, 'utf8');
  console.log(`\n[generateKeys] Updated ${envPath}`);
}
