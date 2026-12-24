import { IN_REVIEW, WRITING_STATUSES, NON_REVIEW_ACCOUNT_LABEL, isCoreAccount } from "./ui.js?v=bd9a6a7";
import { matchesPerson } from "./personfilter.js?v=bd9a6a7";
import { reviewReason } from "./reviewreason.js?v=bd9a6a7";

export const REVIEW_ACCOUNTS = Symbol("결재 대상 전체");
export const NON_REVIEW_ACCOUNTS = Symbol(NON_REVIEW_ACCOUNT_LABEL);
export function matchesAccount(filter, account) {
  const name = account?.trim();
  if (filter === REVIEW_ACCOUNTS) return isCoreAccount(name);
  if (filter === NON_REVIEW_ACCOUNTS) return Boolean(name) && !isCoreAccount(name);
  return !filter || name === filter;
}

// 각 프리셋은 자기 조건만 제외한다. 목록과 계정 건수는 같은 상태 필터를 공유한다.
export function entryFilters(rows, state, reason = "") {
  if (reason) {
    const base = entryFilters(rows, state);
    const matching = rows.filter(e => reviewReason(e)?.kind === reason);
    return {...entryFilters(matching, state), forReasons:base.list};
  }
  const group = state.status === "writing" ? WRITING_STATUSES : state.status === "review" ? IN_REVIEW : null;
  const byStatus = rows.filter(e => !state.status || (group ? group.has(e.status) : e.status === state.status));
  const person = e => matchesPerson(e, state);
  const account = e => matchesAccount(state.account, e.account);
  const forAccounts = byStatus.filter(person);
  return {
    forPeople: byStatus.filter(account),
    forStatuses: rows.filter(e => person(e) && account(e)),
    countAccount: value => forAccounts.filter(e => matchesAccount(value, e.account)).length,
    list: forAccounts.filter(account),
  };
}
