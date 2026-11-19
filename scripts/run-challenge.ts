import dotenv from "dotenv";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { spawn, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import { Contract, ContractFactory, JsonRpcProvider, Wallet, formatUnits, getAddress, isAddress, parseUnits } from "ethers";
import { fileHash } from "../shared/challenge-crypto.js";

/**
 * Chay tron luong lop phan bien voi hai Critic that:
 *   npx tsx scripts/run-challenge.ts [--network local|fuji] [--scenario refuted|cleared|both] [--refund-to 0x..]
 *
 * local: tu khoi `hardhat node` (neu chua co), deploy MockUSDC + ChallengeMarket, mint USDC. Khong ton gi that.
 * fuji:  dung dia chi trong shared/addresses.json / .env va GUI GIAO DICH THAT. Phai them --confirm-fuji.
 * SERVICES_RUNNING=1: khong tu khoi Vendor/Verifier/Critic; dung VENDOR_URL, VERIFIER_URL, CRITIC_A_URL, CRITIC_B_URL.
 * Khoa rieng doc tu .env o goc repo va khong bao gio duoc in ra.
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
dotenv.config({ path: path.join(ROOT, ".env") });

// ---------- tham so ----------
function argValue(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const NETWORK = argValue("--network") ?? "local";
const SCENARIO = argValue("--scenario") ?? "both";
const REFUND_TO_FLAG = argValue("--refund-to");
const SERVICES_RUNNING = process.env.SERVICES_RUNNING === "1";
if (!["local", "fuji"].includes(NETWORK)) fail(`--network phai la local hoac fuji (nhan: ${NETWORK})`);
if (!["refuted", "cleared", "both"].includes(SCENARIO)) fail(`--scenario phai la refuted, cleared hoac both (nhan: ${SCENARIO})`);
if (REFUND_TO_FLAG && !isAddress(REFUND_TO_FLAG)) fail("--refund-to khong phai dia chi");
if (NETWORK === "fuji" && !process.argv.includes("--confirm-fuji")) {
  fail("Chay tren Fuji se gui giao dich that. Them --confirm-fuji sau khi da duoc dong y.");
}

function fail(message: string): never {
  console.error(`LOI: ${message}`);
  process.exit(1);
}

const addresses = JSON.parse(fs.readFileSync(path.join(ROOT, "shared/addresses.json"), "utf8"));
const IS_LOCAL = NETWORK === "local";
const RPC_URL = IS_LOCAL
  ? process.env.LOCAL_RPC_URL || "http://127.0.0.1:8545"
  : process.env.RPC_URL || process.env.AVALANCHE_FUJI_RPC_URL || addresses.rpcUrl;
const USDC = (v: string) => parseUnits(v, 6);
const BOUNTY = USDC("0.20");
const WINDOW = 30;

const VENDOR_PORT = 4100;
const PORTS = { verifier: 4104, criticA: 4102, criticB: 4103 };
const urls = {
  vendor: SERVICES_RUNNING ? process.env.VENDOR_URL! : `http://127.0.0.1:${VENDOR_PORT}`,
  verifier: SERVICES_RUNNING ? process.env.VERIFIER_URL! : `http://127.0.0.1:${PORTS.verifier}`,
  criticA: SERVICES_RUNNING ? process.env.CRITIC_A_URL! : `http://127.0.0.1:${PORTS.criticA}`,
  criticB: SERVICES_RUNNING ? process.env.CRITIC_B_URL! : `http://127.0.0.1:${PORTS.criticB}`,
};
if (SERVICES_RUNNING && Object.values(urls).some((u) => !u)) {
  fail("SERVICES_RUNNING=1 can VENDOR_URL, VERIFIER_URL, CRITIC_A_URL, CRITIC_B_URL");
}

// ---------- tien ich ----------
let failures = 0;
function check(label: string, ok: boolean, extra = "") {
  console.log(`  ${ok ? "OK  " : "FAIL"} ${label}${extra ? ` ${extra}` : ""}`);
  if (!ok) failures++;
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const usd = (v: bigint) => formatUnits(v, 6);
const signed = (v: bigint) => `${v > 0n ? "+" : ""}${usd(v)}`;
const txLink = (hash: string) => (IS_LOCAL ? hash : `${addresses.explorerUrl}/tx/${hash}`);
const artifactJson = (name: string) =>
  JSON.parse(fs.readFileSync(path.join(ROOT, "contracts/artifacts/src", `${name}.sol`, `${name}.json`), "utf8"));
const sample = (name: string) => fs.readFileSync(path.join(ROOT, "shared/artifacts-sample", name));

function envKey(name: string): string {
  const v = process.env[name];
  if (!v || /^0x0{62}[0-9a-f]{2}$/i.test(v)) fail(`thieu ${name} trong .env (chay npx tsx scripts/gen-wallets.ts)`);
  return v!;
}

async function rpcReachable(url: string) {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }),
      signal: AbortSignal.timeout(1500),
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function waitFor(label: string, probe: () => Promise<boolean>, child?: ChildProcess, tries = 80) {
  for (let i = 0; i < tries; i++) {
    if (child && child.exitCode !== null) throw new Error(`${label} thoat som`);
    if (await probe()) return;
    await sleep(250);
  }
  throw new Error(`${label} khong san sang sau ${(tries * 250) / 1000}s`);
}

const children: { name: string; proc: ChildProcess; group?: boolean }[] = [];
let vendorServer: http.Server | undefined;

function startService(name: string, entry: string, env: Record<string, string>) {
  const proc = spawn(process.execPath, ["--import", "tsx", path.join(ROOT, entry)], {
    cwd: ROOT,
    env: { ...process.env, ...env },
    stdio: ["ignore", "ignore", "inherit"],
  });
  children.push({ name, proc });
  return proc;
}

async function stopAll() {
  vendorServer?.close();
  await Promise.all(
    children.map(
      ({ proc, group }) =>
        new Promise<void>((resolve) => {
          if (proc.exitCode !== null || !proc.pid) return resolve();
          proc.once("exit", () => resolve());
          try {
            group ? process.kill(-proc.pid, "SIGTERM") : proc.kill("SIGTERM");
          } catch {
            resolve();
          }
          setTimeout(resolve, 5000);
        })
    )
  );
}

async function post(url: string, body: unknown) {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as Record<string, any> };
}

// ---------- chinh ----------
async function main() {
  console.log(`Mang: ${NETWORK} (${RPC_URL}), kich ban: ${SCENARIO}${SERVICES_RUNNING ? ", dung dich vu dang chay" : ""}`);

  if (IS_LOCAL && !(await rpcReachable(RPC_URL))) {
    const port = new URL(RPC_URL).port || "8545";
    console.log(`Khoi hardhat node tren cong ${port}...`);
    const proc = spawn("npx", ["hardhat", "node", "--hostname", "127.0.0.1", "--port", port], {
      cwd: path.join(ROOT, "contracts"),
      detached: true,
      stdio: "ignore",
    });
    children.push({ name: "hardhat node", proc, group: true });
    await waitFor("hardhat node", () => rpcReachable(RPC_URL), proc, 120);
  }

  const provider = new JsonRpcProvider(RPC_URL, undefined, { cacheTimeout: -1 });
  const chainId = (await provider.getNetwork()).chainId;

  const opener = new Wallet(envKey("BUYER_AGENT_PRIVATE_KEY"), provider);
  const criticA = new Wallet(envKey("CRITIC_A_PRIVATE_KEY"), provider);
  const criticB = new Wallet(envKey("CRITIC_B_PRIVATE_KEY"), provider);
  const verifier = new Wallet(envKey("VERIFIER_PRIVATE_KEY"), provider);
  const refundTo = REFUND_TO_FLAG ? getAddress(REFUND_TO_FLAG) : opener.address;

  // 1. Hop dong
  let marketAddress: string;
  let usdcAddress: string;
  if (IS_LOCAL) {
    const deployer = await provider.getSigner(0);
    for (const w of [opener, criticA, criticB, verifier]) {
      await (await deployer.sendTransaction({ to: w.address, value: parseUnits("1", 18) })).wait();
    }
    const usdcArt = artifactJson("MockUSDC");
    const marketArt = artifactJson("ChallengeMarket");
    const mock = await (await new ContractFactory(usdcArt.abi, usdcArt.bytecode, deployer).deploy()).waitForDeployment();
    usdcAddress = await mock.getAddress();
    const mk = await (
      await new ContractFactory(marketArt.abi, marketArt.bytecode, deployer).deploy(usdcAddress, verifier.address, USDC("0.02"))
    ).waitForDeployment();
    marketAddress = await mk.getAddress();
    for (const [w, amount] of [[opener, "5"], [criticA, "1"], [criticB, "1"]] as const) {
      await (await (mock.connect(deployer) as any).mint(w.address, USDC(amount))).wait();
    }
  } else {
    marketAddress = process.env.CHALLENGE_MARKET_ADDRESS || addresses.contracts.challengeMarket;
    usdcAddress = process.env.USDC_FUJI_ADDRESS || addresses.usdc;
    if (!isAddress(marketAddress) || /^0x0+$/.test(marketAddress)) fail("chua co dia chi ChallengeMarket tren Fuji");
  }
  const marketAbi = JSON.parse(fs.readFileSync(path.join(ROOT, "shared/abi/ChallengeMarket.json"), "utf8"));
  const erc20Abi = [
    "function approve(address,uint256) returns (bool)",
    "function balanceOf(address) view returns (uint256)",
    "function allowance(address,address) view returns (uint256)",
  ];
  const market = new Contract(marketAddress, marketAbi, opener) as any;
  const usdc = new Contract(usdcAddress, erc20Abi, opener) as any;
  const stake: bigint = await market.stakeAmount();
  console.log(`USDC=${usdcAddress}\nChallengeMarket=${marketAddress}  verifier=${await market.verifier()}  stake=${usd(stake)} USDC`);
  if ((await market.verifier()) !== verifier.address) fail("VERIFIER_PRIVATE_KEY khong khop verifier cua contract");

  if (!IS_LOCAL) {
    const needOpener = BOUNTY * (SCENARIO === "both" ? 2n : 1n);
    if ((await usdc.balanceOf(opener.address)) < needOpener) fail(`BUYER_AGENT can it nhat ${usd(needOpener)} USDC`);
    for (const c of [criticA, criticB]) if ((await usdc.balanceOf(c.address)) < stake) fail(`${short(c.address)} can it nhat ${usd(stake)} USDC`);
  }

  // 2. Dich vu: Vendor (tinh), Verifier, Critic A, Critic B
  if (!SERVICES_RUNNING) {
    vendorServer = http
      .createServer((req, res) => {
        const m = /^\/files\/([\w.-]+)$/.exec(req.url ?? "");
        const file = m && path.join(ROOT, "shared/artifacts-sample", m[1]);
        if (!file || !fs.existsSync(file)) {
          res.writeHead(404).end();
          return;
        }
        res.writeHead(200, { "content-type": "text/javascript" }).end(fs.readFileSync(file));
      })
      .listen(VENDOR_PORT, "127.0.0.1");

    const common = {
      RPC_URL,
      CHALLENGE_MARKET_ADDRESS: marketAddress,
      VENDOR_URL: urls.vendor,
      VERIFIER_URL: urls.verifier,
      X402_ENABLED: "false",
    };
    const v = startService("verifier", "services/verifier/src/index.ts", { ...common, VERIFIER_PORT: String(PORTS.verifier) });
    const a = startService("critic A", "services/critics/src/index.ts", { ...common, CRITIC_MODE: "A", CRITIC_A_PORT: String(PORTS.criticA) });
    const b = startService("critic B", "services/critics/src/index.ts", { ...common, CRITIC_MODE: "B", CRITIC_B_PORT: String(PORTS.criticB) });
    const healthy = (u: string) => async () => (await fetch(`${u}/health`).catch(() => undefined))?.ok === true;
    await Promise.all([
      waitFor("Verifier", healthy(urls.verifier), v),
      waitFor("Critic A", healthy(urls.criticA), a),
      waitFor("Critic B", healthy(urls.criticB), b),
    ]);
  }
  console.log(`Vendor=${urls.vendor}  Verifier=${urls.verifier}  Critic A=${urls.criticA}  Critic B=${urls.criticB}`);

  // 3. Bang so du
  const wallets: [string, string][] = [
    ["BUYER_AGENT (opener)", opener.address],
    ...(refundTo !== opener.address ? ([["REFUND_TO", refundTo]] as [string, string][]) : []),
    ["CRITIC_A", criticA.address],
    ["CRITIC_B", criticB.address],
    ["VERIFIER", verifier.address],
    ["ChallengeMarket", marketAddress],
  ];
  const snapshot = async () => {
    const out: Record<string, bigint> = {};
    for (const [label, addr] of wallets) out[label] = await usdc.balanceOf(addr);
    return out;
  };
  const printTable = (before: Record<string, bigint>, after: Record<string, bigint>) => {
    console.log(`\n  ${"Vi".padEnd(22)} ${"Dia chi".padEnd(14)} ${"Truoc".padStart(10)} ${"Sau".padStart(10)} ${"Chenh".padStart(10)}  (USDC)`);
    for (const [label, addr] of wallets) {
      console.log(
        `  ${label.padEnd(22)} ${short(addr).padEnd(14)} ${usd(before[label]).padStart(10)} ${usd(after[label]).padStart(10)} ${signed(after[label] - before[label]).padStart(10)}`
      );
    }
    console.log();
  };

  const harnessHash = fileHash(sample("harness.js"));
  const harnessUrl = `${urls.vendor}/files/harness.js`;

  async function openChallenge(artifactFile: string) {
    const id: bigint = await market.nextId();
    await (await usdc.connect(opener).approve(marketAddress, BOUNTY)).wait(1);
    const tx = await market
      .connect(opener)
      .open(refundTo, addresses.actors.vendorA, USDC("2"), fileHash(sample(artifactFile)), harnessHash, BOUNTY, WINDOW);
    await tx.wait(1);
    const c = await market.challenges(id);
    console.log(`  Mo phien #${id}: ${artifactFile}, bounty ${usd(BOUNTY)} USDC, cua so ${WINDOW}s, tx ${txLink(tx.hash)}`);
    return { id, deadline: Number(c.deadline) };
  }

  const reviewBoth = (id: bigint, artifactFile: string) => {
    const body = { challengeId: Number(id), artifactUrl: `${urls.vendor}/files/${artifactFile}`, harnessUrl };
    return Promise.all([post(`${urls.criticA}/review`, body), post(`${urls.criticB}/review`, body)]);
  };

  async function waitStatus(id: bigint, want: number, secs = 15) {
    for (let i = 0; i < secs * 4; i++) {
      if (Number(await market.statusOf(id)) === want) return true;
      await sleep(250);
    }
    return false;
  }

  // ----- refuted -----
  async function refuted() {
    console.log("\n=== Kich ban REFUTED (ban loi) ===");
    const before = await snapshot();
    const { id } = await openChallenge("artifact-buggy.js");
    const [ra, rb] = await reviewBoth(id, "artifact-buggy.js");
    check("Critic A: found = false", ra.status === 200 && ra.body.found === false, `(${ra.body.notes ?? ra.body.error})`);
    check("Critic B: found = true", rb.status === 200 && rb.body.found === true, `(attempts=${rb.body.attempts}, witness=${JSON.stringify(rb.body.witness)})`);
    if (rb.body.found) {
      console.log(`  Critic B submit tx ${txLink(rb.body.submitTxHash)}\n  Verifier resolve tx ${txLink(rb.body.verify?.resolveTxHash ?? "-")}`);
      check("Verifier: valid = true", rb.body.verify?.valid === true);
    }
    check("phien chuyen Refuted", await waitStatus(id, 1), `(statusOf=${await market.statusOf(id)})`);
    const after = await snapshot();
    printTable(before, after);
    check("Critic B nhan bounty (+0.20 rong, coc duoc tra)", after.CRITIC_B - before.CRITIC_B === BOUNTY);
    check("Critic A khong doi", after.CRITIC_A === before.CRITIC_A);
    check("hop dong het tien", after.ChallengeMarket === before.ChallengeMarket);
  }

  // ----- cleared -----
  async function cleared() {
    console.log("\n=== Kich ban CLEARED (ban sua) ===");
    const before = await snapshot();
    const { id, deadline } = await openChallenge("artifact-fixed.js");
    const [ra, rb] = await reviewBoth(id, "artifact-fixed.js");
    check("Critic A: found = false", ra.status === 200 && ra.body.found === false, `(${ra.body.notes ?? ra.body.error})`);
    check("Critic B: found = false", rb.status === 200 && rb.body.found === false, `(${rb.body.notes ?? rb.body.error})`);

    if (IS_LOCAL) {
      const latest = (await provider.getBlock("latest"))!.timestamp;
      await provider.send("evm_increaseTime", [Math.max(0, deadline - latest) + 1]);
      await provider.send("evm_mine", []);
      console.log("  Da tua thoi gian hardhat qua deadline.");
    } else {
      while (Date.now() / 1000 < deadline + 3) await sleep(1000);
      console.log("  Da qua deadline.");
    }
    const tx = await market.connect(opener).finalize(id);
    await tx.wait(1);
    console.log(`  finalize tx ${txLink(tx.hash)}`);
    check("phien chuyen Cleared", Number(await market.statusOf(id)) === 2, `(statusOf=${await market.statusOf(id)})`);
    const after = await snapshot();
    printTable(before, after);
    const refundKey = refundTo === opener.address ? "BUYER_AGENT (opener)" : "REFUND_TO";
    check(
      refundTo === opener.address ? "bounty ve opener (rong 0)" : "bounty ve refundTo (+0.20)",
      after[refundKey] - before[refundKey] === (refundTo === opener.address ? 0n : BOUNTY)
    );
    check("Critic A va Critic B khong doi", after.CRITIC_A === before.CRITIC_A && after.CRITIC_B === before.CRITIC_B);
    check("hop dong het tien", after.ChallengeMarket === before.ChallengeMarket);
  }

  try {
    if (SCENARIO === "refuted" || SCENARIO === "both") await refuted();
    if (SCENARIO === "cleared" || SCENARIO === "both") await cleared();
  } catch (err) {
    console.error(err);
    failures++;
  }
}

main()
  .catch((err) => {
    console.error(err);
    failures++;
  })
  .finally(async () => {
    await stopAll();
    console.log(failures === 0 ? "TAT CA DAT" : `${failures} KIEM TRA THAT BAI`);
    process.exit(failures === 0 ? 0 : 1);
  });
