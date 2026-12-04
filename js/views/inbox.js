// 결재함 — 내 역할이 처리할 단계의 증빙(전 지국). 건별 또는 선택한 여러 건을 결재한다.
import { api } from "../api.js?v=e21fe5f";
import {
  BRANCH, ELIGIBILITY, personText, REVIEW_OUTCOME, ROLE, amountEditNote, chip, clear, confirmDialog, dateText, dateTime, displayTeamName, empty, errorText, h, icon, metricTile, mobileDisclosure, mobileReceiptCard, money,
  promptDialog, quarterLabel, resubmittedBadge, select, spinner, statusChip, toast,
} from "../ui.js?v=e21fe5f";
import { isPeriodOf, periodOfEntry, periodControls, savedDateRange, unitName } from "../period.js?v=e21fe5f";
import { aiGateMark } from "../aigate.js?v=e21fe5f";
import { compactFlow } from "../flow.js?v=e21fe5f";
import { createPager } from "../pager.js?v=e21fe5f";
import { openDrawer, personCell } from "./entries.js?v=e21fe5f";
import { branchPersonFilters, matchesPerson } from "../personfilter.js?v=e21fe5f";
import { pageHeader, setNavBadge } from "./shell.js?v=e21fe5f";

const ROLE_GUIDE = {
  imc: "제출된 증빙을 원본과 대조해 적격 / 비적격으로 분류합니다. 적격은 재무팀으로, 비적격(사유 필수)은 국제부장 전결로 올라갑니다.",
  intl_head: "보도BIZ팀이 비적격으로 분류한 증빙입니다. 승인하면 재무팀 최종 검토로, 불승인하면 지급하지 않고 종결됩니다.",
  division_head: "보도BIZ팀이 비적격으로 분류한 증빙입니다. 승인하면 재무팀 최종 검토로, 불승인하면 지급하지 않고 종결됩니다.",
  finance: "결재선을 거친 증빙을 최종 검토하고 결재합니다. 문제가 있으면 사유를 적어 지국으로 반려합니다.",
  admin: "재무팀 최종 검토 단계 증빙입니다.",
};
const APPROVE_TO_FINANCE = "재무팀 최종 검토로 보냅니다.";
const RETURN = {
  label: "반려 판정", icon: "return", body: { action: "return" }, reason: "반려 사유",
  outcome: REVIEW_OUTCOME.return, danger: true,
};
const BULK = {
  submitted: { roles: ["imc"], actions: [
    { label: "적격 판정", icon: "check", primary: true, body: { action: "approve", eligibility: "eligible" }, outcome: APPROVE_TO_FINANCE },
    { label: "비적격 판정", icon: "alert", body: { action: "approve", eligibility: "ineligible" }, reason: "비적격 사유",
      outcome: "국제부장·보도본부장 전결 단계로 보냅니다." },
    RETURN,
  ] },
  chief_review: { roles: ["intl_head", "division_head"], actions: [
    { label: "승인", icon: "check", primary: true, body: { action: "approve" }, outcome: APPROVE_TO_FINANCE },
    { label: "불승인", icon: "x", body: { action: "reject" }, reason: "불승인 사유",
      outcome: REVIEW_OUTCOME.reject, danger: true },
    RETURN,
  ] },
  finance_review: { roles: ["finance", "admin"], actions: [
    { label: "최종 결재", icon: "check", primary: true, body: { action: "approve" }, outcome: "선택한 증빙의 결재를 완료합니다." },
    RETURN,
  ] },
};

// AI가 정책 위반 여부를 판단하지 못한 증빙 — 전체 선택·일괄 결재에서 빼고 상세에서 한 건씩 결재한다(2026-12-03 회의, 서버도 막는다)
const AI_HOLD = new Set(["uncertain", "error"]);
const aiHold = (e) => AI_HOLD.has(e.aiGate?.verdict);

