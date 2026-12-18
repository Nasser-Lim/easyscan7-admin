// AI 1차 적격 검증(gate) 표시 — 증빙 상세 패널, 목록용 작은 표식.
// 판정은 서버(services/ai_gate.py)가 한다: 업로드 직후 사전 판정, 제출할 때 최종 판정(위반이면 자동 반려, 소명하면 사람 결재로).
import { AI_VERDICT, aiKey, chip, dateTime, h, icon, policyVer } from "./ui.js?v=d44e869";

// 결재함은 모든 판정을, 업로드 목록은 확인이 필요한 판정을 표시한다.
export function aiGateMark(gate, { all = false } = {}) {
  const k = aiKey(gate);
  const verdict = AI_VERDICT[k];
  if (!all && (!verdict || k === "pass" || k === "skipped")) return null;
  return h("div", { class: `ai-mark ai-${verdict?.tone || "muted"}` }, icon(k === "pass" ? "check" : "shield"),
    verdict?.label || "미판정", gate?.stale ? h("small", { class: "ai-mark-note" }, "재검증 예정") : null);
}

// 증빙 상세 맨 위 패널. audience: "staff" | "reviewer"
export function aiGatePanel(gate, audience) {
  const k = aiKey(gate);
  if (!k) return null;
  const v = AI_VERDICT[k];
  const lead = {
    pass: "",
    fail: audience === "staff"
      ? "내용을 수정하거나 제출 시 소명을 적어 주세요."
      : "AI 가 정책 위반으로 판단한 증빙입니다.",
    override: audience === "staff"
      ? "소명을 제출했습니다. 결재자 확인 대기 중입니다."
      : "아래 지국 소명을 확인해 주세요.",
    uncertain: "판단 근거가 부족합니다. 원본을 확인해 주세요.",
    skipped: "정책 미설정 · 원본 확인 필요",
    error: "검증 실패 · 원본 확인 필요",
  }[k];
  return h(
    "section",
    { class: `ai-panel ai-panel-${v.tone}` },
    h("div", { class: "ai-panel-head" }, icon("shield"), h("b", {}, "AI 정책 검증"), chip(v.label.replace(/^AI /, ""), v.tone), gate.stale ? h("span", { class: "muted small" }, "내용이 바뀌어 제출할 때 다시 검증합니다") : null),
    lead ? h("p", { class: "ai-panel-lead" }, lead) : null,
    gate.summary && k !== "skipped" ? h("p", { class: "ai-panel-sum" }, gate.summary) : null,
    gate.violations?.length
      ? h("ul", { class: "ai-viol" }, gate.violations.map((x) => h("li", {}, h("span", { class: "ai-viol-rule" }, x.rule), h("span", { class: "ai-viol-why" }, x.reason))))
      : null,
    gate.override ? h("div", { class: "ai-override" }, h("b", {}, "지국 소명"), h("span", {}, gate.override.justification), h("span", { class: "muted small" }, `${gate.override.by || ""} · ${dateTime(gate.override.at)}`)) : null,
    h("div", { class: "ai-panel-foot muted small" }, `정책 ${policyVer(gate.policyVersion ?? "-")} · ${dateTime(gate.checkedAt)} 판정`),
  );
}
