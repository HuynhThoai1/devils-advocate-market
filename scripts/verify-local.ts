import dotenv from "dotenv";
import fs from "node:fs";
import path from "node:path";
import { spawn, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import { ContractFactory, JsonRpcProvider, Wallet, parseUnits } from "ethers";
import { fileHash, witnessHashOf, witnessToString } from "../shared/challenge-crypto.js";

/**
 * Thu Verifier tren `npx hardhat node` (chay trong contracts/): mo phien, nop phan vi du, goi /verify,
 * kiem tra phien chuyen Refuted. Chay: npx tsx scripts/verify-local.ts
 * Khong gui gi len Fuji. Khong in khoa rieng.
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
dotenv.config({ path: path.join(ROOT, ".env") });

const RPC_URL = process.env.LOCAL_RPC_URL || "http://127.0.0.1:8545";
const PORT = Number(process.env.LOCAL_VERIFIER_PORT || 4104);
const USDC = (v: string) => parseUnits(v, 6);

const artifact = (name: string) =>
  JSON.parse(fs.readFileSync(path.join(ROOT, "contracts/artifacts/src", `${name}.sol`, `${name}.json`), "utf8"));
const sampleBytes = (name: string) => fs.readFileSync(path.join(ROOT, "shared/artifacts-sample", name));

let failures = 0;
function check(label: string, ok: boolean, extra = "") {
  console.log(`${ok ? "OK  " : "FAIL"} ${label}${extra ? ` ${extra}` : ""}`);
  if (!ok) failures++;
}

async function waitHealthy(url: string, child: ChildProcess) {
  for (let i = 0; i < 60; i++) {
    if (child.exitCode !== null) throw new Error("Verifier thoat som");
    try {
      const res = await fetch(`${url}/health`);
      if (res.ok) return await res.json();
    } catch {
      /* chua san sang */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("Verifier khong len trong 15 giay");
}

async function post(url: string, body: unknown) {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as Record<string, any> };
}

async function main() {
  const provider = new JsonRpcProvider(RPC_URL);
  const [deployer, refundTo, payee, critic] = await Promise.all([0, 1, 2, 3].map((i) => provider.getSigner(i)));
  const [criticAddr, refundAddr, payeeAddr] = await Promise.all([critic.getAddress(), refundTo.getAddress(), payee.getAddress()]);

  const verifierKey = process.env.VERIFIER_PRIVATE_KEY;
  if (!verifierKey) throw new Error("Thieu VERIFIER_PRIVATE_KEY trong .env (chay npx tsx scripts/gen-wallets.ts)");
  const verifierAddr = new Wallet(verifierKey).address;
  await (await deployer.sendTransaction({ to: verifierAddr, value: parseUnits("1", 18) })).wait();

  const usdcArt = artifact("MockUSDC");
  const marketArt = artifact("ChallengeMarket");
  const usdc = await (await new ContractFactory(usdcArt.abi, usdcArt.bytecode, deployer).deploy()).waitForDeployment();
  const market = await (
    await new ContractFactory(marketArt.abi, marketArt.bytecode, deployer).deploy(await usdc.getAddress(), verifierAddr, USDC("0.02"))
  ).waitForDeployment();
  const marketAddr = await market.getAddress();
  console.log(`MockUSDC=${await usdc.getAddress()} ChallengeMarket=${marketAddr} Verifier=${verifierAddr}`);

  await (await (usdc.connect(deployer) as any).mint(await deployer.getAddress(), USDC("10"))).wait();
  await (await (usdc.connect(deployer) as any).mint(criticAddr, USDC("1"))).wait();
  await (await (usdc.connect(deployer) as any).approve(marketAddr, USDC("10"))).wait();
  await (await (usdc.connect(critic) as any).approve(marketAddr, USDC("1"))).wait();

  const harnessHash = fileHash(sampleBytes("harness.js"));
  const openChallenge = async (artifactFile: string) => {
    const id: bigint = await (market as any).nextId();
    await (await (market.connect(deployer) as any).open(
      refundAddr, payeeAddr, USDC("2"), fileHash(sampleBytes(artifactFile)), harnessHash, USDC("0.20"), 300
    )).wait();
    return id;
  };

  const witness = { total: 100, weights: [1, 1, 1] };
  const witnessHash = witnessHashOf(criticAddr, witnessToString(witness));
  const idBuggy = await openChallenge("artifact-buggy.js");
  const idFixed = await openChallenge("artifact-fixed.js");
  await (await (market.connect(critic) as any).submit(idBuggy, witnessHash)).wait();
  await (await (market.connect(critic) as any).submit(idFixed, witnessHash)).wait();

  const child = spawn(process.execPath, ["--import", "tsx", path.join(ROOT, "services/verifier/src/index.ts")], {
    cwd: ROOT,
    env: { ...process.env, RPC_URL, CHALLENGE_MARKET_ADDRESS: marketAddr, VERIFIER_PORT: String(PORT) },
    stdio: ["ignore", "inherit", "inherit"],
  });
  try {
    const base = `http://127.0.0.1:${PORT}`;
    await waitHealthy(base, child);

    // 1. Du lieu xau bi tu choi, khong gui giao dich.
    const tampered = await post(`${base}/verify`, { challengeId: Number(idBuggy), critic: criticAddr, witness: { total: 100, weights: [1, 1, 2] } });
    check("witness bi sua -> 400", tampered.status === 400, `(${tampered.body.error})`);
    const noSub = await post(`${base}/verify`, { challengeId: Number(idBuggy), critic: refundAddr, witness });
    check("Critic chua nop bai -> 400", noSub.status === 400, `(${noSub.body.error})`);

    // 2. Ban loi: phan vi du hop le -> Refuted
    const before = await (usdc as any).balanceOf(criticAddr);
    const r1 = await post(`${base}/verify`, { challengeId: Number(idBuggy), critic: criticAddr, witness });
    check("ban loi: /verify tra 200 valid=true", r1.status === 200 && r1.body.valid === true, `resolveTx=${r1.body.resolveTxHash}`);
    check("ban loi: actualSum=99.99", Math.abs(r1.body.actualSum - 99.99) < 1e-9, `output=${JSON.stringify(r1.body.actualOutput)}`);
    check("ban loi: witnessHash tra ve khop", r1.body.witnessHash === witnessHash);
    const st1 = Number(await (market as any).statusOf(idBuggy));
    check("ban loi: phien chuyen Refuted (1)", st1 === 1, `(status=${st1})`);
    const gained = (await (usdc as any).balanceOf(criticAddr)) - before;
    check("Critic nhan bounty + coc (0.22 USDC)", gained === USDC("0.22"), `(+${Number(gained) / 1e6})`);

    // 3. Ban sua: harness cho dat -> valid=false, Rejected, phien van Open
    const r2 = await post(`${base}/verify`, { challengeId: Number(idFixed), critic: criticAddr, witness });
    check("ban sua: /verify tra 200 valid=false", r2.status === 200 && r2.body.valid === false, `resolveTx=${r2.body.resolveTxHash ?? r2.body.error}`);
    const st2 = Number(await (market as any).statusOf(idFixed));
    check("ban sua: phien van Open (0)", st2 === 0, `(status=${st2})`);

    // 4. Phan xu lai bai da xu bi tu choi
    const again = await post(`${base}/verify`, { challengeId: Number(idBuggy), critic: criticAddr, witness });
    check("phan xu lai -> 400", again.status === 400, `(${again.body.error})`);
  } finally {
    child.kill("SIGTERM");
  }

  console.log(failures === 0 ? "\nTAT CA DAT" : `\n${failures} KIEM TRA THAT BAI`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
