import { api } from "../api.js?v=aa0d4f7";
import { branchFlag, branchIcon } from "../branchicons.js?v=aa0d4f7";
import { limitBar, s } from "../charts.js?v=aa0d4f7";
import { getPeriod, isDateRange, periodCaption, periodControls, savedDateRange } from "../period.js?v=aa0d4f7";
import { ACCOUNTS, BRANCH, correspondentName, clear, errorText, h, icon, money, spinner } from "../ui.js?v=aa0d4f7";
import { pageHeader } from "./shell.js?v=aa0d4f7";

export const LIVE_BRANCHES = Object.keys(BRANCH);
const colors = { 경상비: "#235db9", 취재비: "#087f79", 차량유지비: "#8860be" };

export function renderDashboard(el) {
  draw(el, savedDateRange() || getPeriod());
}

function draw(el, period) {
  clear(el);
  const grid = h("div", { class: "hq-grid" });
  el.append(pageHeader({
    crumbs: ["본사"], title: "홈",
    help: "경상비는 지국 공용, 취재비와 차량유지비는 개인별로 집계합니다. 법인카드 사용분은 제외하며 타 통화 환산액은 참고용입니다.",
    actions: [periodControls(period, next => draw(el, next), { all: false }),
      h("button", { class: "btn btn-ghost", type: "button", onclick: () => draw(el, period) }, icon("refresh"), h("span", {}, "새로고침"))],
  }), h("div", { class: "hq-heading" },
    h("h2", {}, "지국별 사용 현황"),
    h("div", { class: "hq-legend" }, isDateRange(period) ? "사용 비중" : "한도 미설정 시 사용 비중",
      ACCOUNTS.map(acc => h("span", {}, dot(acc), acc)))), grid);

  for (const id of LIVE_BRANCHES) {
    const body = h("div", { class: "card hq-branch" });
    grid.append(body);
    async function load() {
      clear(body).append(h("div", { class: "card-loading" }, spinner()));
      try {
        const data = await api.get(`/limits/dashboard?branch=${id}&period=${encodeURIComponent(period)}`);
        clear(body).append(usageView(id, data, period));
      } catch (e) {
        clear(body).append(h("div", { class: "card-error" }, BRANCH[id] + "지국 · ", errorText(e),
          h("button", { class: "btn btn-ghost", onclick: load }, icon("refresh"), "다시 시도")));
      }
    }
    load();
  }
}

function portrait(cid, photos) {
  const name = correspondentName(cid) || "담당자 미지정";
  const avatar = h("span", { class: "hq-avatar", "aria-hidden": "true" }, name.slice(-2));
  if (photos[cid]) avatar.append(h("img", { alt: "", referrerpolicy: "no-referrer",
    onerror: e => e.target.remove(), src: photos[cid] }));
  return avatar;
}

