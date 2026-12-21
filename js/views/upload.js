import { coverageCard } from "./coverage.js?v=d3ef37f";
// 증빙 업로드 — PDF·스크린샷 여러 개를 한 번에 올리면 AI 가 증빙으로 나눈다(POST /intake).
// 적용 분기를 직접 고르거나 사용일로 자동 결정한다. 업로드 진행·처리 결과 보관은 uploadjob.js 가 맡는다.
import {
  accountSelect, bytes, chip, clear, currentQuarter, errorText, field, h, icon, isCoreAccount, money, noticeParts, sharedAccount,
  quarterLabel, select, statusChip, tip, toast, branchCorrespondents,
} from "../ui.js?v=d3ef37f";
import { fileGroups, fileHeading } from "../evidencefile.js?v=d3ef37f";
import { aiGateMark } from "../aigate.js?v=d3ef37f";
import { api } from "../api.js?v=d3ef37f";
import { currentPeriod, periodOfEntry, periodOptions, unitName } from "../period.js?v=d3ef37f";
import { dismiss, dismissAll, getQueue, isBusy, startUpload, subscribe } from "../uploadjob.js?v=d3ef37f";
import { limitsCard } from "./limits.js?v=d3ef37f";
import { pageHeader } from "./shell.js?v=d3ef37f";

const MAX_FILES = 50;
const MAX_BYTES = 20 * 1024 * 1024;
const TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp", "image/heic"];
const SKIP_REASON = { processing: "처리 중", unconfirmed: "재시도 필요", unsupported: "형식 미지원", too_large: "용량 초과", invalid_file: "파일 확인 필요", duplicate_file: "이미 올린 파일", duplicate_in_batch: "중복 선택", storage_failed: "저장 실패" };

