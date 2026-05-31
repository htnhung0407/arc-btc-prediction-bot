# Arc BTC 5m Prediction Bot

A beginner-friendly Web3 dApp that shows a real BTCUSDT 5-minute candlestick chart and lets users place LONG or SHORT prediction demo bets on Arc Testnet.

Important separation:

- BTC chart and BTC price are real Binance market data.
- Prediction transactions use Arc Testnet only.
- This project does not trade on Binance or any centralized exchange.
- This is a testnet prediction demo, not financial advice.

## Stack

- React + Vite
- TailwindCSS
- lightweight-charts
- ethers.js
- Solidity
- Hardhat
- Arc Testnet

## Arc Testnet

- Chain ID: `5042002`
- RPC: `https://rpc.testnet.arc.network`
- Explorer: `https://testnet.arcscan.app`
- Native currency: `USDC`
- Wallet display decimals: `6`
- Native balance/transaction value decimals: `18`

## Project Structure

```text
contracts/PredictionBot.sol        Smart contract
scripts/deploy.js                  Deploy contract to Arc Testnet
scripts/bot.js                     Creates and resolves 5-minute rounds
frontend/src/components/BTCChart.jsx
frontend/src/App.jsx
hardhat.config.js
.env.example
```

## 1. Install Dependencies

Install root dependencies:

```bash
npm install
```

Install frontend dependencies:

```bash
npm install --prefix frontend
```

## 2. Create Environment Files

Copy the root example:

```bash
cp .env.example .env
```

On Windows PowerShell:

```powershell
Copy-Item .env.example .env
```

Edit `.env`:

```env
PRIVATE_KEY=0xYOUR_TESTNET_PRIVATE_KEY
ARC_TESTNET_RPC=https://rpc.testnet.arc.network
PREDICTION_BOT_ADDRESS=0xYOUR_DEPLOYED_CONTRACT
```

Use a fresh test wallet only. Do not use a wallet that holds real funds.

Copy the frontend example:

```bash
cp frontend/.env.example frontend/.env
```

On Windows PowerShell:

```powershell
Copy-Item frontend/.env.example frontend/.env
```

After deployment, update `frontend/.env`:

```env
VITE_ARC_CHAIN_ID=5042002
VITE_ARC_RPC=https://rpc.testnet.arc.network
VITE_ARC_EXPLORER=https://testnet.arcscan.app
VITE_PREDICTION_BOT_ADDRESS=0xYOUR_DEPLOYED_CONTRACT
```

## 3. Compile the Contract

```bash
npm run compile
```

## 4. Deploy to Arc Testnet

```bash
npm run deploy
```

Copy the deployed contract address into:

- `.env` as `PREDICTION_BOT_ADDRESS`
- `frontend/.env` as `VITE_PREDICTION_BOT_ADDRESS`

## 5. Run the Bot

The bot fetches real BTCUSDT price data from Binance and sends Arc Testnet transactions.

```bash
npm run bot
```

What the bot does:

- Fetches real BTC price from Binance.
- Creates a new prediction round every 5 minutes.
- Resolves expired rounds with the latest closed 5-minute BTCUSDT candle close.
- Writes round creation and resolution transactions to the Arc Testnet contract.

Keep this script running while using the dApp.

## 6. Run the Frontend

```bash
npm run frontend:dev
```

Open the Vite URL shown in your terminal, usually:

```text
http://localhost:5173
```

## 7. Use the dApp

1. Open the frontend.
2. Confirm the BTCUSDT chart is loading real 5-minute candles.
3. Connect your wallet.
4. Switch to Arc Testnet.
5. Wait for an active round from the bot.
6. Click `LONG` if you predict BTC will close above the round start price.
7. Click `SHORT` if you predict BTC will close below the round start price.
8. Check prediction history and user stats after rounds resolve.

## Smart Contract Rules

`contracts/PredictionBot.sol` provides:

- `createRound(uint256 startPrice, uint256 expiryTime)`
- `placeBet(uint256 roundId, bool isLong)`
- `resolveRound(uint256 roundId, uint256 finalPrice)`
- `getRound(uint256 roundId)`
- `getUserStats(address user)`

Rules:

- LONG wins if `finalPrice > startPrice`.
- SHORT wins if `finalPrice < startPrice`.
- Draw if prices are equal.
- Bets use Arc Testnet native USDC only.
- There is no real trading and no centralized exchange order execution.

## Binance Market Data

Historical candles:

```text
https://api.binance.com/api/v3/klines?symbol=BTCUSDT&interval=5m&limit=200
```

Live candle stream:

```text
wss://stream.binance.com:9443/ws/btcusdt@kline_5m
```

## Beginner Notes

- The smart contract owner is the deployer wallet.
- The bot must use the owner wallet because only the owner can create and resolve rounds.
- The UI can place predictions from any wallet connected to Arc Testnet.
- If the frontend says no active round exists, start the bot and wait for its first transaction to confirm.
- If MetaMask does not know Arc Testnet, click the `Arc Testnet` button in the app to add it.
