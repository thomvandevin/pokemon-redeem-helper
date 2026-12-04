import { BATCH_SIZE, type CaptchaStop, type RedeemHelper, type Tone, acceptedRows } from './helper';
import { type Page, formatCode, looksLikeCode, normalizeCode } from './site';

export interface PanelView {
  tone: Tone;
  label: string;
  count: number;
  countKnown: boolean;
  hint: string;
  alert: { tone: Tone; title: string; description: string } | null;
  note: { tone: Tone; message: string } | null;
  stats: string;
  paused: boolean;
  pageState: string;
}

type Status = Pick<PanelView, 'tone' | 'label' | 'hint' | 'alert'> & { countKnown?: boolean };

const CAPTCHA_TITLES: Record<CaptchaStop, string> = {
  submit: 'reCAPTCHA refused a code check',
  redeem: 'reCAPTCHA refused the redeem',
  challenge: 'The page is showing a reCAPTCHA check',
};

const plural = (count: number, word: string, plural = `${word}s`) => `${count} ${count === 1 ? word : plural}`;

export function describe(helper: RedeemHelper, page: Page, now: number): PanelView {
  const count = acceptedRows(page.rows).length;
  const status = describeStatus(helper, page, count);
  const note = helper.note && helper.note.until > now ? helper.note : null;
  const { redeemed, batches, skipped } = helper.stats;

  return {
    ...status,
    count,
    countKnown: status.countKnown ?? true,
    note: note && { tone: note.tone, message: note.message },
    stats:
      `This session: ${redeemed} redeemed in ${plural(batches, 'batch', 'batches')}` +
      (skipped ? `, ${plural(skipped, 'used code')} skipped` : ''),
    paused: !!helper.pause,
    pageState: helper.pause ? 'paused' : helper.phase,
  };
}

function describeStatus(helper: RedeemHelper, page: Page, count: number): Status {
  const codeInBox = looksLikeCode(page.input.value) ? formatCode(normalizeCode(page.input.value)) : null;
  const waitingHint = codeInBox ? `${codeInBox} waits in the box for the next batch.` : '';

  switch (helper.phase) {
    case 'redeemSlow':
      return {
        tone: 'danger',
        label: 'Redeem is taking long',
        hint: '',
        countKnown: false,
        alert: {
          tone: 'danger',
          title: 'Redeem is taking long',
          description: 'Check the page. The helper carries on once the Redeem button stops loading.',
        },
      };
    case 'redeeming':
    case 'checkingRedeem':
      return {
        tone: 'warning',
        label: `Redeeming ${plural(helper.redeemSize, 'code')}`,
        hint: waitingHint || 'A card you scan now waits in the box and goes into the next batch.',
        countKnown: false,
        alert: null,
      };
  }

  switch (helper.pause) {
    case 'captcha':
      return {
        tone: 'danger',
        label: 'Stopped',
        hint: '',
        alert: {
          tone: 'danger',
          title: CAPTCHA_TITLES[helper.captchaStop ?? 'submit'],
          description: `${captchaLeftovers(count, codeInBox)} Give it a minute, or solve the check if the page shows one, then tap Resume.`,
        },
      };
    case 'stuckRow':
      return {
        tone: 'danger',
        label: 'Stopped',
        hint: '',
        alert: {
          tone: 'danger',
          title: "Couldn't remove a code",
          description: `${formatCode(helper.stuckRowCode ?? '')} is still in the table. Remove it with its icon, then tap Resume.`,
        },
      };
    case 'leftover':
      return {
        tone: 'danger',
        label: 'Stopped',
        hint: '',
        alert: {
          tone: 'danger',
          title: 'Redeem left codes in the table',
          description: `${plural(count, 'code is', 'codes are')} still in the table. Check them, then tap Resume.`,
        },
      };
    case 'user':
      return { tone: 'default', label: 'Paused', hint: 'Scanned codes stay in the box until you tap Resume.', alert: null };
  }

  if (helper.phase === 'batchFull') {
    return { tone: 'warning', label: 'Batch full', hint: waitingHint || 'Redeem is pressed in a moment.', alert: null };
  }
  if (helper.pendingCode) {
    return { tone: 'success', label: `Checking ${formatCode(helper.pendingCode)}`, hint: '', alert: null };
  }
  if (count === 0 && helper.lastBatch) {
    const batch = helper.lastBatch;
    const firstFailure = batch.failed[0];
    const problem = firstFailure
      ? `${plural(batch.failed.length, 'code')} failed. ${formatCode(firstFailure.code)}: ${firstFailure.reason}`
      : batch.error;
    return {
      tone: 'success',
      label: 'Scan the next batch',
      hint: '',
      alert: {
        tone: problem ? 'warning' : 'success',
        title: batch.outcomeKnown ? `${batch.redeemed} of ${batch.size} redeemed` : 'Redeem finished',
        description: problem,
      },
    };
  }
  if (count === 0) {
    return { tone: 'success', label: 'Scan a code', hint: `Redeem is pressed for you after every ${BATCH_SIZE} codes.`, alert: null };
  }
  return { tone: 'success', label: 'Scan the next code', hint: `${BATCH_SIZE - count} more until Redeem.`, alert: null };
}

function captchaLeftovers(count: number, codeInBox: string | null) {
  if (count === 1) return 'The code in the table stays there.';
  if (count > 1) return `The ${count} codes in the table stay there.`;
  if (codeInBox) return `${codeInBox} is still in the box and wasn't used up.`;
  return 'No code was used up.';
}
