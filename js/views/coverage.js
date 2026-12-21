import { api } from "../api.js?v=d3ef37f";
import { h, icon, money, quarterLabel } from "../ui.js?v=d3ef37f";

function exceptions(audit) {
  if (!audit) return null;
  const rows = [...audit.missing.map(row => [row, "누락 후보"]), ...audit.review.map(row =>
    [row, row.receiptDate?.endsWith(row.date) ? "상호 확인" : "날짜 확인"])];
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
      row.entryId ? h("small", {}, "영수증 ", row.receiptDate || "—", " · ", row.receiptMerchant || "상호 미상") : null,
      h("small", {class:"muted"}, row.file))));
}

export function coverageView(data, account) {
  const groups = data.groups.filter(g => !account || g.account === account);
  if (!groups.length) return null;
  return h("section", {class:"card cov-panel"},
    h("div", {class:"card-head"}, h("div", {class:"card-title with-symbol"}, icon("receipt"), "증빙 충족률"),
      h("span", {class:"card-meta"}, quarterLabel(data.period))),
    h("div", {class:"cov-grid"}, groups.map(g => {
      const pct = g.percent;
      const warn = g.shortfall > 0 || g.unknown || (g.audit && (g.audit.missing.length || g.audit.review.length || g.audit.checks.length));
      return h("article", {class:"cov-tile" + (warn ? " cov-warn" : "")},
        h("div", {class:"cov-row"}, h("strong", {}, g.account, " · ", g.person),
          h("b", {}, pct == null ? "기준 미설정" : pct + "%")),
        h("progress", {max:100, value:Math.min(100, pct || 0), "aria-label":g.account + " 증빙 충족률"}),
        h("div", {class:"cov-row cov-meta"}, h("span", {}, g.count, "건 · ", money(g.amount, data.currency)),
          g.target ? h("span", {}, g.basis, " ", money(g.target, data.currency)) : null),
        g.unknown ? h("b", {}, "금액·환율 미확인 ", g.unknown, "건 제외") : null,
        g.shortfall ? h("b", {}, "증빙 부족 ", money(g.shortfall, data.currency)) : null,
        exceptions(g.audit));
    })),
    h("div", {class:"cov-meta"}, "작성 중 포함 · 내역서는 합산 제외 · 부족해도 제출과 결재가 가능합니다."));
}

export function coverageCard(period, {branch, person, account} = {}) {
  if (!/^\d{4}Q[1-4]$/i.test(period)) return null;
  const slot = h("div", { class:"coverage-slot" });
  const query = new URLSearchParams();
  if (branch) query.set("branch", branch);
  if (person) query.set("correspondent", person);
  api.get(`/settlements/${period}/coverage?${query}`).then(data => {
    const card = coverageView(data, account);
    if (card) slot.append(card);
  }).catch(() => slot.append(h("small", {class:"muted"}, "증빙 충족률 조회 실패 · 제출 및 결재 가능")));
  return slot;
}