export function renderUpload(el, { me, go }) {
  let files = [];

  const account = accountSelect("", { required: true }, { branch: me.branchId, blank: "증빙 유형을 선택하세요" });
  const appliedQuarter = select([["auto", "사용일 기준 (자동)"],
    ...periodOptions(4, "quarter").map((q) => [q, quarterLabel(q)])], "auto", { "aria-label": "적용 분기" });
  const input = h("input", { type: "file", multiple: true, accept: ".pdf,.jpg,.jpeg,.png,.webp,.heic,application/pdf,image/*", class: "sr-only" });
  const list = h("div", { class: "file-list" });
  const uploadLabel = h("span", {}, "업로드·AI 판독");
  const submit = h("button", { class: "btn btn-primary btn-lg", type: "button", disabled: true }, icon("upload"), uploadLabel);
  const scopeBadge = h("div", { class: "upload-scope" });
  const summary = h("div", { class: "upload-summary muted" });
  const queueSlot = h("div", { class: "stack" });
  const coverageSlot = h("div", { class:"coverage-slot" });
  const limitsSlot = h("div", {});
  function refreshLimits() {
    const quarter = appliedQuarter.value === "auto" ? currentQuarter() : appliedQuarter.value;
    limitsSlot.replaceChildren(limitsCard(quarter));
    coverageSlot.replaceChildren(coverageCard(quarter, {person:person?.value}) || "");
  }
  appliedQuarter.addEventListener("change", refreshLimits);
  // 특파원 계정이 아닌 예전 지국 공용 계정(특파원이 여러 명인 지국)은 누구의 증빙인지 고른다 — 정산이 특파원별이라서
  const people = me.correspondentId ? [] : branchCorrespondents(me.branchId);
  const person = people.length > 1 ? select([["", "특파원 선택"], ...people.map((c) => [c.id, c.name])], "", { required: true, "aria-label": "특파원" }) : null;
  person?.addEventListener("change", () => { paint(); refreshLimits(); });

  const drop = h(
    "div",
    {
      class: "dropzone",
      tabindex: "0",
      role: "button",
      "aria-label": "파일 선택",
      onclick: () => !isBusy() && input.click(),
      onkeydown: (e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), !isBusy() && input.click()),
      ondragover: (e) => (e.preventDefault(), drop.classList.add("over")),
      ondragleave: () => drop.classList.remove("over"),
      ondrop: (e) => {
        e.preventDefault();
        drop.classList.remove("over");
        if (!isBusy()) add([...e.dataTransfer.files]);
      },
    },
    icon("upload", "ic dropzone-ic"),
    h("div", { class: "dropzone-title" }, "파일 선택 또는 드래그"),
    h("div", { class: "dropzone-desc" }, `PDF · JPG · PNG · WEBP · HEIC · ${MAX_FILES}개 · 파일당 20MB / 200쪽`),
  );
  input.addEventListener("change", () => {
    add([...input.files]);
    input.value = "";
  });

  function add(picked) {
    for (const f of picked) {
      const ok = TYPES.includes(f.type) || /\.(pdf|jpe?g|png|webp|heic)$/i.test(f.name);
      if (!ok) {
        toast(`${f.name}: 지원하지 않는 형식입니다`, "warn");
        continue;
      }
      if (f.size > MAX_BYTES) {
        toast(`${f.name}: 20MB를 넘습니다`, "warn");
        continue;
      }
      if (files.includes(f)) continue; // 이름과 크기만으로 중복 여부를 판단하지 않는다.
      if (files.length >= MAX_FILES) {
        toast(`한 번에 ${MAX_FILES}개까지 올릴 수 있습니다`, "warn");
        break;
      }
      files.push(f);
    }
    paint();
  }

  function paint() {
    const busy = isBusy();
    clear(list);
    files.forEach((f, i) =>
      list.append(
        h(
          "div",
          { class: "file-row" },
          icon(/pdf$/i.test(f.type) || /\.pdf$/i.test(f.name) ? "pdf" : "image", "ic file-ic"),
          h("div", { class: "file-meta" }, h("div", { class: "file-name" }, f.name), h("div", { class: "file-size" }, bytes(f.size))),
          h("button", { class: "icon-btn", type: "button", title: "빼기", disabled: busy, onclick: () => (files.splice(i, 1), paint()) }, icon("x")),
        ),
      ),
    );
    const total = files.reduce((a, f) => a + f.size, 0);
    summary.textContent = files.length ? `${files.length}개 파일 · ${bytes(total)}` : "선택한 파일이 없습니다";
    submit.disabled = busy || !files.length || !account.value || (person && !sharedAccount(account.value) && !person.value);
    uploadLabel.textContent = account.value === "급여조정표" ? "참고 자료 업로드" : "업로드·AI 판독";
    account.disabled = busy;
    appliedQuarter.disabled = busy;
    if (person) person.disabled = busy || sharedAccount(account.value);
    scopeBadge.replaceChildren(icon(sharedAccount(account.value) ? "home" : "user"), account.value ? (sharedAccount(account.value) ? "지국 공용" : "개인 정산") : "유형 선택");
  }
  account.addEventListener("change", paint);

  // 기록의 상태·금액은 업로드 당시 값이 아니라 **지금 값**(증빙 조회와 같은 값)으로 보여 준다 — 서버에서 한 번 받아 둔다
  let live = null; // { entryId: 증빙 } — 못 받으면 null(기록에 저장된 값으로 대체)
  async function refreshLive() {
    try {
      const { entries } = await api.get("/entries");
      live = Object.fromEntries(entries.map((e) => [e.id, e]));
    } catch {
      /* 현재 상태를 못 받아도 기록은 보여 준다 */
    }
    if (queueSlot.isConnected) paintQueue();
  }
  // 처리 결과 — 최근 5회만 보이고(더 오래된 것은 자동으로 밀려남), 카드마다 지울 수 있다. 증빙은 지워지지 않는다.
  function paintQueue() {
    clear(queueSlot);
    const q = getQueue();
    if (!q.length) return;
    queueSlot.append(
      h(
        "div",
        { class: "queue-head" },
        h("div", {}, h("div", { class: "card-title" }, "최근 처리")),
        q.length > 1 ? h("button", { class: "btn btn-ghost btn-sm", type: "button", onclick: dismissAll }, icon("trash"), h("span", {}, "모두 지우기")) : null,
      ),
      ...q.map((b) => batchView(b, go, live)),
    );
  }

  submit.addEventListener("click", async () => {
    if (!files.length || isBusy() || !account.value) return;
    const picked = [...files];
    const upload = startUpload(picked, account.value, appliedQuarter.value, sharedAccount(account.value) ? "" : person?.value || "");
    paint();
    files = await upload;
    if (queueSlot.isConnected) paint();
  });

  // 업로드가 끝나거나 결과를 치우면 다시 그린다. 이 화면을 떠나면(슬롯이 문서에서 빠지면) 구독을 끊는다.
  const off = subscribe((event) => {
    if (!queueSlot.isConnected) return off();
    if (event === "done") live = null;
    paintQueue();
    paint();
    if (event === "done") {
      refreshLive();
      refreshLimits();
      queueSlot.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  });

  refreshLimits();

  el.append(
    pageHeader({
      title: "증빙 업로드",
      help: "비결재 증빙은 판독 후 자동 보관됩니다. 검토가 필요한 건은 처리 결과에서 확인하세요.",
    }),
    h(
      "div",
      { class: "grid-main" },
      h(
        "div",
        { class: "stack" },
        h(
          "section",
          { class: "card" },
          h("div", { class: "card-head" }, h("div", { class: "card-title with-symbol" }, icon("sliders"), "정산 구분"), scopeBadge),
          h("div", { class: "form-row" },
            field(h("span", {}, "증빙 유형", tip("같은 유형의 파일을 한 번에 올려 주세요. 급여조정표는 참고 자료로 보관됩니다.")), account),
            person ? field(h("span", {}, "특파원", tip("개인 비용은 특파원을 고르세요. 지국 공용 비용은 자동으로 공용 정산에 모입니다.")), person) : null,
            field(h("span", {}, "적용 분기", tip("직접 고른 분기는 이번 업로드에서 새로 등록되는 증빙에 적용됩니다. 자동으로 두면 각 영수증의 사용일을 따릅니다.")), appliedQuarter)),
        ),
        h(
          "section",
          { class: "card" },
          h("div", { class: "card-head" }, h("div", { class: "card-title with-symbol" }, icon("receipt"), "증빙 파일")),
          drop,
          input,
          list,
          h("div", { class: "upload-foot" }, summary, submit),
        ),
        queueSlot,
      ),
      h("div", { class: "stack" }, limitsSlot, tipsCard()),
    ),
    coverageSlot,
  );
  paint();
  paintQueue();
  refreshLive();
}

