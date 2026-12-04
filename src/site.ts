const CODE_PATTERN = /^[A-Z0-9]{3}-?[A-Z0-9]{4}-?[A-Z0-9]{3}-?[A-Z0-9]{3}$/i;

// The site is built with CSS modules, so its class names end in a build hash. These match on the stable prefix.
const SELECTORS = {
  form: '[class*="_verifyModule_"] form',
  input: '#code',
  submitButton: '[data-testid="verify-code-button"]',
  redeemButton: '[data-testid="button-redeem"]',
  loadingIcon: '[data-testid="button-loading"]',
  verifyError: '[class*="_verifyErrorMessage_"]',
  rows: '[class*="_redeemModule_"] tbody tr',
  rowCode: '[class*="_tdCode_"]',
  rowItem: '[class*="_tdLocalizedName_"]',
  rowRedeemedCount: '[class*="_tdTotalRedeemed_"]',
  rowRemoveButton: '[data-testid^="box-"]',
  successList: '[class*="_successList_"]',
  redeemError: '[class*="_redemptionErrorMessage_"]',
  captchaChallenge: 'iframe[src*="recaptcha"][title*="challenge" i]',
} as const;

export const CAMERA_SELECTOR = '[class*="_qrWrapper_"] > div:first-child';

export interface CodeRow {
  code: string;
  // The site also lists codes it won't redeem, with the reason ("You have already redeemed that code.")
  // in the item column and 0 instead of a count like "21/400".
  accepted: boolean;
  reason: string;
  removeButton: HTMLElement | null;
}

export interface Page {
  form: HTMLFormElement;
  input: HTMLInputElement;
  submitButton: HTMLButtonElement;
  redeemButton: HTMLButtonElement;
  rows: CodeRow[];
  verifying: boolean;
  redeeming: boolean;
  verifyError: HTMLElement | null;
  successList: HTMLElement | null;
  redeemError: string;
  captchaChallengeShown: boolean;
}

export interface RedeemOutcome {
  redeemed: string[];
  failed: { code: string; reason: string }[];
}

export const normalizeCode = (value: string) => value.trim().toUpperCase().replace(/-/g, '');

export const looksLikeCode = (value: string) => CODE_PATTERN.test(value.trim());

export const formatCode = (code: string) =>
  code.length === 13 ? `${code.slice(0, 3)}-${code.slice(3, 7)}-${code.slice(7, 10)}-${code.slice(10)}` : code;

export const textOf = (element: Element | null) => element?.textContent?.trim() ?? '';

export function readPage(): Page | null {
  const form = document.querySelector<HTMLFormElement>(SELECTORS.form);
  const input = document.querySelector<HTMLInputElement>(SELECTORS.input);
  const submitButton = document.querySelector<HTMLButtonElement>(SELECTORS.submitButton);
  const redeemButton = document.querySelector<HTMLButtonElement>(SELECTORS.redeemButton);
  if (!form || !input || !submitButton || !redeemButton) return null;

  return {
    form,
    input,
    submitButton,
    redeemButton,
    rows: readRows(),
    verifying: !!submitButton.querySelector(SELECTORS.loadingIcon),
    redeeming: !!redeemButton.querySelector(SELECTORS.loadingIcon),
    verifyError: document.querySelector<HTMLElement>(SELECTORS.verifyError),
    successList: document.querySelector<HTMLElement>(SELECTORS.successList),
    redeemError: textOf(document.querySelector(SELECTORS.redeemError)),
    captchaChallengeShown: isCaptchaChallengeShown(),
  };
}

function readRows(): CodeRow[] {
  return [...document.querySelectorAll(SELECTORS.rows)]
    .map(row => ({
      code: normalizeCode(textOf(row.querySelector(SELECTORS.rowCode))),
      accepted: /^\d+\s*\/\s*\d+$/.test(textOf(row.querySelector(SELECTORS.rowRedeemedCount))),
      reason: textOf(row.querySelector(SELECTORS.rowItem)),
      removeButton: row.querySelector<HTMLElement>(SELECTORS.rowRemoveButton),
    }))
    .filter(row => row.code);
}

// reCAPTCHA keeps its challenge frame in the page at all times and only moves it into view when it wants an answer.
function isCaptchaChallengeShown() {
  const frame = document.querySelector(SELECTORS.captchaChallenge);
  if (!frame) return false;
  const box = frame.getBoundingClientRect();
  return box.width > 50 && box.height > 50 && box.bottom > 0 && getComputedStyle(frame).visibility !== 'hidden';
}

export function readRedeemOutcome(successList: HTMLElement): RedeemOutcome {
  const outcome: RedeemOutcome = { redeemed: [], failed: [] };
  for (const item of successList.children) {
    const match = textOf(item).match(/^([A-Z0-9-]{10,})\s*:\s*(.+)$/i);
    if (!match) continue;
    const code = normalizeCode(match[1]);
    if (/success/i.test(match[2])) outcome.redeemed.push(code);
    else outcome.failed.push({ code, reason: match[2] });
  }
  return outcome;
}

// React keeps its own copy of an input's value. Setting it through the native setter and firing an
// input event is what makes React see the change.
const setNativeInputValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;

export function clearInput(input: HTMLInputElement) {
  setNativeInputValue.call(input, '');
  input.dispatchEvent(new Event('input', { bubbles: true }));
}
