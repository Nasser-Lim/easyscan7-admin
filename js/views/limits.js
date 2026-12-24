// 홈과 증빙 업로드에서 같은 반응형 한도 카드를 사용한다.
import { api } from "../api.js?v=bd9a6a7";
import { fxStrip, loadFx } from "../fx.js?v=bd9a6a7";
import { CORP_CARD_NOTE, clear, h, icon, money, sharedAccount, spinner, tip } from "../ui.js?v=bd9a6a7";
import { isDateRange, periodCaption } from "../period.js?v=bd9a6a7";

export function limitsCard(period) {
  const monthly = /^\d{4}-\d{2}$/.test(period);
  const body = h("div", { class: "budget-body" }, h("div", { class: "card-loading" }, spinner(true)));
  const fxBar = fxStrip();
  fxBar.node.classList.add("fx-strip-card");
  const card = h(
    "section",
    { class: "card budget-overview" },
    h("div", { class: "card-head" }, h("div", { class: "card-title" }, isDateRange(period) ? "기간 사용액" : `${monthly ? "월" : "분기"} 한도 현황`,
      tip(isDateRange(period) ? "사용일로 합산한 증빙의 금액입니다." : `한도 초과분은 비적격으로 처리합니다.${monthly ? "\n월 한도 = 분기 한도 ÷ 3" : ""}\n${CORP_CARD_NOTE}`)),
      h("div", { class: "card-meta" }, periodCaption(period)),
      fxBar.node),
    body,
  );
  load(body, period, fxBar);
  return card;
}

const pctOf = (used, limit) => (limit > 0 ? (used / limit) * 100 : 0);
const toneOf = (pct) => (pct > 100 ? "bad" : "ok"); // 정상·초과 두 단계

function usage(pct) {
  const fill = h("span", { class: `meter-fill meter-${toneOf(pct)}` });
  fill.style.width = `${Math.min(pct, 100)}%`;
  return [h("span", { class: `pct pct-${toneOf(pct)}` }, `${pct.toFixed(0)}%`), h("span", { class: "meter", "aria-hidden": "true" }, fill)];
}

function budgetItem(label, data, currency, range, total = false, branch) {
  const pct = pctOf(data.used, data.limit);
  const [percent, meter] = usage(pct);
  const hasLimit = !range && data.limit > 0;
  return h("li", { class: total ? "budget-item budget-total" : "budget-item" },
    h("div", { class: "budget-name" }, h("strong", {}, label),
      !total && sharedAccount(label, branch) ? h("span", { class: "scope-inline" }, icon("home"), "공용") : null,
      hasLimit ? percent : null),
    h("div", { class: "budget-values" },
      h("strong", { "aria-label": "사용액 " + money(data.used, currency) }, money(data.used, currency)),
      !range ? h("span", {}, "한도 ", money(data.limit, currency)) : null),
    hasLimit ? meter : null,
    h("div", { class: "budget-meta" },
      h("span", {}, `${data.count}건`, data.fxCount ? ` · 지역 외 ${data.fxCount}건` : ""),
      data.ineligible > 0 ? h("b", { class: "text-bad" }, `비적격 ${money(data.ineligible, currency)}`) : null));
}

async function load(body, period, fxBar) {
  try {
    const [u, fx] = await Promise.all([api.get(`/limits?period=${encodeURIComponent(period)}`), loadFx()]);
    clear(body);
    const rows = Object.entries(u.accounts || {});
    const range = u.unit === "range";
    const cur = u.currency;
    const fxSkipped = rows.reduce((a, [, s]) => a + (s.fxSkipped || 0), 0);
    // 지국 통화의 환율(뉴욕=원/달러, 베이징=원/위안…)과 합산 기준
    fxBar.paint(fx, [cur], fxSkipped ? `환율 미확인 ${fxSkipped}건 제외` : "");
    if (!rows.length) {
      body.append(h("p", { class: "card-pad muted small" }, "설정된 한도가 없습니다."));
      return;
    }
    const sum = (k) => rows.reduce((a, [, s]) => a + (Number(s[k]) || 0), 0);
    const used = sum("used");
    const limit = sum("limit");
    const inel = sum("ineligible");
    const note = h("p", { class: "limit-note" }, icon("info"), h("span", {}, CORP_CARD_NOTE));
    const totals = { used, limit, ineligible: inel, count: sum("count"), fxCount: sum("fxCount") };
    body.append(h("ul", { class: "budget-grid", "aria-label": range ? "계정별 사용액" : "계정별 사용액과 한도" },
      rows.map(([acc, data]) => budgetItem(acc, data, cur, range, false, u.branchId)),
      rows.length > 1 ? budgetItem("합계", totals, cur, range, true) : null), note);
  } catch {
    clear(body);
    body.append(h("p", { class: "card-pad muted small" }, "한도 정보를 불러오지 못했습니다."));
  }
}