function usageView(id, { currency, groups, photos = {} }, period) {
  const range = isDateRange(period);
  const badge = h("span", { class: "hq-badge" });
  const title = BRANCH[id] + "지국";
  const people = Object.keys(groups).filter(cid => correspondentName(cid));
  const rows = Object.entries(groups).flatMap(([cid, accounts]) =>
    Object.entries(accounts).map(([account, v]) => ({ ...v, account, cid })));
  const sum = (key, items = rows) => items.reduce((n, row) => n + row[key], 0);
  const total = sum("used");
  const amount = n => money(n, currency);
  const configured = rows.filter(r => r.limit > 0).length;
  const over = rows.filter(r => r.limit > 0 && r.used > r.limit).length;
  badge.textContent = range ? "기간 사용액" : !configured ? "한도 미설정" : configured === rows.length ? "한도 설정" : "일부 한도 설정";
  badge.classList.toggle("configured", !!configured);
  const segments = ACCOUNTS.map(account => ({
    account, used: sum("used", rows.filter(r => r.account === account)),
  }));
  const skipped = sum("fxSkipped");
  const capped = rows.filter(r => r.limit > 0);
  const cap = sum("limit", capped);
  const ratio = cap ? sum("used", capped) / cap : 0;
  const open = () => {
    const controller = new AbortController();
    const dialog = h("dialog", { class: "hq-modal", "aria-labelledby": "hq-title",
      onclose: () => dialog.remove(), onclick: e => { if (e.target === dialog) dialog.close(); } },
      h("div", {},
        h("header", {}, branchFlag(id), h("h2", { id: "hq-title" }, title),
          h("span", { class: "hq-caption" }, periodCaption(period)),
          h("button", { class: "icon-btn", type: "button", "aria-label": "닫기", onclick: () => dialog.close() }, "×")),
        h("div", { class: "hq-summary" },
          composition(segments, total, sum("count")),
          h("div", {}, h("div", { class: "hq-caption" }, "사용 합계 · ", currency,
            over ? h("b", { class: "text-bad" }, `한도 초과 ${over}건`) : null),
            h("strong", {}, amount(total)),
            cap ? h("div", { class: "hq-caption" },
              configured === rows.length ? "한도 사용률" : "한도 설정분 사용률", " ", percent(ratio),
              " · 한도 ", amount(cap)) : h("div", { class: "hq-caption" }, "계정별 사용 비중")),
          branchIcon(id)),
        cap ? limitBar(100 * ratio) : null,
        h("div", { class: "hq-key" }, segments.map(({ account, used }) =>
          h("div", {}, h("span", {}, dot(account), account), h("b", {}, amount(used)),
            h("span", {}, total ? percent(used / total) : "—")))),

        Object.entries(groups).map(([cid, accounts]) =>
          h("div", { class: "hq-owner" },
            h("h4", {}, cid === "shared" ? icon("home") : portrait(cid, photos),
              cid === "shared" ? "지국 공용" : correspondentName(cid) || "담당자 미지정"),
            Object.entries(accounts).map(([acc, v]) => usageRow(acc, v, total, amount, range)))),
        skipped ? h("p", { class: "card-error" }, `환율 미확인 ${skipped}건은 사용액에서 제외`) : null,
      ));
    document.body.append(dialog);
    dialog.showModal();
    window.addEventListener("hashchange", () => dialog.close(), { once: true, signal: controller.signal });
    dialog.addEventListener("close", () => controller.abort(), { once: true });
  };
  return h("button", { type: "button", class: "hq-tile", "aria-haspopup": "dialog", onclick: open },
    h("span", { class: "hq-title" }, branchFlag(id), title, icon("chevron")),
    h("span", { class: "hq-total" }, amount(total)),
    h("span", { class: "hq-people" }, people.map(cid =>
      h("span", {}, portrait(cid, photos), correspondentName(cid)))),
    h("span", { class: "hq-status" }, badge,
      h("b", { class: over ? "text-bad" : "" }, over ? "초과 " + over + "건" : cap ? percent(ratio) : sum("count") + "건")),
    cap ? limitBar(100 * ratio) : h("span", { class: "hq-mix", "aria-hidden": "true" },
      segments.map(({ account, used }) => h("span", { style: {
        backgroundColor: colors[account], width: (total ? used / total * 100 : 0) + "%",
      } }))),
    skipped ? h("small", { class: "text-bad" }, "환율 미확인 ", skipped, "건") : null);
}

const percent = ratio => (ratio * 100).toLocaleString("ko-KR", { maximumFractionDigits: 1 }) + "%";
const dot = acc => h("i", { style: { backgroundColor: colors[acc] } });

function composition(segments, total, count) {
  const circle = { cx: 50, cy: 50, r: 42, fill: "none", "stroke-width": 11, pathLength: 100 };
  const svg = s("svg", { viewBox: "0 0 100 100", "aria-hidden": "true" },
    s("circle", { ...circle, stroke: "#dce5ef" }));
  let offset = 0;
  for (const { account, used } of segments) {
    if (!used) continue;
    const share = used / total * 100;
    svg.append(s("circle", { ...circle, stroke: colors[account], transform: "rotate(-90 50 50)",
      "stroke-dasharray": `${share} 100`, "stroke-dashoffset": -offset }));
    offset += share;
  }
  return h("div", { class: "hq-ring" }, svg, h("b", {}, count + "건"));
}

function usageRow(acc, v, total, amount, range) {
  const limited = v.limit > 0;
  const diff = limited ? Math.round((v.limit - v.used) * 100) / 100 : 0;
  const share = total ? v.used / total : 0;
  return h("div", { class: "hq-row" },
    h("div", { class: "hq-line" }, h("span", {}, dot(acc), acc, h("small", {}, v.count + "건")),
      h("b", {}, amount(v.used)), limited ? h("small", {}, "/ ", amount(v.limit)) : null),
    limited ? limitBar(100 * v.used / v.limit) :
      h("div", { class: "hq-share", "aria-hidden": "true" },
        h("span", { style: { width: share * 100 + "%", backgroundColor: colors[acc] } })),
    h("div", { class: "hq-meta" + (diff < 0 ? " text-bad" : "") },
      limited ? [h("b", {}, "사용률 ", percent(v.used / v.limit)),
        h("span", {}, diff < 0 ? "초과 " : "잔여 ", amount(Math.abs(diff)))] :
        [h("span", {}, range ? "기간 내 사용" : "한도 미설정"),
          h("span", {}, total ? "지국 내 비중 " + percent(share) : "사용액 없음")],
      v.ineligible > 0 ? h("span", { class: "text-bad" }, "비적격 ", amount(v.ineligible)) : null));
}
