// 도움말 — 결재 흐름, 역할별 안내, 자주 묻는 질문, 현재 AI 적격 정책.
import { api } from "../api.js?v=0c8d29e";
import { ACCOUNTS, NON_REVIEW_ACCOUNT_LABEL, ROLE, chip, clear, dateTime, displayTeamName, h, icon, spinner, policyVer } from "../ui.js?v=0c8d29e";
import { BUILD, VERSION } from "../version.js?v=0c8d29e";
import { pageHeader } from "./shell.js?v=0c8d29e";

const decision = {
  tasks: [["receipt", "증빙 확인"], ["search", "비적격 사유 검토"], ["check", "승인·불승인 결정"]],
  link: ["inbox", "결재함"],
};
const MY_TASK = {
  staff: { tasks: [["receipt", "원본·금액 확인"], ["edit", "적요 작성"], ["send", "증빙 제출"]], link: ["entries", "증빙 조회"] },
  imc: { tasks: [["shield", "원본·AI 판정 확인"], ["edit", "필요시 금액 정정"], ["list", "적격 여부 분류"]], link: ["inbox", "결재함"] },
  intl_head: decision,
  division_head: decision,
  finance: { tasks: [["edit", "증빙 확인·정정"], ["sliders", "한도·환율 설정"], ["shield", "AI 정책 관리"]], link: ["settle", "정산 출력"] },
  admin: { tasks: [["user", "지국 관리"], ["sliders", "한도·정산 설정"], ["shield", "AI 정책 관리"]], link: ["bureau", "지국 관리"] },
  master: { tasks: [["user", "계정 관리"], ["shield", "권한 설정"], ["layers", "AI 사용량 확인"]], link: ["master", "통합관리"] },
};

function roleGuide(me) {
  const role = me.role === "admin" && me.master ? "master" : me.role;
  const guide = MY_TASK[role];
  if (!guide) return null;
  const [route, label] = guide.link;
  const sequence = ["staff", "imc", "intl_head", "division_head"].includes(role);
  return h("section", { class: "help-role", "aria-label": "내 역할" },
    h("div", { class: "role-identity" },
      h("span", { class: "role-id", "aria-hidden": "true" }, icon("user")),
      h("div", {}, h("h2", {}, "내 역할"), h("strong", {}, role === "master" ? "통합관리 마스터" : ROLE[role]))),
    h(sequence ? "ol" : "ul", { class: "role-tasks" }, guide.tasks.map(([symbol, text], i) =>
      h("li", {}, sequence && i ? icon("chevron", "ic task-next") : null,
        h("span", {}, icon(symbol)), text))),
    h("a", { class: "role-link", href: "#/" + route }, label, icon("chevron")));
}

