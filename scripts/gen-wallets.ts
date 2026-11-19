import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Wallet } from "ethers";

/**
 * Tao cac khoa rieng con thieu trong .env o goc repo (chay: npx tsx scripts/gen-wallets.ts).
 * - Chi tao khoa dang trong hoac con la placeholder 0x00..0N cua .env.example. Khong ghi de khoa da co.
 * - Chi in DIA CHI. Khoa rieng chi nam trong .env (da nam trong .gitignore).
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const ENV_PATH = path.join(ROOT, ".env");
const ENV_EXAMPLE_PATH = path.join(ROOT, ".env.example");

const TARGETS = [
  { label: "DEPLOYER (deploy contract)", keyVar: "DEPLOYER_PRIVATE_KEY", addressVar: "DEPLOYER_ADDRESS" },
  { label: "BUYER_AGENT (cung la ben mo phien)", keyVar: "BUYER_AGENT_PRIVATE_KEY", addressVar: "BUYER_AGENT_ADDRESS" },
  { label: "CRITIC_A", keyVar: "CRITIC_A_PRIVATE_KEY", addressVar: "CRITIC_A_ADDRESS" },
  { label: "CRITIC_B", keyVar: "CRITIC_B_PRIVATE_KEY", addressVar: "CRITIC_B_ADDRESS" },
  { label: "VERIFIER", keyVar: "VERIFIER_PRIVATE_KEY", addressVar: "VERIFIER_ADDRESS" },
];

const PLACEHOLDER_KEY = /^0x0{62}[0-9a-f]{2}$/i;
const VALID_KEY = /^0x[0-9a-f]{64}$/i;

function getVar(lines: string[], name: string): string | undefined {
  const line = lines.find((l) => l.startsWith(`${name}=`));
  return line === undefined ? undefined : line.slice(name.length + 1).trim();
}

function setVar(lines: string[], name: string, value: string) {
  const idx = lines.findIndex((l) => l.startsWith(`${name}=`));
  if (idx >= 0) lines[idx] = `${name}=${value}`;
  else lines.push(`${name}=${value}`);
}

function main() {
  if (!fs.existsSync(ENV_PATH)) {
    fs.copyFileSync(ENV_EXAMPLE_PATH, ENV_PATH);
    console.log("Chua co .env, da tao tu .env.example.");
  }
  fs.chmodSync(ENV_PATH, 0o600);

  const lines = fs.readFileSync(ENV_PATH, "utf8").split(/\r?\n/);
  let changed = false;

  console.log("\nVi can nap tien (Avalanche Fuji):");
  for (const t of TARGETS) {
    const current = getVar(lines, t.keyVar);
    const missing = current === undefined || current === "" || PLACEHOLDER_KEY.test(current);

    let address: string;
    let state: string;
    if (missing) {
      const wallet = Wallet.createRandom();
      setVar(lines, t.keyVar, wallet.privateKey);
      setVar(lines, t.addressVar, wallet.address);
      address = wallet.address;
      state = "moi tao";
      changed = true;
    } else if (VALID_KEY.test(current)) {
      address = new Wallet(current).address;
      state = "da co, giu nguyen";
      if (getVar(lines, t.addressVar) !== address) {
        setVar(lines, t.addressVar, address);
        changed = true;
      }
    } else {
      console.log(`  ${t.label.padEnd(36)} ${t.keyVar} khong phai khoa hop le, bo qua (khong ghi de).`);
      continue;
    }
    console.log(`  ${t.label.padEnd(36)} ${address}  (${state})`);
  }

  if (changed) fs.writeFileSync(ENV_PATH, lines.join("\n"), { mode: 0o600 });
  console.log(`\n.env: ${changed ? "da cap nhat" : "khong thay doi"} (${path.relative(ROOT, ENV_PATH)}). Khoa rieng khong duoc in ra.`);
}

main();
