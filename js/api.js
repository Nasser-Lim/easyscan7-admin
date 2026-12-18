// 인증(Firebase Auth REST) + 백엔드 호출. SDK 없이 fetch 만 쓴다.
// 세션은 sessionStorage(탭을 닫으면 사라짐). ID 토큰은 1시간이라 만료 1분 전에 refresh 토큰으로 갱신한다.
const C = window.ES7_CONFIG;
const KEY = C.firebase.emulator ? "es7.session.emulator" : "es7.session";
const authBase = (host) => C.firebase.emulator ? `http://localhost:9099/${host}` : `https://${host}`;
const listeners = new Set();

let session = load();

function load() {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) || "null");
  } catch {
    return null;
  }
}
function save(s) {
  session = s;
  try {
    if (s) sessionStorage.setItem(KEY, JSON.stringify(s));
    else sessionStorage.removeItem(KEY);
  } catch {
    /* 저장소를 못 쓰는 환경에서도 메모리 세션으로 동작 */
  }
}

export function hasSession() {
  return !!(session && session.refreshToken);
}
export function onSignedOut(fn) {
  listeners.add(fn);
}

export class ApiError extends Error {
  constructor(status, detail) {
    super(typeof detail === "string" ? detail : (detail && detail.message) || `요청 실패 (${status})`);
    this.status = status;
    this.detail = detail;
  }
}

const AUTH_ERR = {
  INVALID_LOGIN_CREDENTIALS: "아이디 또는 비밀번호가 올바르지 않습니다.",
  INVALID_PASSWORD: "아이디 또는 비밀번호가 올바르지 않습니다.",
  EMAIL_NOT_FOUND: "아이디 또는 비밀번호가 올바르지 않습니다.",
  USER_DISABLED: "사용이 정지된 계정입니다. 관리자에게 문의하세요.",
  TOO_MANY_ATTEMPTS_TRY_LATER: "로그인 시도가 너무 많습니다. 잠시 후 다시 시도하세요.",
};

export async function login(email, password) {
  const r = await fetch(
    `${authBase("identitytoolkit.googleapis.com")}/v1/accounts:signInWithPassword?key=${encodeURIComponent(C.firebase.apiKey)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
    },
  );
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const code = (j.error && j.error.message) || "";
    throw new ApiError(r.status, AUTH_ERR[code.split(" ")[0]] || "로그인에 실패했습니다.");
  }
  save({
    idToken: j.idToken,
    refreshToken: j.refreshToken,
    email: j.email,
    expiresAt: Date.now() + Number(j.expiresIn || 3600) * 1000,
  });
}

export function passwordSetupUrl(url) {
  if (!C.firebase.emulator) return url;
  const code = new URL(url).searchParams.get("oobCode");
  if (!code) throw new Error("테스트 비밀번호 설정 코드를 확인할 수 없습니다.");
  return `${location.origin}${location.pathname}?auth=emulator#/setup?code=${encodeURIComponent(code)}`;
}

export async function setEmulatorPassword(oobCode, newPassword) {
  if (!C.firebase.emulator) throw new Error("이 환경에서는 비밀번호 설정 링크를 사용할 수 없습니다.");
  const url = `${authBase("identitytoolkit.googleapis.com")}/v1/accounts:resetPassword?key=${encodeURIComponent(C.firebase.apiKey)}`;
  const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ oobCode, newPassword }) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(response.status, "비밀번호 설정 링크가 만료되었거나 이미 사용되었습니다.");
  return data;
}

export function logout() {
  save(null);
  listeners.forEach((fn) => fn());
}

