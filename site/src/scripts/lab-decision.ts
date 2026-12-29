export function decisionText(score: number, threshold: number, knownMissing: boolean) {
  const roundedScore = score.toFixed(6);
  const roundedThreshold = threshold.toFixed(6);
  const needsMoreDigits = score !== threshold && roundedScore === roundedThreshold;
  const scores = `Closest score ${needsMoreDigits ? score : roundedScore} · Cutoff ${needsMoreDigits ? threshold : roundedThreshold}.`;
  if (score < threshold) return `The top match fell below the cutoff. I found no fact that is close enough. ${scores}`;
  const prefix = knownMissing
    ? "False acceptance. This test question has no supported answer."
    : "Meets the cutoff.";
  return `${prefix} ${scores}`;
}
