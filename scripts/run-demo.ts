import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../.env") });

const BUYER_AGENT_URL = process.env.BUYER_AGENT_URL || "http://localhost:4005";

/**
 * Kich ban chay toan bo Demo bang MOT LENH DUY NHAT (theo trang 11 PDF).
 * Khong can go terminal thu cong tung buoc truoc mat giam khao.
 */
async function main() {
  const fast = process.argv.includes("--fast");
  console.log(`Triggering Devil's Advocate Market demo at ${BUYER_AGENT_URL}/demo/start (fast=${fast})...`);

  const res = await fetch(`${BUYER_AGENT_URL}/demo/start`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fast }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Khong the khoi dong demo (${res.status}): ${text}`);
  }

  const data = await res.json();
  console.log("Demo started:", data);
  console.log("Mo Dashboard tai http://localhost:5173 de xem toan bo luong su kien.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
