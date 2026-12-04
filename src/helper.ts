import type { Feedback } from './feedback';
import {
  type CodeRow,
  type Page,
  clearInput,
  formatCode,
  looksLikeCode,
  normalizeCode,
  readRedeemOutcome,
  textOf,
} from './site';
import { deviceStore, sessionStore } from './storage';

export const BATCH_SIZE = 10;

const REDEEM_DELAY_MS = 800;
const MIN_MS_BETWEEN_AUTO_REDEEMS = 5000;
const REDEEM_SLOW_AFTER_MS = 30000;
const LOADING_ICON_GRACE_MS = 3000;
const REDEEM_RESULT_WAIT_MS = 1500;
const VERIFY_RESULT_WAIT_MS = 4000;
const RETRY_FAILED_CODE_AFTER_MS = 10000;
const REMOVE_RETRY_AFTER_MS = 3000;
const MAX_REMOVE_ATTEMPTS = 3;
const REMEMBERED_CODES_LIMIT = 5000;

const BATCH_LIMIT_ERROR = /up to 10/i;
const CAPTCHA_ERROR = /captcha/i;
const ALREADY_REDEEMED = /already redeemed/i;

export type Phase = 'scanning' | 'batchFull' | 'redeeming' | 'checkingRedeem' | 'redeemSlow';
export type PauseReason = 'user' | 'captcha' | 'leftover' | 'stuckRow';
export type CaptchaStop = 'submit' | 'redeem' | 'challenge';
export type Tone = 'success' | 'warning' | 'danger' | 'default';

export interface Note {
  message: string;
  tone: Tone;
  until: number;
}

export interface BatchResult {
  size: number;
  redeemed: number;
  failed: { code: string; reason: string }[];
  error: string;
  outcomeKnown: boolean;
}

export interface SessionStats {
  redeemed: number;
  batches: number;
  skipped: number;
}

interface PendingSubmit {
  code: string;
  startedAt: number;
  sawLoading: boolean;
  errorBefore: HTMLElement | null;
}

interface RedeemRun {
  size: number;
  startedAt: number;
  finishedAt: number;
  sawLoading: boolean;
  successListBefore: HTMLElement | null;
}

interface RowRemoval {
  code: string;
  startedAt: number;
  attempt: number;
}

export const acceptedRows = (rows: CodeRow[]) => rows.filter(row => row.accepted);

export class RedeemHelper {
  phase: Phase = 'scanning';
  pause: PauseReason | null = null;
  captchaStop: CaptchaStop | null = null;
  note: Note | null = null;
  lastBatch: BatchResult | null = null;
  stats: SessionStats = { redeemed: 0, batches: 0, skipped: 0, ...sessionStore.read('stats', {}) };

  private pending: PendingSubmit | null = null;
  private redeem: RedeemRun | null = null;
  private removal: RowRemoval | null = null;
  private batchFullSince = 0;
  private lastAutoRedeemAt = 0;
  private lastAddedCode: string | null = null;
  private lastWarnedCode: string | null = null;
  private retryAfter = new Map<string, number>();
  private redeemedCodes = new Set<string>(deviceStore.read<string[]>('redeemed', []));

  constructor(private feedback: Feedback) {}

  get pendingCode() {
    return this.pending?.code ?? null;
  }

  get redeemSize() {
    return this.redeem?.size ?? 0;
  }

  get stuckRowCode() {
    return this.pause === 'stuckRow' ? (this.removal?.code ?? null) : null;
  }

  togglePause() {
    if (this.pause) {
      this.pause = null;
      this.captchaStop = null;
      this.removal = null;
      this.lastAutoRedeemAt = 0;
    } else {
      this.pause = 'user';
    }
  }

  tick(page: Page, now: number) {
    if (this.followRedeem(page, now)) return;
    if (this.pending && !this.settleSubmit(page, now)) return;

    if (!this.pause && page.captchaChallengeShown) this.stopForCaptcha('challenge');
    if (this.pause) return;

    if (!page.verifying && this.removeRejectedRow(page, now)) return;

    if (page.rows.length >= BATCH_SIZE) {
      this.redeemWhenDue(page, now);
      return;
    }
    this.phase = 'scanning';
    if (!page.verifying) this.submitScannedCode(page, now);
  }