const FAQ = [
  ["AI 1차 적격 검증은 무엇인가요?", "보도BIZ팀과 재무팀이 계정(취재비·경상비·차량유지비)별로 정한 '이런 경우 비적격' 기준을 AI 가 먼저 적용합니다. 증빙을 올리면 바로 판정해 위반이면 '검토 필요'로 알려 주고, 제출할 때 다시 판정해 위반이면 결재선에 올리지 않고 자동 반려합니다. 사람이 모든 영수증의 기준 위반 여부를 일일이 보지 않아도 되도록, AI 판정과 근거가 증빙과 결재 이력에 남습니다."],
  ["AI 가 잘못 반려한 것 같아요.", "업무상 필요한 지출이면 증빙을 열어 [보도BIZ팀에 제출] 할 때 소명을 적으세요. 소명과 함께 보도BIZ팀으로 넘어가 사람이 판단합니다. AI 는 정책에 적힌 기준만 쓰고, 판단할 정보가 부족하면 막지 않고 '판단 보류'로 결재자에게 넘깁니다."],
  ["AI 적격 정책은 누가 정하나요?", "보도BIZ팀과 재무팀이 함께 관리합니다. 적용 중인 기준은 이 화면의 [현재 AI 적격 정책]에서 확인할 수 있습니다."],
  ["반려되면 어떻게 되나요?", "어느 결재 단계에서든 사유를 적어 지국으로 반려할 수 있습니다. 증빙 상세 맨 위에 반려 사유가 표시되고, 지국 담당자가 고쳐서 다시 제출하면 보도BIZ팀 분류부터 다시 시작합니다. 지난 결재 이력은 증빙에 그대로 남습니다."],
  ["분기 한도를 넘으면 제출할 수 없나요?", "제출은 됩니다. 한도를 넘은 금액만큼이 비적격으로 처리되고, 그런 증빙은 보도BIZ팀이 적격으로 분류할 수 없어 국제부장 전결을 거칩니다. 한도는 보도BIZ팀이 지국·계정별로 설정합니다."],
  ["결재가 끝난 증빙의 한도 금액이 바뀌기도 하나요?", "아니요. 국제부장 단계로 넘어간 증빙과 결재 완료 증빙은 그때의 적격/비적격 금액이 고정됩니다(재무팀이 금액을 고치면 다시 계산). 아직 보도BIZ팀이 분류하기 전인 증빙은 한도를 바꾸면 새 한도로 다시 계산됩니다. 나중에 앞선 날짜의 영수증이 들어오면 그 영수증이 남은 한도를 쓰고, 한도가 찼다면 그 영수증이 비적격이 됩니다."],
  ["원화 영수증은 한도에 들어가나요?", "한도 판정에는 들어가지 않습니다. 지국 통화(뉴욕은 달러)와 다른 통화 영수증은 한도 현황에 현재 환율로 환산해 '참고용'으로만 더해 보이고, 적격/비적격 계산에서는 빠집니다. 환산액은 정산 시점 환율과 다를 수 있습니다."],
  ["정산 분기는 어떻게 정해지나요?", "영수증 사용일이 속한 분기로 자동 지정됩니다. 다른 분기에 정산해야 하면 지국 담당자가 증빙에서 분기를 직접 바꿀 수 있고, 직접 바꾼 분기는 사용일을 고쳐도 따라 바뀌지 않습니다."],
  ["제출한 증빙을 고치고 싶어요.", "보도BIZ팀이 분류하기 전(보도BIZ팀 결재중)이면 증빙을 열어 [제출 취소]로 되돌린 뒤 고쳐서 다시 제출하세요. 이미 분류됐다면 수정할 수 없으니 보도BIZ팀·국제부장에 반려를 요청하세요. 반려되면 다시 고쳐서 제출할 수 있습니다."],
  ["결재를 잘못 눌렀어요.", "각 팀은 자기 팀이 마지막으로 한 결재(승인·분류·불승인)를 다음 단계가 처리하기 전까지 증빙 상세의 [내 결재 취소]로 되돌릴 수 있습니다. 취소하면 직전 단계로 돌아가고 이력에 남습니다. 다음 단계가 이미 처리했다면 그 담당자에게 반려를 요청하세요."],
  ["촬영만 하고 제출하지 않으면 어떻게 되나요?", "사진과 수정값은 촬영앱 초안에 저장됩니다. 이어쓰기 링크에서 작성한 내용을 불러올 수 있고, 최종 제출하면 관리웹 증빙 목록에 등록됩니다."],
  ["월별 정산과 분기별 정산 중 무엇으로 하나요?", "보도BIZ팀·재무팀이 '한도·정산 설정'에서 정합니다. 바꾸면 증빙 조회·결재함·한도·정산 출력이 그 단위로 바뀝니다. 한도는 분기 값으로 저장하고 월별이면 분기 ÷ 3 으로 계산합니다. 기간은 영수증 사용일 기준이며 증빙에서 직접 바꿀 수 있습니다."],
  ["비결재 증빙은 어떻게 올리나요?", `계정 목록의 ‘${NON_REVIEW_ACCOUNT_LABEL}’에서 통신비·급여·임차료 등 해당 계정을 골라 올리세요. 별도 보관·결재 없이 정산에 자동 반영됩니다. 상세에서 바로 수정할 수 있으며, 금액 미확인·결제 대기는 증빙 근거에 표시됩니다.`],
  ["전표에 붙일 증빙은 어떻게 받나요?", "'정산 출력'에서 계정별 [증빙 PDF]를 누르면 원본을 엑셀과 같은 번호·순서로 한 쪽에 한 장씩 모은 PDF 를 받습니다."],
  ["여기서 말하는 '결재'는 ERP 전표 결재인가요?", "아니요. 이 시스템 안의 결재(보도BIZ팀 분류 → 국제부장 전결)입니다. 재무팀 결재는 이 시스템에서 하지 않고 ERP 전표 결재에서 진행합니다."],
  ["개인 정산과 지국 공용은 어떻게 나누나요?", "특파원이 1명인 지국은 모든 증빙을 해당 담당자의 조회와 정산에 모읍니다. 2명인 지국은 취재비·차량유지비 등 개인 비용을 특파원별로, 경상비·사무실 임차료·통신비·급여를 지국 공용으로 모읍니다."],
  ["여러 쪽 PDF도 올릴 수 있나요?", "한 번에 50개까지 선택할 수 있습니다. 파일당 최대 200쪽이며 한 파일씩 처리합니다. A4 한 쪽에 증빙 하나인 PDF는 페이지별로 판독하고, 표지 합계와 급여 부속 명세는 중복 집계하지 않습니다. 실패한 파일을 다시 올리면 저장된 성공 페이지의 판독을 재사용합니다."],
  ["정산 엑셀은 어떻게 받나요?", "정산 출력에서 지국·공용 또는 특파원·기간을 고르세요. 지국용 요청서는 세부내역 3개 시트와 통합 정산서를, 본사용 내역서는 지급대상·적용환율·원화금액·근거를 제공합니다. 등록된 증빙을 집계하며, 과거 양식의 규정액이나 송금액은 재사용하지 않습니다. 송금·이월액과 미확인 환율은 파일에서 확인하세요."],
  ["같은 영수증을 두 번 올렸어요.", "같은 파일은 한 번만 등록합니다. 다른 파일에서 비슷한 거래가 발견되면 따로 표시하니 중복 여부를 확인하세요. 파일 합계를 펼치면 개별 거래를 볼 수 있습니다."],
];