async function refresh() {
  const r = await fetch(`${authBase("securetoken.googleapis.com")}/v1/token?key=${encodeURIComponent(C.firebase.apiKey)}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: session.refreshToken }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(401, "세션이 만료되었습니다. 다시 로그인하세요.");
  save({
    ...session,
    idToken: j.id_token,
    refreshToken: j.refresh_token,
    expiresAt: Date.now() + Number(j.expires_in || 3600) * 1000,
  });
}

async function token() {
  if (!session) throw new ApiError(401, "로그인이 필요합니다.");
  if (Date.now() > session.expiresAt - 60_000) await refresh();
  return session.idToken;
}

async function request(path, { method = "GET", json, form, signal } = {}) {
  let t;
  try {
    t = await token();
  } catch (e) {
    logout();
    throw e;
  }
  const headers = { Authorization: `Bearer ${t}` };
  let body;
  if (json !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(json);
  } else if (form) {
    body = form;
  }
  const r = await fetch(C.apiBase + path, { method, headers, body, signal });
  if (r.status === 401) {
    logout();
    throw new ApiError(401, "세션이 만료되었습니다. 다시 로그인하세요.");
  }
  return r;
}

// 업로드 진행률이 필요한 요청(관리웹 증빙 업로드) — fetch 는 업로드 진행을 알려 주지 않아 XHR 을 쓴다.
// onUpload(loaded, total): 전송 중, onSent(): 전송이 끝나 서버가 처리를 시작함.
async function postFormProgress(path, form, { onUpload, onSent } = {}) {
  let t;
  try {
    t = await token();
  } catch (e) {
    logout();
    throw e;
  }
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open("POST", C.apiBase + path);
    x.timeout = 930000;
    x.ontimeout = () => reject(new ApiError(504, "서버 응답 시간이 초과되었습니다."));
    x.setRequestHeader("Authorization", `Bearer ${t}`);
    x.upload.onprogress = (e) => e.lengthComputable && onUpload && onUpload(e.loaded, e.total);
    x.upload.onload = () => onSent && onSent();
    x.onerror = () => reject(new ApiError(0, "서버에 연결하지 못했습니다. 네트워크를 확인하고 다시 시도하세요."));
    x.onabort = () => reject(new ApiError(0, "업로드가 취소되었습니다."));
    x.onload = () => {
      let j = {};
      try {
        j = JSON.parse(x.responseText || "{}");
      } catch {
        /* 본문이 JSON 이 아니면 빈 객체 */
      }
      if (x.status === 401) {
        logout();
        reject(new ApiError(401, "세션이 만료되었습니다. 다시 로그인하세요."));
        return;
      }
      if (x.status < 200 || x.status >= 300) reject(new ApiError(x.status, j.detail ?? j));
      else resolve(j);
    };
    x.send(form);
  });
}

async function parse(r) {
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(r.status, j.detail ?? j);
  return j;
}

export const api = {
  get: (p, signal) => request(p, {signal}).then(parse),
  post: (p, json) => request(p, { method: "POST", json }).then(parse),
  put: (p, json) => request(p, { method: "PUT", json }).then(parse),
  patch: (p, json) => request(p, { method: "PATCH", json }).then(parse),
  del: (p) => request(p, { method: "DELETE" }).then(parse),
  postForm: (p, form) => request(p, { method: "POST", form }).then(parse),
  postFormProgress,
  // 파일 내려받기 — 실패하면 서버가 준 사유(한글)를 그대로 던진다. filename 은 Content-Disposition 의 filename*(UTF-8)
  async download(p) {
    const r = await request(p);
    if (!r.ok) {
      const j = await r.json().catch(() => ({}));
      throw new ApiError(r.status, j.detail ?? j);
    }
    const m = /filename\*=UTF-8''([^;]+)/i.exec(r.headers.get("Content-Disposition") || "");
    return { blob: await r.blob(), filename: m ? decodeURIComponent(m[1]) : null };
  },
  async blob(p) {
    const r = await request(p);
    if (!r.ok) throw new ApiError(r.status, "원본을 불러오지 못했습니다.");
    return r.blob();
  },
};

export async function health() {
  const r = await fetch(C.apiBase + "/health");
  if (!r.ok) throw new Error("health");
  return r.json();
}
