import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { freshCode, openMockSite, plain, sleep } from './mock-site.mjs';

let site;
afterEach(() => site?.close());

test('submits each scanned code and redeems after 10', async () => {
  site = await openMockSite();
  await sleep(300);
  assert.match(site.panelText(), /Scan a code/);

  for (let n = 1; n <= 10; n++) await site.scan(freshCode(n));
  await sleep(2000);

  assert.equal(site.count('verify'), 10);
  assert.equal(site.count('redeem'), 1);
  assert.deepEqual(site.tableCodes(), []);
  assert.match(site.panelText(), /10 of 10 redeemed/);
  assert.match(site.panelText(), /This session: 10 redeemed in 1 batch/);
  assert.ok(site.remembered().includes(plain(freshCode(5))));
});

test('does not submit the card it just added again when the camera reads it twice', async () => {
  site = await openMockSite();
  await site.scan(freshCode(1));
  await site.scan(freshCode(1));

  assert.equal(site.count(`verify ${plain(freshCode(1))}`), 1);
  assert.equal(site.input.value, '');
  assert.doesNotMatch(site.panelText(), /already in this batch/);
});

test('removes a code the site lists as already redeemed', async () => {
  site = await openMockSite({ usedCodes: ['USED00000000A'] });
  await site.scan(freshCode(1));
  await site.scan('USE-D000-000-00A', 1200);

  assert.deepEqual(site.tableCodes(), [plain(freshCode(1))]);
  assert.equal(site.count('remove USED00000000A'), 1);
  assert.match(site.panelText(), /1 \/ 10/);
  assert.match(site.panelText(), /1 used code skipped/);

  await site.scan('USE-D000-000-00A');
  assert.equal(site.count('verify USED00000000A'), 1, 'a known used code is not sent again');
});

test('stops on a reCAPTCHA error, keeps the code, and continues after Resume', async () => {
  site = await openMockSite({ captchaCodes: [plain(freshCode(2))] });
  await site.scan(freshCode(1));
  await site.scan(freshCode(2));

  assert.match(site.panelText(), /reCAPTCHA refused a code check/);
  assert.equal(site.pageState(), 'paused');
  assert.equal(site.input.value, freshCode(2));

  await site.scan(freshCode(3));
  assert.equal(site.count(`verify ${plain(freshCode(3))}`), 0, 'nothing is submitted while stopped');

  site.server.captcha.clear();
  site.clickPause();
  await sleep(600);
  assert.deepEqual(site.tableCodes(), [plain(freshCode(1)), plain(freshCode(3))]);
});

test('does not press Redeem again after reCAPTCHA refuses it', async () => {
  site = await openMockSite();
  site.server.refuseRedeemWithCaptcha = true;
  for (let n = 1; n <= 10; n++) await site.scan(freshCode(n));
  await sleep(8000);

  assert.equal(site.count('redeem'), 1);
  assert.equal(site.tableCodes().length, 10);
  assert.match(site.panelText(), /reCAPTCHA refused the redeem/);
  assert.match(site.panelText(), /The 10 codes in the table stay there/);
  assert.match(site.panelText(), /0 redeemed in 0 batches/);
});

test('a code scanned during a redeem waits in the box and goes into the next batch', async () => {
  site = await openMockSite();
  for (let n = 1; n <= 10; n++) await site.scan(freshCode(n), n === 10 ? 1000 : 600);
  await site.scan(freshCode(11), 2000);

  assert.equal(site.count('redeem'), 1);
  assert.deepEqual(site.tableCodes(), [plain(freshCode(11))]);
});