  private followRedeem(page: Page, now: number) {
    if (page.redeeming) {
      const startedOnTheSite = this.phase !== 'redeeming' && this.phase !== 'redeemSlow';
      if (startedOnTheSite) this.startRedeem(page, now);
      this.redeem!.sawLoading = true;
      if (this.phase === 'redeeming' && now - this.redeem!.startedAt > REDEEM_SLOW_AFTER_MS) this.phase = 'redeemSlow';
      return true;
    }

    if (this.phase === 'redeeming' || this.phase === 'redeemSlow') {
      const loadingIconMayStillAppear = !this.redeem!.sawLoading && now - this.redeem!.startedAt < LOADING_ICON_GRACE_MS;
      if (loadingIconMayStillAppear) return true;
      this.phase = 'checkingRedeem';
      this.redeem!.finishedAt = now;
    }

    if (this.phase === 'checkingRedeem') {
      const successList = page.successList !== this.redeem!.successListBefore ? page.successList : null;
      const resultShown = successList || page.redeemError;
      if (!resultShown && now - this.redeem!.finishedAt < REDEEM_RESULT_WAIT_MS) return true;
      this.finishRedeem(page, successList);
    }
    return false;
  }

  private startRedeem(page: Page, now: number) {
    this.phase = 'redeeming';
    this.redeem = {
      size: acceptedRows(page.rows).length,
      startedAt: now,
      finishedAt: 0,
      sawLoading: false,
      successListBefore: page.successList,
    };
  }

  private finishRedeem(page: Page, successList: HTMLElement | null) {
    const outcome = successList ? readRedeemOutcome(successList) : { redeemed: [], failed: [] };
    outcome.redeemed.forEach(code => this.redeemedCodes.add(code));
    this.rememberRedeemedCodes();

    this.stats.redeemed += outcome.redeemed.length;
    if (outcome.redeemed.length || !page.redeemError) this.stats.batches += 1;
    sessionStore.write('stats', this.stats);

    this.lastBatch = {
      size: this.redeem!.size,
      redeemed: outcome.redeemed.length,
      failed: outcome.failed,
      error: page.redeemError,
      outcomeKnown: !!successList || !!page.redeemError,
    };
    this.phase = 'scanning';

    if (CAPTCHA_ERROR.test(page.redeemError)) {
      this.stopForCaptcha('redeem');
    } else if (acceptedRows(page.rows).length) {
      // Pressing Redeem again on a batch the site just refused would repeat forever, so this waits for the user.
      this.pause = 'leftover';
      this.feedback.error();
    } else if (outcome.failed.length || page.redeemError) {
      this.feedback.error();
    } else {
      this.feedback.batchDone();
    }
  }

  private settleSubmit(page: Page, now: number) {
    const pending = this.pending!;
    if (page.verifying) pending.sawLoading = true;

    const row = page.rows.find(r => r.code === pending.code);
    const newError = !!page.verifyError && page.verifyError !== pending.errorBefore;
    const loadingFinished = pending.sawLoading && !page.verifying;
    const settled = row || newError || loadingFinished || now - pending.startedAt > VERIFY_RESULT_WAIT_MS;
    if (!settled || page.verifying) return false;

    this.pending = null;
    if (row?.accepted) this.onCodeAdded(pending.code, now);
    else if (!row) this.onSubmitFailed(page, pending.code, now);
    return true;
  }

  private onCodeAdded(code: string, now: number) {
    this.lastAddedCode = code;
    this.lastWarnedCode = null;
    this.showNote(`Added ${formatCode(code)}`, 'success', now, 2500);
    this.feedback.added();
  }

  private onSubmitFailed(page: Page, code: string, now: number) {
    const error = textOf(page.verifyError);
    if (BATCH_LIMIT_ERROR.test(error)) return;
    if (CAPTCHA_ERROR.test(error)) {
      this.stopForCaptcha('submit');
      return;
    }

    this.retryAfter.set(code, now + RETRY_FAILED_CODE_AFTER_MS);
    if (normalizeCode(page.input.value) === code) clearInput(page.input);
    this.showNote(`${formatCode(code)}: ${error || 'no answer from the site. Scan it again.'}`, 'danger', now, 8000);
    this.lastWarnedCode = code;
    this.feedback.error();
  }

