// 본사 홈 — 시범 지국의 증빙 및 한도 현황.
import { api } from "../api.js?v=345be06";
import { branchFlag, branchIcon } from "../branchicons.js?v=345be06";
import { compact, gauge, limitBar, toneOfPct } from "../charts.js?v=345be06";
import { getPeriod, isDateRange, periodCaption, periodControls, savedDateRange } from "../period.js?v=345be06";
import { ACCOUNTS, BRANCH, branchCorrespondents, clear, errorText, h, icon, money, spinner } from "../ui.js?v=345be06";
import { pageHeader } from "./shell.js?v=345be06";

export const LIVE_BRANCHES = Object.keys(BRANCH);

const ACC_CLS = { 취재비: "seg-a", 경상비: "seg-b", 차량유지비: "seg-c" };

export function renderDashboard(el) {
  draw(el, savedDateRange() || getPeriod());
}

function draw(el, quarter) {
  clear(el);
  const again = () => draw(el, quarter);
  // 지국마다 묶고, 그 안에 특파원 카드 — 한도는 특파원마다 따로 적용된다(2026-12-04)
  const groups = LIVE_BRANCHES.map((id) => {
    const roster = branchCorrespondents(id);
    const people = [{id: "shared", name: "지국 공용"}, ...roster];
    const grid = h("div", { class: "branch-grid" }, h("div", { class: "card-loading" }, spinner()));
    const section = h("section", { class: "branch-group", "aria-labelledby": `home-branch-${id}` },
      h("h2", { class: "branch-group-head branch-name", id: `home-branch-${id}` }, branchFlag(id), `${BRANCH[id]}지국`,
        h("span", { class: "muted" }, `공용 · 특파원 ${roster.length}명`)),
      grid);
    return { id, people, grid, section };
  });
  el.append(
    pageHeader({
      crumbs: ["본사"],
      title: "홈",
      help: "경상비는 지국 공용, 취재비·차량유지비는 개인별 한도입니다. 법인카드 사용분은 미포함된 참고 현황입니다.",
      actions: [periodControls(quarter, (next) => draw(el, next), { all: false }), h("button", { class: "btn btn-ghost", type: "button", onclick: again }, icon("refresh"), h("span", {}, "새로고침"))],
    }),
    ...groups.map((g) => g.section),
  );

  for (const g of groups) {
    Promise.all(g.people.map(async ({ id: cid, name: person }) => {
      try {
        const u = await api.get(`/limits?period=${encodeURIComponent(quarter)}&branch=${g.id}&correspondent=${cid}`);
        return { id: g.id, name: BRANCH[g.id], person, shared: cid === "shared", range: u.unit === "range", currency: u.currency, accounts: u.accounts || {} };
      } catch (e) {
        return { id: g.id, name: BRANCH[g.id], person, error: errorText(e) };
      }
    })).then((cards) => clear(g.grid).append(...cards.map(branchCard)));
  }
}

function branchCard(b) {
  const head = h("div", { class: "card-head bc-head" },
    h("div", { class: "bc-title" }, h("span", { class: "bc-icon" }, branchIcon(b.id)),
      h("div", {}, h("h3", { class: "card-title branch-name" }, b.shared ? "지국 공용" : `${b.person} 특파원`),
        h("div", { class: "bc-sub" }, `${b.name}지국 · ${b.currency || "USD"}`))));
  if (b.error) return h("section", { class: "card branch-card" }, head, h("p", { class: "card-error" }, b.error));

  if (b.range) {
    return h("section", { class: "card branch-card" }, head,
      h("ul", { class: "lb-list range-usage" }, ACCOUNTS.filter((a) => b.shared ? a === "경상비" : a !== "경상비").map((account) => {
        const usage = b.accounts[account] || {};
        return h("li", { class: "lb-head" }, h("span", {}, account),
          h("strong", { class: "num" }, money(usage.used || 0, b.currency)));
      })));
  }
  const rows = ACCOUNTS.filter((a) => b.shared ? a === "경상비" : a !== "경상비").map((acc) => [acc, b.accounts[acc]]).filter(([, v]) => v && v.limit > 0);
  const used = rows.reduce((a, [, v]) => a + (Number(v.used) || 0), 0);
  const limit = rows.reduce((a, [, v]) => a + (Number(v.limit) || 0), 0);
  const pct = limit > 0 ? (used / limit) * 100 : 0;
  return h(
    "section",
    { class: "card branch-card" },
    head,
    limit > 0
      ? h(
          "div",
          { class: "bc-body" },
          h("div", { class: "bc-gauge" }, gauge(pct), h("div", { class: "bc-sum" }, h("b", {}, money(used, b.currency)), h("span", {}, ` / ${money(limit, b.currency)}`))),
          h(
            "ul",
            { class: "lb-list" },
            rows.map(([acc, v]) => {
              const p = (v.used / v.limit) * 100;
              return h(
                "li",
                {},
                h("div", { class: "lb-head" }, h("span", { class: "lb-name" }, h("i", { class: `dot ${ACC_CLS[acc] || "seg-d"}` }), acc), h("span", { class: `lb-pct tone-text-${toneOfPct(p)}` }, `${p.toFixed(0)}%`)),
                limitBar(p),
                h("div", { class: "lb-foot" }, h("span", {}, `${compact(v.used, b.currency)} / ${compact(v.limit, b.currency)}`), v.ineligible > 0 ? h("span", { class: "text-bad" }, `비적격 ${compact(v.ineligible, b.currency)}`) : h("span", { class: "muted" }, `${v.count}건`)),
              );
            }),
          ),
        )
      : h("p", { class: "card-pad muted small" }, "설정된 분기 한도가 없습니다."),
  );
}
