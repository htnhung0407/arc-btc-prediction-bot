import { useCallback, useEffect, useMemo, useState } from "react";
import { ethers } from "ethers";
import BTCChart from "./components/BTCChart.jsx";

const ARC_CHAIN_ID = Number(import.meta.env.VITE_ARC_CHAIN_ID || 5042002);
const ARC_CHAIN_HEX = `0x${ARC_CHAIN_ID.toString(16)}`;
const ARC_RPC = import.meta.env.VITE_ARC_RPC || "https://rpc.testnet.arc.network";
const ARC_EXPLORER = import.meta.env.VITE_ARC_EXPLORER || "https://testnet.arcscan.app";
const CONTRACT_ADDRESS = import.meta.env.VITE_PREDICTION_BOT_ADDRESS || "";
const ARC_DISPLAY_DECIMALS = 6;
const DEMO_BET = "0.01";
const PRICE_SCALE = 100;

const CONTRACT_ABI = [
  "function currentRoundId() view returns (uint256)",
  "function placeBet(uint256 roundId,bool isLong) payable",
  "function getRound(uint256 roundId) view returns (uint256 id,uint256 startPrice,uint256 finalPrice,uint256 expiryTime,bool resolved,uint8 outcome,uint256 longCount,uint256 shortCount,uint256 totalValue)",
  "function getUserStats(address user) view returns (uint256 totalBets,uint256 wins,uint256 losses,uint256 draws,uint256 longBets,uint256 shortBets,uint256 totalValue)"
];

function loadHistory() {
  try {
    const stored = JSON.parse(localStorage.getItem("arcPredictionHistory") || "[]");
    return Array.isArray(stored) ? stored : [];
  } catch {
    return [];
  }
}

function formatAddress(address) {
  if (!address) return "";
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

function formatPriceFromContract(value) {
  if (!value) return "--";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2
  }).format(Number(value) / PRICE_SCALE);
}

function formatEther(value) {
  try {
    return ethers.formatEther(value || 0n);
  } catch {
    return "0";
  }
}

function outcomeLabel(value) {
  return ["Pending", "LONG", "SHORT", "Draw"][Number(value)] || "Unknown";
}

