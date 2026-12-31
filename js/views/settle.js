import { coverageCard } from "./coverage.js?v=fdffacc";
// 정산 출력 — 정산 기간(월/분기)의 정산 대상 증빙으로 재무팀 정산 양식(엑셀)과 증빙 묶음 PDF 를 내려받는다.
// 지국 담당자용 정산 요청서와 본사 정산내역서를 내려받는다.
//   · 결재 대상(취재비·경상비·차량유지비): 최종 결재 완료분 → 세부내역 시트
//   · 기타 계정: 보관(제출 완료)분 → 정산서 시트에 계정별 합계
import { s } from "../charts.js?v=fdffacc";
import { api } from "../api.js?v=fdffacc";
import { branchFlag } from "../branchicons.js?v=fdffacc";
import { getPeriod, periodCaption, periodControls, savedDateRange } from "../period.js?v=fdffacc";
import { BRANCH, NON_REVIEW_ACCOUNT_LABEL, OTHER_ACCOUNTS, clear, errorText, field, h, icon,
  money, newYorkOtherAccounts, select, spinner, toast, visibleCorrespondents, hasSharedScope } from "../ui.js?v=fdffacc";
import { pageHeader } from "./shell.js?v=fdffacc";

const ACCOUNT_ORDER = ["취재비", "경상비", "차량유지비"];
const SHEET = { 취재비: "취재비", 경상비: "지국경상비", 차량유지비: "차량유지비" };
// 정산 출력용. 뉴욕은 해당 지국의 계정 설정을 따르고, 나머지 지국은 별도의 표시 목록을 갖는다(서버 otherAccounts 가 우선).
const otherAccountsOf = (branchId) => (branchId === "newyork" ? newYorkOtherAccounts() : branchId in BRANCH ? OTHER_ACCOUNTS : []);
const NO_EVIDENCE = { rows: 0, sum: 0 };
const HELP = "월·분기 또는 사용일 범위로 출력할 수 있습니다. 지국용 정산 요청서는 계정별 합계와 세부내역을 제공합니다.\n본사용 정산내역서는 지급대상·적용환율·원화금액·관련근거를 제공합니다. 송금과 이월액은 파일에서 확인해 입력합니다.";

