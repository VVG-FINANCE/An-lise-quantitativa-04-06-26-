import { computeExpertVotes, type ExpertVoteList } from "./expertSystem";

export interface ConsensusResult {
  direction: "long" | "short" | "neutral";
  weightedSignal: number;
  consensusStrength: number;
  disagreementIndex: number;
  dominantExpert: string;
  quorumReached: boolean;
  timestamp: number;
}

export function computeConsensus(voteList?: ExpertVoteList): ConsensusResult {
  const list = voteList ?? computeExpertVotes();
  const { votes } = list;
  const now = Date.now();

  if (votes.length === 0) {
    return {
      direction: "neutral",
      weightedSignal: 0,
      consensusStrength: 0,
      disagreementIndex: 1,
      dominantExpert: "none",
      quorumReached: false,
      timestamp: now,
    };
  }

  const totalWeight = votes.reduce((sum, v) => sum + v.weight, 0);
  const weightedSignal =
    totalWeight > 0
      ? votes.reduce((sum, v) => sum + v.signal * v.weight, 0) / totalWeight
      : 0;

  const direction: "long" | "short" | "neutral" =
    weightedSignal > 0.1 ? "long" : weightedSignal < -0.1 ? "short" : "neutral";

  const signalVariance =
    votes.reduce((sum, v) => sum + (v.signal - weightedSignal) ** 2 * v.weight, 0) / totalWeight;
  const disagreementIndex = Math.min(1, Math.sqrt(signalVariance));
  const consensusStrength = Math.max(0, 1 - disagreementIndex);

  let dominantExpert = "none";
  let maxContrib = 0;
  for (const v of votes) {
    const contrib = Math.abs(v.signal) * v.weight;
    if (contrib > maxContrib) {
      maxContrib = contrib;
      dominantExpert = v.expertName;
    }
  }

  // Quorum is only meaningful when a directional consensus exists.
  // When direction = "neutral", counting neutral votes as "agreeing" would reproduce
  // the original C-3 bug (counting non-directional votes to inflate quorumReached).
  const agreeingCount =
    direction !== "neutral"
      ? votes.filter((v) => v.direction === direction).length
      : 0;
  const quorumReached =
    direction !== "neutral" && agreeingCount >= Math.ceil(votes.length * 0.5);

  // STRICT_QUORUM_MODE: when quorum is not reached, direction is forced to NEUTRAL.
  // This prevents weak/split signals from triggering trades.
  const finalDirection: "long" | "short" | "neutral" =
    !quorumReached ? "neutral" : direction;

  return {
    direction: finalDirection,
    weightedSignal: Math.max(-1, Math.min(1, weightedSignal)),
    consensusStrength,
    disagreementIndex,
    dominantExpert,
    quorumReached,
    timestamp: now,
  };
}
