// 저장된 증빙과 지국 장부 대조 결과만 읽는다. 경고로 결재 상태를 변경하지 않는다.
const cents = n => Math.round(n * 100);
const validDate = d => /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(Date.parse(d))
  && new Date(d).toISOString().slice(0, 10) === d;
const low = (v, min) => Number.isFinite(v) && v < min;
const issue = (kind, detail, action) => ({kind, detail, action});
const source = (detail, action) => issue("source", detail, action);
const ledger = (detail, action) => issue("ledger", detail, action);
const accounting = (detail, action) => issue("accounting", detail, action);

// 세부내역서에서 서버가 개별 증빙과 연결한 행만 사용한다. 미연결 행을 금액만으로 배정하지 않는다.
export function statementIssues(data, rows, branch, quarter) {
  const result = new Map();
  if (data?.period !== quarter) return result;
  const entries = new Map(rows.filter(e => e.branchId === branch && e.quarter === quarter && e.id).map(e => [e.id, e]));
  for (const group of data.groups || []) {
    for (const line of group.audit?.review || []) {
      const e = entries.get(line.entryId);
      const receiptAmount = line.receiptAmount ?? line.amount;
      if (!e || group.account !== e.account || line.cancelled || line.currency !== e.currency ||
          !Number.isFinite(line.amount) || !Number.isFinite(e.amount) || cents(receiptAmount) !== cents(e.amount) ||
          line.receiptDate !== e.txnDate || line.receiptMerchant !== e.merchant) continue;
      result.set(e.id, ledger(
        `장부 ${line.page}쪽 ${line.number}번 · ${line.date || "날짜 미상"} ${line.merchant || "상호 미상"} ${line.amount} ${line.currency} / 증빙 · ${e.txnDate || "날짜 미상"} ${e.merchant || "상호 미상"} ${e.amount} ${e.currency}`,
        cents(line.amount) !== cents(e.amount) ? "같은 거래의 금액 차이 후보입니다. 원본 금액과 장부 입력값을 대조해 주세요."
          : "동일 거래 후보입니다. 거래일과 가맹점을 확인해 주세요."));
    }
  }
  return result;
}

