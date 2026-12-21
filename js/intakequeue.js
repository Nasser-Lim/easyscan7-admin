// 한 파일의 모든 쪽을 함께 판독한다. 지국 한도와 중복 검사를 위해 다음 파일은 저장 후 전송한다.
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const transient = status => [0, 408, 429, 500, 502, 503, 504].includes(status);
const retryableSkip = new Set(["processing", "storage_failed"]);
const pageError = n => ["PAGE_FAILED", "PAGES_TRUNCATED"].includes(n.code);

async function recover(file, id, lookup, wait, active) {
  if (!globalThis.crypto?.subtle) return null;
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", await file.arrayBuffer()));
  const digest = Array.from(hash, n => n.toString(16).padStart(2, "0")).join("");
  for (const ms of [1500, 3000, 6000, 10000, 15000]) {
    await wait(ms);
    if (!active()) return null;
    const r = await lookup(digest, id);
    if (r.state !== "processing") return r;
  }
  return { state: "processing" };
}

export async function runIntake(files, { send, lookup, progress, checkpoint, active, pause = () => false, wait = delay }) {
  const retry = [];
  const result = {uploads: [], entries: [], merged: [], ignored: [], notices: [], skippedFiles: []};
  for (const [i, file] of files.entries()) {
    if (!active()) break;
    const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2,"0")).join("");
    let response, stop = false;
    for (let attempt = 0; attempt < 2 && active(); attempt++) {
      progress(i, attempt ? "retry" : "send", file);
      try {
        response = await send(file, id, () => progress(i, "ai", file));
        if (!Array.isArray(response?.entries) || !Array.isArray(response.uploads))
          throw Object.assign(new Error("응답 형식 확인 필요"), {status:502});
        break;
      } catch (error) {
        response = null;
        const status = error.status ?? 0;
        stop = status === 401 || status === 403 || globalThis.navigator?.onLine === false;
        let message = error.message;
        if (transient(status) && active() && !stop) {
          progress(i, "verify", file);
          const saved = await recover(file, id, lookup, wait, active).catch(() => null);
          if (saved?.state === "done" || (saved?.state === "partial" && saved.notices?.length)) {
            response = saved;
            break;
          }
          // 504/연결 끊김은 저장 실패를 뜻하지 않는다. 미접수 또는 명시적 실패만 자동 재전송.
          if (!attempt && ["missing", "failed"].includes(saved?.state)) {
            await wait(status === 429 ? 8000 : 2000);
            continue;
          }
          message = saved?.state === "processing" ? "서버 처리 중입니다. 잠시 후 확인해 주세요."
            : "저장 결과를 확인하지 못했습니다. 증빙 조회 후 다시 시도해 주세요.";
        }
        response = { skippedFiles: [{fileName:file.name, reason:"unconfirmed", message}] };
        break;
      }
    }
    if (!active()) break;
    const offset = result.uploads.length;
    for (const key of ["uploads", "entries", "merged", "ignored", "skippedFiles"])
      result[key].push(...(response[key] || []));
    for (const n of response.notices || []) {
      if (n.code === "REGISTER") result.notices.push({...n, unit:[offset, n.unit?.[1] || 0, 0]});
    }
    const notices = (response.notices || []).filter(pageError);
    for (const n of notices) {
      const [, page = 0, doc = 0] = n.unit || [];
      result.notices.push({...n, unit:[offset, page, doc], message:file.name + " · " + (page+1) + "쪽 확인 필요"});
    }
    if (notices.length || response.state === "partial" ||
        response.skippedFiles?.some(s => retryableSkip.has(s.reason) || s.reason === "unconfirmed")) retry.push(file);
    checkpoint(result, i + 1, retry.length);
    if (stop || pause()) {
      retry.push(...files.slice(i + 1));
      break;
    }
  }
  return retry;
}
