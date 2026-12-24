import { api } from "../api.js?v=ab00951";
import { branchFlag } from "../branchicons.js?v=ab00951";
import { BRANCH, CORRESPONDENTS, branchCorrespondents, hasSharedScope, chip, clear, confirmDialog, correspondentName, empty, errorText, field, h, icon,
  coreOnlyBranch, select, spinner, toast, updateCatalog } from "../ui.js?v=ab00951";
import { pageHeader } from "./shell.js?v=ab00951";

const control = (attrs) => h("input", { class: "input", ...attrs });
const button = (label, action, primary = false) => h("button", {
  type: "button", class: `btn ${primary ? "btn-primary" : "btn-ghost"}`, onclick: action,
}, label);
const removeButton = (action) => h("button", { type: "button", class: "btn btn-danger-ghost", onclick: action }, "삭제");
const catalogUrl = (branch) => `/accounts/catalog/${encodeURIComponent(branch)}`;
const accountLabel = (name, config) => config.displayName || name;
const VIEW_KEY = "es:bureau-view";
const BRANCH_ORDER = Object.keys(BRANCH);
// 지국 순서 → 특파원 명단 순서 → 특파원 미지정(지국 공용) 순으로 정렬
const staffOrder = (row) => {
  const b = BRANCH_ORDER.indexOf(row.branch);
  const c = CORRESPONDENTS.findIndex((p) => p.id === (row.correspondentId || soleCorrespondent(row.branch)));
  return (b < 0 ? 99 : b) * 100 + (c < 0 ? 98 : c) + (row.disabled ? 0.5 : 0);
};
const soleCorrespondent = (branch) => {
  const people = branchCorrespondents(branch);
  return people.length === 1 ? people[0].id : "";
};

