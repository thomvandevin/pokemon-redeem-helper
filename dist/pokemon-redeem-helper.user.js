// ==UserScript==
// @name         Pokémon TCG Live redeem helper
// @namespace    https://github.com/thomvandevin/pokemon-redeem-helper
// @version      1.0.0
// @description  Submits each Pokémon TCG Live code you scan on redeem.tcg.pokemon.com and presses Redeem after every 10.
// @author       thomvandevin
// @license      MIT
// @homepageURL  https://github.com/thomvandevin/pokemon-redeem-helper
// @supportURL   https://github.com/thomvandevin/pokemon-redeem-helper/issues
// @updateURL    https://raw.githubusercontent.com/thomvandevin/pokemon-redeem-helper/main/dist/pokemon-redeem-helper.meta.js
// @downloadURL  https://raw.githubusercontent.com/thomvandevin/pokemon-redeem-helper/main/dist/pokemon-redeem-helper.user.js
// @match        https://redeem.tcg.pokemon.com/*
// @run-at       document-idle
// @noframes
// @grant        none
// ==/UserScript==

"use strict";
(() => {
  // src/feedback.ts
  var Feedback = class {
    constructor(soundOn) {
      this.soundOn = soundOn;
    }
    soundOn;
    audio = null;
    wakeLock = null;
    keepAwakeWanted = false;
    wakeLockRequested = false;
    // Safari only starts audio and the screen wake lock after a tap. Tapping the camera icon to start scanning is enough.
    startOnFirstTap() {
      const start2 = () => {
        this.unlockAudio();
        this.keepScreenAwake();
      };
      document.addEventListener("touchend", start2, { capture: true, passive: true });
      document.addEventListener("click", start2, true);
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible" && this.keepAwakeWanted) this.keepScreenAwake();
      });
    }
    get screenKeptAwake() {
      return !!this.wakeLock && !this.wakeLock.released;
    }
    added() {
      this.beep(1046, 0.09);
    }
    batchDone() {
      this.beep(784, 0.12);
      this.beep(1175, 0.22, 0.15);
    }
    warning() {
      this.beep(330, 0.2);
    }
    error() {
      this.beep(196, 0.35);
    }
    toggleSound() {
      this.soundOn = !this.soundOn;
      if (this.soundOn) {
        this.unlockAudio();
        this.added();
      }
    }
    unlockAudio() {
      try {
        this.audio ??= new AudioContext();
        if (this.audio.state === "suspended") void this.audio.resume();
      } catch {
        this.audio = null;
      }
    }
    async keepScreenAwake() {
      if (!("wakeLock" in navigator) || this.screenKeptAwake || this.wakeLockRequested) return;
      this.keepAwakeWanted = true;
      this.wakeLockRequested = true;
      try {
        this.wakeLock = await navigator.wakeLock.request("screen");
      } catch {
        this.wakeLock = null;
      } finally {
        this.wakeLockRequested = false;
      }
    }
    beep(frequency, seconds, delay = 0) {
      const audio = this.audio;
      if (!this.soundOn || !audio || audio.state !== "running") return;
      const start2 = audio.currentTime + delay;
      const oscillator = audio.createOscillator();
      const gain = audio.createGain();
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(1e-4, start2);
      gain.gain.exponentialRampToValueAtTime(0.25, start2 + 0.01);
      gain.gain.exponentialRampToValueAtTime(1e-4, start2 + seconds);
      oscillator.connect(gain).connect(audio.destination);
      oscillator.start(start2);
      oscillator.stop(start2 + seconds + 0.05);
    }
  };

  // src/site.ts
  var CODE_PATTERN = /^[A-Z0-9]{3}-?[A-Z0-9]{4}-?[A-Z0-9]{3}-?[A-Z0-9]{3}$/i;
  var SELECTORS = {
    form: '[class*="_verifyModule_"] form',
    input: "#code",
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
    captchaChallenge: 'iframe[src*="recaptcha"][title*="challenge" i]'
  };
  var CAMERA_SELECTOR = '[class*="_qrWrapper_"] > div:first-child';
  var normalizeCode = (value) => value.trim().toUpperCase().replace(/-/g, "");
  var looksLikeCode = (value) => CODE_PATTERN.test(value.trim());
  var formatCode = (code) => code.length === 13 ? `${code.slice(0, 3)}-${code.slice(3, 7)}-${code.slice(7, 10)}-${code.slice(10)}` : code;
  var textOf = (element) => element?.textContent?.trim() ?? "";
  function readPage() {
    const form = document.querySelector(SELECTORS.form);
    const input = document.querySelector(SELECTORS.input);
    const submitButton = document.querySelector(SELECTORS.submitButton);
    const redeemButton = document.querySelector(SELECTORS.redeemButton);
    if (!form || !input || !submitButton || !redeemButton) return null;
    return {
      form,
      input,
      submitButton,
      redeemButton,
      rows: readRows(),
      verifying: !!submitButton.querySelector(SELECTORS.loadingIcon),
      redeeming: !!redeemButton.querySelector(SELECTORS.loadingIcon),
      verifyError: document.querySelector(SELECTORS.verifyError),
      successList: document.querySelector(SELECTORS.successList),
      redeemError: textOf(document.querySelector(SELECTORS.redeemError)),
      captchaChallengeShown: isCaptchaChallengeShown()
    };
  }
  function readRows() {
    return [...document.querySelectorAll(SELECTORS.rows)].map((row) => ({
      code: normalizeCode(textOf(row.querySelector(SELECTORS.rowCode))),
      accepted: /^\d+\s*\/\s*\d+$/.test(textOf(row.querySelector(SELECTORS.rowRedeemedCount))),
      reason: textOf(row.querySelector(SELECTORS.rowItem)),
      removeButton: row.querySelector(SELECTORS.rowRemoveButton)
    })).filter((row) => row.code);
  }
  function isCaptchaChallengeShown() {
    const frame = document.querySelector(SELECTORS.captchaChallenge);
    if (!frame) return false;
    const box = frame.getBoundingClientRect();
    return box.width > 50 && box.height > 50 && box.bottom > 0 && getComputedStyle(frame).visibility !== "hidden";
  }
  function readRedeemOutcome(successList) {
    const outcome = { redeemed: [], failed: [] };
    for (const item of successList.children) {
      const match = textOf(item).match(/^([A-Z0-9-]{10,})\s*:\s*(.+)$/i);
      if (!match) continue;
      const code = normalizeCode(match[1]);
      if (/success/i.test(match[2])) outcome.redeemed.push(code);
      else outcome.failed.push({ code, reason: match[2] });
    }
    return outcome;
  }
  var setNativeInputValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
  function clearInput(input) {
    setNativeInputValue.call(input, "");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }

  // src/storage.ts
  var PREFIX = "pokemon-redeem-helper:";
  function createStore(getStorage) {
    return {
      read(key, fallback) {
        try {
          const raw = getStorage().getItem(PREFIX + key);
          return raw === null ? fallback : JSON.parse(raw);
        } catch {
          return fallback;
        }
      },
      write(key, value) {
        try {
          getStorage().setItem(PREFIX + key, JSON.stringify(value));
        } catch {
          return;
        }
      }
    };
  }
  var deviceStore = createStore(() => window.localStorage);
  var sessionStore = createStore(() => window.sessionStorage);

  // src/helper.ts
  var BATCH_SIZE = 10;
  var REDEEM_DELAY_MS = 800;
  var MIN_MS_BETWEEN_AUTO_REDEEMS = 5e3;
  var REDEEM_SLOW_AFTER_MS = 3e4;
  var LOADING_ICON_GRACE_MS = 3e3;
  var REDEEM_RESULT_WAIT_MS = 1500;
  var VERIFY_RESULT_WAIT_MS = 4e3;
  var RETRY_FAILED_CODE_AFTER_MS = 1e4;
  var REMOVE_RETRY_AFTER_MS = 3e3;
  var MAX_REMOVE_ATTEMPTS = 3;
  var REMEMBERED_CODES_LIMIT = 5e3;
  var BATCH_LIMIT_ERROR = /up to 10/i;
  var CAPTCHA_ERROR = /captcha/i;
  var ALREADY_REDEEMED = /already redeemed/i;
  var acceptedRows = (rows) => rows.filter((row) => row.accepted);
  var RedeemHelper = class {
    constructor(feedback) {
      this.feedback = feedback;
    }
    feedback;
    phase = "scanning";
    pause = null;
    captchaStop = null;
    note = null;
    lastBatch = null;
    stats = { redeemed: 0, batches: 0, skipped: 0, ...sessionStore.read("stats", {}) };
    pending = null;
    redeem = null;
    removal = null;
    batchFullSince = 0;
    lastAutoRedeemAt = 0;
    lastAddedCode = null;
    lastWarnedCode = null;
    retryAfter = /* @__PURE__ */ new Map();
    redeemedCodes = new Set(deviceStore.read("redeemed", []));
    get pendingCode() {
      return this.pending?.code ?? null;
    }
    get redeemSize() {
      return this.redeem?.size ?? 0;
    }
    get stuckRowCode() {
      return this.pause === "stuckRow" ? this.removal?.code ?? null : null;
    }
    togglePause() {
      if (this.pause) {
        this.pause = null;
        this.captchaStop = null;
        this.removal = null;
        this.lastAutoRedeemAt = 0;
      } else {
        this.pause = "user";
      }
    }
    tick(page, now) {
      if (this.followRedeem(page, now)) return;
      if (this.pending && !this.settleSubmit(page, now)) return;
      if (!this.pause && page.captchaChallengeShown) this.stopForCaptcha("challenge");
      if (this.pause) return;
      if (!page.verifying && this.removeRejectedRow(page, now)) return;
      if (page.rows.length >= BATCH_SIZE) {
        this.redeemWhenDue(page, now);
        return;
      }
      this.phase = "scanning";
      if (!page.verifying) this.submitScannedCode(page, now);
    }
    followRedeem(page, now) {
      if (page.redeeming) {
        const startedOnTheSite = this.phase !== "redeeming" && this.phase !== "redeemSlow";
        if (startedOnTheSite) this.startRedeem(page, now);
        this.redeem.sawLoading = true;
        if (this.phase === "redeeming" && now - this.redeem.startedAt > REDEEM_SLOW_AFTER_MS) this.phase = "redeemSlow";
        return true;
      }
      if (this.phase === "redeeming" || this.phase === "redeemSlow") {
        const loadingIconMayStillAppear = !this.redeem.sawLoading && now - this.redeem.startedAt < LOADING_ICON_GRACE_MS;
        if (loadingIconMayStillAppear) return true;
        this.phase = "checkingRedeem";
        this.redeem.finishedAt = now;
      }
      if (this.phase === "checkingRedeem") {
        const successList = page.successList !== this.redeem.successListBefore ? page.successList : null;
        const resultShown = successList || page.redeemError;
        if (!resultShown && now - this.redeem.finishedAt < REDEEM_RESULT_WAIT_MS) return true;
        this.finishRedeem(page, successList);
      }
      return false;
    }
    startRedeem(page, now) {
      this.phase = "redeeming";
      this.redeem = {
        size: acceptedRows(page.rows).length,
        startedAt: now,
        finishedAt: 0,
        sawLoading: false,
        successListBefore: page.successList
      };
    }
    finishRedeem(page, successList) {
      const outcome = successList ? readRedeemOutcome(successList) : { redeemed: [], failed: [] };
      outcome.redeemed.forEach((code) => this.redeemedCodes.add(code));
      this.rememberRedeemedCodes();
      this.stats.redeemed += outcome.redeemed.length;
      if (outcome.redeemed.length || !page.redeemError) this.stats.batches += 1;
      sessionStore.write("stats", this.stats);
      this.lastBatch = {
        size: this.redeem.size,
        redeemed: outcome.redeemed.length,
        failed: outcome.failed,
        error: page.redeemError,
        outcomeKnown: !!successList || !!page.redeemError
      };
      this.phase = "scanning";
      if (CAPTCHA_ERROR.test(page.redeemError)) {
        this.stopForCaptcha("redeem");
      } else if (acceptedRows(page.rows).length) {
        this.pause = "leftover";
        this.feedback.error();
      } else if (outcome.failed.length || page.redeemError) {
        this.feedback.error();
      } else {
        this.feedback.batchDone();
      }
    }
    settleSubmit(page, now) {
      const pending = this.pending;
      if (page.verifying) pending.sawLoading = true;
      const row = page.rows.find((r) => r.code === pending.code);
      const newError = !!page.verifyError && page.verifyError !== pending.errorBefore;
      const loadingFinished = pending.sawLoading && !page.verifying;
      const settled = row || newError || loadingFinished || now - pending.startedAt > VERIFY_RESULT_WAIT_MS;
      if (!settled || page.verifying) return false;
      this.pending = null;
      if (row?.accepted) this.onCodeAdded(pending.code, now);
      else if (!row) this.onSubmitFailed(page, pending.code, now);
      return true;
    }
    onCodeAdded(code, now) {
      this.lastAddedCode = code;
      this.lastWarnedCode = null;
      this.showNote(`Added ${formatCode(code)}`, "success", now, 2500);
      this.feedback.added();
    }
    onSubmitFailed(page, code, now) {
      const error = textOf(page.verifyError);
      if (BATCH_LIMIT_ERROR.test(error)) return;
      if (CAPTCHA_ERROR.test(error)) {
        this.stopForCaptcha("submit");
        return;
      }
      this.retryAfter.set(code, now + RETRY_FAILED_CODE_AFTER_MS);
      if (normalizeCode(page.input.value) === code) clearInput(page.input);
      this.showNote(`${formatCode(code)}: ${error || "no answer from the site. Scan it again."}`, "danger", now, 8e3);
      this.lastWarnedCode = code;
      this.feedback.error();
    }
    // The helper never retries or works around reCAPTCHA. It stops and leaves the next step to the user.
    stopForCaptcha(stop) {
      this.pause = "captcha";
      this.captchaStop = stop;
      this.note = null;
      this.feedback.error();
    }
    // Removing a row is a request to the site, and removals that overlap get lost, so this removes one row at a time.
    removeRejectedRow(page, now) {
      const rejected = page.rows.filter((row) => !row.accepted);
      if (!rejected.length) {
        this.removal = null;
        return false;
      }
      const inProgress = this.removal && rejected.find((row) => row.code === this.removal.code);
      if (inProgress && now - this.removal.startedAt < REMOVE_RETRY_AFTER_MS) return true;
      const target = inProgress ?? rejected[0];
      const attempt = inProgress ? this.removal.attempt + 1 : 1;
      this.removal = { code: target.code, startedAt: now, attempt };
      if (attempt > MAX_REMOVE_ATTEMPTS || !target.removeButton) {
        this.pause = "stuckRow";
        this.feedback.error();
        return true;
      }
      if (attempt === 1) this.reportRejected(target, now);
      target.removeButton.click();
      return true;
    }
    reportRejected(row, now) {
      this.lastWarnedCode = row.code;
      this.stats.skipped += 1;
      sessionStore.write("stats", this.stats);
      if (ALREADY_REDEEMED.test(row.reason)) {
        this.redeemedCodes.add(row.code);
        this.rememberRedeemedCodes();
        this.showNote(`${formatCode(row.code)} was already redeemed. Removed it from the table.`, "warning", now, 6e3);
        this.feedback.warning();
      } else {
        this.retryAfter.set(row.code, now + RETRY_FAILED_CODE_AFTER_MS);
        this.showNote(`${formatCode(row.code)}: ${row.reason || "not accepted."} Removed it from the table.`, "danger", now, 8e3);
        this.feedback.error();
      }
    }
    redeemWhenDue(page, now) {
      if (this.phase !== "batchFull") {
        this.phase = "batchFull";
        this.batchFullSince = now;
      }
      const due = now - this.batchFullSince >= REDEEM_DELAY_MS && now - this.lastAutoRedeemAt > MIN_MS_BETWEEN_AUTO_REDEEMS;
      if (!due || page.verifying || page.redeemButton.disabled) return;
      this.lastAutoRedeemAt = now;
      this.startRedeem(page, now);
      page.redeemButton.click();
    }
    submitScannedCode(page, now) {
      if (!looksLikeCode(page.input.value)) return;
      const code = normalizeCode(page.input.value);
      const row = page.rows.find((r) => r.code === code);
      if (row) {
        clearInput(page.input);
        if (row.accepted && code !== this.lastAddedCode) {
          this.warnOnce(code, `${formatCode(code)} is already in this batch`, "default", now);
        }
        return;
      }
      if (this.redeemedCodes.has(code)) {
        clearInput(page.input);
        this.warnOnce(code, `${formatCode(code)} was already redeemed`, "warning", now);
        return;
      }
      if ((this.retryAfter.get(code) ?? 0) > now) {
        clearInput(page.input);
        return;
      }
      this.pending = { code, startedAt: now, sawLoading: false, errorBefore: page.verifyError };
      page.submitButton.click();
    }
    warnOnce(code, message, tone, now) {
      this.showNote(message, tone, now, 5e3);
      if (this.lastWarnedCode === code) return;
      this.lastWarnedCode = code;
      this.feedback.warning();
    }
    showNote(message, tone, now, ms) {
      this.note = { message, tone, until: now + ms };
    }
    rememberRedeemedCodes() {
      deviceStore.write("redeemed", [...this.redeemedCodes].slice(-REMEMBERED_CODES_LIMIT));
    }
  };

  // src/panel.ts
  var STATE_ATTRIBUTE = "data-pokemon-redeem-helper-state";
  var TONE_PROPERTY = "--pokemon-redeem-helper-tone";
  var TONE_TOKENS = {
    success: "--success",
    warning: "--warning",
    danger: "--danger",
    default: "--muted"
  };
  var NOTE_COLORS = {
    success: "text-success-soft-foreground",
    warning: "text-warning-soft-foreground",
    danger: "text-danger-soft-foreground",
    default: "text-muted"
  };
  var ICON_ATTRIBUTES = 'data-slot="alert-default-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';
  var ICONS = {
    success: `<svg ${ICON_ATTRIBUTES}><circle cx="8" cy="8" r="6.25"/><path d="m5.5 8.25 1.75 1.75 3.25-3.5"/></svg>`,
    warning: `<svg ${ICON_ATTRIBUTES}><path d="M8 2.25 14.25 13.5H1.75Z"/><path d="M8 6.5v3"/><path d="M8 11.5v.01"/></svg>`,
    danger: `<svg ${ICON_ATTRIBUTES}><circle cx="8" cy="8" r="6.25"/><path d="M8 4.75v3.75"/><path d="M8 11v.01"/></svg>`,
    default: `<svg ${ICON_ATTRIBUTES}><circle cx="8" cy="8" r="6.25"/><path d="M8 7.5v3.75"/><path d="M8 5v.01"/></svg>`
  };
  var PAGE_CSS = `
  html[${STATE_ATTRIBUTE}] ${CAMERA_SELECTOR} {
    outline: 5px solid var(${TONE_PROPERTY});
    outline-offset: -5px;
  }
  html[${STATE_ATTRIBUTE}="batchFull"] [data-testid="button-redeem"],
  html[${STATE_ATTRIBUTE}="redeeming"] [data-testid="button-redeem"],
  html[${STATE_ATTRIBUTE}="checkingRedeem"] [data-testid="button-redeem"] {
    box-shadow: 0 0 0 3px var(${TONE_PROPERTY});
  }
`;
  var TEMPLATE = `
  <section class="surface surface--default flex flex-col gap-3 rounded-2xl p-4 text-left text-sm shadow-surface" aria-label="Redeem helper">
    <div class="progress-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${BATCH_SIZE}" aria-labelledby="status">
      <span data-slot="label" id="status" role="status"></span>
      <span class="progress-bar__output"></span>
      <div class="progress-bar__track"><div class="progress-bar__fill"></div></div>
    </div>
    <p data-part="hint" class="text-muted"></p>
    <div data-part="alert" class="alert bg-surface-secondary shadow-none" role="alert" hidden>
      <div class="alert__indicator"></div>
      <div class="alert__content">
        <p class="alert__title"></p>
        <p class="alert__description"></p>
      </div>
    </div>
    <p data-part="note" class="min-h-5 font-medium"></p>
    <div class="flex flex-wrap items-center gap-2">
      <button type="button" class="button button--sm" data-action="pause"></button>
      <button type="button" class="button button--sm button--tertiary" data-action="sound"></button>
    </div>
    <p data-part="footer" class="text-xs text-muted"></p>
  </section>
`;
  var Panel = class {
    host = document.createElement("div");
    shadow = this.host.attachShadow({ mode: "open" });
    lastRendered = "";
    constructor(actions) {
      this.host.id = "pokemon-redeem-helper";
      this.host.dataset.theme = "light";
      this.host.style.cssText = "display: block; margin-top: 12px;";
      this.shadow.innerHTML = `<style>${'/*! tailwindcss v4.3.5 | MIT License | https://tailwindcss.com */\n@layer properties{@supports (((-webkit-hyphens:none)) and (not (margin-trim:block))) or ((-moz-orient:inline) and (not (color:rgb(from red r g b)))){*,:before,:after,::backdrop{--tw-font-weight:initial;--tw-shadow:0 0 #0000;--tw-shadow-color:initial;--tw-shadow-alpha:100%;--tw-inset-shadow:0 0 #0000;--tw-inset-shadow-color:initial;--tw-inset-shadow-alpha:100%;--tw-ring-color:initial;--tw-ring-shadow:0 0 #0000;--tw-inset-ring-color:initial;--tw-inset-ring-shadow:0 0 #0000;--tw-ring-inset:initial;--tw-ring-offset-width:0px;--tw-ring-offset-color:#fff;--tw-ring-offset-shadow:0 0 #0000;--tw-outline-style:solid;--tw-ordinal:initial;--tw-slashed-zero:initial;--tw-numeric-figure:initial;--tw-numeric-spacing:initial;--tw-numeric-fraction:initial;--tw-leading:initial;--tw-border-style:solid}}}@layer theme{:root,:host{--font-sans:-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", "Noto Sans", Arial, sans-serif, "Apple Color Emoji", "Segoe UI Emoji", "Segoe UI Symbol", "Noto Color Emoji";--font-mono:ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace;--spacing:4px;--text-xs:12px;--text-xs--line-height:calc(1 / .75);--text-sm:14px;--text-sm--line-height:calc(1.25 / .875);--text-base:16px;--text-base--line-height:calc(1.5 / 1);--font-weight-medium:500;--radius-3xl:calc(var(--radius) * 3);--ease-out:cubic-bezier(0, 0, .2, 1);--default-font-family:var(--font-sans);--default-mono-font-family:var(--font-mono);--ease-smooth:ease}@layer base{:root,:host{--white:oklch(100% 0 0);--black:oklch(0% 0 0);--snow:oklch(99.11% 0 0);--eclipse:oklch(21.03% .0059 285.89);--spacing:4px;--border-width:1px;--field-border-width:0px;--disabled-opacity:.5;--ring-offset-width:2px;--cursor-interactive:pointer;--cursor-disabled:not-allowed;--radius:8px;--field-radius:calc(var(--radius) * 1.5);--accent:oklch(62.04% .195 253.83);--accent-foreground:var(--snow);--success:oklch(73.29% .1935 150.81);--success-foreground:var(--eclipse);--field-border:transparent;--skeleton-animation:shimmer;--tooltip-delay:1.5s;--tooltip-close-delay:.5s}:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){color-scheme:light;--background:oklch(97.02% 0 0);--foreground:var(--eclipse);--surface:var(--white);--surface-foreground:var(--foreground);--surface-secondary:oklch(95.24% .0013 286.37);--surface-secondary-foreground:var(--foreground);--surface-tertiary:oklch(93.73% .0013 286.37);--surface-tertiary-foreground:var(--foreground);--overlay:var(--white);--overlay-foreground:var(--foreground);--muted:oklch(55.17% .0138 285.94);--scrollbar:var(--scrollbar-thumb);--scrollbar-thumb:var(--foreground)}@supports (color:color-mix(in lab, red, red)){:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--scrollbar-thumb:color-mix(in oklch, var(--foreground) 15%, transparent)}}:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--scrollbar-track:transparent;--scrollbar-gutter:auto;--scrollbar-width:thin;--scrollbar-color:var(--scrollbar-thumb) var(--scrollbar-track);--default:oklch(94% .001 286.375);--default-foreground:var(--eclipse);--field-background:var(--white);--field-foreground:oklch(21.03% .0059 285.89);--field-placeholder:var(--muted);--warning:oklch(78.19% .1585 72.33);--warning-foreground:var(--eclipse);--danger:oklch(65.32% .2328 25.74);--danger-foreground:var(--snow);--segment:var(--white);--segment-foreground:var(--eclipse);--border:oklch(90% .004 286.32);--separator:oklch(92% .004 286.32);--focus:var(--accent);--link:var(--foreground);--backdrop:#00000080;--surface-hover:var(--surface)}@supports (color:color-mix(in lab, red, red)){:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--surface-hover:color-mix(in oklab, var(--surface) 92%, var(--surface-foreground) 8%)}}:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--background-secondary:var(--background)}@supports (color:color-mix(in lab, red, red)){:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--background-secondary:color-mix(in oklab, var(--background) 96%, var(--foreground) 4%)}}:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--background-tertiary:var(--background)}@supports (color:color-mix(in lab, red, red)){:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--background-tertiary:color-mix(in oklab, var(--background) 92%, var(--foreground) 8%)}}:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--background-inverse:var(--foreground);--default-hover:var(--default)}@supports (color:color-mix(in lab, red, red)){:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--default-hover:color-mix(in oklab, var(--default) 96%, var(--default-foreground) 4%)}}:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--accent-hover:var(--accent)}@supports (color:color-mix(in lab, red, red)){:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--accent-hover:color-mix(in oklab, var(--accent) 90%, var(--accent-foreground) 10%)}}:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--success-hover:var(--success)}@supports (color:color-mix(in lab, red, red)){:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--success-hover:color-mix(in oklab, var(--success) 90%, var(--success-foreground) 10%)}}:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--warning-hover:var(--warning)}@supports (color:color-mix(in lab, red, red)){:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--warning-hover:color-mix(in oklab, var(--warning) 90%, var(--warning-foreground) 10%)}}:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--danger-hover:var(--danger)}@supports (color:color-mix(in lab, red, red)){:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--danger-hover:color-mix(in oklab, var(--danger) 90%, var(--danger-foreground) 10%)}}:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--field-hover:var(--field-background,var(--default))}@supports (color:color-mix(in lab, red, red)){:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--field-hover:color-mix(in oklab, var(--field-background,var(--default)) 90%, var(--field-foreground,var(--foreground)) 2%)}}:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--field-focus:var(--field-background,var(--default));--field-border-hover:var(--field-border,var(--border))}@supports (color:color-mix(in lab, red, red)){:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--field-border-hover:color-mix(in oklab, var(--field-border,var(--border)) 88%, var(--field-foreground,var(--foreground)) 10%)}}:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--field-border-focus:var(--field-border,var(--border))}@supports (color:color-mix(in lab, red, red)){:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--field-border-focus:color-mix(in oklab, var(--field-border,var(--border)) 74%, var(--field-foreground,var(--foreground)) 22%)}}:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--default-soft:var(--default)}@supports (color:color-mix(in lab, red, red)){:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--default-soft:color-mix(in oklab, var(--default) 50%, transparent)}}:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--default-soft-foreground:var(--default-foreground);--default-soft-hover:var(--default)}@supports (color:color-mix(in lab, red, red)){:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--default-soft-hover:color-mix(in oklab, var(--default) 60%, transparent)}}:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--accent-soft:var(--accent)}@supports (color:color-mix(in lab, red, red)){:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--accent-soft:color-mix(in oklab, var(--accent) 15%, transparent)}}:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--accent-soft-foreground:var(--accent)}@supports (color:color-mix(in lab, red, red)){:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--accent-soft-foreground:color-mix(in oklab, var(--accent) 70%, var(--foreground) 30%)}}:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--accent-soft-hover:var(--accent)}@supports (color:color-mix(in lab, red, red)){:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--accent-soft-hover:color-mix(in oklab, var(--accent) 20%, transparent)}}:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--danger-soft:var(--danger)}@supports (color:color-mix(in lab, red, red)){:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--danger-soft:color-mix(in oklab, var(--danger) 15%, transparent)}}:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--danger-soft-foreground:var(--danger)}@supports (color:color-mix(in lab, red, red)){:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--danger-soft-foreground:color-mix(in oklab, var(--danger) 70%, var(--foreground) 40%)}}:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--danger-soft-hover:var(--danger)}@supports (color:color-mix(in lab, red, red)){:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--danger-soft-hover:color-mix(in oklab, var(--danger) 20%, transparent)}}:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--warning-soft:var(--warning)}@supports (color:color-mix(in lab, red, red)){:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--warning-soft:color-mix(in oklab, var(--warning) 15%, transparent)}}:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--warning-soft-foreground:var(--warning)}@supports (color:color-mix(in lab, red, red)){:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--warning-soft-foreground:color-mix(in oklab, var(--warning) 80%, var(--foreground) 70%)}}:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--warning-soft-hover:var(--warning)}@supports (color:color-mix(in lab, red, red)){:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--warning-soft-hover:color-mix(in oklab, var(--warning) 20%, transparent)}}:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--success-soft:var(--success)}@supports (color:color-mix(in lab, red, red)){:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--success-soft:color-mix(in oklab, var(--success) 15%, transparent)}}:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--success-soft-foreground:var(--success)}@supports (color:color-mix(in lab, red, red)){:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--success-soft-foreground:color-mix(in oklab, var(--success) 80%, var(--foreground) 60%)}}:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--success-soft-hover:var(--success)}@supports (color:color-mix(in lab, red, red)){:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--success-soft-hover:color-mix(in oklab, var(--success) 20%, transparent)}}:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--separator-secondary:var(--surface)}@supports (color:color-mix(in lab, red, red)){:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--separator-secondary:color-mix(in oklab, var(--surface) 85%, var(--surface-foreground) 15%)}}:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--separator-tertiary:var(--surface)}@supports (color:color-mix(in lab, red, red)){:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--separator-tertiary:color-mix(in oklab, var(--surface) 81%, var(--surface-foreground) 19%)}}:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--border-secondary:var(--surface)}@supports (color:color-mix(in lab, red, red)){:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--border-secondary:color-mix(in oklab, var(--surface) 78%, var(--surface-foreground) 22%)}}:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--border-tertiary:var(--surface)}@supports (color:color-mix(in lab, red, red)){:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--border-tertiary:color-mix(in oklab, var(--surface) 66%, var(--surface-foreground) 34%)}}:root,.light,.default,[data-theme=light],[data-theme=default],:host(.light),:host(.default),:host([data-theme=light]),:host([data-theme=default]){--surface-shadow:0 2px 4px 0 #0000000a, 0 1px 2px 0 #0000000f, 0 0 1px 0 #0000000f;--overlay-shadow:0 2px 8px 0 #0000000f, 0 -6px 12px 0 #00000008, 0 14px 28px 0 #00000014;--field-shadow:0 2px 4px 0 #0000000a, 0 1px 2px 0 #0000000f, 0 0 1px 0 #0000000f}.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){color-scheme:dark;--background:oklch(12% .005 285.823);--foreground:var(--snow);--surface:oklch(21.03% .0059 285.89);--surface-foreground:var(--foreground);--surface-secondary:oklch(25.7% .0037 286.14);--surface-secondary-foreground:var(--foreground);--surface-tertiary:oklch(27.21% .0024 247.91);--surface-tertiary-foreground:var(--foreground);--overlay:oklch(21.03% .0059 285.89);--overlay-foreground:var(--foreground);--muted:oklch(70.5% .015 286.067);--scrollbar:var(--scrollbar-thumb);--scrollbar-thumb:var(--foreground)}@supports (color:color-mix(in lab, red, red)){.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--scrollbar-thumb:color-mix(in oklch, var(--foreground) 15%, transparent)}}.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--scrollbar-track:transparent;--scrollbar-gutter:auto;--scrollbar-width:thin;--scrollbar-color:var(--scrollbar-thumb) var(--scrollbar-track);--default:oklch(27.4% .006 286.033);--default-foreground:var(--snow);--field-background:oklch(21.03% .0059 285.89);--field-foreground:var(--foreground);--field-placeholder:var(--muted);--warning:oklch(82.03% .1388 76.34);--warning-foreground:var(--eclipse);--danger:oklch(59.4% .1967 24.63);--danger-foreground:var(--snow);--segment:oklch(39.64% .01 285.93);--segment-foreground:var(--foreground);--border:oklch(28% .006 286.033);--separator:oklch(25% .006 286.033);--focus:var(--accent);--link:var(--foreground);--backdrop:#0009;--surface-shadow:0 0 0 0 transparent inset;--overlay-shadow:0 0 1px 0 #ffffff4d inset;--field-shadow:0 0 0 0 transparent inset;--surface-hover:var(--surface)}@supports (color:color-mix(in lab, red, red)){.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--surface-hover:color-mix(in oklab, var(--surface) 92%, var(--surface-foreground) 8%)}}.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--background-secondary:var(--background)}@supports (color:color-mix(in lab, red, red)){.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--background-secondary:color-mix(in oklab, var(--background) 96%, var(--foreground) 4%)}}.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--background-tertiary:var(--background)}@supports (color:color-mix(in lab, red, red)){.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--background-tertiary:color-mix(in oklab, var(--background) 92%, var(--foreground) 8%)}}.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--background-inverse:var(--foreground);--default-hover:var(--default)}@supports (color:color-mix(in lab, red, red)){.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--default-hover:color-mix(in oklab, var(--default) 96%, var(--default-foreground) 4%)}}.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--accent-hover:var(--accent)}@supports (color:color-mix(in lab, red, red)){.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--accent-hover:color-mix(in oklab, var(--accent) 90%, var(--accent-foreground) 10%)}}.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--success-hover:var(--success)}@supports (color:color-mix(in lab, red, red)){.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--success-hover:color-mix(in oklab, var(--success) 90%, var(--success-foreground) 10%)}}.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--warning-hover:var(--warning)}@supports (color:color-mix(in lab, red, red)){.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--warning-hover:color-mix(in oklab, var(--warning) 90%, var(--warning-foreground) 10%)}}.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--danger-hover:var(--danger)}@supports (color:color-mix(in lab, red, red)){.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--danger-hover:color-mix(in oklab, var(--danger) 90%, var(--danger-foreground) 10%)}}.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--field-hover:var(--field-background,var(--default))}@supports (color:color-mix(in lab, red, red)){.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--field-hover:color-mix(in oklab, var(--field-background,var(--default)) 90%, var(--field-foreground,var(--foreground)) 2%)}}.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--field-focus:var(--field-background,var(--default));--field-border-hover:var(--field-border,var(--border))}@supports (color:color-mix(in lab, red, red)){.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--field-border-hover:color-mix(in oklab, var(--field-border,var(--border)) 88%, var(--field-foreground,var(--foreground)) 10%)}}.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--field-border-focus:var(--field-border,var(--border))}@supports (color:color-mix(in lab, red, red)){.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--field-border-focus:color-mix(in oklab, var(--field-border,var(--border)) 74%, var(--field-foreground,var(--foreground)) 22%)}}.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--default-soft:var(--default)}@supports (color:color-mix(in lab, red, red)){.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--default-soft:color-mix(in oklab, var(--default) 50%, transparent)}}.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--default-soft-foreground:var(--default-foreground);--default-soft-hover:var(--default)}@supports (color:color-mix(in lab, red, red)){.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--default-soft-hover:color-mix(in oklab, var(--default) 60%, transparent)}}.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--accent-soft:var(--accent)}@supports (color:color-mix(in lab, red, red)){.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--accent-soft:color-mix(in oklab, var(--accent) 12%, transparent)}}.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--accent-soft-foreground:var(--accent)}@supports (color:color-mix(in lab, red, red)){.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--accent-soft-foreground:color-mix(in oklab, var(--accent) 80%, var(--foreground) 30%)}}.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--accent-soft-hover:var(--accent)}@supports (color:color-mix(in lab, red, red)){.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--accent-soft-hover:color-mix(in oklab, var(--accent) 16%, transparent)}}.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--danger-soft:var(--danger)}@supports (color:color-mix(in lab, red, red)){.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--danger-soft:color-mix(in oklab, var(--danger) 15%, transparent)}}.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--danger-soft-foreground:var(--danger)}@supports (color:color-mix(in lab, red, red)){.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--danger-soft-foreground:color-mix(in oklab, var(--danger) 80%, var(--foreground) 30%)}}.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--danger-soft-hover:var(--danger)}@supports (color:color-mix(in lab, red, red)){.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--danger-soft-hover:color-mix(in oklab, var(--danger) 20%, transparent)}}.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--warning-soft:var(--warning)}@supports (color:color-mix(in lab, red, red)){.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--warning-soft:color-mix(in oklab, var(--warning) 12%, transparent)}}.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--warning-soft-foreground:var(--warning)}@supports (color:color-mix(in lab, red, red)){.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--warning-soft-foreground:color-mix(in oklab, var(--warning) 80%, var(--foreground) 30%)}}.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--warning-soft-hover:var(--warning)}@supports (color:color-mix(in lab, red, red)){.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--warning-soft-hover:color-mix(in oklab, var(--warning) 16%, transparent)}}.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--success-soft:var(--success)}@supports (color:color-mix(in lab, red, red)){.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--success-soft:color-mix(in oklab, var(--success) 12%, transparent)}}.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--success-soft-foreground:var(--success)}@supports (color:color-mix(in lab, red, red)){.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--success-soft-foreground:color-mix(in oklab, var(--success) 80%, var(--foreground) 30%)}}.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--success-soft-hover:var(--success)}@supports (color:color-mix(in lab, red, red)){.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--success-soft-hover:color-mix(in oklab, var(--success) 16%, transparent)}}.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--separator-secondary:var(--surface)}@supports (color:color-mix(in lab, red, red)){.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--separator-secondary:color-mix(in oklab, var(--surface) 85%, var(--surface-foreground) 15%)}}.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--separator-tertiary:var(--surface)}@supports (color:color-mix(in lab, red, red)){.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--separator-tertiary:color-mix(in oklab, var(--surface) 81%, var(--surface-foreground) 19%)}}.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--border-secondary:var(--surface)}@supports (color:color-mix(in lab, red, red)){.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--border-secondary:color-mix(in oklab, var(--surface) 78%, var(--surface-foreground) 22%)}}.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--border-tertiary:var(--surface)}@supports (color:color-mix(in lab, red, red)){.dark,[data-theme=dark],:host(.dark),:host([data-theme=dark]){--border-tertiary:color-mix(in oklab, var(--surface) 66%, var(--surface-foreground) 34%)}}[data-vibrant-palette=true]:not(.dark):not([data-theme=dark]){--accent-soft-foreground:var(--accent)}@supports (color:color-mix(in lab, red, red)){[data-vibrant-palette=true]:not(.dark):not([data-theme=dark]){--accent-soft-foreground:color-mix(in oklab, var(--accent) 92%, var(--foreground) 8%)}}[data-vibrant-palette=true]:not(.dark):not([data-theme=dark]){--danger-soft-foreground:var(--danger)}@supports (color:color-mix(in lab, red, red)){[data-vibrant-palette=true]:not(.dark):not([data-theme=dark]){--danger-soft-foreground:color-mix(in oklab, var(--danger) 92%, var(--foreground) 8%)}}[data-vibrant-palette=true]:not(.dark):not([data-theme=dark]){--warning-soft-foreground:var(--warning)}@supports (color:color-mix(in lab, red, red)){[data-vibrant-palette=true]:not(.dark):not([data-theme=dark]){--warning-soft-foreground:color-mix(in oklab, var(--warning) 92%, var(--foreground) 8%)}}[data-vibrant-palette=true]:not(.dark):not([data-theme=dark]){--success-soft-foreground:var(--success)}@supports (color:color-mix(in lab, red, red)){[data-vibrant-palette=true]:not(.dark):not([data-theme=dark]){--success-soft-foreground:color-mix(in oklab, var(--success) 92%, var(--foreground) 8%)}}[data-vibrant-palette=true].dark,[data-vibrant-palette=true][data-theme=dark]{--accent-soft-foreground:var(--accent)}@supports (color:color-mix(in lab, red, red)){[data-vibrant-palette=true].dark,[data-vibrant-palette=true][data-theme=dark]{--accent-soft-foreground:color-mix(in oklab, var(--accent) 92%, var(--foreground) 8%)}}[data-vibrant-palette=true].dark,[data-vibrant-palette=true][data-theme=dark]{--danger-soft-foreground:var(--danger)}@supports (color:color-mix(in lab, red, red)){[data-vibrant-palette=true].dark,[data-vibrant-palette=true][data-theme=dark]{--danger-soft-foreground:color-mix(in oklab, var(--danger) 92%, var(--foreground) 8%)}}[data-vibrant-palette=true].dark,[data-vibrant-palette=true][data-theme=dark]{--warning-soft-foreground:var(--warning)}@supports (color:color-mix(in lab, red, red)){[data-vibrant-palette=true].dark,[data-vibrant-palette=true][data-theme=dark]{--warning-soft-foreground:color-mix(in oklab, var(--warning) 92%, var(--foreground) 8%)}}[data-vibrant-palette=true].dark,[data-vibrant-palette=true][data-theme=dark]{--success-soft-foreground:var(--success)}@supports (color:color-mix(in lab, red, red)){[data-vibrant-palette=true].dark,[data-vibrant-palette=true][data-theme=dark]{--success-soft-foreground:color-mix(in oklab, var(--success) 92%, var(--foreground) 8%)}}}}@layer base{*,:after,:before,::backdrop{box-sizing:border-box;border:0 solid;margin:0;padding:0}::file-selector-button{box-sizing:border-box;border:0 solid;margin:0;padding:0}html,:host{-webkit-text-size-adjust:100%;tab-size:4;line-height:1.5;font-family:var(--default-font-family,-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", "Noto Sans", Arial, sans-serif, "Apple Color Emoji", "Segoe UI Emoji", "Segoe UI Symbol", "Noto Color Emoji");font-feature-settings:var(--default-font-feature-settings,normal);font-variation-settings:var(--default-font-variation-settings,normal);-webkit-tap-highlight-color:transparent}hr{height:0;color:inherit;border-top-width:1px}abbr:where([title]){-webkit-text-decoration:underline dotted;text-decoration:underline dotted}h1,h2,h3,h4,h5,h6{font-size:inherit;font-weight:inherit}a{color:inherit;-webkit-text-decoration:inherit;-webkit-text-decoration:inherit;-webkit-text-decoration:inherit;text-decoration:inherit}b,strong{font-weight:bolder}code,kbd,samp,pre{font-family:var(--default-mono-font-family,ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace);font-feature-settings:var(--default-mono-font-feature-settings,normal);font-variation-settings:var(--default-mono-font-variation-settings,normal);font-size:1em}small{font-size:80%}sub,sup{vertical-align:baseline;font-size:75%;line-height:0;position:relative}sub{bottom:-.25em}sup{top:-.5em}table{text-indent:0;border-color:inherit;border-collapse:collapse}:-moz-focusring:where(:not(iframe)){outline:auto}progress{vertical-align:baseline}summary{display:list-item}ol,ul,menu{list-style:none}img,svg,video,canvas,audio,iframe,embed,object{vertical-align:middle;display:block}img,video{max-width:100%;height:auto}button,input,select,optgroup,textarea{font:inherit;font-feature-settings:inherit;font-variation-settings:inherit;letter-spacing:inherit;color:inherit;opacity:1;background-color:#0000;border-radius:0}::file-selector-button{font:inherit;font-feature-settings:inherit;font-variation-settings:inherit;letter-spacing:inherit;color:inherit;opacity:1;background-color:#0000;border-radius:0}:where(select:is([multiple],[size])) optgroup{font-weight:bolder}:where(select:is([multiple],[size])) optgroup option{padding-inline-start:20px}::file-selector-button{margin-inline-end:4px}::placeholder{opacity:1}@supports (not ((-webkit-appearance:-apple-pay-button))) or (contain-intrinsic-size:1px){::placeholder{color:currentColor}@supports (color:color-mix(in lab, red, red)){::placeholder{color:color-mix(in oklab, currentcolor 50%, transparent)}}}textarea{resize:vertical}::-webkit-search-decoration{-webkit-appearance:none}::-webkit-date-and-time-value{min-height:1lh;text-align:inherit}::-webkit-datetime-edit{display:inline-flex}::-webkit-datetime-edit-fields-wrapper{padding:0}::-webkit-datetime-edit{padding-block:0}::-webkit-datetime-edit-year-field{padding-block:0}::-webkit-datetime-edit-month-field{padding-block:0}::-webkit-datetime-edit-day-field{padding-block:0}::-webkit-datetime-edit-hour-field{padding-block:0}::-webkit-datetime-edit-minute-field{padding-block:0}::-webkit-datetime-edit-second-field{padding-block:0}::-webkit-datetime-edit-millisecond-field{padding-block:0}::-webkit-datetime-edit-meridiem-field{padding-block:0}::-webkit-calendar-picker-indicator{line-height:1}:-moz-ui-invalid{box-shadow:none}button,input:where([type=button],[type=reset],[type=submit]){appearance:button}::file-selector-button{appearance:button}::-webkit-inner-spin-button{height:auto}::-webkit-outer-spin-button{height:auto}[hidden]:where(:not([hidden=until-found])){display:none!important}}@layer components{.surface{color:var(--foreground);position:relative}.surface--transparent{background-color:#0000}.surface--default{background-color:var(--surface);color:var(--surface-foreground)}.surface--secondary{background-color:var(--surface-secondary);color:var(--surface-secondary-foreground)}.surface--tertiary{background-color:var(--surface-tertiary);color:var(--surface-tertiary-foreground)}.progress-bar{gap:var(--spacing);--progress-bar-fill:var(--accent);grid-template-columns:1fr auto;grid-template-areas:"label output""track track";width:100%;display:grid}.progress-bar [data-slot=label]{width:fit-content;font-size:var(--text-sm);line-height:var(--tw-leading,var(--text-sm--line-height));--tw-font-weight:var(--font-weight-medium);font-weight:var(--font-weight-medium);grid-area:label}.progress-bar .progress-bar__output{font-size:var(--text-sm);line-height:var(--tw-leading,var(--text-sm--line-height));--tw-font-weight:var(--font-weight-medium);font-weight:var(--font-weight-medium);--tw-numeric-spacing:tabular-nums;font-variant-numeric:var(--tw-ordinal, ) var(--tw-slashed-zero, ) var(--tw-numeric-figure, ) var(--tw-numeric-spacing, ) var(--tw-numeric-fraction, );grid-area:output}.progress-bar .progress-bar__track{border-radius:calc(var(--radius) * .5);background-color:var(--default);height:calc(var(--spacing) * 2);grid-area:track;position:relative;overflow:hidden}.progress-bar .progress-bar__fill{border-radius:calc(var(--radius) * .5);background-color:var(--progress-bar-fill);height:100%;transition:width .3s var(--ease-out);inset-inline-start:calc(var(--spacing) * 0);position:absolute;top:0}.progress-bar .progress-bar__fill:is([data-reduce-motion=true],[data-reduce-motion=true] *),.progress-bar .progress-bar__fill:is([data-reduce-motion=true],[data-reduce-motion=true] *):before,.progress-bar .progress-bar__fill:is([data-reduce-motion=true],[data-reduce-motion=true] *):after{transition-property:none}@media (prefers-reduced-motion:reduce){.progress-bar .progress-bar__fill:not(:is([data-reduce-motion=true],[data-reduce-motion=true] *)),.progress-bar .progress-bar__fill:not(:is([data-reduce-motion=true],[data-reduce-motion=true] *)):before,.progress-bar .progress-bar__fill:not(:is([data-reduce-motion=true],[data-reduce-motion=true] *)):after{transition-property:none}}.progress-bar:not([aria-valuenow]) .progress-bar__fill{--progress-bar-sweep-direction:1;width:40%}.progress-bar:not([aria-valuenow]) .progress-bar__fill:dir(rtl){--progress-bar-sweep-direction:-1}.progress-bar:not([aria-valuenow]) .progress-bar__fill{animation:1.5s cubic-bezier(.65,0,.35,1) infinite progress-bar-indeterminate}.progress-bar:not([aria-valuenow]) .progress-bar__fill:is([data-reduce-motion=true],[data-reduce-motion=true] *),.progress-bar:not([aria-valuenow]) .progress-bar__fill:is([data-reduce-motion=true],[data-reduce-motion=true] *):before,.progress-bar:not([aria-valuenow]) .progress-bar__fill:is([data-reduce-motion=true],[data-reduce-motion=true] *):after{animation:none}@media (prefers-reduced-motion:reduce){.progress-bar:not([aria-valuenow]) .progress-bar__fill:not(:is([data-reduce-motion=true],[data-reduce-motion=true] *)),.progress-bar:not([aria-valuenow]) .progress-bar__fill:not(:is([data-reduce-motion=true],[data-reduce-motion=true] *)):before,.progress-bar:not([aria-valuenow]) .progress-bar__fill:not(:is([data-reduce-motion=true],[data-reduce-motion=true] *)):after{animation:none}}.progress-bar:disabled,.progress-bar[data-disabled=true],.progress-bar[aria-disabled=true]{opacity:var(--disabled-opacity);cursor:var(--cursor-disabled);pointer-events:none}:is(.progress-bar:disabled,.progress-bar[data-disabled=true],.progress-bar[aria-disabled=true]) [data-slot=label]{opacity:1}@keyframes progress-bar-indeterminate{0%{transform:translateX(calc(var(--progress-bar-sweep-direction,1) * -100%))}to{transform:translateX(calc(var(--progress-bar-sweep-direction,1) * 350%))}}.progress-bar--sm .progress-bar__track{height:var(--spacing);border-radius:calc(var(--radius) * .25)}.progress-bar--sm .progress-bar__fill{border-radius:calc(var(--radius) * .25)}.progress-bar--lg .progress-bar__track{height:calc(var(--spacing) * 3);border-radius:calc(var(--radius) * .75)}.progress-bar--lg .progress-bar__fill{border-radius:calc(var(--radius) * .75)}.progress-bar--default{--progress-bar-fill:var(--default-foreground)}.progress-bar--accent{--progress-bar-fill:var(--accent)}.progress-bar--success{--progress-bar-fill:var(--success)}.progress-bar--warning{--progress-bar-fill:var(--warning)}.progress-bar--danger{--progress-bar-fill:var(--danger)}.alert{justify-content:flex-start;align-items:flex-start;gap:calc(var(--spacing) * 4);background-color:var(--surface);width:100%;padding-inline:calc(var(--spacing) * 4);padding-block:calc(var(--spacing) * 3);--tw-shadow:var(--surface-shadow);box-shadow:var(--tw-inset-shadow), var(--tw-inset-ring-shadow), var(--tw-ring-offset-shadow), var(--tw-ring-shadow), var(--tw-shadow);border-radius:min(32px, var(--radius-3xl));flex-direction:row;display:flex}.alert__content{flex-direction:column;flex-grow:1;align-items:flex-start;height:100%;display:flex}.alert__indicator{padding:var(--spacing);-webkit-user-select:none;user-select:none;justify-content:center;align-items:center;display:flex}.alert__indicator [data-slot=alert-default-icon]{box-sizing:content-box;width:calc(var(--spacing) * 4);height:calc(var(--spacing) * 4)}.alert__title{font-size:var(--text-sm);line-height:var(--tw-leading,var(--text-sm--line-height));--tw-leading:calc(var(--spacing) * 6);line-height:calc(var(--spacing) * 6);--tw-font-weight:var(--font-weight-medium);font-weight:var(--font-weight-medium)}.alert__description{font-size:var(--text-sm);line-height:var(--tw-leading,var(--text-sm--line-height));color:var(--muted)}.alert--default .alert__indicator,.alert--default .alert__title{color:var(--foreground)}.alert--accent .alert__indicator,.alert--accent .alert__title{color:var(--accent-soft-foreground)}.alert--success .alert__indicator,.alert--success .alert__title{color:var(--success-soft-foreground)}.alert--warning .alert__indicator,.alert--warning .alert__title{color:var(--warning-soft-foreground)}.alert--danger .alert__indicator,.alert--danger .alert__title{color:var(--danger-soft-foreground)}.button{isolation:isolate;height:calc(var(--spacing) * 10);transform-origin:50%;justify-content:center;align-items:center;gap:calc(var(--spacing) * 2);border-radius:calc(var(--radius) * 3);width:fit-content;padding-inline:calc(var(--spacing) * 4);font-size:var(--text-sm);line-height:var(--tw-leading,var(--text-sm--line-height));--tw-font-weight:var(--font-weight-medium);font-weight:var(--font-weight-medium);white-space:nowrap;--tw-outline-style:none;-webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:transparent;outline-style:none;display:inline-flex;position:relative}@media (min-width:768px){.button{height:calc(var(--spacing) * 9)}}.button{transition:transform .25s var(--ease-smooth), background-color .1s var(--ease-out), box-shadow .1s var(--ease-out);transform:translateZ(0) var(--tw-rotate-x, ) var(--tw-rotate-y, ) var(--tw-rotate-z, ) var(--tw-skew-x, ) var(--tw-skew-y, )}.button:is([data-reduce-motion=true],[data-reduce-motion=true] *),.button:is([data-reduce-motion=true],[data-reduce-motion=true] *):before,.button:is([data-reduce-motion=true],[data-reduce-motion=true] *):after{transition-property:none}@media (prefers-reduced-motion:reduce){.button:not(:is([data-reduce-motion=true],[data-reduce-motion=true] *)),.button:not(:is([data-reduce-motion=true],[data-reduce-motion=true] *)):before,.button:not(:is([data-reduce-motion=true],[data-reduce-motion=true] *)):after{transition-property:none}}.button{cursor:var(--cursor-interactive);--button-bg:transparent;--button-bg-hover:var(--button-bg);--button-bg-pressed:var(--button-bg-hover);--button-fg:currentColor;background-color:var(--button-bg);color:var(--button-fg)}.button:focus-visible:not([data-focused]),.button[data-focus-visible=true]{--tw-ring-shadow:var(--tw-ring-inset, ) 0 0 0 calc(2px + var(--tw-ring-offset-width)) var(--tw-ring-color,currentcolor);box-shadow:var(--tw-inset-shadow), var(--tw-inset-ring-shadow), var(--tw-ring-offset-shadow), var(--tw-ring-shadow), var(--tw-shadow);--tw-ring-color:var(--focus);--tw-ring-offset-width:var(--ring-offset-width);--tw-ring-offset-shadow:var(--tw-ring-inset, ) 0 0 0 var(--tw-ring-offset-width) var(--tw-ring-offset-color);--tw-ring-offset-color:var(--background);--tw-outline-style:none;outline-style:none}.button:disabled,.button[aria-disabled=true]{opacity:var(--disabled-opacity);cursor:var(--cursor-disabled);pointer-events:none}.button[data-pending=true]{pointer-events:none}.button:active,.button[data-pressed=true]{will-change:transform;background-color:var(--button-bg-pressed);transform:scale(.97)}@media (hover:hover){.button:hover,.button[data-hovered=true]{background-color:var(--button-bg-hover)}}.button svg:not([data-slot=spinner] svg,[data-slot=link-icon] svg){pointer-events:none;margin-inline:calc(var(--spacing) * -.5);margin-block:calc(var(--spacing) * .5);width:calc(var(--spacing) * 5);height:calc(var(--spacing) * 5);flex-shrink:0;align-self:center}@media (min-width:640px){.button svg:not([data-slot=spinner] svg,[data-slot=link-icon] svg){margin-block:var(--spacing);width:calc(var(--spacing) * 4);height:calc(var(--spacing) * 4)}}.button--sm{height:calc(var(--spacing) * 9);padding-inline:calc(var(--spacing) * 3)}@media (min-width:768px){.button--sm{height:calc(var(--spacing) * 8)}}.button--sm svg:not([data-slot=spinner] svg,[data-slot=link-icon] svg){width:calc(var(--spacing) * 4);height:calc(var(--spacing) * 4)}.button--sm:active,.button--sm[data-pressed=true]{transform:scale(.98)}.button--lg{height:calc(var(--spacing) * 11);font-size:var(--text-base);line-height:var(--tw-leading,var(--text-base--line-height))}@media (min-width:768px){.button--lg{height:calc(var(--spacing) * 10)}}.button--lg:active,.button--lg[data-pressed=true]{transform:scale(.96)}.button--primary{--button-bg:var(--accent);--button-bg-hover:var(--accent-hover);--button-bg-pressed:var(--accent-hover);--button-fg:var(--accent-foreground)}.button--secondary{--button-bg:var(--default);--button-bg-hover:var(--default-hover);--button-bg-pressed:var(--default-hover);--button-fg:var(--accent-soft-foreground)}.button--tertiary{--button-bg:var(--default);--button-bg-hover:var(--default-hover);--button-bg-pressed:var(--default-hover)}.button--ghost,.button--outline{--button-bg:transparent;--button-bg-hover:var(--default);--button-bg-pressed:var(--default);--button-fg:var(--default-foreground)}.button--outline{border-style:var(--tw-border-style);border-width:1px;border-color:var(--border);--button-bg-hover:var(--default)}@supports (color:color-mix(in lab, red, red)){.button--outline{--button-bg-hover:color-mix(in srgb, var(--default) 60%, transparent)}}.button--danger{--button-bg:var(--danger);--button-bg-hover:var(--danger-hover);--button-bg-pressed:var(--danger-hover);--button-fg:var(--danger-foreground)}.button--danger-soft{--button-bg:var(--danger-soft);--button-bg-hover:var(--danger-soft-hover);--button-bg-pressed:var(--danger-soft-hover);--button-fg:var(--danger-soft-foreground)}.button--icon-only{width:calc(var(--spacing) * 10);padding:0}@media (min-width:768px){.button--icon-only{width:calc(var(--spacing) * 9)}}.button--icon-only.button--sm{width:calc(var(--spacing) * 9)}@media (min-width:768px){.button--icon-only.button--sm{width:calc(var(--spacing) * 8)}}.button--icon-only.button--lg{width:calc(var(--spacing) * 11)}@media (min-width:768px){.button--icon-only.button--lg{width:calc(var(--spacing) * 10)}}.button--full-width{width:100%}}@layer utilities{.visible{visibility:visible}.flex{display:flex}.hidden{display:none}.table{display:table}.min-h-5{min-height:calc(var(--spacing) * 5)}.flex-col{flex-direction:column}.flex-wrap{flex-wrap:wrap}.items-center{align-items:center}.gap-2{gap:calc(var(--spacing) * 2)}.gap-3{gap:calc(var(--spacing) * 3)}.rounded-2xl{border-radius:calc(var(--radius) * 2)}.bg-surface-secondary{background-color:var(--surface-secondary)}.p-4{padding:calc(var(--spacing) * 4)}.text-left{text-align:left}.text-sm{font-size:var(--text-sm);line-height:var(--tw-leading,var(--text-sm--line-height))}.text-xs{font-size:var(--text-xs);line-height:var(--tw-leading,var(--text-xs--line-height))}.font-medium{--tw-font-weight:var(--font-weight-medium);font-weight:var(--font-weight-medium)}.text-danger-soft-foreground{color:var(--danger-soft-foreground)}.text-muted{color:var(--muted)}.text-success-soft-foreground{color:var(--success-soft-foreground)}.text-warning-soft-foreground{color:var(--warning-soft-foreground)}.shadow{--tw-shadow:0 1px 3px 0 var(--tw-shadow-color,#0000001a), 0 1px 2px -1px var(--tw-shadow-color,#0000001a);box-shadow:var(--tw-inset-shadow), var(--tw-inset-ring-shadow), var(--tw-ring-offset-shadow), var(--tw-ring-shadow), var(--tw-shadow)}.shadow-none{--tw-shadow:0 0 #0000;box-shadow:var(--tw-inset-shadow), var(--tw-inset-ring-shadow), var(--tw-ring-offset-shadow), var(--tw-ring-shadow), var(--tw-shadow)}.shadow-surface{--tw-shadow:var(--surface-shadow);box-shadow:var(--tw-inset-shadow), var(--tw-inset-ring-shadow), var(--tw-ring-offset-shadow), var(--tw-ring-shadow), var(--tw-shadow)}.outline{outline-style:var(--tw-outline-style);outline-width:1px}}'}</style>${TEMPLATE}`;
      this.part('[data-action="pause"]').addEventListener("click", () => {
        actions.togglePause();
        this.lastRendered = "";
      });
      this.part('[data-action="sound"]').addEventListener("click", () => {
        actions.toggleSound();
        this.lastRendered = "";
      });
      addPageStyles();
    }
    attachTo(form) {
      if (form.contains(this.host)) return;
      form.appendChild(this.host);
      this.lastRendered = "";
    }
    render(state) {
      const serialized = JSON.stringify(state);
      if (serialized === this.lastRendered) return;
      this.lastRendered = serialized;
      this.renderProgress(state);
      this.part('[data-part="hint"]').textContent = state.hint;
      this.renderAlert(state);
      const note = this.part('[data-part="note"]');
      note.textContent = state.note?.message ?? "";
      note.className = `min-h-5 font-medium ${NOTE_COLORS[state.note?.tone ?? "default"]}`;
      const pause = this.part('[data-action="pause"]');
      pause.textContent = state.paused ? "Resume" : "Pause";
      pause.className = `button button--sm ${state.paused ? "button--primary" : "button--secondary"}`;
      this.part('[data-action="sound"]').textContent = state.soundOn ? "Sound on" : "Sound off";
      this.part('[data-part="footer"]').textContent = state.screenAwake ? `${state.stats}. The screen stays on while this page is open.` : state.stats;
      document.documentElement.setAttribute(STATE_ATTRIBUTE, state.pageState);
      const toneColor = getComputedStyle(this.part("section")).getPropertyValue(TONE_TOKENS[state.tone]).trim();
      document.documentElement.style.setProperty(TONE_PROPERTY, toneColor || "currentColor");
    }
    renderProgress(state) {
      const progress = this.part(".progress-bar");
      progress.className = `progress-bar progress-bar--${state.tone}`;
      this.part("#status").textContent = state.label;
      if (state.countKnown) {
        progress.setAttribute("aria-valuenow", String(state.count));
        this.part(".progress-bar__output").textContent = `${state.count} / ${BATCH_SIZE}`;
        this.part(".progress-bar__fill").style.width = `${Math.min(state.count, BATCH_SIZE) / BATCH_SIZE * 100}%`;
      } else {
        progress.removeAttribute("aria-valuenow");
        this.part(".progress-bar__output").textContent = "";
        this.part(".progress-bar__fill").style.removeProperty("width");
      }
    }
    renderAlert(state) {
      const alert = this.part('[data-part="alert"]');
      alert.hidden = !state.alert;
      if (!state.alert) return;
      alert.className = `alert alert--${state.alert.tone} bg-surface-secondary shadow-none`;
      this.part(".alert__indicator").innerHTML = ICONS[state.alert.tone];
      this.part(".alert__title").textContent = state.alert.title;
      const description = this.part(".alert__description");
      description.textContent = state.alert.description;
      description.hidden = !state.alert.description;
    }
    part(selector) {
      return this.shadow.querySelector(selector);
    }
  };
  function addPageStyles() {
    const style = document.createElement("style");
    style.id = "pokemon-redeem-helper-page-styles";
    style.textContent = `${'@property --tw-font-weight{syntax:"*";inherits:false}@property --tw-shadow{syntax:"*";inherits:false;initial-value:0 0 #0000}@property --tw-shadow-color{syntax:"*";inherits:false}@property --tw-shadow-alpha{syntax:"<percentage>";inherits:false;initial-value:100%}@property --tw-inset-shadow{syntax:"*";inherits:false;initial-value:0 0 #0000}@property --tw-inset-shadow-color{syntax:"*";inherits:false}@property --tw-inset-shadow-alpha{syntax:"<percentage>";inherits:false;initial-value:100%}@property --tw-ring-color{syntax:"*";inherits:false}@property --tw-ring-shadow{syntax:"*";inherits:false;initial-value:0 0 #0000}@property --tw-inset-ring-color{syntax:"*";inherits:false}@property --tw-inset-ring-shadow{syntax:"*";inherits:false;initial-value:0 0 #0000}@property --tw-ring-inset{syntax:"*";inherits:false}@property --tw-ring-offset-width{syntax:"<length>";inherits:false;initial-value:0}@property --tw-ring-offset-color{syntax:"*";inherits:false;initial-value:#fff}@property --tw-ring-offset-shadow{syntax:"*";inherits:false;initial-value:0 0 #0000}@property --tw-outline-style{syntax:"*";inherits:false;initial-value:solid}@property --tw-ordinal{syntax:"*";inherits:false}@property --tw-slashed-zero{syntax:"*";inherits:false}@property --tw-numeric-figure{syntax:"*";inherits:false}@property --tw-numeric-spacing{syntax:"*";inherits:false}@property --tw-numeric-fraction{syntax:"*";inherits:false}@property --tw-leading{syntax:"*";inherits:false}@property --tw-border-style{syntax:"*";inherits:false;initial-value:solid}'}${PAGE_CSS}`;
    document.head.appendChild(style);
  }

  // src/view.ts
  var CAPTCHA_TITLES = {
    submit: "reCAPTCHA refused a code check",
    redeem: "reCAPTCHA refused the redeem",
    challenge: "The page is showing a reCAPTCHA check"
  };
  var plural = (count, word, plural2 = `${word}s`) => `${count} ${count === 1 ? word : plural2}`;
  function describe(helper, page, now) {
    const count = acceptedRows(page.rows).length;
    const status = describeStatus(helper, page, count);
    const note = helper.note && helper.note.until > now ? helper.note : null;
    const { redeemed, batches, skipped } = helper.stats;
    return {
      ...status,
      count,
      countKnown: status.countKnown ?? true,
      note: note && { tone: note.tone, message: note.message },
      stats: `This session: ${redeemed} redeemed in ${plural(batches, "batch", "batches")}` + (skipped ? `, ${plural(skipped, "used code")} skipped` : ""),
      paused: !!helper.pause,
      pageState: helper.pause ? "paused" : helper.phase
    };
  }
  function describeStatus(helper, page, count) {
    const codeInBox = looksLikeCode(page.input.value) ? formatCode(normalizeCode(page.input.value)) : null;
    const waitingHint = codeInBox ? `${codeInBox} waits in the box for the next batch.` : "";
    switch (helper.phase) {
      case "redeemSlow":
        return {
          tone: "danger",
          label: "Redeem is taking long",
          hint: "",
          countKnown: false,
          alert: {
            tone: "danger",
            title: "Redeem is taking long",
            description: "Check the page. The helper carries on once the Redeem button stops loading."
          }
        };
      case "redeeming":
      case "checkingRedeem":
        return {
          tone: "warning",
          label: `Redeeming ${plural(helper.redeemSize, "code")}`,
          hint: waitingHint || "A card you scan now waits in the box and goes into the next batch.",
          countKnown: false,
          alert: null
        };
    }
    switch (helper.pause) {
      case "captcha":
        return {
          tone: "danger",
          label: "Stopped",
          hint: "",
          alert: {
            tone: "danger",
            title: CAPTCHA_TITLES[helper.captchaStop ?? "submit"],
            description: `${captchaLeftovers(count, codeInBox)} Give it a minute, or solve the check if the page shows one, then tap Resume.`
          }
        };
      case "stuckRow":
        return {
          tone: "danger",
          label: "Stopped",
          hint: "",
          alert: {
            tone: "danger",
            title: "Couldn't remove a code",
            description: `${formatCode(helper.stuckRowCode ?? "")} is still in the table. Remove it with its icon, then tap Resume.`
          }
        };
      case "leftover":
        return {
          tone: "danger",
          label: "Stopped",
          hint: "",
          alert: {
            tone: "danger",
            title: "Redeem left codes in the table",
            description: `${plural(count, "code is", "codes are")} still in the table. Check them, then tap Resume.`
          }
        };
      case "user":
        return { tone: "default", label: "Paused", hint: "Scanned codes stay in the box until you tap Resume.", alert: null };
    }
    if (helper.phase === "batchFull") {
      return { tone: "warning", label: "Batch full", hint: waitingHint || "Redeem is pressed in a moment.", alert: null };
    }
    if (helper.pendingCode) {
      return { tone: "success", label: `Checking ${formatCode(helper.pendingCode)}`, hint: "", alert: null };
    }
    if (count === 0 && helper.lastBatch) {
      const batch = helper.lastBatch;
      const firstFailure = batch.failed[0];
      const problem = firstFailure ? `${plural(batch.failed.length, "code")} failed. ${formatCode(firstFailure.code)}: ${firstFailure.reason}` : batch.error;
      return {
        tone: "success",
        label: "Scan the next batch",
        hint: "",
        alert: {
          tone: problem ? "warning" : "success",
          title: batch.outcomeKnown ? `${batch.redeemed} of ${batch.size} redeemed` : "Redeem finished",
          description: problem
        }
      };
    }
    if (count === 0) {
      return { tone: "success", label: "Scan a code", hint: `Redeem is pressed for you after every ${BATCH_SIZE} codes.`, alert: null };
    }
    return { tone: "success", label: "Scan the next code", hint: `${BATCH_SIZE - count} more until Redeem.`, alert: null };
  }
  function captchaLeftovers(count, codeInBox) {
    if (count === 1) return "The code in the table stays there.";
    if (count > 1) return `The ${count} codes in the table stay there.`;
    if (codeInBox) return `${codeInBox} is still in the box and wasn't used up.`;
    return "No code was used up.";
  }

  // src/main.ts
  var TICK_MS = 120;
  function start() {
    const root = document.documentElement;
    if (root.dataset.pokemonRedeemHelperLoaded) return;
    root.dataset.pokemonRedeemHelperLoaded = "true";
    const feedback = new Feedback(deviceStore.read("sound", true));
    const helper = new RedeemHelper(feedback);
    const panel = new Panel({
      togglePause: () => helper.togglePause(),
      toggleSound: () => {
        feedback.toggleSound();
        deviceStore.write("sound", feedback.soundOn);
      }
    });
    feedback.startOnFirstTap();
    setInterval(() => {
      const page = readPage();
      if (!page) return;
      const now = Date.now();
      helper.tick(page, now);
      panel.attachTo(page.form);
      panel.render({
        ...describe(helper, page, now),
        soundOn: feedback.soundOn,
        screenAwake: feedback.screenKeptAwake
      });
    }, TICK_MS);
  }
  start();
})();

