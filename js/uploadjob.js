// 증빙 업로드 작업 — 화면(뷰)과 분리해 두어, 업로드 중·처리 후에 다른 메뉴로 갔다 와도 상태가 남는다.
//  · 진행 중: 모달 프로그레스 바(파일 전송 → AI 인식 → 정리). 메뉴를 이동해도 모달과 처리는 계속된다.
//  · 처리 결과: 업로드마다 '처리 결과' 기록으로 남는다(확인 절차 없음, 직접 지울 수 있음). 이 브라우저에 계정별로 최근 5회만 보관한다.
// 처리 기록은 작성중·검토 필요·보관 완료 상태를 함께 보여 준다.
import { runIntake } from "./intakequeue.js?v=dece503";
import { api } from "./api.js?v=dece503";
import { bytes, h, toast } from "./ui.js?v=dece503";

const KEY = "es7.upload-history";
const MAX_QUEUE = 5;
const listeners = new Set();

let owner = null; // 기록 소유자(로그인 이메일) — 같은 브라우저에서 계정을 바꿔도 남의 결과가 보이지 않게
let queue = [];
let job = null; // 진행 중인 업로드

const storageKey = () => `${KEY}.${owner}`;

function load() {
  try {
    const v = JSON.parse(localStorage.getItem(storageKey()) || "[]");
    return Array.isArray(v) ? v.slice(0, MAX_QUEUE) : []; // 예전에 쌓인 기록도 최근 5회까지만
  } catch {
    return [];
  }
}
function save() {
  if (!owner) return;
  try {
    if (queue.length) localStorage.setItem(storageKey(), JSON.stringify(queue));
    else localStorage.removeItem(storageKey());
  } catch {
    /* 저장소를 못 쓰는 환경에서는 메모리에서만 유지 */
  }
}
function emit(event) {
  save();
  listeners.forEach((fn) => fn(event));
}

export function initUploadQueue(me) {
  owner = me.email || me.uid || "me";
  queue = load();
}
// 로그아웃 시 — 메모리의 기록만 비운다(저장된 기록은 계정별로 남아, 다시 로그인하면 보인다).
export function resetUploadQueue() {
  if (job) job.cancelled = true;
  owner = null;
  queue = [];
}
export const getQueue = () => queue;
export const isBusy = () => !!job;
// 기록 지우기 — 증빙 자체는 서버에 그대로 있고, 이 화면의 처리 결과 기록만 지운다.
export function dismiss(id) {
  queue = queue.filter((b) => b.id !== id);
  emit("dismiss");
}
export function dismissAll() {
  queue = [];
  emit("dismiss");
}
export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// 큐에는 결과 화면에 필요한 값만 둔다(저장 용량·노출 최소화).
function slim(r) {
  return {
    uploads: r.uploads || [],
    entries: (r.entries || []).map((e) => ({
      entryId: e.entryId,
      sources: e.sources || [],
      txnDate: e.txnDate,
      quarter: e.quarter,
      month: e.month,
      merchantKo: e.merchantKo,
      merchant: e.merchant,
      docType: e.docType,
      currency: e.currency,
      amount: e.amount,
      ineligibleAmount: e.ineligibleAmount,
      status: e.status,
      flagCount: (e.flags || []).length,
      aiGate: e.aiGate ? { verdict: e.aiGate.verdict, summary: e.aiGate.summary, violations: e.aiGate.violations || [] } : null,
      notices: e.notices || [],
      fileNames: [...new Set((e.sources || []).map((s) => s.fileName))],
    })),
    merged: r.merged || [],
    skippedFiles: r.skippedFiles || [],
    ignored: r.ignored || [],
    referenceFiles: (r.uploads || []).filter((upload) => upload.referenceOnly),
    // 묶음 단위 알림 중 증빙에 붙지 않는 것(인식 실패·쪽수 초과)만. 나머지는 증빙별 알림과 같다.
    notices: (r.notices || []).filter((n) => n && typeof n === "object" && ["PAGE_FAILED", "PAGES_TRUNCATED", "REGISTER"].includes(n.code)),
  };
}

// ── 진행률 ──
const STEPS = [["send", "파일 전송"], ["ai", "AI 인식"], ["verify", "저장 확인"]];