function tipsCard() {
  const example = (left, right, stacked, end) => h("div", {class: "ef-example"},
    h("div", {}, h("span", {class:"ef-stack"}, icon("file"), stacked ? icon("file") : null), left),
    icon("chevron"), h("div", {}, icon(end), right));
  return h("section", {class: "card ef-guide"},
    example("결재 대상", "영수증별 단건", true, "list"),
    example("비결재 실비", "계정별 묶음", false, "sum"));
}

function whenText(at) {
  const d = new Date(at);
  const time = d.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString() ? time : `${d.getMonth() + 1}/${d.getDate()} ${time}`;
}

// 업로드 1회의 처리 결과(큐 항목).
function batchView(b, go, live) {
  const r = b.result;
  const cur = r.entries.find((e) => e.currency)?.currency || "USD";
  const currentStatus = (entry) => live ? live[entry.entryId]?.status : entry.status;
  const filed = r.entries.filter((entry) => currentStatus(entry) === "filed").length;
  const flagged = r.entries.filter((entry) => currentStatus(entry) === "flagged").length;
  const references = r.referenceFiles || [];
  const parts = [];
  if (b.pending?.length) parts.push(h("details", {class:"ef-alerts"},
    h("summary", {}, icon("clock"), `미완료 ${b.pending.length}개 · 파일 확인`),
    b.pending.map(name => h("div", {class:"small"}, name))));
  if (b.retryCount) parts.push(note("warn", "재시도 필요", `${b.retryCount}개 파일의 저장 결과를 확인해 주세요.`));
  parts.push(
    h(
      "div",
      { class: "result-stats" },
      stat("등록된 증빙", r.entries.length, "ok"),
      filed ? stat("보관 완료", filed, "ok") : null,
      flagged ? stat("검토 필요", flagged, "warn") : null,
      references.length ? stat("참고 자료", references.length, "ok") : null,
      r.merged.length ? stat("기존 기록", r.merged.length, "info") : null,
      r.skippedFiles.length ? stat("건너뛴 파일", r.skippedFiles.length, "warn") : null,
      r.ignored.length ? stat("합산 제외", r.ignored.length, "neutral") : null,
    ),
  );

  const entries = r.entries.map(x => {
    const c = live?.[x.entryId];
    return {...x, account: b.account, ...c, status: live && !c ? "deleted" : c?.status || x.status};
  });
  // 원본의 일부 쪽만 재시도한 경우도 최신 파일 전체를 한 번씩만 표시한다.
  const ids = new Set((r.uploads || []).filter(u => !u.referenceOnly).map(u => u.uploadId));
  const seen = new Set(entries.map(e => e.entryId));
  for (const e of Object.values(live || {})) {
    if (!seen.has(e.id) && ids.has(e.sources?.[0]?.uploadId)) entries.push({...e, entryId:e.id});
  }
  const failed = new Set(r.notices.map(n => r.uploads?.[n.unit?.[0]]?.uploadId).filter(Boolean));
  const groups = fileGroups(entries);
  for (const group of groups) {
    const key = group.rows[0].sources?.[0]?.uploadId;
    ids.delete(key);
    const rows = group.rows;
    const lines = rows.map(e => {
        const meta = e.settlementEvidence || {};
        const sub = [e.txnDate || "날짜 확인", meta.service_period, e.sources?.[0]?.page ? e.sources[0].page + "쪽" : ""].filter(Boolean);
        return h("button", {type:"button", class:"ef-line", disabled:e.status === "deleted", onclick:() => go(`entries/${e.entryId}?work=1`)},
          h("span", {class:"ef-name"}, h("strong", {}, meta.payee || e.merchantKo || e.merchant || e.account),
            h("small", {}, sub.join(" · "))),
          h("b", {}, money(e.amount, e.currency)), statusChip(e.status), aiGateMark(e.aiGate) || null, icon("chevron"));
      });
    if (isCoreAccount(rows[0].account?.trim())) parts.push(...lines);
    else parts.push(h("details", {class: "ef-file", open: groups.length === 1 && rows.length <= 5},
      h("summary", {class:"ef-heading"}, fileHeading(group, {partial:failed.has(key)})), lines));
  }
  for (const u of r.uploads || []) {
    if (ids.has(u.uploadId)) parts.push(note("warn", failed.has(u.uploadId) ? "판독 실패" : "신규 거래 없음", u.fileName));
  }

  const notes = [];
  for (const file of references) {
    notes.push(note("info", "참고 자료", file.fileName, async () => {
      try {
        const blob = await api.blob(`/uploads/${encodeURIComponent(file.uploadId)}/file`);
        const href = URL.createObjectURL(blob);
        h("a", { href, download: file.fileName }).click();
        setTimeout(() => URL.revokeObjectURL(href), 1000);
      } catch (error) {
        toast(errorText(error), "bad");
      }
    }));
  }
  const qs = [...new Set(r.entries.map((e) => periodOfEntry(e)))].filter(Boolean).sort();
  if (b.quarter && b.quarter !== "auto" && r.entries.length)
    notes.push(note("info", "적용 분기", `${quarterLabel(b.quarter)} · ${r.entries.length}건`));
  else if (qs.length > 1 || (qs.length === 1 && qs[0] !== currentPeriod()))
    notes.push(note("info", `정산 ${unitName()}`, `영수증 날짜에 따라 ${qs.map((q) => `${quarterLabel(q)} ${r.entries.filter((e) => periodOfEntry(e) === q).length}건`).join(", ")}`));
  for (const m of r.merged)
    notes.push(note("info", "기존 기록", `${m.merchant || "기존 증빙"} ${money(m.amount, cur)} (주문 ${m.orderNumber}) — ${m.fileNames.join(", ")}`, () => go(`entries/${m.entryId}?work=1`)));
  for (const s of r.skippedFiles) notes.push(note("warn", SKIP_REASON[s.reason] || "건너뜀", `${s.fileName} — ${s.message}`));
  for (const g of r.ignored) notes.push(note("neutral", "제외된 쪽", `${g.fileName} ${g.page}쪽 — 합산 제외`));
  for (const e of r.entries)
    for (const n of e.notices) {
      const p = noticeParts(n);
      notes.push(note(p.tone, p.label, `${e.merchant || "증빙"}: ${p.text}`));
    }
  // AI 1차 적격 검증 — 정책 위반·판단 보류만 알린다
  for (const x of r.entries) {
    const c = live?.[x.entryId];
    if (live && (!c || !["draft", "flagged"].includes(c.status))) continue; // 이미 제출·반려·삭제된 증빙은 상태 열이 말해 준다
    const e = c ? { ...x, aiGate: c.aiGate ?? x.aiGate } : x;
    const g = e.aiGate;
    if (g?.verdict === "fail")
      notes.push(note("bad", "AI 정책 위반", `${e.merchantKo || e.merchant || "증빙"}: ${(g.violations || []).map((v) => v.reason).join(" · ") || g.summary} — 그대로 제출하면 자동 반려됩니다. 고치거나 제출할 때 소명을 적어 주세요.`, () => go(`entries/${e.entryId}?work=1`)));
    else if (g?.verdict === "uncertain")
      notes.push(note("warn", "AI 판단 보류", `${e.merchantKo || e.merchant || "증빙"}: ${g.summary || "정책 위반 여부를 판단하지 못했습니다"} — 결재자가 직접 확인합니다.`));
  }
  for (const n of r.notices) {
    if (n.code === "REGISTER") {
      notes.push(note("info", "세부내역서", n.message));
      continue;
    }
    const p = noticeParts(`${n.code}: ${n.message}`);
    notes.push(note(p.tone, p.label, p.text));
  }

  return h(
    "section",
    { class: "card result" },
    h(
      "div",
      { class: "card-head" },
      h(
        "div",
        {},
        h("div", { class: "card-title" }, `${whenText(b.at)} 업로드 · ${b.account}`),
        h("div", { class: "card-sub" }, `파일 ${b.fileCount}개`),
      ),
      h("div", { class: "card-actions" }, h("button", { class: "btn btn-ghost btn-sm", type: "button", title: "이 처리 결과 기록을 지웁니다(증빙은 그대로)", onclick: () => dismiss(b.id) }, icon("trash"), h("span", {}, "지우기"))),
    ),
    parts,
    notes.length ? h("details", {class:"ef-alerts", open: failed.size > 0 || b.retryCount > 0}, h("summary", {}, icon("info"), `처리 내역 ${notes.length}건`), h("div", {class:"notes"}, notes)) : null,
  );
}

function stat(label, n, tone) {
  return h("div", { class: `rstat rstat-${tone}` }, h("div", { class: "rstat-n" }, String(n)), h("div", { class: "rstat-l" }, label));
}

function note(tone, label, text, onclick) {
  return h("div", { class: `note${onclick ? " note-link" : ""}`, onclick }, chip(label, tone), h("span", {}, text));
}