export function renderBureau(el, { me }) {
  let selectedBranch = "newyork";
  let catalogRequest = 0;
  let staffRequest = 0;
  const editable = me.cloudData !== true;
  const sourceQuery = editable ? "" : "?source=cloud";
  const catalogBody = h("div", { class: "bureau-catalog-body" });
  const branchTabs = h("div", { class: "branch-tabs", role: "group", "aria-label": "실비 증빙 계정 지국 선택" },
    Object.entries(BRANCH).map(([id, name]) => h("button", {
      type: "button", class: "branch-tab branch-name", "aria-pressed": String(id === selectedBranch),
      onclick: (e) => {
        if (selectedBranch === id) return;
        selectedBranch = id;
        for (const tab of branchTabs.children) tab.setAttribute("aria-pressed", String(tab === e.currentTarget));
        loadCatalog();
      },
    }, branchFlag(id), name)));
  const catalog = h("section", { class: "card bureau-catalog" },
    h("div", { class: "card-head bureau-catalog-head" }, h("h2", { class: "card-title" }, "실비 증빙 계정 관리"), branchTabs),
    catalogBody);
  const staffBody = h("div", {}, spinner());
  const canManageStaff = me.role === "imc" || me.role === "admin";
  const staff = canManageStaff ? h("div", { class: "stack" },
    h("section", { class: "card bureau-staff" },
      h("div", { class: "card-head" }, h("h2", { class: "card-title" }, "특파원별 담당 계정"),
        editable ? button("특파원 계정 추가", addStaff, true) : h("span", { class: "muted small" }, "연결된 운영 계정")),
      staffBody),
    h("section", { class: "card" }, captureLinks())) : null;
  // 2026-12-04 회의 후속: 실비 증빙 계정 관리와 지국 담당 계정을 탭으로 나눈다(고른 탭은 이 창에서 기억)
  const views = [["catalog", "실비 증빙 계정 관리", catalog], ["staff", "지국 담당 계정", staff]].filter(([, , node]) => node);
  let view = views.some(([id]) => id === sessionStorage.getItem(VIEW_KEY)) ? sessionStorage.getItem(VIEW_KEY) : views[0][0];
  const viewTabs = views.length < 2 ? null : h("div", { class: "branch-tabs bureau-view-tabs", role: "tablist", "aria-label": "지국 관리 화면" },
    views.map(([id, label]) => h("button", {
      type: "button", class: "branch-tab", role: "tab", id: `bureau-tab-${id}`, "aria-controls": `bureau-panel-${id}`,
      "aria-selected": String(id === view), "aria-pressed": String(id === view),
      onclick: () => show(id),
    }, label)));
  const panels = views.map(([id, , node]) => h("div", { id: `bureau-panel-${id}`, role: viewTabs ? "tabpanel" : null,
    "aria-labelledby": viewTabs ? `bureau-tab-${id}` : null, hidden: id !== view }, node));
  function show(id) {
    view = id;
    sessionStorage.setItem(VIEW_KEY, id);
    for (const tab of viewTabs?.children || []) {
      const on = tab.id === `bureau-tab-${id}`;
      tab.setAttribute("aria-selected", String(on));
      tab.setAttribute("aria-pressed", String(on));
    }
    panels.forEach((panel) => { panel.hidden = panel.id !== `bureau-panel-${id}`; });
  }
  el.append(pageHeader({ crumbs: editable ? ["본사", "설정"] : ["운영 클라우드 · 읽기 전용"], title: "지국 관리" }),
    h("div", { class: "stack" }, viewTabs, ...panels));
  loadCatalog();
  if (canManageStaff) loadStaff();

  async function loadCatalog() {
    const request = ++catalogRequest;
    const branch = selectedBranch;
    clear(catalogBody).append(h("div", { class: "card-loading" }, spinner()));
    try {
      const { accounts } = await api.get(catalogUrl(branch) + sourceQuery);
      if (request !== catalogRequest) return;
      drawCatalog(branch, accounts);
    } catch (err) {
      if (request !== catalogRequest) return;
      const message = err.status === 404 ? "지국별 실비 증빙 계정 관리를 지원하는 API에 연결해 주세요." : errorText(err);
      clear(catalogBody).append(h("p", { class: "card-error" }, message));
    }
  }

  function drawCatalog(branch, accounts) {
    const rows = Object.entries(accounts);
    const accountRows = rows.map(([name, config]) => h("tr", {},
      h("td", {}, h("div", { class: "cell-main" }, accountLabel(name, config)),
        h("div", { class: "cell-sub bureau-template-mobile" }, config.label)),
      h("td", { class: "bureau-template-col" }, config.label),
      h("td", {}, chip(config.enabled ? "사용 중" : "사용 중지", config.enabled ? "ok" : "muted")),
      editable ? h("td", {}, h("div", { class: "bulk-actions" },
        button("편집", () => editCatalog(branch, accounts, name)),
        removeButton(() => deleteCatalog(branch, name, config)))) : null));
    clear(catalogBody).append(
      h("div", { class: "bureau-catalog-tools" }, h("span", { class: "muted small" }, `${rows.length}개 계정`),
        editable ? button("계정 추가", () => editCatalog(branch, accounts), true) : null),
      rows.length ? h("div", { class: "table-wrap" }, h("table", { class: "table bureau-table" },
        h("thead", {}, h("tr", {}, h("th", {}, "계정과목"), h("th", { class: "bureau-template-col" }, "정산서 항목"),
          h("th", {}, "상태"), editable ? h("th", { "aria-label": "계정 관리" }) : null)),
        h("tbody", {}, accountRows)))
        : empty("등록한 실비 증빙 계정이 없습니다"));
  }

  async function refreshCatalog(branch) {
    if (selectedBranch === branch && catalog.isConnected) await loadCatalog();
    if (!coreOnlyBranch(branch)) {
      const latest = await api.get("/accounts/catalog?branch=" + encodeURIComponent(branch)).catch(() => null);
      if (latest) updateCatalog(latest.branch, latest.accounts);
    }
  }

  async function editCatalog(branch, accounts, name) {
    const config = name ? accounts[name] : undefined;
    const nameInput = control({ type: "text", value: config ? accountLabel(name, config) : "", required: true, maxlength: "60" });
    const label = control({ type: "text", value: config?.label || "", required: true, maxlength: "60" });
    const enabled = control({ type: "checkbox" });
    enabled.checked = config?.enabled ?? true;
    if (!(await confirmDialog({
      title: `${BRANCH[branch]} 실비 증빙 계정 ${config ? "편집" : "추가"}`,
      message: h("div", { class: "stack" }, field("계정과목", nameInput), field("정산서 항목명", label),
        h("label", { class: "inline-check" }, enabled, !coreOnlyBranch(branch) ? "새 업로드에 사용" : "정산 출력에 표시")),
      confirm: "저장",
      validate: () => {
        for (const input of [nameInput, label]) {
          input.setCustomValidity(input.value.trim() ? "" : "내용을 입력해 주세요.");
          if (!input.reportValidity()) return false;
        }
        if (!config && Object.hasOwn(accounts, nameInput.value.trim())) {
          nameInput.setCustomValidity("이미 등록된 계정입니다.");
          return nameInput.reportValidity();
        }
        return true;
      },
    }))) return;
    try {
      const displayName = nameInput.value.trim();
      await api.put(catalogUrl(branch), { name: name || displayName, displayName, label: label.value.trim(), enabled: enabled.checked });
      await refreshCatalog(branch);
      toast("계정과목을 저장했습니다", "ok");
    } catch (err) { toast(errorText(err), "bad"); }
  }

  async function deleteCatalog(branch, name, config) {
    if (!(await confirmDialog({
      title: "실비 증빙 계정 삭제",
      message: h("div", {}, h("p", {}, `${BRANCH[branch]}의 ‘${accountLabel(name, config)}’ 계정을 목록에서 삭제할까요?`),
        h("p", { class: "muted small" }, "기존 증빙과 정산 기록은 유지됩니다.")),
      confirm: "삭제", danger: true,
    }))) return;
    try {
      await api.del(`${catalogUrl(branch)}?name=${encodeURIComponent(name)}`);
      await refreshCatalog(branch);
      toast("실비 증빙 계정을 삭제했습니다", "ok");
    } catch (err) { toast(errorText(err), "bad"); }
  }

  async function loadStaff() {
    const request = ++staffRequest;
    clear(staffBody).append(spinner());
    try {
      const { accounts: listed } = await api.get("/accounts/staff" + sourceQuery);
      if (request !== staffRequest) return;
      const accounts = [...listed].sort((a, b) => staffOrder(a) - staffOrder(b));
      // 활성 계정이 없는 특파원 — 계정을 발급해야 자기 증빙·정산을 볼 수 있다
      const covered = new Set(accounts.filter((row) => !row.disabled).map((row) => row.correspondentId || soleCorrespondent(row.branch)));
      const missing = CORRESPONDENTS.filter((c) => c.branchId in BRANCH && !covered.has(c.id));
      // Element.append 는 null 을 "null" 글자로 넣으므로 빈 항목을 거른다
      clear(staffBody).append(...[
        missing.length ? h("p", { class: "bureau-staff-missing" }, icon("alert"),
          `계정이 없는 특파원: ${missing.map((c) => `${BRANCH[c.branchId]} ${c.name}`).join(", ")}`) : null,
        accounts.length === 0 ? empty("표시할 담당자 계정이 없습니다") :
        h("div", { class: "table-wrap" }, h("table", { class: "table bureau-table" },
          h("thead", {}, h("tr", {}, h("th", {}, "지국 · 특파원"), h("th", {}, "담당자"), h("th", {}, "상태"),
            editable ? h("th", { "aria-label": "계정 관리" }) : null)),
          h("tbody", {}, accounts.map((row) => h("tr", {},
            h("td", {}, h("span", { class: "branch-name" }, branchFlag(row.branch), BRANCH[row.branch]),
              h("div", { class: personOf(row) ? "cell-sub" : "cell-sub text-warn" }, personOf(row) || (hasSharedScope(row.branch) ? "특파원 미지정 · 지국 공용" : branchCorrespondents(row.branch)[0]?.name || "담당자 미지정"))),
            h("td", {}, h("div", { class: "cell-main" }, row.displayName || row.email),
              row.displayName ? h("div", { class: "cell-sub" }, row.email) : null),
            h("td", {}, row.disabled ? "정지" : "활성"),
            editable ? h("td", {}, h("div", { class: "bulk-actions" },
              row.disabled ? null : button("비밀번호 설정 링크", () => resetLink(row)),
              // 특파원 계정의 특파원은 바꾸지 않는다(2026-12-05) — 특파원이 정해지지 않은 공용 계정만 지정
              !row.correspondentId && branchCorrespondents(row.branch).length > 1 ? button("특파원 지정", () => assignStaff(row)) : null,
              button(row.disabled ? "재활성화" : "정지", () => toggleStaff(row)), removeButton(() => deleteStaff(row)))) : null)))))].filter(Boolean));
    } catch (err) {
      if (request === staffRequest) clear(staffBody).append(h("p", { class: "card-error" }, errorText(err)));
    }
  }

  async function addStaff() {
    const email = control({ type: "email", autocomplete: "off" });
    const displayName = control({ type: "text", maxlength: "100" });
    // 지국 담당자 계정은 특파원마다 발급한다(2026-12-04) — 특파원을 고르면 지국이 따라온다
    const people = CORRESPONDENTS.filter((c) => c.branchId in BRANCH);
    const person = select(people.map((c) => [c.id, `${BRANCH[c.branchId]} · ${c.name}`]), people[0]?.id);
    if (!(await confirmDialog({
      title: "특파원 계정 추가",
      message: h("div", { class: "stack" }, field("특파원", person), field("업무 이메일", email), field("이름", displayName),
        h("p", { class: "muted small" }, "특파원은 자기 증빙·한도·정산만 봅니다.")),
      confirm: "계정 추가",
    }))) return;
    try {
      const picked = people.find((c) => c.id === person.value);
      const created = await api.post("/accounts/staff", { email: email.value, displayName: displayName.value || picked.name,
        branch: picked.branchId, correspondentId: picked.id });
      loadStaff();
      await resetLink(created);
    } catch (err) { toast(errorText(err), "bad"); }
  }

  async function resetLink(row) {
    try {
      const { url } = await api.post(`/accounts/staff/${row.uid}/reset-link`, {});
      const input = control({ type: "text", value: url, readonly: true, "aria-label": "비밀번호 설정 링크" });
      if (await confirmDialog({
        title: "비밀번호 설정 링크",
        message: h("div", { class: "stack" }, h("p", {}, `${row.email} 담당자에게 이 링크를 전달하세요.`), input),
        confirm: "링크 복사",
      })) {
        await navigator.clipboard.writeText(url);
        toast("링크를 복사했습니다", "ok");
      }
    } catch (err) { toast(errorText(err), "bad"); }
  }

  async function assignStaff(row) {
    const people = branchCorrespondents(row.branch);
    const person = select(people.map((c) => [c.id, c.name]), row.correspondentId || people[0].id);
    if (!(await confirmDialog({
      title: "계정의 특파원 지정",
      message: h("div", { class: "stack" }, h("p", {}, `${row.email} 계정을 쓸 ${BRANCH[row.branch]}지국 특파원을 고르세요.`), field("특파원", person),
        h("p", { class: "muted small" }, "지정하면 이 계정은 그 특파원의 증빙·한도·정산만 보며, 다시 로그인해야 적용됩니다.")),
      confirm: "지정",
    }))) return;
    try {
      await api.patch(`/accounts/staff/${row.uid}`, { correspondentId: person.value });
      toast(`${correspondentName(person.value)} 특파원 계정으로 지정했습니다`, "ok");
      loadStaff();
    } catch (err) { toast(errorText(err), "bad"); }
  }

  async function toggleStaff(row) {
    const action = row.disabled ? "재활성화" : "정지";
    if (!(await confirmDialog({ title: `담당자 계정 ${action}`, message: `${row.email} 계정을 ${action}할까요?`, confirm: action }))) return;
    try {
      await api.patch(`/accounts/staff/${row.uid}`, { disabled: !row.disabled });
      toast(`계정을 ${action}했습니다`, "ok");
      loadStaff();
    } catch (err) { toast(errorText(err), "bad"); }
  }

  async function deleteStaff(row) {
    if (!(await confirmDialog({
      title: "담당자 계정 삭제",
      message: h("div", {}, h("p", {}, `${BRANCH[row.branch]} 담당자 ${row.email || row.displayName || row.uid} 계정을 삭제할까요?`),
        h("p", { class: "muted small" }, "이 계정으로 로그인할 수 없으며, 등록한 증빙은 유지됩니다.")),
      confirm: "삭제", danger: true,
    }))) return;
    try {
      await api.del(`/accounts/staff/${encodeURIComponent(row.uid)}`);
      toast("담당자 계정을 삭제했습니다", "ok");
      loadStaff();
    } catch (err) {
      toast(errorText(err), "bad");
      if (err.status === 404) loadStaff();
    }
  }
}