// 결재 판단에 필요한 사유 한 줄 — 보도BIZ팀의 비적격 사유, 지국 소명, AI 위반 근거, 한도 초과
function reasonParts(e) {
  const out = [];
  const imc = [...(e.approvals || [])].reverse().find((a) => a.from === "submitted" && a.action === "approve" && a.eligibility === "ineligible");
  if (imc?.comment) out.push([ROLE.imc, imc.comment]);
  const just = e.aiGate?.override?.justification;
  if (just) out.push(["소명", just]);
  const viol = (e.aiGate?.violations || []).map((v) => v.reason).filter(Boolean).join(" · ");
  if (e.aiGate?.verdict === "fail" && viol) out.push(["AI", viol]);
  if (e.ineligibleAmount > 0) out.push(["한도", `초과 ${money(e.ineligibleAmount, e.currency)}`]);
  return out;
}
function statusDetail(e) {
  const detail = ELIGIBILITY[e.eligibility] || (e.ineligibleAmount > 0 ? ["한도 초과", "bad"] : null);
  return detail ? chip(detail[0], detail[1]) : null;
}

function amountSummary(rows, fallbackCurrency = "USD") {
  const totals = new Map();
  for (const { amount, currency } of rows) {
    const cur = currency || fallbackCurrency;
    totals.set(cur, (totals.get(cur) || 0) + (Number(amount) || 0));
  }
  return [...totals].map(([currency, amount]) => money(amount, currency)).join(" · ") || money(0, fallbackCurrency);
}

export async function refreshInboxBadge(me) {
  if (me.role === "staff") return;
  try {
    const { entries } = await api.get("/entries/queue");
    setNavBadge("inbox", entries.length);
  } catch {
    /* 배지는 편의 기능 — 실패해도 무시 */
  }
}

let branchFilter = "all";
let personFilter = "";
let periodFilter = "";
let queueOrder = "latest"; // 기본: 사용일 최신순