export function renderSettle(el, { me }) {
  const isStaff = me.role === "staff";
  const canSetRates = ["finance", "admin"].includes(me.role);
  let pickedPeriod = savedDateRange() || getPeriod();
  const period = periodControls(pickedPeriod, (p) => { pickedPeriod = p; load(); }, { all: false });
  // 2026-12-04부터 정산은 특파원별 — 지국 탭 대신 특파원 탭(특파원 계정은 자기 정산만 보므로 탭 없음)
  const visible = visibleCorrespondents(me);
  const branches = [...new Set(visible.map((p) => p.branchId))];
  const people = branches.flatMap((branchId) => [
    ...(!isStaff && hasSharedScope(branchId) ? [{ id: "all", branchId, name: "전체 정산", scope: "all" }] : []),
    ...(hasSharedScope(branchId) ? [{ id: "shared", branchId, name: "지국 공용", scope: "shared" }] : []),
    ...visible.filter((p) => p.branchId === branchId),
  ]);
  let picked = (isStaff && people.find((person) => person.id === me.correspondentId)) || people[0] || { id: me.correspondentId, branchId: me.branchId };
  const scopeTabs = h("div", {class: "settle-scope-tabs", role: "group", "aria-label": "정산 범위"});
  const bureauTabs = branches.length > 1 ? h("div", {class: "settle-bureau-tabs", role: "group", "aria-label": "지국"}) : null;
  const branchTabs = h("div", {class: "settle-destinations"}, bureauTabs, scopeTabs);
  function fillScopeTabs() {
    scopeTabs.replaceChildren(...people.filter((person) => person.branchId === picked.branchId).map((person) =>
      h("button", {class: "settle-scope-tab", type: "button", "aria-pressed": String(person === picked),
        onclick: () => { if (picked === person) return; picked = person; fillScopeTabs(); load(); }},
      icon(person.scope === "shared" ? "home" : person.scope === "all" ? "list" : "user"),
      h("span", {}, person.name))));
    if (bureauTabs) bureauTabs.replaceChildren(...branches.map((branchId) => h("button", {
      class: "branch-tab branch-name", type: "button", "aria-pressed": String(branchId === picked.branchId),
      onclick: () => {
        if (branchId === picked.branchId) return;
        picked = people.find((person) => person.branchId === branchId && person.id === picked.id) || people.find((person) => person.branchId === branchId);
        fillScopeTabs(); load();
      },
    }, branchFlag(branchId), BRANCH[branchId])));
  }
  fillScopeTabs();
  const body = h("div", { class: "stack" }, h("div", { class: "card-loading" }, spinner()));
  let seq = 0;

  el.append(
    pageHeader({
      crumbs: isStaff ? [] : ["본사"],
      title: "정산 출력",
      help: HELP,
    }),
    h(
      "section",
      { class: "card" },
      h("div", { class: "settle-pick" }, branchTabs, period),
    ),
    body,
  );

  const branchQ = (p) => [
    isStaff ? "" : `branch=${p?.branchId || picked.branchId}`,
    `correspondent=${encodeURIComponent(p?.correspondentId || picked.id || "")}`,
  ].filter(Boolean).join("&");
  const url = (path, p, extra = "") => {
    const q = [branchQ(p), extra].filter(Boolean).join("&");
    return `/settlements/${encodeURIComponent(p ? p.period : pickedPeriod)}/${path}${q ? `?${q}` : ""}`;
  };

  async function load() {
    const mine = ++seq;
    clear(body).append(h("div", { class: "card-loading" }, spinner()));
    try {
      const p = await api.get(url("export-preview"));
      if (mine === seq) draw(p);
    } catch (e) {
      if (mine === seq) clear(body).append(h("p", { class: "card-error" }, errorText(e)));
    }
  }
  async function download(btn, path, fallback, label) {
    btn.disabled = true;
    btn.setAttribute("aria-busy", "true");
    const caption = btn.lastElementChild;
    const previous = caption?.textContent;
    if (caption) caption.textContent = "만드는 중…";
    try {
      if (/\/export(?:-detail)?\?/.test(path)) {
        if (caption) caption.textContent = "정산 근거 확인 중…";
        const preparePath = path.replace(/\/export(?:-detail)?\?/, "/prepare-export?").replace(/&include_pending=true/, "");
        let result;
        for (let batch = 0; batch < 25; batch++) {
          result = await api.post(preparePath, {});
          if (!result.remaining || result.busy) break;
        }
        if (result.unresolved || result.busy) toast("일부 급여 구분은 확인이 필요합니다. 원본 금액은 유지됩니다.", "warn");
        if (caption) caption.textContent = "만드는 중…";
      }
      const { blob, filename } = await api.download(path);
      const href = URL.createObjectURL(blob);
      const a = h("a", { href, download: filename || fallback });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(href), 10_000);
      toast(`${label}을 내려받았습니다`, "ok");
    } catch (e) {
      toast(errorText(e), "bad", 6000);
    } finally {
      btn.disabled = false;
      btn.removeAttribute("aria-busy");
      if (caption) caption.textContent = previous;
    }
  }

  async function editRates(p, trigger) {
    trigger.disabled = true;
    const path = url("rates", p);
    try {
      const data = await api.get(path);
      if (!trigger.isConnected) return;
      const saved = await remittanceDialog(p, data, (settings) => api.put(path, settings));
      if (saved) {
        toast("송금 환율을 저장했습니다", "ok");
        if (body.isConnected) load();
      }
    } catch (ex) {
      toast(errorText(ex), "bad");
    } finally {
      trigger.disabled = false;
    }
  }

  function draw(p) {
    const cur = p.currency;
    const detail = !isStaff && p.detailFileName;
    const pdfBtn = (account, { parts = 1 }) => {
      const make = (index) => {
        const b = h("button", { class: "btn btn-ghost btn-sm", type: "button", "aria-label": parts > 1 ? null : "증빙 PDF" },
          icon("pdf"), h("span", {}, parts > 1 ? `${index}부` : "PDF"));
        b.addEventListener("click", () => download(b, url("evidence", p, `account=${encodeURIComponent(account)}&part=${index}`),
          `${p.fileName.replace(/\.xlsx$/, "")} 증빙 ${account} ${index}.pdf`, "증빙 PDF"));
        return b;
      };
      return parts > 1 ? h("details", { class: "pdf-parts" }, h("summary", {}, `PDF ${parts}부`),
        h("div", { class: "bulk-actions" }, Array.from({ length: parts }, (_, index) => make(index + 1)))) : make(1);
    };
    const row = (name, sub, v, label = name) => h("tr", {},
      h("td", {}, h("div", { class: "cell-main account-visual" }, icon(name === "취재비" ? "receipt" : name === "경상비" ? "home" : "file"), label), sub ? h("div", { class: "cell-sub" }, sub) : null),
      h("td", { class: "num" }, `${v.rows}건`),
      h("td", { class: "num strong" }, v.rows ? money(v.sum, cur) : "—"),
      h("td", { class: "cell-action" }, v.rows ? pdfBtn(name, v) : null));
    const core = ACCOUNT_ORDER.map((a) => row(a, "", p.accounts[a] || NO_EVIDENCE));
    const other = new Map(Object.entries(p.other || {}));
    const configured = p.otherAccounts ? Object.keys(p.otherAccounts) : otherAccountsOf(p.branchId);
    const otherNames = [...new Set([...configured, ...other.keys()])];
    const otherRows = [...other.values()].reduce((total, item) => total + item.rows, 0);
    const table = (rows, label) => h("table", { class: "table ledger", "aria-label": label },
      h("thead", {}, h("tr", {}, h("th", { scope: "col" }, "계정"), h("th", { scope: "col", class: "num" }, "건수"),
        h("th", { scope: "col", class: "num" }, `합계 (${cur})`), h("th", { scope: "col", "aria-label": "증빙 PDF" }))),
      h("tbody", {}, rows));

    const notes = [];
    if (isStaff && hasSharedScope(p.branchId) && p.correspondentId && p.correspondentId !== "shared") {
      notes.push(note("info", "공용 경상비", "상단 ‘지국 공용’에서 별도로 출력합니다."));
    }
    if (p.planError) notes.push(note("warn", "배분 확인", p.planError));
    if (p.settled) notes.push(note("info", "분기 정산액",
      [money(p.settled.cny, "CNY"), money(p.settled.usd, "USD"), money(p.settled.krw, "KRW")].join(" · ")));
    if (p.inReview) notes.push(note("info", "결재 진행 중", `${p.inReview}건 — 결재가 끝나면 포함`));
    if (p.writing) notes.push(note("warn", "정산 대기", `작성 중·반려·지급 확인 대기 ${p.writing}건`));
    const unconfirmed = Object.values(p.unconfirmed || {}).reduce((total, count) => total + count, 0);
    if (unconfirmed) notes.push(note("warn", "실비 확인 필요", `${unconfirmed}건은 증빙 근거에 표시됩니다. 금액·결제 확인 전까지 합계에서 제외됩니다.`));
    if (p.sampleExcluded) notes.push(note("info", "검수 표본", `${p.sampleExcluded}건은 정산에서 제외됩니다.`));
    if (p.financeConverted) notes.push(note("info", "송금 환율", `${p.financeConverted}건 적용`));
    const referenceConverted = p.converted - (p.financeConverted || 0);
    if (referenceConverted) notes.push(note("warn", "송금 환율 미등록", `${referenceConverted}건은 참고 환율 적용`));
    if (p.noRate) notes.push(note("warn", "환율 미확인", `${p.noRate}건 제외 — 잠시 뒤 다시 시도`));
    if (p.unassigned) notes.push(note("warn", "특파원 미지정", `${BRANCH[p.branchId] || ""}지국 ${p.unassigned}건 제외 — 증빙 조회에서 특파원 지정`));

    const xlsLabel = detail ? "정산내역서 XLSX" : "정산 요청서 XLSX";
    const xlsBtn = h("button", { class: "btn btn-primary", type: "button", disabled: !p.rows }, icon("file"), h("span", {}, xlsLabel));
    xlsBtn.addEventListener("click", () => download(xlsBtn, url(detail ? "export-detail" : "export", p), detail || p.fileName, xlsLabel));
    const pendingBtn = !isStaff && p.inReview ? h("button", { class: "btn btn-ghost", type: "button" },
      icon("file"), h("span", {}, "마감 점검 엑셀")) : null;
    pendingBtn?.addEventListener("click", () => download(pendingBtn, url("export", p, "include_pending=true"), "마감점검용.xlsx", "마감 점검 엑셀"));

    const groupMeta = (accounts, rows) => h("span", { class: "settle-group-meta" }, `${accounts}개 계정 · ${rows}건`);
    const reviewGroup = h("section", { class: "settle-group settle-review", "aria-labelledby": "settle-review-heading" },
      h("div", { class: "settle-group-head" }, icon("check"), h("h4", { id: "settle-review-heading" }, "결재 대상"),
        groupMeta(core.length, p.rows - otherRows)),
      h("div", { class: "settle-group-table" }, table(core, "결재 대상 계정")));
    const otherGroup = otherNames.length ? h("details", { class: "settle-group settle-other" },
      h("summary", { class: "settle-group-head" }, icon("list"), h("strong", {}, NON_REVIEW_ACCOUNT_LABEL),
        groupMeta(otherNames.length, otherRows), icon("chevron", "ic settle-other-arrow")),
      h("div", { class: "settle-group-table" }, table(
        otherNames.map((name) => row(name, "", other.get(name) || NO_EVIDENCE, p.otherAccounts?.[name] || name)), NON_REVIEW_ACCOUNT_LABEL))) : null;
    const reviewed = p.rows + (p.inReview || 0) + (p.writing || 0);
    const arc = reviewed ? Math.round(p.rows / reviewed * 100) : 0;
    const readyGraphic = s("svg", {viewBox: "0 0 44 44", class: "settle-ready-ring", role: "img", "aria-label": `출력 대상 ${p.rows}건, 결재 진행 ${p.inReview || 0}건, 정산 대기 ${p.writing || 0}건`},
      s("circle", {cx: 22, cy: 22, r: 17, class: "ready-track"}),
      s("circle", {cx: 22, cy: 22, r: 17, class: "ready-fill", pathLength: 100, "stroke-dasharray": `${arc} 100`, transform: "rotate(-90 22 22)"}));
    const accounts = h("section", { class: "settle-accounts", "aria-labelledby": "settle-accounts-heading" },
      h("div", { class: "settle-accounts-head" }, h("h3", { id: "settle-accounts-heading" }, "전체 계정"),
        h("div", { class: "settle-accounts-total" }, readyGraphic, h("span", {}, `출력 가능 ${p.rows}건`), h("strong", { class: "mono" }, p.settled ? "실사용 " + money(p.sum, cur) : money(p.sum, cur)))),
      reviewGroup,
      otherGroup);

    const panel = coverageCard(p.period, {branch:p.branchId, person:p.correspondentId || "all"});
    clear(body).append(
      ...(panel ? [panel] : []),
      h(
        "section",
        { class: "card card-flush settle-report" },
        h("div", { class: "card-head card-head-pad" }, h("h2", { class: "card-title branch-name" }, branchFlag(p.branchId),
          `${p.branchName}지국 ${p.correspondentId === "shared" ? "공용 정산" : p.correspondentName ? p.correspondentName + " 특파원" : "전체 정산"} · ${periodCaption(p.period)}`), h("div", { class: "card-meta" }, p.converted ? `환산 ${p.converted}건 포함` : cur)),
        accounts,
        h("div", { class: "settle-foot" }, notes.length ? h("div", { class: "notes notes-inline" }, notes) : h("span"),
          h("div", { class: "bulk-actions" },
            canSetRates ? h("button", { class: "btn btn-ghost", type: "button", onclick: (event) => editRates(p, event.currentTarget) },
              icon("sliders"), h("span", {}, "송금 환율 설정")) : null,
            pendingBtn,
            xlsBtn)),
      ),
    );
  }

  load();
}

