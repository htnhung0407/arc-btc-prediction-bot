const hre = require("hardhat");

async function main() {
  const [deployer] = await hre.ethers.getSigners();
  if (!deployer) {
    throw new Error("No deployer wallet found. Set PRIVATE_KEY in .env before deploying to Arc Testnet.");
  }

  const minBet = hre.ethers.parseEther("0.01");
  const PredictionBot = await hre.ethers.getContractFactory("PredictionBot");
  const bot = await PredictionBot.deploy(minBet);

  await bot.waitForDeployment();

  console.log("PredictionBot deployed to:", await bot.getAddress());
  console.log("Deployer:", deployer.address);
  console.log("Network:", hre.network.name);
  console.log("Minimum demo bet:", hre.ethers.formatEther(minBet), "Arc Testnet USDC");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