// 계정의 특파원 — 특파원이 한 명뿐인 지국은 지정하지 않아도 그 특파원
function personOf(row) {
  const people = branchCorrespondents(row.branch);
  return correspondentName(row.correspondentId) || (people.length === 1 ? people[0].name : "");
}

// 촬영앱 링크는 특파원마다 — 링크로 올린 증빙이 그 특파원의 정산에 들어간다
function captureLinks() {
  const links = CORRESPONDENTS.filter((c) => c.branchId in BRANCH).map(({ id: cid, name: person, branchId: id }) => {
    const name = `${BRANCH[id]} ${person}`;
    const url = new URL("https://easyscan7.vercel.app/");
    url.searchParams.set("branch", id);
    url.searchParams.set("correspondent", cid);
    const address = control({
      type: "text", value: url.href, readonly: true, "aria-label": `${name} 특파원 촬영앱 주소`,
      onfocus: (event) => event.currentTarget.select(),
    });
    const copy = h("button", { class: "btn btn-ghost btn-sm", type: "button", "aria-label": `${name} 특파원 촬영앱 링크 복사`,
      onclick: async () => {
        try {
          await navigator.clipboard.writeText(url.href);
          toast(`${name} 특파원 촬영앱 링크를 복사했습니다`, "ok");
        } catch {
          address.focus();
          address.select();
          toast("주소를 선택했습니다. 복사해 주세요.", "info");
        }
      },
    }, "복사");
    return h("div", { class: "bureau-capture-link" },
      h("span", { class: "branch-name" }, branchFlag(id), `${name} 특파원`),
      h("div", { class: "bureau-capture-address" }, address, copy));
  });
  return h("section", { class: "bureau-capture-links", "aria-labelledby": "bureau-capture-links-title" },
    h("h3", { id: "bureau-capture-links-title", class: "card-title" }, icon("receipt"), "특파원별 촬영앱 링크"),
    h("p", { class: "muted small" }, "링크로 올린 영수증은 그 특파원의 증빙·한도·정산에 들어갑니다. 특파원에게 자기 링크만 전달하세요."),
    h("div", { class: "bureau-capture-grid" }, links));
}