export default function App() {
  const [address, setAddress] = useState("");
  const [chainId, setChainId] = useState(0);
  const [signer, setSigner] = useState(null);
  const [round, setRound] = useState(null);
  const [stats, setStats] = useState(null);
  const [history, setHistory] = useState(loadHistory);
  const [market, setMarket] = useState({ livePrice: 0, currentCandle: null, candleCloseMs: 0 });
  const [status, setStatus] = useState("Connect a wallet on Arc Testnet to place demo predictions.");
  const [isPlacing, setIsPlacing] = useState(false);

  const isArc = chainId === ARC_CHAIN_ID;
  const hasContract = ethers.isAddress(CONTRACT_ADDRESS);

  const contract = useMemo(() => {
    if (!signer || !hasContract) return null;
    return new ethers.Contract(CONTRACT_ADDRESS, CONTRACT_ABI, signer);
  }, [signer, hasContract]);

  const readOnlyContract = useMemo(() => {
    if (!hasContract) return null;
    const rpcProvider = new ethers.JsonRpcProvider(ARC_RPC);
    return new ethers.Contract(CONTRACT_ADDRESS, CONTRACT_ABI, rpcProvider);
  }, [hasContract]);

  const refreshRound = useCallback(async () => {
    const activeContract = contract || readOnlyContract;
    if (!activeContract) return;

    try {
      const roundId = await activeContract.currentRoundId();
      if (roundId === 0n) {
        setRound(null);
        return;
      }

      const nextRound = await activeContract.getRound(roundId);
      setRound(nextRound);

      if (contract && address) {
        const nextStats = await contract.getUserStats(address);
        setStats(nextStats);
      }
    } catch (error) {
      console.error(error);
      setStatus("Could not read the Arc Testnet contract. Check the contract address and RPC.");
    }
  }, [address, contract, readOnlyContract]);

  useEffect(() => {
    refreshRound();
    const timer = setInterval(refreshRound, 15_000);
    return () => clearInterval(timer);
  }, [refreshRound]);

  useEffect(() => {
    localStorage.setItem("arcPredictionHistory", JSON.stringify(history));
  }, [history]);

  useEffect(() => {
    if (!window.ethereum) return undefined;

    const syncWallet = async () => {
      const nextProvider = new ethers.BrowserProvider(window.ethereum);
      const accounts = await nextProvider.send("eth_accounts", []);
      const network = await nextProvider.getNetwork();

      setAddress(accounts[0] || "");
      setChainId(Number(network.chainId));
      setSigner(accounts[0] ? await nextProvider.getSigner() : null);
    };

    const onAccountsChanged = () => {
      syncWallet().catch((error) => {
        console.error(error);
        setSigner(null);
      });
    };
    const onChainChanged = () => {
      syncWallet().catch((error) => {
        console.error(error);
        setSigner(null);
      });
    };

    syncWallet().catch(() => undefined);
    window.ethereum.on("accountsChanged", onAccountsChanged);
    window.ethereum.on("chainChanged", onChainChanged);

    return () => {
      window.ethereum.removeListener("accountsChanged", onAccountsChanged);
      window.ethereum.removeListener("chainChanged", onChainChanged);
    };
  }, []);

  async function connectWallet() {
    if (!window.ethereum) {
      setStatus("Install MetaMask or another EIP-1193 wallet to continue.");
      return;
    }

    const nextProvider = new ethers.BrowserProvider(window.ethereum);
    const accounts = await nextProvider.send("eth_requestAccounts", []);
    const network = await nextProvider.getNetwork();
    const nextSigner = await nextProvider.getSigner();

    setSigner(nextSigner);
    setAddress(accounts[0]);
    setChainId(Number(network.chainId));
    setStatus("Wallet connected. Confirm Arc Testnet before placing a prediction.");
  }

  async function switchToArc() {
    if (!window.ethereum) return;

    try {
      await window.ethereum.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: ARC_CHAIN_HEX }]
      });
    } catch (error) {
      if (error.code !== 4902) throw error;

      await window.ethereum.request({
        method: "wallet_addEthereumChain",
        params: [
          {
            chainId: ARC_CHAIN_HEX,
            chainName: "Arc Testnet",
            nativeCurrency: {
              name: "USDC",
              symbol: "USDC",
              decimals: ARC_DISPLAY_DECIMALS
            },
            rpcUrls: [ARC_RPC],
            blockExplorerUrls: [ARC_EXPLORER]
          }
        ]
      });
    }
  }

  async function placePrediction(isLong) {
    if (!contract || !address) {
      setStatus("Connect your wallet first.");
      return;
    }
    if (!isArc) {
      setStatus("Switch to Arc Testnet before placing a prediction.");
      return;
    }
    if (!round || round.resolved) {
      setStatus("No active on-chain round is available yet. Start scripts/bot.js after deploying.");
      return;
    }

    setIsPlacing(true);
    try {
      const tx = await contract.placeBet(round.id, isLong, {
        value: ethers.parseEther(DEMO_BET)
      });
      setStatus(`Prediction sent: ${tx.hash}`);
      const receipt = await tx.wait();

      const item = {
        id: `${receipt.hash}-${Date.now()}`,
        roundId: Number(round.id),
        side: isLong ? "LONG" : "SHORT",
        price: market.livePrice,
        hash: receipt.hash,
        time: new Date().toLocaleString()
      };
      setHistory((items) => [item, ...items].slice(0, 12));
      setStatus("Prediction confirmed on Arc Testnet.");
      await refreshRound();
    } catch (error) {
      console.error(error);
      setStatus(error.shortMessage || error.message || "Prediction failed.");
    } finally {
      setIsPlacing(false);
    }
  }

  const handleMarketUpdate = useCallback((nextMarket) => {
    setMarket(nextMarket);
  }, []);

  return (
    <main className="min-h-screen text-slate-100">
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-5 px-4 py-5 sm:px-6 lg:px-8">
        <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <div className="mb-2 inline-flex rounded-full border border-arc-cyan/30 bg-arc-cyan/10 px-3 py-1 text-xs font-semibold uppercase tracking-[0.24em] text-arc-cyan">
              Testnet prediction demo
            </div>
            <h1 className="text-3xl font-semibold text-white sm:text-5xl">Arc BTC 5m Prediction Bot</h1>
            <p className="mt-2 max-w-2xl text-sm text-slate-300">
              Real BTCUSDT market data from Binance. Demo LONG/SHORT predictions settle on Arc Testnet only.
            </p>
          </div>

          <div className="glass-panel rounded-lg p-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                className="rounded-md bg-arc-green px-4 py-2 text-sm font-semibold text-arc-ink hover:bg-emerald-300 disabled:cursor-not-allowed disabled:opacity-60"
                onClick={connectWallet}
                disabled={Boolean(address)}
              >
                {address ? "Wallet connected" : "Connect wallet"}
              </button>
              <button
                className="rounded-md border border-arc-cyan/40 px-4 py-2 text-sm font-semibold text-arc-cyan hover:bg-arc-cyan/10"
                onClick={switchToArc}
              >
                Arc Testnet
              </button>
            </div>
            <div className="mt-2 text-xs text-slate-400">
              <p>User: {address ? formatAddress(address) : "Not connected"}</p>
              <p className={isArc ? "text-arc-green" : "text-arc-amber"}>
                Network: {chainId ? `${chainId}` : "unknown"} {isArc ? "Arc Testnet ready" : "switch required"}
              </p>
            </div>
          </div>
        </header>

        <div className="grid gap-5 xl:grid-cols-[1fr_360px]">
          <BTCChart onMarketUpdate={handleMarketUpdate} />

          <aside className="flex flex-col gap-5">
            <section className="glass-panel rounded-lg p-4">
              <p className="text-xs uppercase tracking-[0.22em] text-arc-cyan">Active round</p>
              <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
                <div className="rounded-md border border-arc-line bg-black/20 p-3">
                  <p className="text-slate-400">Round</p>
                  <p className="font-mono text-xl text-white">{round ? Number(round.id) : "--"}</p>
                </div>
                <div className="rounded-md border border-arc-line bg-black/20 p-3">
                  <p className="text-slate-400">Outcome</p>
                  <p className="font-mono text-xl text-white">{round ? outcomeLabel(round.outcome) : "--"}</p>
                </div>
                <div className="rounded-md border border-arc-line bg-black/20 p-3">
                  <p className="text-slate-400">Start</p>
                  <p className="font-mono text-sm text-white">{formatPriceFromContract(round?.startPrice)}</p>
                </div>
                <div className="rounded-md border border-arc-line bg-black/20 p-3">
                  <p className="text-slate-400">Expiry</p>
                  <p className="font-mono text-sm text-white">
                    {round ? new Date(Number(round.expiryTime) * 1000).toLocaleTimeString() : "--"}
                  </p>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3">
                <button
                  className="rounded-md bg-arc-green px-4 py-4 text-lg font-black text-arc-ink hover:bg-emerald-300 disabled:cursor-not-allowed disabled:opacity-50"
                  disabled={isPlacing}
                  onClick={() => placePrediction(true)}
                >
                  LONG
                </button>
                <button
                  className="rounded-md bg-arc-red px-4 py-4 text-lg font-black text-white hover:bg-rose-400 disabled:cursor-not-allowed disabled:opacity-50"
                  disabled={isPlacing}
                  onClick={() => placePrediction(false)}
                >
                  SHORT
                </button>
              </div>
              <p className="mt-3 text-xs text-slate-400">
                Demo bet: {DEMO_BET} Arc Testnet USDC. This app never trades on a centralized exchange.
              </p>
            </section>

            <section className="glass-panel rounded-lg p-4">
              <p className="text-xs uppercase tracking-[0.22em] text-arc-cyan">User stats</p>
              <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-md bg-black/20 p-3">
                  <p className="font-mono text-xl text-white">{stats ? Number(stats.totalBets) : 0}</p>
                  <p className="text-xs text-slate-400">Bets</p>
                </div>
                <div className="rounded-md bg-black/20 p-3">
                  <p className="font-mono text-xl text-arc-green">{stats ? Number(stats.wins) : 0}</p>
                  <p className="text-xs text-slate-400">Wins</p>
                </div>
                <div className="rounded-md bg-black/20 p-3">
                  <p className="font-mono text-xl text-arc-red">{stats ? Number(stats.losses) : 0}</p>
                  <p className="text-xs text-slate-400">Losses</p>
                </div>
              </div>
              <p className="mt-3 text-xs text-slate-400">
                Volume: {stats ? formatEther(stats.totalValue) : "0"} testnet USDC
              </p>
            </section>

            <section className="glass-panel rounded-lg p-4">
              <p className="text-xs uppercase tracking-[0.22em] text-arc-cyan">Prediction history</p>
              <div className="mt-3 max-h-72 space-y-2 overflow-auto pr-1">
                {history.length === 0 ? (
                  <p className="text-sm text-slate-400">No predictions yet.</p>
                ) : (
                  history.map((item) => (
                    <a
                      className="block rounded-md border border-arc-line bg-black/20 p-3 text-sm hover:border-arc-cyan/60"
                      href={`${ARC_EXPLORER}/tx/${item.hash}`}
                      key={item.id}
                      rel="noreferrer"
                      target="_blank"
                    >
                      <div className="flex items-center justify-between">
                        <span className={item.side === "LONG" ? "font-semibold text-arc-green" : "font-semibold text-arc-red"}>
                          {item.side}
                        </span>
                        <span className="font-mono text-slate-300">#{item.roundId}</span>
                      </div>
                      <p className="mt-1 text-xs text-slate-400">
                        {new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(item.price || 0)} at {item.time}
                      </p>
                    </a>
                  ))
                )}
              </div>
            </section>
          </aside>
        </div>

        <footer className="glass-panel rounded-lg p-4 text-sm text-slate-300">
          <p>{status}</p>
          <p className="mt-1 text-xs text-slate-500">
            Contract: {hasContract ? CONTRACT_ADDRESS : "set VITE_PREDICTION_BOT_ADDRESS"} - Explorer: {ARC_EXPLORER}
          </p>
        </footer>
      </div>
    </main>
  );
}