const COMMON_CURRENCIES = ["KRW", "USD", "EUR", "JPY", "CAD", "GBP", "AUD", "CNY", "HKD", "SGD", "CHF"];
const rateAmount = new Intl.NumberFormat("ko-KR", { maximumSignificantDigits: 12 });

function decimalAmount(text) {
  const value = text.trim();
  if (!/^(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?|\.\d+)$/.test(value)) return NaN;
  return Number(value.replaceAll(",", ""));
}

function beijingEditor(plan) {
  const enabled = h("input", { type: "checkbox", checked: !!plan });
  const number = (value, step = "0.01") => h("input", { class: "input num", type: "number",
    min: step === "any" ? "0.000001" : step, step, value, inputmode: "decimal" });
  const monthly = ["체재비", "경상비", "취재비", "차량유지비", "사택임차료", "사무실임차료"]
    .map((key) => [key, number(plan?.monthly?.[key])]);
  const prior = number(plan?.priorRate, "any");
  const current = number(plan?.currentRate, "any");
  prior.required = current.required = true;
  const split = number(plan?.officePriorUsd);
  const priorSalary = h("input", { class: "input", value: plan?.priorSalary.join(", "), placeholder: "한글 이름, 쉼표로 구분" });
  const aliases = h("textarea", { class: "input", rows: 3, placeholder: "원문 이름 = 한글 이름" },
    Object.entries(plan?.aliases || {}).map(([key, value]) => key + " = " + value).join("\n"));
  const fields = h("fieldset", { class: "remittance-editor" },
    h("strong", {}, "월 규정액 · CNY"),
    h("small", {}, "증빙이 있는 대상에 3개월분 적용 · 비워두면 실비"),
    h("div", { class: "bj-fields" }, monthly.map(([key, input]) => field(key, input))),
    h("strong", {}, "원화 배분 · KRW/USD"),
    h("div", { class: "bj-fields" }, field("이전 환율", prior), field("당기 환율", current)),
    h("small", {}, "이전 환율은 경상비·취재비·차량유지비·통신비·은행수수료에 적용합니다. 나머지는 아래 배분 외에 당기 환율로 계산합니다."),
    field("사무실 임차료 중 이전 환율 적용액 (USD)", split),
    field("이전 환율을 적용할 월급여 대상", priorSalary),
    field("직원 이름 통합 · 한 줄에 한 쌍", aliases));
  function sync() {
    fields.hidden = fields.disabled = !enabled.checked;
  }
  enabled.addEventListener("change", sync);
  sync();
  function read() {
    if (!enabled.checked) return null;
    const pairs = new Map();
    for (const line of aliases.value.split("\n").filter((x) => x.trim())) {
      const [key, name, ...rest] = line.split("=").map((x) => x.trim());
      if (!key || !name || rest.length || pairs.has(key)) throw new Error("직원 이름은 원문 이름 = 한글 이름 형식으로 한 번씩 입력하세요.");
      pairs.set(key, name);
    }
    return { monthly: Object.fromEntries(monthly.filter(([, el]) => el.value).map(([key, el]) => [key, el.valueAsNumber])),
      currentRate: current.valueAsNumber, priorRate: prior.valueAsNumber, officePriorUsd: split.valueAsNumber || null,
      priorSalary: priorSalary.value.split(",").map((x) => x.trim()).filter(Boolean), aliases: Object.fromEntries(pairs) };
  }
  return { node: h("div", { class: "remittance-row bj-plan" },
    h("label", { class: "strong" }, enabled, " 북경 분기 규정액 및 환율 배분 적용"), fields), read };
}

