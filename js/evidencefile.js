// 저장·선택·결재 단위는 개별 거래다. 파일 표시는 필터가 끝난 거래로만 만든다.
import { chip, h, icon, money, statusChip } from "./ui.js?v=f39585e";

export function fileGroups(entries) {
  const groups = new Map();
  for (const entry of entries) {
    const src = entry.sources?.[0];
    const key = src?.uploadId || entry.uploadIds?.[0];
    // 구버전에서 여러 파일에 걸쳐 병합한 건도 첫 출처에 한 번만 표시한다.
    const id = key ? JSON.stringify([entry.branchId, key]) : Symbol();
    if (!groups.has(id)) groups.set(id, { id, name: src?.fileName || entry.fileNames?.[0] || "증빙", rows: [] });
    groups.get(id).rows.push(entry);
  }
  return [...groups.values()];
}

export function totals(rows) {
  const minor = new Map();
  let missing = 0;
  for (const { amount, currency, status } of rows) {
    if (status === "deleted") continue;
    if (!currency || !Number.isFinite(amount)) { missing++; continue; }
    minor.set(currency, (minor.get(currency) || 0) + Math.round(amount * 100));
  }
  return { sums: [...minor].map(([currency, cents]) => [currency, cents / 100]), missing };
}

export function fileHeading(group, {partial = false, filtered = false} = {}) {
  const {rows, name} = group;
  const current = rows.filter(e => e.status !== "deleted");
  const { sums, missing } = totals(current);
  const review = current.filter(e => e.status === "flagged").length;
  const accounts = [...new Set(current.map(e => e.account).filter(Boolean))];
  const people = new Set(current.flatMap(e => (e.settlementEvidence?.payroll_components || []).map(p => p.payee || e.settlementEvidence.payee)).filter(Boolean));
  const states = new Set(current.map(e => e.status));
  return [
    icon(/\.pdf$/i.test(name) ? "pdf" : "image", "ic ef-type"),
    h("span", {class: "ef-name"}, h("strong", {title: name}, name),
      h("span", {class: "ef-meta"}, accounts.join(" · "), icon("receipt"), `${current.length}건`,
        people.size ? [icon("user"), `${people.size}명`] : null,
        partial ? chip("일부 누락", "warn") : null, missing ? chip(`금액 미확인 ${missing}`, "warn") : null,
        states.size === 1 ? statusChip(current[0].status) : review ? chip(`검토 ${review}`, "warn") : null)),
    h("span", {class: "ef-total"}, h("small", {}, filtered ? "조회 소계" : partial || missing ? "판독 소계" : "증빙 합계"),
      sums.length ? sums.map(([c, n]) => h("b", {}, money(n, c))) : "—"),
    icon("chevron", "ic ef-arrow"),
  ];
}

const KINDS = {salary: "급여", tax: "사회보험·세금", fee: "수수료", overtime: "시간외", bonus: "상여"};
export function expenseFacts(entry) {
  const meta = entry.settlementEvidence || {};
  const parts = meta.payroll_components || [];
  const sum = parts.reduce((n, p) => n + Math.round(p.net_amount * 100), 0);
  const primary = meta.payee || entry.merchantKo || entry.merchant;
  const pages = [...new Set((entry.sources || []).map(s => s.page).filter(Boolean))];
  return h("section", {class: "ef-facts"},
    h("div", {class: "ef-meta"}, icon("user"), h("strong", {}, primary || "지급대상 확인"),
      meta.service_period ? [icon("clock"), meta.service_period] : null,
      pages.length ? [icon("file"), pages.join("·") + "쪽"] : null),
    meta.basis ? h("div", {class:"ef-basis"}, meta.basis) : null,
    parts.length ? [
      h("div", {class:"ef-bar", "aria-hidden":"true"}, parts.map(p => h("i", {class:"ef-" + p.kind, style:{flexGrow: String(Math.max(0,p.net_amount))}}))),
      h("div", {class:"ef-components"}, parts.map(p => h("div", {}, h("i", {class:"ef-" + p.kind}),
        h("span", {}, [p.payee !== primary && p.payee, KINDS[p.kind] || p.kind].filter(Boolean).join(" · ")), h("b", {}, money(p.net_amount, entry.currency))))),
      sum !== Math.round(entry.amount * 100) ? chip("항목 합계 확인", "warn") : null,
    ] : null);
}
