import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import mongoose from 'mongoose';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Read .env.local
const envPath = path.resolve(__dirname, '../.env.local');
if (!fs.existsSync(envPath)) {
  console.error("❌ Could not find .env.local at", envPath);
  process.exit(1);
}

const envContent = fs.readFileSync(envPath, 'utf8');
const match = envContent.match(/^MONGODB_URI=(.+)/m);
if (!match) {
  console.error("❌ MONGODB_URI not found in .env.local");
  process.exit(1);
}

const mongoUri = match[1].trim().replace(/^['"]|['"]$/g, '');

async function cleanDuplicates() {
  console.log("Connecting to MongoDB...");
  try {
    await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 8000 });
    console.log("Connected to MongoDB!");

    const db = mongoose.connection.db;
    const collection = db.collection('products');
    const allProducts = await collection.find({}).toArray();

    console.log(`\nFound ${allProducts.length} total product documents in collection.`);

    const seenNames = new Map();
    const duplicateIds = [];

    for (const p of allProducts) {
      const norm = (p.name || '').trim().toLowerCase();
      if (!norm) continue;

      if (!seenNames.has(norm)) {
        seenNames.set(norm, p);
      } else {
        duplicateIds.push(p._id);
        console.log(`  -> Duplicate found: "${p.name}" (ID: ${p._id})`);
      }
    }

    if (duplicateIds.length === 0) {
      console.log("\n✅ No duplicate product records found. Database is already clean!");
    } else {
      console.log(`\nDeleting ${duplicateIds.length} duplicate document(s)...`);
      const result = await collection.deleteMany({ _id: { $in: duplicateIds } });
      console.log(`✅ Successfully deleted ${result.deletedCount} duplicate records from MongoDB.`);
      console.log(`Preserved ${seenNames.size} unique products:`);
      for (const [name, p] of seenNames.entries()) {
        console.log(`  - "${p.name}" (ID: ${p._id})`);
      }
    }

    await mongoose.disconnect();
    console.log("\nDone!");
  } catch (err) {
    console.error("❌ Error running cleanup:", err.message);
  }
}

cleanDuplicates();
