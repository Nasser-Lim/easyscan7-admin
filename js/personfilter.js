// 지국·특파원 필터 두 칸(2026-12-04 특파원별 정산). 증빙 조회와 결재함이 같이 쓴다.
//   · 지국을 고르면 특파원 목록이 그 지국으로 좁혀지고, 특파원을 고르면 지국이 따라온다.
//   · '특파원 미지정'(person="none")은 특파원이 여럿인 지국의 예전 증빙(특파원 정보 없음).
import { BRANCH, CORRESPONDENTS, branchCorrespondents, entryCorrespondent, hasSharedScope, h, select, sharedEntry } from "./ui.js?v=bd9a6a7";

// branchSelect=false 면 지국 칸 없이 특파원 칸 하나만 둔다(증빙 조회, 2026-12-05) — 특파원 목록이 지국별로 묶여 있어 지국 칸이 겹친다
export function branchPersonFilters(me, value, onChange, { branchSelect = true } = {}) {
  const isStaff = me.role === "staff";
  const state = { branch: isStaff ? me.branchId : branchSelect ? value.branch || "all" : "all", person: value.person || "" };
  const branchSel = isStaff || !branchSelect ? null : select([["all", "전체 지국"], ...Object.entries(BRANCH).map(([id, n]) => [id, `${n}지국`])],
    state.branch, { class: "input input-sm", "aria-label": "지국 필터" });
  const personSel = h("select", { class: "input input-sm", "aria-label": "정산 범위 필터" });

  function fill() {
    if (!personSel) return;
    const branches = state.branch === "all" ? Object.keys(BRANCH) : [state.branch];
    const groups = branches.map((id) => [id, branchCorrespondents(id).filter((p) => !isStaff || !me.correspondentId || p.id === me.correspondentId)]).filter(([, people]) => people.length);
    if (state.person && !["none", "shared"].includes(state.person) && !state.person.startsWith("shared:") && !groups.some(([, people]) => people.some((c) => c.id === state.person))) state.person = "";
    if (state.person === "none" && !groups.some(([, people]) => people.length > 1)) state.person = "";
    const opt = (v, label) => h("option", { value: v, selected: state.person === v }, label);
    const common = groups.filter(([id]) => hasSharedScope(id)).map(([id]) => ({
      id: "shared:" + id, branchId:id, label:BRANCH[id] + " · 지국 공용",
    }));
    if (state.person === "shared") state.person = state.branch !== "all" && hasSharedScope(state.branch) ? "shared:" + state.branch : "";
    if (state.person.startsWith("shared:") && !common.some(c => c.id === state.person)) state.person = "";
    personSel.replaceChildren(opt("", "전체"),
      ...groups.flatMap(([id, people]) => (groups.length > 1
        ? [h("optgroup", { label: `${BRANCH[id]}지국` }, people.map((c) => opt(c.id, c.name)),
          hasSharedScope(id) ? opt("shared:" + id, "지국 공용") : null)]
        : [...people.map((c) => opt(c.id, c.name)), ...(hasSharedScope(id) ? [opt("shared:" + id, "지국 공용")] : [])])),
      ...(groups.some(([, people]) => people.length > 1) ? [opt("none", "특파원 미지정")] : []));
  }
  fill();

  branchSel?.addEventListener("change", () => {
    const before = state.person;
    state.branch = branchSel.value;
    fill();
    onChange({ ...state }, { branchChanged: true, personChanged: before !== state.person });
  });
  personSel?.addEventListener("change", () => {
    state.person = personSel.value;
    const owner = state.person.startsWith("shared:") ? {branchId:state.person.slice(7)} : CORRESPONDENTS.find((c) => c.id === state.person);
    if (owner && branchSel && state.branch !== owner.branchId) {
      state.branch = owner.branchId;
      branchSel.value = owner.branchId;
      fill();
      onChange({ ...state }, { branchChanged: true, personChanged: true });
      return;
    }
    onChange({ ...state }, { branchChanged: false, personChanged: true });
  });
  function selectPerson(id) {
    if (![...personSel.options].some(option => option.value === id)) return;
    personSel.value = id;
    personSel.dispatchEvent(new Event("change"));
  }
  return { nodes: [branchSel, personSel].filter(Boolean), get: () => ({ ...state }), selectPerson };
}

// 지국·특파원 필터에 맞는 증빙인가 — correspondentId 는 서버가 채운 값(특파원이 한 명인 지국은 자동)
export function matchesPerson(entry, { branch, person }) {
  if (branch && branch !== "all" && entry.branchId !== branch) return false;
  if (!person) return true;
  if (person === "shared") return sharedEntry(entry);
  if (person.startsWith("shared:")) return entry.branchId === person.slice(7) && sharedEntry(entry);
  return !sharedEntry(entry) && (person === "none" ? !entryCorrespondent(entry) : entryCorrespondent(entry) === person);
}