function diagram(role) {
  const mine = role === "division_head" ? "intl_head" : role;
  const step = (key, symbol, label, hint) => h("div", { class: "route-step" + (key === mine ? " mine" : "") },
    h("span", {}, icon(symbol)), h("div", {},
      h("strong", {}, label, key === mine ? h("em", {}, "내 담당") : null), h("small", {}, hint)));
  const result = (symbol, text) => h("b", {}, icon(symbol), text);
  return h("div", { class: "route-map" },
    h("div", { class: "route-trunk" },
      step("staff", "send", "지국 제출", "원본·금액 확인 후 제출"), icon("chevron"),
      step("ai", "shield", "AI 정책 검증", "정책 위반 시 자동 반려"), icon("chevron"),
      step("imc", "list", "보도BIZ팀", "금액 확인 후 적격 여부 분류")),
    h("div", { class: "route-fork", "aria-hidden": "true" }, h("i"), h("i")),
    h("div", { class: "route-lanes" },
      h("section", { class: "direct" },
        h("h3", {}, icon("check"), "적격"),
        h("strong", {}, "보도BIZ팀에서 결재 완료"),
        result("file", "정산 출력에 포함")),
      h("section", { class: "extra" + (mine === "intl_head" ? " mine" : "") },
        h("h3", {}, icon("alert"), "비적격 · 한도 초과", mine === "intl_head" ? h("em", {}, "내 담당") : null),
        h("strong", {}, "국제부장 전결", h("small", {}, "보도본부장도 처리 가능")),
        h("div", {}, result("check", "승인 시 완료"), result("x", "불승인 시 지급 제외")))),
    h("div", { class: "route-notes" },
      step("return", "return", "반려 시 보완 후 재제출", "AI 반려 시 소명 가능"),
      step("other", "file", "비결재 실비", "업로드 → 정산 자동 반영"),
      step("finance", "print", "재무팀", "전표 결재는 ERP에서 진행")));
}

export function renderHelp(el, { me }) {
  el.append(
    pageHeader({ title: "도움말" }),
    h("div", { class: "help-sections" },
      roleGuide(me),
      h("section", { class: "card help-overview", "aria-labelledby": "help-flow-title" },
        h("h2", { class: "help-title", id: "help-flow-title" }, "결재 흐름"),
        diagram(me.role)),
      h("section", { class: "card help-faq", "aria-labelledby": "help-faq-title" },
        h("h2", { class: "help-title", id: "help-faq-title" }, "자주 묻는 질문"),
        h("div", { class: "faq" }, FAQ.map(([q, a]) => h("details", { class: "faq-item" },
          h("summary", {}, h("span", {}, q), icon("chevron", "ic faq-ic")), h("p", {}, a))))),
    ),
    h("p", { class: "muted small help-foot" }, `EASY SCAN 관리웹 v${VERSION}${BUILD === "dev" ? " · dev" : ` · ${BUILD}`} — 문의: 보도BIZ팀`),
  );
}

// 현재 AI 적격 정책(읽기 전용) — 지국 담당자도 무엇이 비적격인지 알 수 있게
function policyCard() {
  const box = h("div", {}, h("div", { class: "card-loading" }, spinner(true)));
  api
    .get("/policies")
    .then((p) => {
      clear(box).append(
        !p.enabled
          ? h("p", { class: "muted small" }, "AI 1차 적격 검증이 꺼져 있습니다. 증빙은 AI 검증 없이 보도BIZ팀으로 갑니다.")
          : h("div", { class: "policy-read" }, ACCOUNTS.map((a) => {
              const x = p.accounts[a] || {};
              const lines = (x.rules || "").split("\n").map((l) => l.replace(/^\s*[-·•]\s*/, "").trim()).filter(Boolean);
              const on = x.enabled !== false && lines.length > 0;
              return h("div", { class: "policy-read-acc" },
                h("div", { class: "policy-read-head" }, h("b", {}, a), on ? chip(`${lines.length}개 기준`, "info") : chip("적용 안 함", "muted")),
                on ? h("ul", { class: "tips" }, lines.map((l) => h("li", {}, l))) : h("p", { class: "muted small" }, "이 계정은 AI 정책 검증을 하지 않습니다."));
            })),
        p.version ? h("p", { class: "muted small policy-read-foot" }, `정책 ${policyVer(p.version)} · ${p.updatedTeam ? `최종 수정 ${displayTeamName(p.updatedTeam)} · ` : ""}${dateTime(p.updatedAt)} · 보도BIZ팀·재무팀 공용 관리`) : null,
      );
    })
    .catch(() => clear(box).append(h("p", { class: "muted small" }, "정책을 불러오지 못했습니다.")));
  return h("details", { class: "card help-policy help-disclosure" },
    h("summary", {}, h("span", {}, icon("shield"), "현재 AI 적격 정책"), icon("chevron", "ic help-chevron")),
    h("div", { class: "help-policy-body" }, box));
}
