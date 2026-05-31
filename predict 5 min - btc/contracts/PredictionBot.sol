// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

contract PredictionBot {
    enum Outcome {
        Pending,
        Long,
        Short,
        Draw
    }

    struct Round {
        uint256 id;
        uint256 startPrice;
        uint256 finalPrice;
        uint256 expiryTime;
        bool resolved;
        Outcome outcome;
        uint256 longCount;
        uint256 shortCount;
        uint256 totalValue;
    }

    struct Bet {
        bool exists;
        bool isLong;
        uint256 value;
        bool won;
        bool draw;
        bool resolved;
        bool claimed;
    }

    struct UserStats {
        uint256 totalBets;
        uint256 wins;
        uint256 losses;
        uint256 draws;
        uint256 longBets;
        uint256 shortBets;
        uint256 totalValue;
    }

    address public owner;
    uint256 public minBet;
    uint256 public currentRoundId;
    uint256 public constant MAX_PLAYERS_PER_ROUND = 500;

    mapping(uint256 => Round) private rounds;
    mapping(uint256 => mapping(address => Bet)) public bets;
    mapping(uint256 => address[]) private roundPlayers;
    mapping(address => UserStats) private userStats;

    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
    event MinBetUpdated(uint256 minBet);
    event RoundCreated(uint256 indexed roundId, uint256 startPrice, uint256 expiryTime);
    event BetPlaced(uint256 indexed roundId, address indexed user, bool isLong, uint256 value);
    event RoundResolved(uint256 indexed roundId, uint256 finalPrice, Outcome outcome);
    event RewardClaimed(uint256 indexed roundId, address indexed user, uint256 amount);
    event EmergencyWithdraw(address indexed owner, uint256 amount);

    modifier onlyOwner() {
        require(msg.sender == owner, "Only owner");
        _;
    }

    constructor(uint256 _minBet) {
        owner = msg.sender;
        minBet = _minBet;

        emit OwnershipTransferred(address(0), msg.sender);
    }

    function transferOwnership(address newOwner) external onlyOwner {
        require(newOwner != address(0), "Zero address");

        address previousOwner = owner;
        owner = newOwner;

        emit OwnershipTransferred(previousOwner, newOwner);
    }

    function setMinBet(uint256 _minBet) external onlyOwner {
        minBet = _minBet;

        emit MinBetUpdated(_minBet);
    }

    function createRound(uint256 startPrice, uint256 expiryTime) external onlyOwner {
        require(startPrice > 0, "Bad price");
        require(expiryTime > block.timestamp, "Expiry must be future");
        require(currentRoundId == 0 || rounds[currentRoundId].resolved, "Active round exists");

        currentRoundId += 1;

        rounds[currentRoundId] = Round({
            id: currentRoundId,
            startPrice: startPrice,
            finalPrice: 0,
            expiryTime: expiryTime,
            resolved: false,
            outcome: Outcome.Pending,
            longCount: 0,
            shortCount: 0,
            totalValue: 0
        });

        emit RoundCreated(currentRoundId, startPrice, expiryTime);
    }

    function placeBet(uint256 roundId, bool isLong) external payable {
        Round storage round = rounds[roundId];

        require(round.id != 0, "Round missing");
        require(!round.resolved, "Round resolved");
        require(block.timestamp < round.expiryTime, "Round expired");
        require(!bets[roundId][msg.sender].exists, "Already bet");
        require(msg.value >= minBet, "Bet below minimum");
        require(roundPlayers[roundId].length < MAX_PLAYERS_PER_ROUND, "Round full");

        bets[roundId][msg.sender] = Bet({
            exists: true,
            isLong: isLong,
            value: msg.value,
            won: false,
            draw: false,
            resolved: false,
            claimed: false
        });

        roundPlayers[roundId].push(msg.sender);
        round.totalValue += msg.value;

        UserStats storage stats = userStats[msg.sender];
        stats.totalBets += 1;
        stats.totalValue += msg.value;

        if (isLong) {
            round.longCount += 1;
            stats.longBets += 1;
        } else {
            round.shortCount += 1;
            stats.shortBets += 1;
        }

        emit BetPlaced(roundId, msg.sender, isLong, msg.value);
    }

    function resolveRound(uint256 roundId, uint256 finalPrice) external onlyOwner {
        Round storage round = rounds[roundId];

        require(round.id != 0, "Round missing");
        require(!round.resolved, "Already resolved");
        require(block.timestamp >= round.expiryTime, "Not expired");
        require(finalPrice > 0, "Bad price");

        Outcome outcome;
        if (finalPrice > round.startPrice) {
            outcome = Outcome.Long;
        } else if (finalPrice < round.startPrice) {
            outcome = Outcome.Short;
        } else {
            outcome = Outcome.Draw;
        }

        round.finalPrice = finalPrice;
        round.resolved = true;
        round.outcome = outcome;

        address[] storage players = roundPlayers[roundId];
        for (uint256 i = 0; i < players.length; i += 1) {
            address player = players[i];
            Bet storage bet = bets[roundId][player];

            if (bet.resolved) {
                continue;
            }

            bet.resolved = true;

            if (outcome == Outcome.Draw) {
                bet.draw = true;
                userStats[player].draws += 1;
            } else if ((outcome == Outcome.Long && bet.isLong) || (outcome == Outcome.Short && !bet.isLong)) {
                bet.won = true;
                userStats[player].wins += 1;
            } else {
                userStats[player].losses += 1;
            }
        }

        emit RoundResolved(roundId, finalPrice, outcome);
    }

    function claim(uint256 roundId) external {
        Round storage round = rounds[roundId];
        Bet storage bet = bets[roundId][msg.sender];

        require(round.id != 0, "Round missing");
        require(round.resolved, "Round not resolved");
        require(bet.exists, "No bet");
        require(bet.resolved, "Bet not resolved");
        require(!bet.claimed, "Already claimed");

        uint256 payout;
        if (bet.draw) {
            payout = bet.value;
        } else if (bet.won) {
            payout = bet.value * 2;
        } else {
            revert("No reward");
        }

        require(address(this).balance >= payout, "Insufficient balance");

        bet.claimed = true;

        (bool sent, ) = payable(msg.sender).call{value: payout}("");
        require(sent, "Claim failed");

        emit RewardClaimed(roundId, msg.sender, payout);
    }

    function emergencyWithdraw(uint256 amount) external onlyOwner {
        require(amount > 0, "Amount must be positive");
        require(address(this).balance >= amount, "Insufficient balance");

        (bool sent, ) = payable(owner).call{value: amount}("");
        require(sent, "Withdraw failed");

        emit EmergencyWithdraw(owner, amount);
    }

    function getRound(uint256 roundId) external view returns (Round memory) {
        return rounds[roundId];
    }

    function getUserStats(address user) external view returns (UserStats memory) {
        return userStats[user];
    }

    function getRoundPlayers(uint256 roundId) external view returns (address[] memory) {
        return roundPlayers[roundId];
    }
}