export function automaticReview(e) {
  const flagged = e.status === "flagged";
  if (!flagged && !["draft", "filed"].includes(e.status)) return null;
  if (e.statementIssue) return e.statementIssue;
  const meta = e.settlementEvidence || {};
  const notices = e.notices || [];
  const account = e.account || "";
  const files = (e.sources || []).map(s => s.fileName).join(" ");
  const context = [e.merchant, e.itemsSummaryKo, meta.basis, files].filter(Boolean).join(" ");
  const mismatch = notices.find(n => /^(LEDGER_MISMATCH:|장부 불일치)|(?:통장|장부|명세서).*(?:금액|지급액|출금액|계정).*불일치|사택·스튜디오 표기 상이/.test(n));
  if (mismatch)
    return ledger(mismatch.startsWith("LEDGER_") ? "장부 대조에서 차이가 발견됐습니다." : mismatch,
      "장부의 지급 내역과 원본의 기재 사항을 대조해 주세요.");
  const period = /^(\d{4})[.\/-](\d{1,2})\s*[~–-]\s*(\d{1,2})(?!\d)/.exec(meta.service_period || "");
  if (period && +period[2] >= 1 && +period[2] <= +period[3] && +period[3] <= 12) {
    const first = Math.ceil(+period[2]/3), last = Math.ceil(+period[3]/3);
    const named = /(?:^|\D)([1-4])분기/.exec(files);
    const target = /^(\d{4})Q([1-4])$/.exec(e.quarter);
    if (target && (target[1] !== period[1] || +target[2] < first || +target[2] > last))
      return ledger(`사용 기간 ${period[0]}과 등록 분기 ${e.quarter}가 겹치지 않습니다.`, "계약 기간과 실제 지급 분기를 확인해 주세요.");
    if (named && (first > +named[1] || last < +named[1]))
      return ledger(`사용 기간 ${period[0]}과 파일명의 ${named[1]}분기가 다릅니다.`, "이체 내역과 증빙의 대상 기간을 대조해 주세요.");
  }
  if (e.paymentPending)
    return accounting("결제 금액이 아직 확정되지 않았습니다.", "승인 내역과 최종 청구 금액을 확인해 주세요.");
  if (notices.some(n => /^(INCOMPLETE_FILE|PAGE_FAILED|PAGES_TRUNCATED|ORPHAN_CONTINUATION)(:|$)/.test(n)))
    return source("읽지 못했거나 연결되지 않은 페이지가 있습니다.", "원본 전체와 페이지 순서를 확인해 주세요.");
  if (meta.payroll_replaced)
    return accounting("취소 또는 대체 표시가 있는 급여명세서입니다.", "최종 지급 명세서와 중복 여부를 확인해 주세요.");
  if (/임차료/.test(account) && /이월|전월 잔액|solde antérieur/i.test(context))
    return accounting("임차료에 이전 잔액이 표시되어 있습니다.", "이번 기간 청구액과 이월분을 구분해 주세요.");
  if (e.amount == null || !Number.isFinite(e.amount) || !validDate(e.txnDate)) {
    const missing = [!Number.isFinite(e.amount) && "금액", !validDate(e.txnDate) && "사용일"].filter(Boolean);
    return source(`${missing.join("·")} 정보가 없거나 형식이 잘못됐습니다.`, "원본이 잘리지 않았는지 확인하고 값을 보완해 주세요.");
  }
  const parts = meta.payroll_components || [];
  if (parts.length && !e.splitFrom && !e.splitChildren?.length &&
      parts.every(p => ["salary","overtime","bonus"].includes(p.kind) && Number.isFinite(p.net_amount))) {
    const net = parts.reduce((sum, p) => sum + cents(p.net_amount), 0);
    if (net !== cents(e.amount)) return ledger(
      `급여 구성액 합계와 등록액의 차이는 ${(Math.abs(net-cents(e.amount))/100).toFixed(2)} ${e.currency || ""}입니다.`,
      "직원별 실수령액과 수수료를 제외한 이체액을 대조해 주세요.");
  }
  if ((meta.site === "office" && account.includes("사택")) || (meta.site === "housing" && /사무실|스튜디오/.test(account)))
    return ledger("증빙의 사용 장소와 등록 계정이 다릅니다.", "계약 주소가 사택인지 사무실인지 확인해 주세요.");
  if (e.branchId === "paris") {
    if ((account === "취재비" || account === "경상비") && /교통비/.test(files))
      return ledger(`파일명은 교통비, 등록 계정은 ${account}입니다.`, "장부의 사용 목적과 차량유지비 해당 여부를 확인해 주세요.");
    if (/webamende/i.test(e.merchant || "") && /간식|식사|식비/.test(e.itemsSummaryKo || ""))
      return ledger("납부처와 식비 적요가 일치하지 않습니다.", "카드 내역과 품목 영수증을 대조해 주세요.");
    if (/webamende/i.test(e.merchant || ""))
      return accounting("가맹점명만으로 업무 목적을 확인하기 어렵습니다.", "품목 영수증과 업무 용도를 확인해 주세요.");
    if (account === "취재비" && /sncf|imagine\s*r\b|기차표|교통비/i.test(context))
      return accounting("교통 관련 증빙이 취재비에 등록됐습니다.", "취재비 유지 또는 차량유지비 전환 여부를 확인해 주세요.");
    if (/차량관련비|차량유지비/.test(account) && /보험.*환급|보험.*커버|remboursement/i.test(context))
      return accounting("보험 보상 관련 내역이 있습니다.", "수리비와 환급액, 송금 수수료를 구분해 주세요.");
  }
  if (!flagged) return null;
  const conf = e.fieldConfidence || {};
  const amountConf = e.handwrittenTotal != null ? conf.handwritten_total ?? conf.printed_total : conf.printed_total;
  const dateConf = e.docType === "ONLINE_ORDER_INVOICE" ? conf.ordered_on ?? conf.transacted_on : conf.transacted_on;
  if (low(amountConf, .9) || low(dateConf, .85))
    return source("금액 또는 날짜의 판독 신뢰도가 낮습니다.", "최종 결제액과 거래일을 원본에서 확인해 주세요.");
  const calc = (e.deriveFlags || []).find(n => /판독|인식 실패|검산|합계 불일치|금액이 맞지|금액 계산/.test(n));
  if (calc) return accounting("검산 확인 필요 · " + calc, "판독 오류로 확정하지 않았습니다. 소계·세금·할인·수수료·팁 반영 여부를 확인해 주세요.");
  const q = e.txnDate.slice(0, 4) + "Q" + Math.ceil(Number(e.txnDate.slice(5, 7)) / 3);
  if (e.quarter && q !== e.quarter)
    return accounting(`거래일은 ${q}, 적용 분기는 ${e.quarter}입니다.`, "사용 기간과 청구일·지급일 중 정산 기준을 확인해 주세요.");
  if (e.branchId === "paris" && e.currency && e.currency !== "EUR")
    return accounting(`${e.currency}로 결제한 외화 증빙입니다.`, "재무팀 확정 환율과 유로 환산 근거를 확인해 주세요.");
  return accounting(null, "정산 기준을 회계 담당자와 확인해 주세요.");
}
