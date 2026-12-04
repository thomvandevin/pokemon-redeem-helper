import { BATCH_SIZE, type Tone } from './helper';
import { CAMERA_SELECTOR } from './site';
import type { PanelView } from './view';

declare const __PANEL_CSS__: string;
declare const __PROPERTY_CSS__: string;

export interface PanelActions {
  togglePause(): void;
  toggleSound(): void;
}

export interface PanelState extends PanelView {
  soundOn: boolean;
  screenAwake: boolean;
}

const STATE_ATTRIBUTE = 'data-pokemon-redeem-helper-state';
const TONE_PROPERTY = '--pokemon-redeem-helper-tone';

const TONE_TOKENS: Record<Tone, string> = {
  success: '--success',
  warning: '--warning',
  danger: '--danger',
  default: '--muted',
};

const NOTE_COLORS: Record<Tone, string> = {
  success: 'text-success-soft-foreground',
  warning: 'text-warning-soft-foreground',
  danger: 'text-danger-soft-foreground',
  default: 'text-muted',
};

const ICON_ATTRIBUTES =
  'data-slot="alert-default-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';

const ICONS: Record<Tone, string> = {
  success: `<svg ${ICON_ATTRIBUTES}><circle cx="8" cy="8" r="6.25"/><path d="m5.5 8.25 1.75 1.75 3.25-3.5"/></svg>`,
  warning: `<svg ${ICON_ATTRIBUTES}><path d="M8 2.25 14.25 13.5H1.75Z"/><path d="M8 6.5v3"/><path d="M8 11.5v.01"/></svg>`,
  danger: `<svg ${ICON_ATTRIBUTES}><circle cx="8" cy="8" r="6.25"/><path d="M8 4.75v3.75"/><path d="M8 11v.01"/></svg>`,
  default: `<svg ${ICON_ATTRIBUTES}><circle cx="8" cy="8" r="6.25"/><path d="M8 7.5v3.75"/><path d="M8 5v.01"/></svg>`,
};

const PAGE_CSS = `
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

const TEMPLATE = `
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

export class Panel {
  private host = document.createElement('div');
  private shadow = this.host.attachShadow({ mode: 'open' });
  private lastRendered = '';

  constructor(actions: PanelActions) {
    this.host.id = 'pokemon-redeem-helper';
    // Inside a shadow root, HeroUI only applies its light theme tokens when the host has a theme class or data-theme.
    this.host.dataset.theme = 'light';
    this.host.style.cssText = 'display: block; margin-top: 12px;';
    this.shadow.innerHTML = `<style>${__PANEL_CSS__}</style>${TEMPLATE}`;
    this.part('[data-action="pause"]').addEventListener('click', () => {
      actions.togglePause();
      this.lastRendered = '';
    });
    this.part('[data-action="sound"]').addEventListener('click', () => {
      actions.toggleSound();
      this.lastRendered = '';
    });
    addPageStyles();
  }

  attachTo(form: HTMLFormElement) {
    if (form.contains(this.host)) return;
    form.appendChild(this.host);
    this.lastRendered = '';
  }

  render(state: PanelState) {
    const serialized = JSON.stringify(state);
    if (serialized === this.lastRendered) return;
    this.lastRendered = serialized;

    this.renderProgress(state);
    this.part('[data-part="hint"]').textContent = state.hint;
    this.renderAlert(state);

    const note = this.part('[data-part="note"]');
    note.textContent = state.note?.message ?? '';
    note.className = `min-h-5 font-medium ${NOTE_COLORS[state.note?.tone ?? 'default']}`;

    const pause = this.part('[data-action="pause"]');
    pause.textContent = state.paused ? 'Resume' : 'Pause';
    pause.className = `button button--sm ${state.paused ? 'button--primary' : 'button--secondary'}`;
    this.part('[data-action="sound"]').textContent = state.soundOn ? 'Sound on' : 'Sound off';
    this.part('[data-part="footer"]').textContent = state.screenAwake
      ? `${state.stats}. The screen stays on while this page is open.`
      : state.stats;

    document.documentElement.setAttribute(STATE_ATTRIBUTE, state.pageState);
    const toneColor = getComputedStyle(this.part('section')).getPropertyValue(TONE_TOKENS[state.tone]).trim();
    document.documentElement.style.setProperty(TONE_PROPERTY, toneColor || 'currentColor');
  }

  private renderProgress(state: PanelState) {
    const progress = this.part('.progress-bar');
    progress.className = `progress-bar progress-bar--${state.tone}`;
    this.part('#status').textContent = state.label;

    // Without aria-valuenow, HeroUI draws the bar as indeterminate, which is used while a redeem runs.
    if (state.countKnown) {
      progress.setAttribute('aria-valuenow', String(state.count));
      this.part('.progress-bar__output').textContent = `${state.count} / ${BATCH_SIZE}`;
      this.part('.progress-bar__fill').style.width = `${(Math.min(state.count, BATCH_SIZE) / BATCH_SIZE) * 100}%`;
    } else {
      progress.removeAttribute('aria-valuenow');
      this.part('.progress-bar__output').textContent = '';
      this.part('.progress-bar__fill').style.removeProperty('width');
    }
  }

  private renderAlert(state: PanelState) {
    const alert = this.part('[data-part="alert"]');
    alert.hidden = !state.alert;
    if (!state.alert) return;
    alert.className = `alert alert--${state.alert.tone} bg-surface-secondary shadow-none`;
    this.part('.alert__indicator').innerHTML = ICONS[state.alert.tone];
    this.part('.alert__title').textContent = state.alert.title;
    const description = this.part('.alert__description');
    description.textContent = state.alert.description;
    description.hidden = !state.alert.description;
  }

  private part<T extends HTMLElement = HTMLElement>(selector: string) {
    return this.shadow.querySelector<T>(selector)!;
  }
}

// Browsers ignore @property rules inside a shadow root, and Tailwind's shadows and rings need them,
// so those rules are added to the page. They only register --tw-* custom properties.
function addPageStyles() {
  const style = document.createElement('style');
  style.id = 'pokemon-redeem-helper-page-styles';
  style.textContent = `${__PROPERTY_CSS__}${PAGE_CSS}`;
  document.head.appendChild(style);
}