function remittanceDialog(preview, { currency, rates, beijingPlan }, saveRates) {
  const policy = beijingPlan !== undefined ? beijingEditor(beijingPlan) : null;
  const names = new Intl.DisplayNames("ko", { type: "currency" });
  const codes = new Set([...COMMON_CURRENCIES, ...Object.keys(rates), ...(Intl.supportedValuesOf?.("currency") || [])]);
  codes.delete(currency);
  const options = Array.from(codes, (code) => [code, `${names.of(code)} (${code})`]);
  const rows = new Set();
  const list = h("div", { class: "remittance-rows" });
  const status = h("p", { class: "form-error", role: "alert" });
  const add = h("button", { type: "button", class: "btn btn-ghost btn-sm", onclick: () => {
    const used = new Set(Array.from(rows, (row) => row.code.value));
    const available = options.find(([code]) => !used.has(code));
    if (available) addRate(available[0]).code.focus();
  } }, icon("plus"), "통화 추가");
  const noRates = h("p", { class: "muted small", hidden: true }, "등록한 송금 환율이 없습니다.");
  const editor = h("fieldset", { class: "remittance-editor" }, list, noRates, add, policy?.node);
  const cancel = h("button", { type: "button", class: "btn btn-ghost", autofocus: true, onclick: () => dialog.close() }, "취소");
  const save = h("button", { type: "submit", class: "btn btn-primary" }, "저장");
  const form = h("form", { onsubmit: submit },
    h("h2", { id: "remittance-title", class: "modal-title" }, "송금 환율 설정"),
    h("div", { class: "modal-body remittance-body" },
      h("p", { class: "branch-name strong" }, branchFlag(preview.branchId), `${preview.branchName}지국 · ${periodCaption(preview.period)}`),
      h("p", { class: "muted small" }, "송금 환율은 지국 단위로 저장되어 같은 지국 특파원의 정산에 함께 적용됩니다."),
      h("p", {}, "송금 내역에 적힌 두 통화의 금액을 입력하세요."),
      currency === "USD" ? h("p", { class: "muted small" }, "예시  1 USD = 1,350 KRW") : null,
      editor, status),
    h("div", { class: "modal-actions" }, cancel, save));
  const dialog = h("dialog", { class: "modal modal-wide remittance-dialog", "aria-labelledby": "remittance-title" }, form);
  dialog.addEventListener("cancel", (event) => { if (save.disabled) event.preventDefault(); });

  function syncRows() {
    add.disabled = rows.size >= 30;
    noRates.hidden = rows.size > 0;
    status.textContent = "";
  }

  function addRate(initialCode, originalRate) {
    const code = select(options, initialCode);
    const initialQuote = originalRate ? rateAmount.format(1 / originalRate) : "";
    const amountInput = (value) => h("input", { class: "input num", type: "text", inputmode: "decimal", autocomplete: "off", value, placeholder: "금액" });
    const base = amountInput("1");
    const quote = amountInput(initialQuote);
    const unit = h("span", { class: "remittance-unit" }, initialCode);
    const row = { code, base, quote, initialCode, initialQuote, originalRate };
    const remove = h("button", { type: "button", class: "icon-btn icon-btn-danger", onclick: () => {
      rows.delete(row);
      card.remove();
      syncRows();
      (add.disabled ? list.querySelector("select") : add)?.focus();
    } }, icon("trash"));
    const syncCurrency = () => {
      unit.textContent = code.value;
      remove.setAttribute("aria-label", `${code.value} 환율 삭제`);
    };
    code.addEventListener("change", syncCurrency);
    syncCurrency();
    const card = h("div", { class: "remittance-row" },
      h("div", { class: "remittance-row-head" }, field("상대 통화", code), remove),
      h("div", { class: "remittance-equation" },
        field("정산 통화 금액", h("span", { class: "remittance-amount" }, base, h("span", { class: "remittance-unit" }, currency))),
        h("span", { class: "remittance-equals", "aria-hidden": "true" }, "="),
        field("상대 통화 금액", h("span", { class: "remittance-amount" }, quote, unit))));
    card.addEventListener("input", (event) => { event.target.removeAttribute("aria-invalid"); status.textContent = ""; });
    rows.add(row);
    list.append(card);
    syncRows();
    return row;
  }

  function invalid(input, message) {
    input.setAttribute("aria-invalid", "true");
    status.textContent = message;
    input.focus();
  }

  async function submit(event) {
    event.preventDefault();
    if (save.disabled) return;
    const next = new Map();
    for (const { code, base, quote, initialCode, initialQuote, originalRate } of rows) {
      if (next.has(code.value)) return invalid(code, `${code.value} 환율은 한 번만 입력해 주세요.`);
      const a = decimalAmount(base.value);
      const b = decimalAmount(quote.value);
      if (!Number.isFinite(a) || a <= 0) return invalid(base, `${currency} 금액에 0보다 큰 숫자를 입력해 주세요.`);
      if (!Number.isFinite(b) || b <= 0) return invalid(quote, `${code.value} 금액에 0보다 큰 숫자를 입력해 주세요.`);
      const rate = originalRate && code.value === initialCode && a === 1 && quote.value === initialQuote ? originalRate : a / b;
      if (!(rate > 0 && rate <= 10_000_000)) return invalid(quote, "입력한 두 금액의 비율을 확인해 주세요.");
      next.set(code.value, rate);
    }
    save.disabled = cancel.disabled = editor.disabled = true;
    save.textContent = "저장 중…";
    status.textContent = "";
    try {
      const settings = { rates: Object.fromEntries(next) };
      if (policy) {
        settings.beijingPlan = policy.read();
        if (settings.beijingPlan && !next.has("USD")) throw new Error("상대 통화에 USD를 추가하세요.");
      }
      await saveRates(settings);
      dialog.close("saved");
    } catch (error) {
      status.textContent = errorText(error);
    } finally {
      save.disabled = cancel.disabled = editor.disabled = false;
      save.textContent = "저장";
    }
  }

  for (const [code, rate] of Object.entries(rates)) addRate(code, rate);
  if (!rows.size) addRate(options[0][0]);
  return new Promise((resolve) => {
    dialog.addEventListener("close", () => {
      const saved = dialog.returnValue === "saved";
      dialog.remove();
      resolve(saved);
    }, { once: true });
    document.body.append(dialog);
    dialog.showModal();
  });
}

function note(tone, label, text) {
  const cls = { info: "chip-info", warn: "chip-warn" }[tone] || "chip-neutral";
  return h("div", { class: "note" }, h("span", { class: `chip ${cls}` }, label), h("span", {}, text));
}

