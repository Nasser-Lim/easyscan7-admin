import { api } from "../api.js?v=99b07e8";
import { h, icon, money, quarterLabel } from "../ui.js?v=99b07e8";

function exceptions(audit) {
  if (!audit) return null;
  const rows = [...audit.missing.map(row => [row, row.reason === "ambiguous" ? "연결 후보 중복" : "누락 후보"]), ...audit.review.map(row =>
    [row, row.differences?.includes("amount") ? "금액 차이 확인"
      : row.receiptDate?.endsWith(row.date) ? "상호 확인" : "날짜 확인"])];
  const sums = new Map();
  for (const row of audit.missing) sums.set(row.currency, (sums.get(row.currency) || 0) + row.amount);
  return h("details", { class: "cov-list" },
    h("summary", {}, "세부내역 ", audit.active, "건 · ",
      rows.length ? h("b", {}, "누락 후보 ", audit.missing.length, " · 확인 ", audit.review.length) : "대조 완료",
      audit.checks.length ? " · 합계 확인" : ""),
    h("div", {class:"cov-meta"}, "일치 ", audit.matched, "건 · 취소 제외 ", audit.cancelled, "건"),
    audit.checks.map(text => h("b", {}, text)),
    sums.size ? h("strong", {}, "누락 후보 ", [...sums].map(([cur, total]) => money(total, cur)).join(" · ")) : null,
    rows.map(([row, reason]) => h("div", {class:"cov-line"},
      h("small", {}, reason, " · ", row.page, "쪽 ", row.number, "번 · ", row.date || "일자 미상"),
      h("strong", {}, money(row.amount, row.currency)),
      h("span", {}, row.merchant || "상호 미상"),
      row.entryId ? h("small", {}, "영수증 ", row.receiptDate || "—", " · ", row.receiptMerchant || "상호 미상",
        row.receiptAmount != null ? " · " + money(row.receiptAmount, row.receiptCurrency || row.currency) : null) : null,
      h("small", {class:"muted"}, row.file))));
}

export function coverageView(data, account) {
  // 한도 사용률은 한도 카드에서만 표시한다. 여기에는 대조 결과와 경고만 남긴다.
  const groups = (data.groups || []).filter(g => (!account || g.account === account)
    && (g.audit || g.unknown || (g.count && g.shortfall > 0)));
  if (!groups.length) return null;
  const missing = groups.reduce((n, g) => n + (g.audit?.missing.length || 0), 0);
  const review = groups.reduce((n, g) => n + (g.audit?.review.length || 0), 0);
  const labels = [
    missing && `누락 후보 ${missing}건`,
    review && `대조 확인 ${review}건`,
    groups.some(g => g.audit?.checks.length) && "합계 확인",
    groups.some(g => g.unknown) && "금액·환율 확인",
    groups.some(g => g.shortfall > 0) && "증빙 부족",
  ].filter(Boolean);
  return h("details", { class: "cov-panel" },
    h("summary", {}, icon("receipt"), "증빙 대조", h("span", { class: "cov-meta" }, quarterLabel(data.period)),
      labels.length ? h("b", {}, labels.join(" · ")) : "대조 완료",
      icon("chevron", "ic cov-toggle")),
    groups.map(g => h("div", { class: "cov-item" },
      h("strong", {}, g.account, " · ", g.person),
      g.unknown ? h("span", {}, "금액·환율 미확인 ", g.unknown, "건 제외") : null,
      g.shortfall > 0 ? h("span", {}, g.basis, " 대비 증빙 부족 ", money(g.shortfall, data.currency)) : null,
      exceptions(g.audit))),
    h("div", { class: "cov-meta" }, "작성 중인 증빙도 포함합니다. 증빙이 부족해도 제출과 결재가 가능합니다."));
}

export function coverageCard(period, {branch, person, account, onData} = {}) {
  if (!/^\d{4}Q[1-4]$/i.test(period)) return null;
  const slot = h("div", { class:"coverage-slot" });
  const query = new URLSearchParams();
  if (branch) query.set("branch", branch);
  if (person) query.set("correspondent", person);
  api.get(`/settlements/${period}/coverage?${query}`).then(data => {
    onData?.(data);
    const card = coverageView(data, account);
    if (card) slot.append(card);
  }).catch(() => slot.append(h("small", {class:"muted"}, "증빙 대조 결과를 불러오지 못했습니다. 제출과 결재는 가능합니다.")));
  return slot;
}
