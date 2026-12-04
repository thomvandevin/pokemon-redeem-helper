import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const USERSCRIPT = readFileSync(new URL('../dist/pokemon-redeem-helper.user.js', import.meta.url), 'utf8');

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// Mirrors the parts of redeem.tcg.pokemon.com the helper reads, with the same hashed class name prefixes
// and test ids, and the behavior seen on the live site.
const PAGE = `<!DOCTYPE html><html><head></head><body>
<div class="_verifyModule_x">
  <form class="_form_x">
    <div class="_qrWrapper_x"><div><video></video></div></div>
    <input id="code" type="text">
    <div class="buttons"><button type="button" data-testid="verify-code-button"><span>Submit Code</span></button></div>
  </form>
</div>
<div class="_redeemModule_x">
  <table><tbody></tbody></table>
  <div class="_redemptionErrorMessage_x"></div>
  <button type="button" data-testid="button-redeem" disabled><span>Redeem</span></button>
</div>
</body></html>`;

export async function openMockSite({ usedCodes = [], captchaCodes = [] } = {}) {
  const dom = new JSDOM(PAGE, { url: 'https://redeem.tcg.pokemon.com/en-us/', runScripts: 'outside-only', pretendToBeVisual: true });
  const { window } = dom;
  const document = window.document;
  const server = { used: new Set(usedCodes), captcha: new Set(captchaCodes), refuseRedeemWithCaptcha: false };
  const requests = [];
  let redeemedTotal = 20;

  const input = document.querySelector('#code');
  const submitButton = document.querySelector('[data-testid="verify-code-button"]');
  const redeemButton = document.querySelector('[data-testid="button-redeem"]');
  const tbody = document.querySelector('tbody');
  const redeemModule = document.querySelector('._redeemModule_x');
  const redeemError = document.querySelector('._redemptionErrorMessage_x');

  const tableCodes = () => [...tbody.querySelectorAll('._tdCode_x')].map(cell => cell.textContent);
  const updateRedeemButton = () => (redeemButton.disabled = tbody.children.length === 0);
  const setLoading = (button, loading) => {
    if (loading) button.insertAdjacentHTML('beforeend', '<img data-testid="button-loading">');
    else button.querySelector('[data-testid="button-loading"]')?.remove();
  };
  const showVerifyError = message => {
    document.querySelector('._verifyErrorMessage_x')?.remove();
    if (message) submitButton.insertAdjacentHTML('afterend', `<div class="_verifyErrorMessage_x">${message}</div>`);
  };

  submitButton.addEventListener('click', async () => {
    const code = input.value.toUpperCase().replace(/-/g, '');
    requests.push(`verify ${code}`);
    showVerifyError(null);
    if (tableCodes().includes(code)) return showVerifyError('Duplicate code detected.');
    if (tbody.children.length >= 10) return showVerifyError('You may only submit up to 10 codes at a time');

    setLoading(submitButton, true);
    await sleep(150);
    setLoading(submitButton, false);
    if (server.captcha.has(code)) return showVerifyError('The server was not able to validate your reCAPTCHA submission.');

    const used = server.used.has(code);
    const row = document.createElement('tr');
    row.innerHTML = `<td class="_tdCode_x">${code}</td>
      <td class="_tdLocalizedName_x">${used ? 'You have already redeemed that code.' : '<i>Booster Pack</i>'}</td>
      <td class="_tdTotalRedeemed_x">${used ? '0' : `${++redeemedTotal}/400`}</td>
      <td class="_tdDelete_x"><img data-testid="box-${code}"></td>`;
    row.querySelector('img').addEventListener('click', async () => {
      requests.push(`remove ${code}`);
      await sleep(250);
      row.remove();
      updateRedeemButton();
    });
    tbody.appendChild(row);
    updateRedeemButton();
    input.value = '';
  });

  redeemButton.addEventListener('click', async () => {
    const batch = tableCodes();
    requests.push(`redeem ${batch.length}`);
    document.querySelector('._successList_x')?.remove();
    redeemError.textContent = '';
    setLoading(redeemButton, true);
    redeemButton.disabled = true;
    await sleep(400);
    setLoading(redeemButton, false);

    if (server.refuseRedeemWithCaptcha) {
      redeemError.textContent = 'The server was not able to validate your reCAPTCHA submission.';
    } else {
      tbody.innerHTML = '';
      const list = batch.map(code => `<li>${code}: Redemption successful.</li>`).join('');
      redeemModule.insertAdjacentHTML('beforeend', `<ul class="_successList_x">${list}</ul>`);
      batch.forEach(code => server.used.add(code));
    }
    updateRedeemButton();
  });

  window.eval(USERSCRIPT);

  const setInputValue = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  const panelRoot = () => document.querySelector('#pokemon-redeem-helper')?.shadowRoot;

  return {
    window,
    server,
    requests,
    tableCodes,
    input,
    async scan(code, settleMs = 600) {
      setInputValue.call(input, code);
      input.dispatchEvent(new window.Event('input', { bubbles: true }));
      await sleep(settleMs);
    },
    panelText: () => panelRoot()?.querySelector('section')?.textContent.replace(/\s+/g, ' ').trim() ?? '',
    pageState: () => document.documentElement.getAttribute('data-pokemon-redeem-helper-state'),
    clickPause: () => panelRoot().querySelector('[data-action="pause"]').click(),
    remembered: () => JSON.parse(window.localStorage.getItem('pokemon-redeem-helper:redeemed') ?? '[]'),
    count: prefix => requests.filter(request => request.startsWith(prefix)).length,
    close: () => window.close(),
  };
}

export const freshCode = n => `N${String(n).padStart(2, '0')}-AAAA-BBB-CCC`;
export const plain = code => code.replace(/-/g, '');
export { sleep };
