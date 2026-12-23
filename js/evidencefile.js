// 저장·선택·결재 단위는 개별 거래다. 파일 표시는 필터가 끝난 거래로만 만든다.
import { chip, h, icon, isCoreAccount, money, statusChip } from "./ui.js?v=06f8e68";
import { reviewCounts } from "./reviewreason.js?v=06f8e68";

export function fileGroups(entries, scope = entries) {
  return groupRows(entries, scope, null);
}

// 증빙 목록에서만 실비를 계정으로 합친다. 업로드 결과는 원본 파일 단위를 유지한다.
export function entryGroups(entries, scope, periodOf) {
  return groupRows(entries, scope, periodOf);
}

function groupRows(entries, scope, periodOf) {
  const groups = new Map();
  const sizes = new Map();
  const expense = e => periodOf && e.account?.trim() && !isCoreAccount(e.account.trim());
  const keyOf = e => {
    if (isCoreAccount(e.account?.trim())) return Symbol();
    if (expense(e)) return JSON.stringify(["expense", e.branchId, periodOf(e), e.account.trim()]);
    const key = e.sources?.[0]?.uploadId || e.uploadIds?.[0];
    return key ? JSON.stringify([e.branchId, key]) : Symbol();
  };
  if (scope !== entries) for (const entry of scope) {
    const id = keyOf(entry);
    sizes.set(id, (sizes.get(id) || 0) + 1);
  }
  for (const entry of entries) {
    const src = entry.sources?.[0];
    // 구버전에서 여러 파일에 걸쳐 병합한 건도 첫 출처에 한 번만 표시한다.
    const id = keyOf(entry);
    if (!groups.has(id)) groups.set(id, expense(entry)
      ? {id, name:entry.account.trim(), kind:"expense", period:periodOf(entry), branch:entry.branchId, rows:[]}
      : {id, name:src?.fileName || entry.fileNames?.[0] || "증빙", kind:"file", rows:[]});
    groups.get(id).rows.push(entry);
  }
  return [...groups.values()].map(g => ({...g, size: sizes.get(g.id) || g.rows.length}));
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

export function fileHeading(group, {partial = false, filtered = false, bundle = false, location} = {}) {
  const {rows, name} = group;
  const current = rows.filter(e => e.status !== "deleted");
  const { sums, missing } = totals(current);
  const review = current.filter(e => e.status === "flagged").length;
  const accounts = [...new Set(current.map(e => e.account).filter(Boolean))];
  const people = new Set(current.flatMap(e => (e.settlementEvidence?.payroll_components || []).map(p => p.payee || e.settlementEvidence.payee)).filter(Boolean));
  current.forEach(e => e.settlementEvidence?.beneficiaries?.forEach(name => people.add(name)));
  const states = new Set(current.map(e => e.status));
  return [
    bundle ? h("span", {class:"bundle-tag"}, location ? [icon(expenseIcon(name)), "실비"] : [icon("layers"), "파일"],
      h("b", {}, group.size > current.length ? `${group.size}건 중 ${current.length}건` : `${current.length}건`))
      : icon(/\.pdf$/i.test(name) ? "pdf" : "image", "ic ef-type"),
    h("span", {class: "ef-name"}, h("strong", {title: name}, name),
      h("span", {class: "ef-meta"}, location || accounts.join(" · "), bundle ? null : [icon("receipt"), `${current.length}건`],
        people.size ? [icon("user"), `${people.size}명`] : null,
        bundle ? reviewCounts(current) : null,
        partial ? chip("일부 누락", "warn") : null, missing ? chip(`금액 미확인 ${missing}`, "warn") : null,
        group.kind === "expense" ? null : states.size === 1 ? statusChip(current[0].status) : review ? chip(`검토 ${review}`, "warn") : null)),
    h("span", {class: "ef-total"}, h("small", {}, filtered ? "조회 소계" : partial || missing ? "판독 소계" : location ? "계정 합계" : "증빙 합계"),
      sums.length ? sums.map(([c, n]) => h("b", {}, money(n, c))) : "—"),
    icon("chevron", "ic ef-arrow"),
  ];
}

const KINDS = {salary: "급여", tax: "사회보험·세금", fee: "수수료", overtime: "시간외", bonus: "상여"};
// 계정별로 정산서의 지급대상·사용기간·근거가 뜻하는 내용을 표시한다.
const layouts = [
  [/급여|시간외|상여/, "user", "급여 명세", "수령인", "근무 기간", "지급일"],
  [/보험|의료비|교통비지원/, "shield", "보험·복리후생", "지급 대상", "지원 기간", "납부일"],
  [/임차|사택|체재비/, "home", "임차·체재", "수령인", "적용 기간", "지급일"],
  [/통신수신/, "list", "구독 서비스", "서비스", "구독 기간", "결제일"],
  [/통신/, "pin", "통신 요금", "통신사", "청구 기간", "납부일"],
  [/차량|주차|통행/, "pin", "차량 실비", "이용처", "이용 기간", "거래일"],
  [/출장|항공/, "send", "출장·항공", "이용처", "여행 기간", "결제일"],
  [/세금|연납|수수료/, "receipt", "세금·공과금", "납부처", "부과 기간", "납부일"],
  [/.*/, "file", "실비 내역", "지급 대상", "적용 기간", "사용일"],
];

export function expenseIcon(account) {
  return layouts.find(([pattern]) => pattern.test(account))[1];
}

export function expenseFacts(entry) {
  const meta = entry.settlementEvidence || {};
  const parts = meta.payroll_components || [];
  const sum = parts.reduce((n, p) => n + Math.round(p.net_amount * 100), 0);
  const primary = meta.payee || entry.merchantKo || entry.merchant;
  const pages = [...new Set((entry.sources || []).map(s => s.page).filter(Boolean))];
  const [, mark, title, party, period, date] = layouts.find(([pattern]) => pattern.test(entry.account));
  const fact = (label, value) => value ? h("div", {}, h("dt", {}, label), h("dd", {}, value)) : null;
  const pending = entry.paymentPending;
  return h("section", {class: "ef-facts"},
    h("header", {}, icon(mark), h("strong", {}, title), pending ? chip("결제 대기", "warn") : null,
      pages.length ? h("small", {}, icon("file"), pages.join("·") + "쪽") : null),
    h("dl", {class:"ef-grid"},
      fact(party, primary || "확인 필요"), fact(pending ? "거래일" : date, entry.txnDate || "확인 필요"),
      fact(period, meta.service_period), fact("사용처", {office:"사무실",housing:"사택"}[meta.site]),
      fact("거래 번호", entry.orderNumber),
      fact("발행처", entry.merchant && entry.merchant !== primary && !meta.beneficiaries?.includes(primary) ? entry.merchant : null)),
    meta.basis ? h("div", {class:"ef-basis"}, icon("receipt"), meta.basis) : null,
    meta.payroll_replaced ? chip("대체 명세서 · 지급 확인", "warn") : null,
    parts.length ? [
      h("div", {class:"ef-bar", "aria-hidden":"true"}, parts.map(p => h("i", {class:"ef-" + p.kind, style:{flexGrow: String(Math.max(0,p.net_amount))}}))),
      h("div", {class:"ef-components"}, parts.map(p => h("div", {}, h("i", {class:"ef-" + p.kind}),
        h("span", {}, [p.payee !== primary && p.payee, KINDS[p.kind] || p.kind].filter(Boolean).join(" · ")), h("b", {}, money(p.net_amount, entry.currency))))),
      sum !== Math.round(entry.amount * 100) ? chip("항목 합계 확인", "warn") : null,
    ] : null);
}