function openModal() {
  const fill = h("div", { class: "pbar-fill" });
  const bar = h("div", { class: "pbar", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100", "aria-label": "업로드 진행률" }, fill);
  const pct = h("span", { class: "pbar-pct" }, "0%");
  const stage = h("div", { class: "progress-stage" });
  const steps = h("ol", { class: "psteps" }, STEPS.map(([k, l]) => h("li", { class: "pstep", dataset: { k } }, l)));
  const body = h(
    "div",
    { class: "modal progress-modal", role: "dialog", "aria-modal": "true", "aria-live": "polite" },
    h("div", { class: "modal-title" }, "증빙을 올리고 있습니다"),
    stage,
    bar,
    h("div", { class: "pbar-row" }, h("span", { class: "muted small" }, `${job.count}개 파일 · ${bytes(job.total)}`), pct),
    steps,
    h("div", { class: "muted small progress-foot" }, "파일마다 결과를 저장합니다. 처리 중에는 탭을 열어 두세요."),
    job.count > 1 ? h("div", {class:"modal-actions"}, h("button", {class:"btn btn-ghost", onclick(e) {
      job.pause = true;
      e.currentTarget.disabled = true;
      e.currentTarget.textContent = "현재 파일 처리 후 중지합니다";
    }}, "현재 파일까지 처리")) : null,
  );
  const back = h("div", { class: "modal-back" }, body);
  document.body.append(back);

  const paint = () => {
    const p = Math.floor(100 * job.finished / job.count);
    fill.style.width = `${p}%`;
    pct.textContent = `${p}%`;
    bar.setAttribute("aria-valuenow", String(p));
    const label = {send:"전송", retry:"재전송", ai:"판독", verify:"저장 확인"}[job.stage];
    stage.textContent = `${job.finished}/${job.count} 처리 · ${label} 중 · ${job.name || ""}`;
    stage.style.overflowWrap = "anywhere";
    const cur = job.stage === "retry" ? "send" : job.stage;
    const idx = STEPS.findIndex(([k]) => k === cur);
    [...steps.children].forEach((li, i) => {
      li.classList.toggle("on", i === idx);
      li.classList.toggle("past", i < idx);
    });
  };
  paint();
  return {
    paint,
    close() {
      back.remove();
    },
  };
}

const guard = e => {
  e.preventDefault();
  e.returnValue = "";
};

export async function startUpload(files, account, quarter = "auto", correspondent = "") {
  if (job || !files.length) return files;
  const current = job = { count: files.length, total: files.reduce((a,f)=>a+f.size,0), stage:"send", finished:0 };
  const modal = openModal();
  const active = () => !current.cancelled;
  const batch = { id:String(Date.now()), at:Date.now(), account, quarter, fileCount:files.length, result:slim({}) };
  const checkpoint = (r, finished, retryCount) => {
    current.finished = finished;
    current.stage = "verify";
    modal.paint();
    batch.finished = finished;
    batch.retryCount = retryCount;
    batch.pending = files.slice(finished).map(f => f.name);
    batch.result = slim(r);
    queue = [batch, ...queue.filter(b => b.id !== batch.id)].slice(0, MAX_QUEUE);
    save();
  };
  checkpoint({}, 0, 0);
  window.addEventListener("beforeunload", guard);
  let remaining = files;
  try {
    remaining = await runIntake(files, {
      active, checkpoint, pause: () => current.pause,
      progress(i, stage, file) {
        current.name = file.name;
        current.stage = account === "급여조정표" && stage === "ai" ? "verify" : stage;
        modal.paint();
      },
      send(file, id, onSent) {
        const fd = new FormData();
        fd.append("files", file, file.name);
        fd.append("request_id", id);
        fd.append("account", account);
        fd.append("quarter", quarter);
        if (correspondent) fd.append("correspondent", correspondent);
        return api.postFormProgress("/intake", fd, {onSent});
      },
      lookup: (digest, id) => api.get(`/intake/status/${digest}?request_id=${id}`, AbortSignal.timeout(12000)),
    });
  } catch {
    remaining = files;
    toast("처리가 중단됐습니다. 최근 처리 내역을 확인해 주세요.", "warn");
  } finally {
    window.removeEventListener("beforeunload", guard);
    modal.close();
    job = null;
  }
  if (active()) {
    const summary = [`증빙 ${batch.result.entries.length}건`, remaining.length && `재시도 ${remaining.length}개`,
      batch.result.skippedFiles.length && `건너뜀 ${batch.result.skippedFiles.length}개`].filter(Boolean);
    toast(summary.join(" · "), remaining.length || batch.result.skippedFiles.length ? "warn" : "ok");
    emit("done");
  }
  return remaining;
}
