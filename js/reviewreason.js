import { h, icon } from "./ui.js?v=0c8d29e";
import { automaticReview } from "./reviewrules.js?v=0c8d29e";

const kinds = {
  source: { label: "원본 판독 오류", short: "판독 오류", icon: "scanReview", action: "원본과 판독한 금액·날짜를 대조해 주세요." },
  ledger: { label: "장부 불일치", short: "장부 불일치", icon: "ledgerReview", action: "원본과 장부에서 서로 다른 항목을 확인해 주세요." },
  accounting: { label: "회계 담당자 판단 필요", short: "회계 판단", icon: "user", action: "정산 기준을 회계 담당자와 확인해 주세요." },
};

// 목록에는 상세 검증 규칙이 없으므로 두 화면에 공통으로 제공되는 필드만 사용한다.
export function reviewReason(e) {
  const saved = e.reviewReason;
  if (e.status === "flagged" && saved && Object.hasOwn(kinds, saved.kind) && saved.detail && saved.action &&
      Object.entries(saved.basis || {}).every(([field, value]) => (e[field] ?? null) === value)) {
    return { ...kinds[saved.kind], kind: saved.kind, detail: saved.detail, action: saved.action, confirmed:true };
  }
  const result = automaticReview(e);
  const deep = e.deepReview;
  if (["draft", "filed", "flagged"].includes(e.status) && !e.statementIssue &&
      deep?.basis && Object.hasOwn(kinds, deep.kind) && deep.detail && deep.action &&
      Object.entries(deep.basis).every(([key, value]) => (e[key] ?? null) === value)) {
    return { ...kinds[deep.kind], kind: deep.kind, detail: deep.detail, action: deep.action,
      method: deep.rule ? "심층 검증 · 자체 대조" : "Gemini 심층 검증" };
  }
  return result && { ...kinds[result.kind], ...result };
}

function badge(reason, count, filter) {
  const active = filter?.active === reason.kind;
  return h(filter ? "button" : "span", {class: "review-tag review-" + reason.kind,
    ...(filter ? {type:"button", "aria-pressed":String(active), "data-kind":reason.kind,
      onclick:() => filter.select(active ? "" : reason.kind, reason.kind)} : {}),
    title: [reason.label, reason.detail].filter(Boolean).join(" · "),
    "aria-label": reason.label + (count != null ? " " + count + "건" : "")},
    icon(reason.icon), reason.short, count != null ? h("b", {}, count + "건") : null,
    active ? icon("x") : null);
}
export function reviewBadge(e) {
  const reason = reviewReason(e);
  return reason && badge(reason);
}
export function reviewCounts(rows, filter) {
  const counts = new Map();
  for (const e of rows) {
    const r = reviewReason(e);
    if (r) counts.set(r.kind, (counts.get(r.kind) || 0) + 1);
  }
  if (filter?.active && !counts.has(filter.active)) counts.set(filter.active, 0);
  return counts.size ? h("span", {class: "review-counts"}, Object.keys(kinds).filter(k => counts.has(k))
    .map(k => badge({ ...kinds[k], kind: k }, counts.get(k), filter))) : null;
}
export function reviewPanel(reason) {
  if (!reason) return null;
  return h("section", {class:"review-panel review-" + reason.kind, "aria-label":"검토 사유"},
    icon(reason.icon, "ic review-symbol"),
    h("div", {}, h("strong", {}, reason.label, reason.confirmed ? "" : " · " + (reason.method || "자동 점검")), reason.detail ? h("p", {}, reason.detail) : null,
      h("div", {class:"review-next"}, icon("chevron"), reason.action)));
}