  // The helper never retries or works around reCAPTCHA. It stops and leaves the next step to the user.
  private stopForCaptcha(stop: CaptchaStop) {
    this.pause = 'captcha';
    this.captchaStop = stop;
    this.note = null;
    this.feedback.error();
  }

  // Removing a row is a request to the site, and removals that overlap get lost, so this removes one row at a time.
  private removeRejectedRow(page: Page, now: number) {
    const rejected = page.rows.filter(row => !row.accepted);
    if (!rejected.length) {
      this.removal = null;
      return false;
    }

    const inProgress = this.removal && rejected.find(row => row.code === this.removal!.code);
    if (inProgress && now - this.removal!.startedAt < REMOVE_RETRY_AFTER_MS) return true;

    const target = inProgress ?? rejected[0];
    const attempt = inProgress ? this.removal!.attempt + 1 : 1;
    this.removal = { code: target.code, startedAt: now, attempt };

    if (attempt > MAX_REMOVE_ATTEMPTS || !target.removeButton) {
      this.pause = 'stuckRow';
      this.feedback.error();
      return true;
    }
    if (attempt === 1) this.reportRejected(target, now);
    target.removeButton.click();
    return true;
  }

  private reportRejected(row: CodeRow, now: number) {
    this.lastWarnedCode = row.code;
    this.stats.skipped += 1;
    sessionStore.write('stats', this.stats);

    if (ALREADY_REDEEMED.test(row.reason)) {
      this.redeemedCodes.add(row.code);
      this.rememberRedeemedCodes();
      this.showNote(`${formatCode(row.code)} was already redeemed. Removed it from the table.`, 'warning', now, 6000);
      this.feedback.warning();
    } else {
      this.retryAfter.set(row.code, now + RETRY_FAILED_CODE_AFTER_MS);
      this.showNote(`${formatCode(row.code)}: ${row.reason || 'not accepted.'} Removed it from the table.`, 'danger', now, 8000);
      this.feedback.error();
    }
  }

  private redeemWhenDue(page: Page, now: number) {
    if (this.phase !== 'batchFull') {
      this.phase = 'batchFull';
      this.batchFullSince = now;
    }
    const due =
      now - this.batchFullSince >= REDEEM_DELAY_MS && now - this.lastAutoRedeemAt > MIN_MS_BETWEEN_AUTO_REDEEMS;
    if (!due || page.verifying || page.redeemButton.disabled) return;

    this.lastAutoRedeemAt = now;
    this.startRedeem(page, now);
    page.redeemButton.click();
  }

  private submitScannedCode(page: Page, now: number) {
    if (!looksLikeCode(page.input.value)) return;
    const code = normalizeCode(page.input.value);
    const row = page.rows.find(r => r.code === code);

    if (row) {
      clearInput(page.input);
      // The camera keeps reading the card that was just added, so only older cards get a warning.
      if (row.accepted && code !== this.lastAddedCode) {
        this.warnOnce(code, `${formatCode(code)} is already in this batch`, 'default', now);
      }
      return;
    }
    if (this.redeemedCodes.has(code)) {
      clearInput(page.input);
      this.warnOnce(code, `${formatCode(code)} was already redeemed`, 'warning', now);
      return;
    }
    if ((this.retryAfter.get(code) ?? 0) > now) {
      clearInput(page.input);
      return;
    }

    this.pending = { code, startedAt: now, sawLoading: false, errorBefore: page.verifyError };
    page.submitButton.click();
  }

  private warnOnce(code: string, message: string, tone: Tone, now: number) {
    this.showNote(message, tone, now, 5000);
    if (this.lastWarnedCode === code) return;
    this.lastWarnedCode = code;
    this.feedback.warning();
  }

  private showNote(message: string, tone: Tone, now: number, ms: number) {
    this.note = { message, tone, until: now + ms };
  }

  private rememberRedeemedCodes() {
    deviceStore.write('redeemed', [...this.redeemedCodes].slice(-REMEMBERED_CODES_LIMIT));
  }
}