export function renderInbox(el, { me }) {
  let rows = [];
  let stages = [];
  let reviewing = false;
  let loadRevision = 0;
  const selected = new Set();
  // 지국·특파원 필터 — 결재함은 전 지국을 한 번에 받아 화면에서 거른다
  const people = branchPersonFilters(me, { branch: branchFilter, person: personFilter }, (next) => {
    branchFilter = next.branch;
    personFilter = next.person;
    pager.reset();
    paint();
  });
  const kpiBar = h("div", { class: "kpis kpis-sm" });
  const bulk = h("div", { class: "bulkbar inbox-bulkbar" });
  const result = h("div", { class: "inbox-bulk-result", "aria-live": "polite", hidden: true });
  const undo = h("div", { class: "inbox-bulk-undo", "aria-live": "polite", hidden: true });
  const holdNote = h("p", { class: "inbox-hold-note", hidden: true });
  const tableWrap = h("div", { class: "table-wrap" }, h("div", { class: "card-loading" }, spinner()));
  const pagerBox = h("div", {});
  const pager = createPager("inbox", () => paint());
  const order = select([["latest", "최신순(사용일)"], ["wait", "오래된 순"], ["amount", "금액 큰 순"], ["reasons", "사유 있는 순"]],
    queueOrder, { class: "input input-sm", "aria-label": "결재함 정렬" });
  order.addEventListener("change", () => { queueOrder = order.value; pager.reset(); paint(); });
  periodFilter = savedDateRange() || (isPeriodOf(periodFilter) ? periodFilter : "");
  const periodSel = periodControls(periodFilter, (p) => { periodFilter = p; pager.reset(); load(); });
  const filters = h("div", { class: "toolbar-filters" }, ...people.nodes, periodSel, order);
  const filterToggle = mobileDisclosure("필터", filters, "inbox-filters", { expanded: true });

  el.append(
    pageHeader({
      crumbs: ["본사", ROLE[me.role] || me.role],
      title: "결재함",
      help: `${ROLE_GUIDE[me.role] || ""}\n오래 기다린 순으로 쌓입니다. 여기서 '결재'는 이 시스템 안의 결재(ERP 전표 결재와 별개)입니다.`,
      actions: [filterToggle, h("button", { class: "btn btn-ghost", type: "button", onclick: () => load() }, icon("refresh"), h("span", {}, "새로고침"))],
    }),
    kpiBar,
    h(
      "section",
      { class: "card card-flush" },
      h("div", { class: "toolbar mobile-toolbar inbox-toolbar" }, filters),
      bulk,
      result,
      undo,
      holdNote,
      tableWrap,
      pagerBox,
    ),
  );

  async function load({ keepSelection = false } = {}) {
    const revision = ++loadRevision;
    clear(tableWrap).append(h("div", { class: "card-loading" }, spinner()));
    if (!keepSelection) {
      selected.clear();
      result.hidden = true;
      undo.hidden = true;
    }
    paintBulk();
    try {
      const r = await api.get(`/entries/queue${periodFilter ? `?period=${encodeURIComponent(periodFilter)}` : ""}`);
      if (revision !== loadRevision) return;
      rows = r.entries;
      stages = r.stages;
      if (!periodFilter) setNavBadge("inbox", rows.length);
      paint();
    } catch (e) {
      if (revision === loadRevision) {
        selected.clear();
        paintBulk();
        clear(tableWrap).append(h("p", { class: "card-error" }, errorText(e)));
      }
    }
  }

  const canAct = (e) => Boolean(BULK[e.status]?.roles.includes(me.role));
  const bulkable = (e) => canAct(e) && !aiHold(e);

  function paint() {
    const list = rows.filter((e) => matchesPerson(e, { branch: branchFilter, person: personFilter }));
    // 사용일이 같으면 늦게 올라온 것이 위. 사용일 없는 증빙은 맨 아래
    if (queueOrder === "latest") list.sort((a, b) => String(b.txnDate || "").localeCompare(String(a.txnDate || "")) || String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")));
    if (queueOrder === "amount") list.sort((a, b) => String(a.currency).localeCompare(String(b.currency)) || (b.amount || 0) - (a.amount || 0));
    if (queueOrder === "reasons") list.sort((a, b) => reasonParts(b).length - reasonParts(a).length);
    const cur = list.find((e) => e.currency)?.currency || "USD";
    clear(kpiBar).append(
      ...stages.map((s) => {
        const n = list.filter((e) => e.status === s.status);
        return metricTile({ label: displayTeamName(s.label), value: `${n.length}건`, note: amountSummary(n, cur),
          tone: n.length ? "warn" : "ok", symbol: "clock", compact: true });
      }),
      metricTile({ label: "한도 초과", value: `${list.filter((e) => e.ineligibleAmount > 0).length}건`,
        tone: list.some((e) => e.ineligibleAmount > 0) ? "bad" : "neutral", symbol: "alert", compact: true }),
    );
    for (const id of [...selected]) if (!list.some((e) => e.id === id && bulkable(e))) selected.delete(id);
    paintBulk();
    clear(pagerBox);
    if (!list.length) {
      clear(tableWrap).append(empty("결재할 증빙이 없습니다"));
      return;
    }
    const pageRows = pager.slice(list); // 선택은 쪽을 넘어서도 유지, '전체 선택'은 지금 보이는 쪽만
    pagerBox.append(pager.node(list.length));
    const canBulk = pageRows.filter(bulkable);
    const held = list.filter((e) => canAct(e) && aiHold(e)).length;
    holdNote.hidden = !held;
    holdNote.replaceChildren(icon("shield"), h("span", {}, `AI 판단 보류 ${held}건은 전체 선택·일괄 결재에서 빠집니다. 증빙을 열어 한 건씩 결재하세요.`));
    const selectAll = () => {
      const all = h("input", { type: "checkbox", class: "check", "aria-label": "이 페이지 전체 선택", disabled: !canBulk.length });
      all.checked = canBulk.length > 0 && canBulk.every((e) => selected.has(e.id));
      all.addEventListener("change", () => {
        canBulk.forEach((e) => (all.checked ? selected.add(e.id) : selected.delete(e.id)));
        paint();
      });
      return all;
    };
    const selectOne = (e) => {
      const hold = canAct(e) && aiHold(e);
      const cb = h("input", { type: "checkbox", class: "check", "aria-label": hold ? "AI 판단 보류 — 개별 결재" : "선택", disabled: !bulkable(e),
        title: hold ? "AI 판단 보류 증빙은 상세에서 한 건씩 결재합니다" : null });
      cb.checked = selected.has(e.id);
      cb.addEventListener("click", (ev) => ev.stopPropagation());
      cb.addEventListener("change", () => ((cb.checked ? selected.add(e.id) : selected.delete(e.id)), paint()));
      return cb;
    };
    clear(tableWrap).append(
      h(
        "table",
        { class: "table table-entries queue-table" },
        h(
          "thead",
          {},
          h("tr", {}, h("th", { class: "cell-check" }, selectAll()), h("th", {}, "지국"), h("th", {}, "사용일"), h("th", {}, "가맹점"), h("th", {}, "계정"),
            h("th", { class: "queue-amount" }, "금액"), h("th", {}, "상태"), h("th", {}, "결재 단계"), h("th", {}, "AI 판정")),
        ),
        h(
          "tbody",
          {},
          pageRows.map((e) => {
            const last = (e.approvals || []).at(-1);
            const open = () => openDrawer(e.id, me, load);
            return h(
              "tr",
              { class: `row-link${selected.has(e.id) ? " selected" : ""}${e.amountEdit ? " amount-edited" : ""}`, onclick: open },
              h("td", { class: "cell-check" }, selectOne(e)),
              h("td", {}, personCell(e.branchId, e.correspondentId)),
              h("td", { class: "mono" }, dateText(e.txnDate), h("div", { class: "cell-sub" }, quarterLabel(periodOfEntry(e)))),
              h("td", { class: "cell-merchant" },
                h("div", { class: "cell-main" }, h("button", { class: "queue-open", type: "button", onclick: (event) => { event.stopPropagation(); open(); } }, e.merchantKo || e.merchant || "증빙 상세")),
                e.memo ? h("div", { class: "cell-sub" }, e.memo) : null),
              h("td", {}, e.account || "—"),
              h("td", { class: "queue-amount" }, h("div", { class: "mono strong amount-value" }, money(e.amount, e.currency)), amountEditNote(e)),
              // 올라온 시각·직전 결재자는 마우스를 올리면 보인다
              h("td", { title: `올라온 시각 ${dateTime(last?.at || e.updatedAt)}${last?.roleLabel ? ` · ${displayTeamName(last.roleLabel)}` : ""}` },
                h("div", { class: "queue-status" }, statusChip(e.status), resubmittedBadge(e), statusDetail(e))),
              h("td", {}, compactFlow(e)),
              h("td", { class: "queue-ai" }, aiGateMark(e.aiGate, { all: true })),
            );
          }),
        ),
      ),
      h("div", { class: "mobile-receipts" },
        canBulk.length ? h("label", { class: "receipt-card-select-all" }, selectAll(), "이 페이지 전체 선택") : null,
        h("ul", { class: "receipt-cards", "aria-label": "결재할 증빙" }, pageRows.map((e) => mobileReceiptCard(e, {
          selection: canAct(e) ? selectOne(e) : null,
          open: () => openDrawer(e.id, me, load), branch: personText(e.branchId, e.correspondentId),
          statusDetail: statusDetail(e),
          below: h("dl", { class: "queue-card-meta" },
            h("dt", {}, "결재 단계"), h("dd", {}, compactFlow(e)),
            h("dt", {}, "AI 판정"), h("dd", { class: "queue-ai" }, aiGateMark(e.aiGate, { all: true }))),
        })))),
    );
  }

  function paintBulk() {
    clear(bulk);
    bulk.classList.remove("show");
    if (!selected.size) return;
    const picked = rows.filter((e) => selected.has(e.id) && bulkable(e));
    const stage = picked[0]?.status;
    if (!stage || picked.some((e) => e.status !== stage)) return;
    bulk.classList.add("show");
    const overLimit = stage === "submitted" && picked.some((e) => e.ineligibleAmount > 0);
    bulk.append(
      h("div", { class: "inbox-bulk-selection" },
        h("span", {}, h("b", {}, `${picked.length}건`), ` 선택 · ${amountSummary(picked)}`),
        overLimit ? h("small", {}, "적격 판정은 한도 초과 증빙의 선택을 해제한 뒤 진행하세요.") : null),
      h(
        "div",
        { class: "bulk-actions" },
        h("button", { class: "btn btn-ghost btn-sm", type: "button", disabled: reviewing, onclick: () => (selected.clear(), paint()) }, "선택 해제"),
        BULK[stage].actions.map((action) => h("button", {
          class: `btn btn-${action.primary ? "primary" : action.danger ? "danger" : "ghost"} btn-sm`,
          type: "button",
          disabled: reviewing || (overLimit && action.body.eligibility === "eligible"),
          onclick: () => bulkReview(picked, action),
        }, icon(action.icon), h("span", {}, action.label))),
      ),
    );
  }

  async function bulkReview(picked, action) {
    if (reviewing) return;
    reviewing = true;
    try {
      const showReasons = picked[0].status === "chief_review";
      const dialog = {
        title: `${picked.length}건 ${action.label}`,
        message: h("div", {},
          h("p", {}, `합계 ${amountSummary(picked)}`),
          h("p", {}, action.outcome),
          action.reason ? h("p", {}, "입력한 사유가 선택한 증빙에 모두 기록됩니다.") : null,
          h("details", { class: "inbox-selection-preview", open: showReasons },
            h("summary", {}, `선택한 증빙 ${picked.length}건`),
            h("ul", { class: "reason-list" }, picked.map((e) => {
              const reasons = showReasons ? reasonParts(e).map(([k, v]) => `${k}: ${v}`).join(" · ") : "";
              return h("li", {}, h("b", {}, `${e.merchantKo || e.merchant || "증빙"} · ${money(e.amount, e.currency)}`),
                ` · ${personText(e.branchId, e.correspondentId)} · ${dateText(e.txnDate)}`, reasons ? h("div", {}, reasons) : null);
            })))),
        confirm: action.label,
        danger: action.danger,
      };
      let comment;
      if (action.reason) {
        comment = await promptDialog({ ...dialog, label: `공통 ${action.reason}` });
        if (comment === null) return;
      } else if (!(await confirmDialog(dialog))) return;

      paintBulk();
      result.hidden = true;
      const failed = [];
      const succeeded = [];
      for (const e of picked) {
        try {
          await api.post(`/entries/${encodeURIComponent(e.id)}/review`, {
            ...action.body, comment, expectedStatus: e.status, bulk: true,
          });
          selected.delete(e.id);
          succeeded.push(e);
        } catch (ex) {
          failed.push({ entry: e, error: errorText(ex) });
        }
      }
      const done = picked.length - failed.length;
      await load({ keepSelection: true });
      showUndo(succeeded, action);
      if (failed.length) {
        const summary = `${done}건 처리 · ${failed.length}건 실패`;
        result.hidden = false;
        clear(result).append(h("details", { open: true },
          h("summary", {}, summary),
          h("ul", { class: "reason-list" }, failed.map(({ entry, error }) =>
            h("li", {}, h("b", {}, entry.merchantKo || entry.merchant || entry.id), ` · ${error}`)))));
        toast(summary, done ? "warn" : "bad");
      } else {
        toast(`${done}건 ${action.label} 완료`, "ok");
      }
    } finally {
      reviewing = false;
      paintBulk();
    }
  }

  // 방금 일괄 처리한 결재를 되돌린다 — 반려가 아니라 '내 결재 취소'. 다음 단계가 이미 처리한 건은 서버가 거절한다
  function showUndo(done, action) {
    undo.hidden = !done.length || action.body.action === "return";
    if (undo.hidden) return;
    const btn = h("button", { class: "btn btn-ghost btn-sm", type: "button" }, icon("refresh"), h("span", {}, `방금 처리한 ${done.length}건 결재 취소`));
    btn.addEventListener("click", async () => {
      const ok = await confirmDialog({
        title: `${done.length}건 결재 취소`,
        message: h("div", {}, h("p", {}, `방금 ${action.label}한 증빙을 결재 전 상태로 되돌립니다.`),
          h("p", { class: "muted small" }, "다음 단계 담당자가 이미 처리한 증빙은 취소되지 않습니다. 취소 내역은 결재 이력에 남습니다.")),
        confirm: "결재 취소",
      });
      if (!ok) return;
      btn.disabled = true;
      const failed = [];
      for (const e of done) {
        try {
          await api.post(`/entries/${encodeURIComponent(e.id)}/cancel-review`, { comment: "일괄 결재 취소" });
        } catch (ex) {
          failed.push({ entry: e, error: errorText(ex) });
        }
      }
      undo.hidden = true;
      await load({ keepSelection: true });
      if (failed.length) {
        result.hidden = false;
        clear(result).append(h("details", { open: true },
          h("summary", {}, `${done.length - failed.length}건 취소 · ${failed.length}건 실패`),
          h("ul", { class: "reason-list" }, failed.map(({ entry, error }) =>
            h("li", {}, h("b", {}, entry.merchantKo || entry.merchant || entry.id), ` · ${error}`)))));
        toast(`${failed.length}건은 취소하지 못했습니다`, "warn");
      } else toast(`${done.length}건 결재를 취소했습니다`, "ok");
    });
    undo.replaceChildren(h("span", {}, `${done.length}건 ${action.label} 완료. 잘못 처리했다면 바로 되돌릴 수 있습니다.`), btn);
  }

  load();
}

