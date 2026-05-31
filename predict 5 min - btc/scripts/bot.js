require("dotenv").config();
const { ethers } = require("ethers");

const BINANCE_PRICE_URL = "https://api.binance.com/api/v3/ticker/price?symbol=BTCUSDT";
const BINANCE_KLINES_URL = "https://api.binance.com/api/v3/klines?symbol=BTCUSDT&interval=5m";
const ARC_RPC = process.env.ARC_TESTNET_RPC || "https://rpc.testnet.arc.network";
const CONTRACT_ADDRESS = process.env.PREDICTION_BOT_ADDRESS;
const PRIVATE_KEY = process.env.PRIVATE_KEY;
const PRICE_SCALE = 100;
const FIVE_MINUTES_MS = 5 * 60 * 1000;
let isTicking = false;

const ABI = [
  "function currentRoundId() view returns (uint256)",
  "function createRound(uint256 startPrice,uint256 expiryTime)",
  "function resolveRound(uint256 roundId,uint256 finalPrice)",
  "function getRound(uint256 roundId) view returns (uint256 id,uint256 startPrice,uint256 finalPrice,uint256 expiryTime,bool resolved,uint8 outcome,uint256 longCount,uint256 shortCount,uint256 totalValue)"
];

function requireEnv() {
  if (!PRIVATE_KEY) throw new Error("PRIVATE_KEY is missing in .env");
  if (PRIVATE_KEY === "0xYOUR_TESTNET_PRIVATE_KEY") throw new Error("PRIVATE_KEY still contains the example value");
  if (!CONTRACT_ADDRESS) throw new Error("PREDICTION_BOT_ADDRESS is missing in .env");
  if (!ethers.isAddress(CONTRACT_ADDRESS)) throw new Error("PREDICTION_BOT_ADDRESS is not a valid address");
}

function toScaledPrice(price) {
  const numericPrice = Number(price);
  if (!Number.isFinite(numericPrice) || numericPrice <= 0) {
    throw new Error(`Invalid BTC price from Binance: ${price}`);
  }
  return BigInt(Math.round(numericPrice * PRICE_SCALE));
}

async function fetchJson(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Request failed ${response.status}: ${url}`);
  }
  return response.json();
}

async function getLivePrice() {
  const data = await fetchJson(BINANCE_PRICE_URL);
  return toScaledPrice(data.price);
}

async function getFiveMinuteCloseAtExpiry(expiryTime) {
  const closeTimeMs = Number(expiryTime) * 1000;
  const openTimeMs = closeTimeMs - FIVE_MINUTES_MS;
  const url = `${BINANCE_KLINES_URL}&startTime=${openTimeMs}&endTime=${closeTimeMs}&limit=1`;
  const klines = await fetchJson(url);
  if (!Array.isArray(klines) || klines.length === 0) {
    throw new Error(`Binance did not return a kline for expiry ${expiryTime}`);
  }
  return toScaledPrice(klines[0][4]);
}

function nextFiveMinuteExpiry() {
  const now = Date.now();
  let expiryMs = (Math.floor(now / FIVE_MINUTES_MS) + 1) * FIVE_MINUTES_MS;
  if (expiryMs - now < 30_000) {
    expiryMs += FIVE_MINUTES_MS;
  }
  return Math.floor(expiryMs / 1000);
}

async function waitForTx(label, tx) {
  console.log(`${label}: ${tx.hash}`);
  const receipt = await tx.wait();
  console.log(`${label} confirmed in block ${receipt.blockNumber}`);
}

async function resolveIfExpired(contract, roundId) {
  if (roundId === 0n) return;

  const round = await contract.getRound(roundId);
  const expiryTime = Number(round.expiryTime);
  const resolved = round.resolved;

  if (!resolved && Math.floor(Date.now() / 1000) >= expiryTime) {
    const finalPrice = await getFiveMinuteCloseAtExpiry(expiryTime);
    await waitForTx(`Resolve round ${roundId}`, await contract.resolveRound(roundId, finalPrice));
  }
}

async function createRound(contract) {
  const startPrice = await getLivePrice();
  const expiryTime = nextFiveMinuteExpiry();
  await waitForTx("Create round", await contract.createRound(startPrice, expiryTime));
  console.log(`New round start price: ${Number(startPrice) / PRICE_SCALE}`);
  console.log(`New round expiry: ${new Date(expiryTime * 1000).toISOString()}`);
}

async function tick(contract) {
  if (isTicking) {
    console.log("Previous bot tick still running; skipping this interval.");
    return;
  }

  isTicking = true;
  try {
    const roundId = await contract.currentRoundId();
    await resolveIfExpired(contract, roundId);

    const latestRoundId = await contract.currentRoundId();
    if (latestRoundId === 0n) {
      await createRound(contract);
      return;
    }

    const round = await contract.getRound(latestRoundId);
    if (round.resolved || Math.floor(Date.now() / 1000) >= Number(round.expiryTime)) {
      await createRound(contract);
    }
  } finally {
    isTicking = false;
  }
}

async function main() {
  requireEnv();

  const provider = new ethers.JsonRpcProvider(ARC_RPC);
  const wallet = new ethers.Wallet(PRIVATE_KEY, provider);
  const contract = new ethers.Contract(CONTRACT_ADDRESS, ABI, wallet);

  console.log("Arc BTC 5m Prediction Bot");
  console.log("Wallet:", wallet.address);
  console.log("Contract:", CONTRACT_ADDRESS);
  console.log("Network RPC:", ARC_RPC);

  await tick(contract);
  setInterval(() => {
    tick(contract).catch((error) => console.error("Bot tick failed:", error));
  }, 30_000);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
