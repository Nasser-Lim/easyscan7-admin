// 내 계정 — 역할·지국·계정 종류. 지국 담당자 외 역할은 메뉴가 준비 중임을 안내한다.
import { api } from "../api.js?v=ab00951";
import { ACCT, BRANCH, ROLE, hasSharedScope, branchCorrespondents, errorText, h } from "../ui.js?v=ab00951";
import { motionControl } from "../motion.js?v=ab00951";
import { pageHeader } from "./shell.js?v=ab00951";

const PERMS = {
  staff: ["자기 지국 증빙 업로드(관리웹·촬영앱)", "자기 지국 증빙 조회·수정·제출·제출 취소·삭제", "분기 한도 현황 조회", "정산 출력(자기 지국)"],
  imc: ["홈: 지국별 분기 한도 소진 현황", "전체 지국 증빙 조회", "적격/비적격 분류·반려·내 결재 취소", "지국별 분기 한도 설정", "AI 적격 정책 관리", "정산 출력"],
  intl_head: ["홈: 지국별 분기 한도 소진 현황", "전체 지국 증빙 조회", "비적격 증빙 전결(승인·불승인·반려)·내 결재 취소"],
  bureau_chief: ["보도국장 역할은 2026년 12월 폐지되어 이용할 수 있는 화면이 없습니다. 통합관리 마스터에게 계정 정리를 요청하세요."],
  division_head: ["홈: 지국별 분기 한도 소진 현황", "전체 지국 증빙 조회", "비적격 증빙 전결(승인·불승인·반려)·내 결재 취소"],
  finance: ["홈: 지국별 분기 한도 소진 현황", "전체 지국 증빙 조회", "증빙 금액 정정(결재 진행 중)", "송금 환율 입력", "지국별 분기 한도 설정", "AI 적격 정책 관리", "정산 출력"],
  admin: ["재무팀 권한 전체(결재 제외)", "지국별 분기 한도 설정·AI 적격 정책 관리·정산 출력", "계정·시스템 관리"],
};

export function renderAccount(el, { me }) {
  const ready = Boolean(PERMS[me.role]);
  const cloudStatus = me.cloudData ? h("p", { class: "card-note", role: "status" }, "운영 클라우드 연결 확인 중") : null;
  if (cloudStatus) {
    api.get("/accounts/cloud-profile").then(({ account }) => {
      cloudStatus.textContent = account
        ? `운영 계정 연결됨 · ${ROLE[account.role] || account.role} · 읽기 전용`
        : "운영 클라우드 연결됨 · 읽기 전용";
    }).catch((err) => { cloudStatus.textContent = errorText(err); });
  }
  el.append(
    pageHeader({ title: "내 계정", actions: [motionControl()] }),
    h(
      "div",
      { class: "grid-2" },
      h(
        "section",
        { class: "card" },
        h("div", { class: "card-head" }, h("div", { class: "card-title" }, "계정 정보")),
        h(
          "dl",
          { class: "kv" },
          h("dt", {}, "아이디"), h("dd", {}, me.email || "-"),
          h("dt", {}, "역할"), h("dd", {}, `${ROLE[me.role] || me.role} (${me.role})`),
          h("dt", {}, "지국"), h("dd", {}, me.branchId ? `${BRANCH[me.branchId] || me.branchId}지국` : "전체(본사)"),
          me.branchId ? [h("dt", {}, "특파원"), h("dd", {}, me.correspondentName || (branchCorrespondents(me.branchId).length === 1 ? branchCorrespondents(me.branchId)[0].name : "담당자 미지정"))] : null,
          h("dt", {}, "계정 종류"), h("dd", {}, me.acct === "shared" && !hasSharedScope(me.branchId) ? "지국 담당자 계정" : me.acct ? ACCT[me.acct] || me.acct : "-"),
        ),
        me.acct === "shared" && hasSharedScope(me.branchId)
          ? h("p", { class: "card-note" }, "임시 운영 중인 지국 공용 계정입니다. 개인 계정(회사 이메일)으로 전환될 예정이며, 비밀번호를 외부에 공유하지 마세요.")
          : null,
        cloudStatus,
      ),
      h(
        "section",
        { class: "card" },
        h("div", { class: "card-head" }, h("div", { class: "card-title" }, "이 계정의 권한")),
        h("ul", { class: "perm-list" }, (PERMS[me.role] || []).map((p) => h("li", {}, p))),
        ready ? null : h("p", { class: "card-note" }, "이 역할은 아직 정의되지 않았습니다. 관리자에게 문의하세요."),
      ),
    ),
  );
}
