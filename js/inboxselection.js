const AI_HOLD = new Set(["uncertain", "error"]);

export function bulkExclusion(e) {
  if (e.ineligibleAmount > 0) return "한도 초과";
  if (e.aiGate?.stale || AI_HOLD.has(e.aiGate?.verdict)) return "AI 판단 보류";
  return "";
}
