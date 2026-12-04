import { Feedback } from './feedback';
import { RedeemHelper } from './helper';
import { Panel } from './panel';
import { readPage } from './site';
import { deviceStore } from './storage';
import { describe } from './view';

const TICK_MS = 120;

function start() {
  const root = document.documentElement;
  // With two userscript managers installed, the copy that loads first runs and the other stops here.
  if (root.dataset.pokemonRedeemHelperLoaded) return;
  root.dataset.pokemonRedeemHelperLoaded = 'true';

  const feedback = new Feedback(deviceStore.read('sound', true));
  const helper = new RedeemHelper(feedback);
  const panel = new Panel({
    togglePause: () => helper.togglePause(),
    toggleSound: () => {
      feedback.toggleSound();
      deviceStore.write('sound', feedback.soundOn);
    },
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
      screenAwake: feedback.screenKeptAwake,
    });
  }, TICK_MS);
}

start();