/*
The panel styles include compiled CSS from HeroUI (@heroui/styles).

Apache License
                           Version 2.0, January 2004
                        http://www.apache.org/licenses/

   TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION

   1. Definitions.

      "License" shall mean the terms and conditions for use, reproduction,
      and distribution as defined by Sections 1 through 9 of this document.

      "Licensor" shall mean the copyright owner or entity authorized by
      the copyright owner that is granting the License.

      "Legal Entity" shall mean the union of the acting entity and all
      other entities that control, are controlled by, or are under common
      control with that entity. For the purposes of this definition,
      "control" means (i) the power, direct or indirect, to cause the
      direction or management of such entity, whether by contract or
      otherwise, or (ii) ownership of fifty percent (50%) or more of the
      outstanding shares, or (iii) beneficial ownership of such entity.

      "You" (or "Your") shall mean an individual or Legal Entity
      exercising permissions granted by this License.

      "Source" form shall mean the preferred form for making modifications,
      including but not limited to software source code, documentation
      source, and configuration files.

      "Object" form shall mean any form resulting from mechanical
      transformation or translation of a Source form, including but
      not limited to compiled object code, generated documentation,
      and conversions to other media types.

      "Work" shall mean the work of authorship, whether in Source or
      Object form, made available under the License, as indicated by a
      copyright notice that is included in or attached to the work
      (an example is provided in the Appendix below).

      "Derivative Works" shall mean any work, whether in Source or Object
      form, that is based on (or derived from) the Work and for which the
      editorial revisions, annotations, elaborations, or other modifications
      represent, as a whole, an original work of authorship. For the purposes
      of this License, Derivative Works shall not include works that remain
      separable from, or merely link (or bind by name) to the interfaces of,
      the Work and Derivative Works thereof.

      "Contribution" shall mean any work of authorship, including
      the original version of the Work and any modifications or additions
      to that Work or Derivative Works thereof, that is intentionally
      submitted to the Licensor for inclusion in the Work by the copyright owner
      or by an individual or Legal Entity authorized to submit on behalf of
      the copyright owner. For the purposes of this definition, "submitted"
      means any form of electronic, verbal, or written communication sent
      to the Licensor or its representatives, including but not limited to
      communication on electronic mailing lists, source code control systems,
      and issue tracking systems that are managed by, or on behalf of, the
      Licensor for the purpose of discussing and improving the Work, but
      excluding communication that is conspicuously marked or otherwise
      designated in writing by the copyright owner as "Not a Contribution."

      "Contributor" shall mean Licensor and any individual or Legal Entity
      on behalf of whom a Contribution has been received by the Licensor and
      subsequently incorporated within the Work.

   2. Grant of Copyright License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      copyright license to reproduce, prepare Derivative Works of,
      publicly display, publicly perform, sublicense, and distribute the
      Work and such Derivative Works in Source or Object form.

   3. Grant of Patent License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      (except as stated in this section) patent license to make, have made,
      use, offer to sell, sell, import, and otherwise transfer the Work,
      where such license applies only to those patent claims licensable
      by such Contributor that are necessarily infringed by their
      Contribution(s) alone or by combination of their Contribution(s)
      with the Work to which such Contribution(s) was submitted. If You
      institute patent litigation against any entity (including a
      cross-claim or counterclaim in a lawsuit) alleging that the Work
      or a Contribution incorporated within the Work constitutes direct
      or contributory patent infringement, then any patent licenses
      granted to You under this License for that Work shall terminate
      as of the date such litigation is filed.

   4. Redistribution. You may reproduce and distribute copies of the
      Work or Derivative Works thereof in any medium, with or without
      modifications, and in Source or Object form, provided that You
      meet the following conditions:

      (a) You must give any other recipients of the Work or
          Derivative Works a copy of this License; and

      (b) You must cause any modified files to carry prominent notices
          stating that You changed the files; and

      (c) You must retain, in the Source form of any Derivative Works
          that You distribute, all copyright, patent, trademark, and
          attribution notices from the Source form of the Work,
          excluding those notices that do not pertain to any part of
          the Derivative Works; and

      (d) If the Work includes a "NOTICE" text file as part of its
          distribution, then any Derivative Works that You distribute must
          include a readable copy of the attribution notices contained
          within such NOTICE file, excluding any notices that do not
          pertain to any part of the Derivative Works, in at least one
          of the following places: within a NOTICE text file distributed
          as part of the Derivative Works; within the Source form or
          documentation, if provided along with the Derivative Works; or,
          within a display generated by the Derivative Works, if and
          wherever such third-party notices normally appear. The contents
          of the NOTICE file are for informational purposes only and
          do not modify the License. You may add Your own attribution
          notices within Derivative Works that You distribute, alongside
          or as an addendum to the NOTICE text from the Work, provided
          that such additional attribution notices cannot be construed
          as modifying the License.

      You may add Your own copyright statement to Your modifications and
      may provide additional or different license terms and conditions
      for use, reproduction, or distribution of Your modifications, or
      for any such Derivative Works as a whole, provided Your use,
      reproduction, and distribution of the Work otherwise complies with
      the conditions stated in this License.

   5. Submission of Contributions. Unless You explicitly state otherwise,
      any Contribution intentionally submitted for inclusion in the Work
      by You to the Licensor shall be under the terms and conditions of
      this License, without any additional terms or conditions.
      Notwithstanding the above, nothing herein shall supersede or modify
      the terms of any separate license agreement you may have executed
      with Licensor regarding such Contributions.

   6. Trademarks. This License does not grant permission to use the trade
      names, trademarks, service marks, or product names of the Licensor,
      except as required for reasonable and customary use in describing the
      origin of the Work and reproducing the content of the NOTICE file.

   7. Disclaimer of Warranty. Unless required by applicable law or
      agreed to in writing, Licensor provides the Work (and each
      Contributor provides its Contributions) on an "AS IS" BASIS,
      WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or
      implied, including, without limitation, any warranties or conditions
      of TITLE, NON-INFRINGEMENT, MERCHANTABILITY, or FITNESS FOR A
      PARTICULAR PURPOSE. You are solely responsible for determining the
      appropriateness of using or redistributing the Work and assume any
      risks associated with Your exercise of permissions under this License.

   8. Limitation of Liability. In no event and under no legal theory,
      whether in tort (including negligence), contract, or otherwise,
      unless required by applicable law (such as deliberate and grossly
      negligent acts) or agreed to in writing, shall any Contributor be
      liable to You for damages, including any direct, indirect, special,
      incidental, or consequential damages of any character arising as a
      result of this License or out of the use or inability to use the
      Work (including but not limited to damages for loss of goodwill,
      work stoppage, computer failure or malfunction, or any and all
      other commercial damages or losses), even if such Contributor
      has been advised of the possibility of such damages.

   9. Accepting Warranty or Additional Liability. While redistributing
      the Work or Derivative Works thereof, You may choose to offer,
      and charge a fee for, acceptance of support, warranty, indemnity,
      or other liability obligations and/or rights consistent with this
      License. However, in accepting such obligations, You may act only
      on Your own behalf and on Your sole responsibility, not on behalf
      of any other Contributor, and only if You agree to indemnify,
      defend, and hold each Contributor harmless for any liability
      incurred by, or claims asserted against, such Contributor by reason
      of your accepting any such warranty or additional liability.

   END OF TERMS AND CONDITIONS

   APPENDIX: How to apply the Apache License to your work.

      To apply the Apache License to your work, attach the following
      boilerplate notice, with the fields enclosed by brackets "[]"
      replaced with your own identifying information. (Don't include
      the brackets!)  The text should be enclosed in the appropriate
      comment syntax for the file format. Please also get an approval
      from the project maintainers before using the Apache License.

   Copyright 2025 NextUI Inc.

   Licensed under the Apache License, Version 2.0 (the "License");
   you may not use this file except in compliance with the License.
   You may obtain a copy of the License at

       http://www.apache.org/licenses/LICENSE-2.0

   Unless required by applicable law or agreed to in writing, software
   distributed under the License is distributed on an "AS IS" BASIS,
   WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
   See the License for the specific language governing permissions and
   limitations under the License.

----------------------------------------

The panel styles include compiled CSS from Tailwind CSS (tailwindcss).

MIT License

Copyright (c) Tailwind Labs, Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
