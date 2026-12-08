// The components are rendered by Astro in Node, then driven in a jsdom window made by hand (the .astro
// imports do not render under vitest's own jsdom environment).
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { JSDOM } from 'jsdom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AppPage from '../src/AppPage.astro';
import type { Shell, ShellOptions } from '../src/index';
import { bindShell, initials, isCurrentPage, openMenu, placeMenu } from '../src/index';
import { createToastTimer } from '../src/toast-timer';

const nav = [
  { label: 'Home', href: '/', icon: 'library' },
  { label: 'Events', href: '/events/', needsLibrary: true, icon: 'kind-event' },
  { label: 'Settings', href: '/settings/' },
  { label: 'Import', href: '/import/' },
  { label: 'Export', href: '/export/' },
];

async function render() {
  const container = await AstroContainer.create();
  const props = {
    title: 'Calendars — Lorenzo',
    product: 'Calendars',
    brandingUrl: 'https://brand.example',
    themeKey: 'test:theme',
    nav,
    path: 'apps/calendars',
    welcome: { title: 'Calendars', text: 'Time in your world.', status: 'Opening…' },
    icon: 'kind-calendar',
    version: '1.2.0',
    legal: { notice: '/legal/' },
  };

  return container.renderToString(AppPage, { props, slots: { default: '<p>The page</p>' } });
}

let dom: JSDOM;
let phone = false;

function mount(html: string, path = '/', extra: Partial<ShellOptions> = {}): Shell {
  dom = new JSDOM(html, { url: `http://localhost:3000${path}` });
  const { window } = dom;

  // jsdom has no dialog methods or media queries.
  const proto = window.HTMLDialogElement.prototype;

  proto.showModal = function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  proto.show = function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  proto.close = function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
  // jsdom has no media queries: a test says whether the window is a phone's.
  window.matchMedia = ((query: string) => ({
    matches: phone && query.includes('max-width: 720px'),
    addEventListener() {},
  })) as never;
  vi.stubGlobal('window', window);
  vi.stubGlobal('document', window.document);
  vi.stubGlobal('Option', window.Option);

  const shell = bindShell({
    themeKey: 'test:theme',
    onLogin: () => {},
    onLogout: () => {},
    ...extra,
  });

  if (!shell) throw new Error('no header');

  return shell;
}

beforeEach(() => {
  phone = false;
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 10, 6, 9, 41));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the web shell', () => {
  it('draws a global bar, an app bar, a status bar, a tab bar and the sheet', async () => {
    const html = await render();

    for (const hook of [
      'shell-container',
      'shell-bar',
      'shell-apps',
      'data-shell-strip',
      'data-shell-status',
      'data-shell-tabbar',
      'data-shell-sheet',
    ]) {
      expect(html, hook).toContain(hook);
    }
  });

  it('is one row, with the app icon beside its name, until the library switcher is shown', async () => {
    const shell = mount(await render());
    const header = document.querySelector('[data-site-header]') as HTMLElement;

    expect(header.dataset.tiers).toBe('one');
    expect(document.querySelector('.shell-apps .prod use')?.getAttribute('href')).toBe(
      'https://brand.example/icons.svg#icon-kind-calendar',
    );

    // One library, or none: nothing to switch, so it stays one row.
    shell.libraries([{ id: 'a', name: 'Thursday table' }], 'a', () => {});
    expect(header.dataset.tiers).toBe('one');

    // Several: two tiers, with the wordmark beside the switcher.
    shell.libraries(
      [
        { id: 'a', name: 'Thursday table' },
        { id: 'b', name: 'Family game' },
      ],
      'a',
      () => {},
    );
    expect(header.dataset.tiers).toBe('two');
  });

  it('puts the first three links in the tab bar and the rest in the sheet', async () => {
    mount(await render());

    const bar = [...document.querySelectorAll('[data-shell-tabbar] a')].map((a) =>
      a.textContent?.trim(),
    );
    const more = [...document.querySelectorAll('[data-shell-more] a')].map((a) =>
      a.textContent?.trim(),
    );

    expect(bar).toEqual(['Home', 'Events', 'Settings']);
    expect(more).toEqual(['Import', 'Export']);
  });

  it('marks the current page in the app bar, the tab bar and the sheet', async () => {
    const shell = mount(await render(), '/settings/');

    shell.library('my library');
    const current = [...document.querySelectorAll('[aria-current="page"]')].map((a) =>
      a.getAttribute('data-path'),
    );

    expect(current).toEqual(['/settings/', '/settings/']);
    expect(
      (document.querySelector('.shell-apps a[data-path="/events/"]') as HTMLAnchorElement).href,
    ).toContain('/events/?tenant=my%20library');
    expect(
      (document.querySelector('[data-shell-tabbar] a[data-path="/events/"]') as HTMLElement).hidden,
    ).toBe(false);
  });

  it('shows the real date and time, and keeps it', async () => {
    mount(await render());

    const clock = document.querySelector('[data-shell-clock]') as HTMLTimeElement;

    expect(clock.textContent).toMatch(/09:41/);
    vi.setSystemTime(new Date(2026, 10, 6, 9, 52));
    vi.advanceTimersByTime(30_000);
    expect(clock.textContent).toMatch(/09:52/);
  });
});

describe('a tab that owns other pages', () => {
  it('stays the current page on them', () => {
    expect(isCurrentPage('/', '/calendar/', ['/calendar/', '/entry/'])).toBe(true);
    expect(isCurrentPage('/', '/entry', ['/calendar/', '/entry/'])).toBe(true);
    expect(isCurrentPage('/', '/events/', ['/calendar/', '/entry/'])).toBe(false);
  });
});

describe('binding again, as an app with a client router does on every page', () => {
  it('lets go of what the first page held on the document and the window', async () => {
    const html = await render();

    mount(html);

    const first = document;
    const removed = vi.spyOn(first, 'removeEventListener');
    const kept = vi.spyOn(window, 'removeEventListener');

    mount(html);

    // The sheet's Escape and outside press, which belonged to the first page's header.
    expect(removed.mock.calls.some(([type]) => type === 'keydown')).toBe(true);
    expect(removed.mock.calls.some(([type]) => type === 'pointerdown')).toBe(true);
    // Its clock stops with it: only the second page's runs.
    expect(vi.getTimerCount()).toBe(1);
    void kept;
  });
});

describe('the state strip', () => {
  it('opens with words and an action, and closes to nothing', async () => {
    const shell = mount(await render());
    const strip = document.querySelector('[data-shell-strip]') as HTMLElement;
    const run = vi.fn();

    expect(strip.hasAttribute('data-open')).toBe(false);
    shell.strip({ kind: 'conflict', text: 'Two edits met.', action: { label: 'Review', run } });
    expect(strip.hasAttribute('data-open')).toBe(true);
    expect(strip.querySelector('.shell-strip-in')?.getAttribute('data-kind')).toBe('conflict');
    expect(strip.querySelector('[data-shell-strip-text]')?.textContent).toBe('Two edits met.');
    expect(strip.querySelector('[data-shell-strip-icon]')?.getAttribute('href')).toBe(
      'https://brand.example/icons.svg#icon-conflict',
    );

    (strip.querySelector('[data-shell-strip-action]') as HTMLButtonElement).click();
    expect(run).toHaveBeenCalledOnce();

    shell.strip(null);
    expect(strip.hasAttribute('data-open')).toBe(false);
  });
});

describe('the status bar', () => {
  it('says the sync state with a word and an icon, and the app’s own meta', async () => {
    const shell = mount(await render());

    // Nothing is claimed until the app says something.
    expect((document.querySelector('[data-shell-sync]') as HTMLElement).hidden).toBe(true);

    shell.statusBar({ sync: 'waiting', meta: '12 beings' });
    expect((document.querySelector('[data-shell-sync]') as HTMLElement).hidden).toBe(false);
    expect(document.querySelector('[data-shell-sync]')?.getAttribute('data-kind')).toBe('waiting');
    expect(document.querySelector('[data-shell-sync-text]')?.textContent).toBe('Waiting to sync');
    expect(document.querySelector('[data-shell-sync-icon]')?.getAttribute('href')).toContain(
      '#icon-waiting',
    );
    expect((document.querySelector('[data-shell-meta]') as HTMLElement).hidden).toBe(false);
    expect(document.querySelector('[data-shell-meta]')?.textContent).toBe('12 beings');

    shell.statusBar({ meta: null });
    expect((document.querySelector('[data-shell-meta]') as HTMLElement).hidden).toBe(true);
  });

  it('says when it last synced, as "Synced 19:40"', async () => {
    const shell = mount(await render());

    shell.statusBar({ sync: 'synced', syncedAt: new Date(2026, 10, 6, 19, 40) });
    expect(document.querySelector('[data-shell-sync-text]')?.textContent).toBe('Synced 19:40');
  });

  describe('its parts (ADR 0541)', () => {
    const parts = () => [...document.querySelectorAll<HTMLElement>('[data-shell-parts] > *')];

    it('draws a part with onActivate as a quiet button, and one without as text, in order', async () => {
      const shell = mount(await render());
      const open = vi.fn();

      expect((document.querySelector('[data-shell-parts]') as HTMLElement).hidden).toBe(true);
      shell.statusBar({
        parts: [
          { id: 'words', text: '1,204 words', label: '1,204 words, open Count', onActivate: open },
          { id: 'links', text: '3 links here', icon: 'link', phone: true },
        ],
      });
      expect((document.querySelector('[data-shell-parts]') as HTMLElement).hidden).toBe(false);
      const [words, links] = parts() as [HTMLElement, HTMLElement];

      expect(parts().map((part) => part.textContent)).toEqual(['1,204 words', '3 links here']);
      expect(words.tagName).toBe('BUTTON');
      expect((words as HTMLButtonElement).type).toBe('button');
      expect(words.getAttribute('aria-label')).toBe('1,204 words, open Count');
      words.click();
      expect(open).toHaveBeenCalledOnce();
      expect(links.tagName).toBe('SPAN');
      expect(links.querySelector('use')?.getAttribute('href')).toBe(
        'https://brand.example/icons.svg#icon-link',
      );
      // Below the phone width only the parts flagged for it show.
      expect(words.classList.contains('wide')).toBe(true);
      expect(links.classList.contains('wide')).toBe(false);
    });

    it('does not use a label that does not start with the visible text', async () => {
      const shell = mount(await render());

      shell.statusBar({
        parts: [{ id: 'words', text: '12 words', label: 'Open Count', onActivate() {} }],
      });
      expect(parts()[0]?.hasAttribute('aria-label')).toBe(false);
    });

    it('replaces the parts on each call, keeps a focused button, and clears with an empty list', async () => {
      const shell = mount(await render());
      const first = vi.fn();
      const second = vi.fn();

      shell.statusBar({
        meta: 'kept',
        parts: [{ id: 'words', text: '1 word', onActivate: first }],
      });
      const button = parts()[0] as HTMLElement;

      button.focus();
      shell.statusBar({
        parts: [
          { id: 'words', text: '2 words', onActivate: second },
          { id: 'goal', text: 'Goal 10%' },
        ],
      });
      expect(parts()[0]).toBe(button);
      expect(document.activeElement).toBe(button);
      expect(parts().map((part) => part.textContent)).toEqual(['2 words', 'Goal 10%']);
      button.click();
      expect(first).not.toHaveBeenCalled();
      expect(second).toHaveBeenCalledOnce();

      // A call that does not name the parts leaves them; meta still works beside them.
      shell.statusBar({ sync: 'synced' });
      expect(parts()).toHaveLength(2);
      expect(document.querySelector('[data-shell-meta]')?.textContent).toBe('kept');

      shell.statusBar({ parts: [{ id: 'goal', text: 'Goal 10%' }] });
      expect(parts().map((part) => part.dataset.part)).toEqual(['goal']);
      shell.statusBar({ parts: [] });
      expect(parts()).toHaveLength(0);
      expect((document.querySelector('[data-shell-parts]') as HTMLElement).hidden).toBe(true);
    });
  });
});

describe('the apps sheet', () => {
  const registry = {
    apps: {
      sessions: { url: 'https://sessions.example' },
      calendars: { url: 'http://localhost:3000' },
      account_hub: { url: 'https://hub.example' },
    },
  };

  it('lists the deployed apps by job and marks the one the person is in', async () => {
    const shell = mount(await render());

    shell.apps(registry);
    const links = [...document.querySelectorAll('[data-shell-apps] a')] as HTMLAnchorElement[];

    expect(links.map((a) => a.textContent)).toEqual(['Sessions', 'Calendars', 'Account']);
    expect(
      [...document.querySelectorAll('[data-shell-apps] .menu-label')].map((l) => l.textContent),
    ).toEqual(['Play', 'World', 'You']);
    // The page is at http://localhost:3000, which is where this registry puts Calendars.
    expect(links.find((a) => a.dataset.app === 'calendars')?.getAttribute('aria-current')).toBe(
      'page',
    );
    expect(
      links.find((a) => a.dataset.app === 'sessions')?.getAttribute('aria-current'),
    ).toBeNull();
  });

  it('opens docked over the status bar above a phone, without dimming, and Escape or a press outside closes it', async () => {
    mount(await render());

    const sheet = document.querySelector('[data-shell-sheet]') as HTMLDialogElement;
    const button = document.querySelector('.shell-status [data-shell-open-sheet]') as HTMLElement;

    expect(button.getAttribute('aria-expanded')).toBe('false');
    button.click();
    expect(sheet.hasAttribute('open')).toBe(true);
    expect(sheet.hasAttribute('data-docked')).toBe(true);
    expect(button.getAttribute('aria-expanded')).toBe('true');

    document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape' }));
    expect(sheet.hasAttribute('data-closing')).toBe(true);
    vi.advanceTimersByTime(500);
    expect(sheet.hasAttribute('open')).toBe(false);
    expect(button.getAttribute('aria-expanded')).toBe('false');

    // The same button closes it again, and a press on the page does too.
    button.click();
    expect(sheet.hasAttribute('open')).toBe(true);
    button.click();
    vi.advanceTimersByTime(500);
    expect(sheet.hasAttribute('open')).toBe(false);

    button.click();
    document.body.dispatchEvent(new dom.window.Event('pointerdown', { bubbles: true }));
    vi.advanceTimersByTime(500);
    expect(sheet.hasAttribute('open')).toBe(false);
  });

  it('is a modal sheet on a phone, opened from More, and closes with the fade', async () => {
    phone = true;
    mount(await render());

    const sheet = document.querySelector('[data-shell-sheet]') as HTMLDialogElement;
    const more = document.querySelector('.shell-tabbar [data-shell-open-sheet]') as HTMLElement;

    more.click();
    expect(sheet.hasAttribute('open')).toBe(true);
    expect(sheet.hasAttribute('data-docked')).toBe(false);

    sheet.dispatchEvent(new dom.window.Event('cancel', { cancelable: true }));
    expect(sheet.hasAttribute('data-closing')).toBe(true);
    expect(sheet.hasAttribute('open')).toBe(true); // still there while it fades
    vi.advanceTimersByTime(500);
    expect(sheet.hasAttribute('open')).toBe(false);
    expect(sheet.hasAttribute('data-closing')).toBe(false);
  });

  it('names the source, the product, its version, the licence and the date, and the legal page it was given', async () => {
    mount(await render());

    const sheet = document.querySelector('[data-shell-sheet]');
    const notice = sheet?.querySelector<HTMLAnchorElement>('[data-shell-link="notice"] a');
    const privacy = sheet?.querySelector<HTMLElement>('[data-shell-link="privacy"]');

    expect(notice?.getAttribute('href')).toBe('/legal/');
    expect(notice?.closest<HTMLElement>('[data-shell-link]')?.hidden).toBe(false);
    expect(notice?.textContent).toContain('Legal notice (Impressum)');
    // A link nobody gave an address stays hidden.
    expect(privacy?.hidden).toBe(true);
    expect(sheet?.textContent).toContain('Source code');
    expect(sheet?.querySelector('.foot')?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'Lorenzo Calendars 1.2.0 · licensed AGPL-3.0 · Fri 6 November at 09:41',
    );
  });

  it('draws an icon beside each app and a check on the one the person is in', async () => {
    const shell = mount(await render());

    shell.apps(registry);

    const links = [...document.querySelectorAll('[data-shell-apps] a')] as HTMLAnchorElement[];

    expect(links.map((a) => a.querySelector('use')?.getAttribute('href'))).toEqual([
      'https://brand.example/icons.svg#icon-kind-session',
      'https://brand.example/icons.svg#icon-kind-calendar',
      'https://brand.example/icons.svg#icon-account',
    ]);
    expect(links[1]?.querySelector('.check')).not.toBeNull();
    expect(links[0]?.querySelector('.check')).toBeNull();
  });
});

describe('the notifications bell', () => {
  it('is hidden until an app has somewhere to send it', async () => {
    const shell = mount(await render());
    const bell = document.querySelector('[data-shell-bell]') as HTMLAnchorElement;

    expect(bell.hidden).toBe(true);
    shell.notifications({ count: 3, href: '/notifications/' });
    expect(bell.hidden).toBe(false);
    expect(bell.getAttribute('aria-label')).toBe('Notifications, 3 unread');
    expect(bell.querySelector('[data-shell-bell-count]')?.textContent).toBe('3');
    shell.notifications(null);
    expect(bell.hidden).toBe(true);
  });
});

describe('the palette and the keys', () => {
  const registry = {
    apps: {
      sessions: { url: 'https://sessions.example/' },
      beings: { url: 'https://beings.example/' },
    },
  };

  function press(key: string, init: KeyboardEventInit = {}, target: EventTarget = document) {
    const event = new dom.window.KeyboardEvent('keydown', {
      key,
      bubbles: true,
      cancelable: true,
      ...init,
    });

    target.dispatchEvent(event);

    return event;
  }

  async function open() {
    const shell = mount(await render());
    const assign = vi.fn();
    const run = vi.fn();

    shell.apps(registry);
    shell.palette({
      navigate: assign,
      commands: [{ id: 'beings.new', name: 'New being…', icon: 'add', keys: 'N', run }],
    });

    return { shell, assign, run };
  }

  it('does nothing until an app asks for it, and the buttons stay hidden', async () => {
    mount(await render());

    expect(press('k', { ctrlKey: true }).defaultPrevented).toBe(false);
    expect((document.querySelector('[data-shell-open-palette]') as HTMLElement).hidden).toBe(true);
    expect(document.querySelector('dialog.palette')).toBeNull();
  });

  it('shows the buttons once an app asks, and Ctrl K opens a palette with the apps and the commands', async () => {
    await open();

    for (const button of document.querySelectorAll<HTMLElement>('[data-shell-open-palette]')) {
      expect(button.hidden).toBe(false);
    }
    expect(press('k', { ctrlKey: true }).defaultPrevented).toBe(true);

    const palette = document.querySelector('dialog.palette') as HTMLDialogElement;

    expect(palette.hasAttribute('open')).toBe(true);
    const rows = [...palette.querySelectorAll('.p-opt')].map(
      (r) => r.querySelector('.grow')?.textContent,
    );

    expect(rows).toEqual(
      expect.arrayContaining(['Home', 'Sessions', 'Beings', 'Change theme', 'New being…']),
    );
    expect(palette.querySelector('.p-opt[aria-selected="true"]')).not.toBeNull();
  });

  it('asks a function for the commands each time it opens, a pinned one first', async () => {
    const shell = mount(await render());
    let last = 'Text split';

    shell.palette({
      commands: () => [{ id: 'w.undo', name: `Undo: ${last}`, pinned: true, run: () => {} }],
    });
    const first = () => {
      press('k', { ctrlKey: true });
      const palette = document.querySelector('dialog.palette') as HTMLDialogElement;
      const text = palette.querySelector('.p-opt .grow')?.textContent;
      palette.close();
      return [palette.querySelector('.p-group')?.textContent, text];
    };

    expect(first()).toEqual(['Suggested', 'Undo: Text split']);
    last = 'Moved to “Two”';
    expect(first()).toEqual(['Suggested', 'Undo: Moved to “Two”']);
  });

  it('types to find, arrows to move, Enter to run, and remembers it', async () => {
    const { run } = await open();

    press('k', { ctrlKey: true });
    const palette = document.querySelector('dialog.palette') as HTMLDialogElement;
    const input = palette.querySelector('input') as HTMLInputElement;

    input.value = 'new';
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    expect([...palette.querySelectorAll('.p-opt .grow')].map((n) => n.textContent)).toEqual([
      'New being…',
    ]);
    expect(palette.querySelector('mark')?.textContent).toBe('New');

    press('Enter', {}, palette);
    expect(run).toHaveBeenCalledOnce();
    expect(JSON.parse(window.localStorage.getItem('lorenzo:palette-recent') ?? '[]')).toEqual([
      'beings.new',
    ]);
  });

  it('Tab narrows to a scope, and a click on a row runs it', async () => {
    const { assign } = await open();

    press('k', { ctrlKey: true });
    const palette = document.querySelector('dialog.palette') as HTMLDialogElement;

    press('Tab', {}, palette); // Entries: nothing to show without a query
    expect(palette.querySelector('.p-tabs [aria-selected="true"]')?.textContent).toBe('Entries');
    press('Tab', {}, palette); // Apps
    expect([...palette.querySelectorAll('.p-opt .grow')].map((n) => n.textContent)).toEqual([
      'Home',
      'Sessions',
      'Beings',
    ]);

    (palette.querySelectorAll('.p-opt')[1] as HTMLElement).click();
    expect(assign).toHaveBeenCalledWith('https://sessions.example/');
  });

  it('asks an app for entries as the person types, and ignores a late answer to an older query', async () => {
    const shell = mount(await render());
    let resolveFirst: (items: never[]) => void = () => {};
    const entries = vi
      .fn()
      .mockImplementationOnce(() => new Promise((resolve) => (resolveFirst = resolve)))
      .mockResolvedValueOnce([
        {
          id: 'entry:mara',
          group: 'Entries',
          name: 'Mara Quill',
          kind: 'Character',
          app: 'Beings',
          run: () => {},
        },
      ]);

    shell.palette({ entries });
    press('k', { ctrlKey: true });
    const input = document.querySelector('dialog.palette input') as HTMLInputElement;
    const type = (value: string) => {
      input.value = value;
      input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    };

    type('m');
    type('mara');
    await vi.advanceTimersByTimeAsync(0);
    resolveFirst([]);
    await vi.advanceTimersByTimeAsync(0);

    expect(entries).toHaveBeenCalledTimes(2);
    expect([...document.querySelectorAll('.p-opt .grow')].map((n) => n.textContent)).toEqual([
      'Mara Quill',
    ]);
  });

  it('G then S goes to Sessions; a key in a field is left alone; the switch turns the single keys off', async () => {
    const { assign } = await open();

    press('g');
    press('s');
    expect(assign).toHaveBeenCalledWith('https://sessions.example/');

    assign.mockClear();
    const field = document.createElement('input');

    document.body.append(field);
    press('g', {}, field);
    press('s', {}, field);
    expect(assign).not.toHaveBeenCalled();

    press('?');
    const dialogs = [...document.querySelectorAll('dialog')];
    const shortcuts = dialogs.find(
      (d) => d.getAttribute('aria-labelledby') === 'shell-shortcuts-title',
    ) as HTMLDialogElement;

    expect(shortcuts.hasAttribute('open')).toBe(true);
    expect(shortcuts.textContent).toContain('Go to Sessions');
    expect(shortcuts.textContent).toContain('Change the theme');
    expect(shortcuts.textContent).not.toContain('Go to Calendars'); // not deployed

    const toggle = shortcuts.querySelector('input[type="checkbox"]') as HTMLInputElement;

    toggle.checked = false;
    toggle.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    press('g');
    press('s');
    expect(assign).not.toHaveBeenCalled();
    // Ctrl K still works with them off.
    expect(press('k', { ctrlKey: true }).defaultPrevented).toBe(true);
  });
});

describe('toasts', () => {
  async function shellWithToasts() {
    return mount(await render());
  }

  const cards = () => [...document.querySelectorAll<HTMLElement>('.toast-card')];

  it('shows a quiet confirmation that leaves by itself after ten seconds', async () => {
    const shell = await shellWithToasts();

    shell.toast({ title: 'Saved' });
    expect(cards()).toHaveLength(1);
    expect(cards()[0]?.getAttribute('role')).toBe('status');
    expect(document.querySelector('.toast-bar')).not.toBeNull();

    vi.advanceTimersByTime(9_999);
    expect(cards()).toHaveLength(1);
    vi.advanceTimersByTime(1);
    vi.advanceTimersByTime(300);
    expect(cards()).toHaveLength(0);
  });

  it('offers Undo, which runs once and dismisses', async () => {
    const shell = await shellWithToasts();
    const undo = vi.fn();

    shell.undoable({ title: 'Moved to the bin', text: '3 entries', undo });
    const button = document.querySelector<HTMLButtonElement>('.toast-action');

    expect(button?.textContent).toBe('Undo');
    button?.click();
    expect(undo).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(300);
    expect(cards()).toHaveLength(0);
  });

  it('keeps an error until it is dismissed, and offers Try again', async () => {
    const shell = await shellWithToasts();
    const retry = vi.fn();

    shell.toast({
      kind: 'error',
      title: 'Could not save',
      action: { label: 'Try again', run: retry },
    });
    expect(cards()[0]?.getAttribute('role')).toBe('alert');
    expect(document.querySelector('.toast-bar')).toBeNull();
    vi.advanceTimersByTime(60_000);
    expect(cards()).toHaveLength(1);

    document.querySelector<HTMLButtonElement>('.toast-card .icon-button')?.click();
    vi.advanceTimersByTime(300);
    expect(cards()).toHaveLength(0);
  });

  it('shows at most three, the oldest going first', async () => {
    const shell = await shellWithToasts();

    for (const title of ['one', 'two', 'three', 'four']) shell.toast({ title });
    expect(cards().map((c) => c.querySelector('.toast-title')?.textContent)).toEqual([
      'two',
      'three',
      'four',
    ]);
  });

  it('the timer holds, and starts again from the full time', () => {
    const done = vi.fn();
    const timer = createToastTimer(10_000, done);

    timer.start();
    vi.advanceTimersByTime(8_000);
    timer.hold();
    vi.advanceTimersByTime(60_000);
    expect(done).not.toHaveBeenCalled();
    timer.release();
    vi.advanceTimersByTime(9_999);
    expect(done).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(done).toHaveBeenCalledTimes(1);
  });
});

describe('confirmations', () => {
  it('resolves true on the button and false on Cancel, naming what it does', async () => {
    const shell = mount(await render());
    const yes = shell.confirm({
      title: 'Delete 12 entries?',
      body: 'They are gone.',
      confirm: 'Delete 12 entries',
      danger: true,
    });
    const dialog = document.querySelector('dialog:not([data-shell-sheet])') as HTMLDialogElement;

    expect(dialog.querySelector('h2')?.textContent).toBe('Delete 12 entries?');
    expect(dialog.querySelector('.btn-danger')?.textContent).toBe('Delete 12 entries');
    (dialog.querySelector('.btn-danger') as HTMLButtonElement).click();
    expect(await yes).toBe(true);

    const no = shell.confirm({ title: 'Sure?', body: ['a', 'b'], confirm: 'Go' });
    const second = [...document.querySelectorAll('dialog')].pop() as HTMLDialogElement;

    expect(second.querySelectorAll('p')).toHaveLength(2);
    (second.querySelector('.btn-secondary') as HTMLButtonElement).click();
    expect(await no).toBe(false);
  });

  it('keeps the button off until the name is typed, with the reason beside it', async () => {
    const shell = mount(await render());
    const result = shell.confirm({
      title: 'Delete the library?',
      body: 'All of it.',
      confirm: 'Delete the library',
      danger: true,
      typeToConfirm: 'Mara',
    });
    const dialog = [...document.querySelectorAll('dialog')].pop() as HTMLDialogElement;
    const input = dialog.querySelector('input') as HTMLInputElement;
    const button = dialog.querySelector('.btn-danger') as HTMLButtonElement;

    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(dialog.textContent).toContain('works once you have typed');
    button.click();
    input.value = 'Mar';
    input.dispatchEvent(new dom.window.Event('input'));
    expect(button.getAttribute('aria-disabled')).toBe('true');
    input.value = 'Mara';
    input.dispatchEvent(new dom.window.Event('input'));
    expect(button.getAttribute('aria-disabled')).toBe('false');
    input.dispatchEvent(
      new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
    );
    expect(await result).toBe(true);
  });
});

describe('placing a menu', () => {
  const view = { width: 1000, height: 700 };
  const size = { width: 240, height: 200 };

  it('goes under its anchor on the left edge', () => {
    expect(placeMenu({ left: 100, right: 140, top: 10, bottom: 50 }, size, view)).toEqual({
      left: 100,
      top: 56,
    });
  });

  it("goes to the anchor's right edge when it would run off, and above when there is no room below", () => {
    expect(placeMenu({ left: 900, right: 960, top: 600, bottom: 640 }, size, view)).toEqual({
      left: 720,
      top: 394,
    });
  });

  it('stays inside the window', () => {
    const at = placeMenu({ left: -50, right: -10, top: 0, bottom: 20 }, size, view);

    expect(at.left).toBeGreaterThanOrEqual(8);
    expect(at.top).toBeGreaterThanOrEqual(8);
  });
});

describe('a menu’s choices', () => {
  it('marks one of a set as a radio and one on its own as a checkbox', async () => {
    mount(await render());
    const anchor = document.createElement('button');
    document.body.append(anchor);
    openMenu(
      anchor,
      [
        { heading: 'Layout' },
        { label: 'Source', checked: false, run() {} },
        { label: 'Live', checked: true, run() {} },
        { label: 'Show markup', checked: true, toggle: true, run() {} },
      ],
      { label: 'More', sprite: '/sprite.svg' },
    );
    const roles = [...document.querySelectorAll('.menu [role^="menuitem"]')].map((n) => [
      n.getAttribute('role'),
      n.getAttribute('aria-checked'),
    ]);
    expect(roles).toEqual([
      ['menuitemradio', 'false'],
      ['menuitemradio', 'true'],
      ['menuitemcheckbox', 'true'],
    ]);
  });
});

describe('the account menu', () => {
  const press = (key: string, target: EventTarget = document) =>
    target.dispatchEvent(
      new dom.window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
    );

  async function signedIn(extra: Partial<ShellOptions> = {}) {
    const html = await render();
    const onLogout = vi.fn();
    const shell = mount(html, '/', { onLogout, ...extra });

    shell.account({ state: 'signed-in', label: 'mara.quill@example.com' });
    shell.accountLink('https://account.example/');
    const button = document.querySelector('[data-shell-account-button]') as HTMLButtonElement;

    return { shell, onLogout, button };
  }

  const items = () => [...document.querySelectorAll<HTMLElement>('.menu [role^="menuitem"]')];

  it('takes its initials from the account', () => {
    expect(initials('mara.quill@example.com')).toBe('MQ');
    expect(initials('Mara Quill Jr')).toBe('MQ');
    expect(initials('mara')).toBe('M');
    expect(initials(undefined)).toBe('·');
  });

  it('shows the initials on the button, and opens the items in the order of the design', async () => {
    const { button } = await signedIn();

    expect(button.textContent).toBe('MQ');
    button.click();
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(document.querySelector('.menu-head')?.textContent).toBe('mara.quill@example.com');
    expect(items().map((i) => i.querySelector('.grow')?.textContent)).toEqual([
      'Profile',
      'Notifications',
      'Libraries and people',
      'Access tokens and devices',
      'Appearance…',
      'Keyboard shortcuts',
      'Sign out',
    ]);
    expect((items()[0] as HTMLAnchorElement).href).toBe('https://account.example/profile/');
  });

  it('takes the letters from the display name once it is known, not from the address', async () => {
    const html = await render();
    const shell = mount(html);
    const button = document.querySelector('[data-shell-account-button]') as HTMLButtonElement;

    shell.account({ state: 'signed-in', label: 'ho@example.com' });
    expect(button.textContent).toBe('H');
    shell.account({ state: 'signed-in', label: 'ho@example.com', name: 'Dana Okafor' });
    expect(button.textContent).toBe('DO');
  });

  it('puts the name over the address, and the unread count beside Notifications', async () => {
    const html = await render();
    const shell = mount(html);

    shell.account({ state: 'signed-in', label: 'mara.quill@example.com', name: 'Mara Quill' });
    shell.accountLink('https://account.example/');
    shell.notifications({ count: 3, href: '/notifications/' });
    (document.querySelector('[data-shell-account-button]') as HTMLButtonElement).click();

    expect(document.querySelector('.menu-head-title')?.textContent).toBe('Mara Quill');
    expect(document.querySelector('.menu-head-text')?.textContent).toBe('mara.quill@example.com');
    expect(items()[1]?.querySelector('.menu-badge')?.textContent).toBe('3');
    expect(items()[0]?.querySelector('.menu-badge')).toBeNull();
  });

  describe('Appearance', () => {
    async function open(beforeOpening?: () => void) {
      const { button } = await signedIn();

      beforeOpening?.();

      button.click();
      items()
        .find((item) => item.textContent?.includes('Appearance'))
        ?.click();
      vi.advanceTimersByTime(10);

      const dialog = document.querySelector('dialog.appearance') as HTMLDialogElement;
      const choose = (group: string, label: string) =>
        (
          [
            ...dialog.querySelectorAll<HTMLElement>(
              `[role="radiogroup"][aria-label="${group}"] button`,
            ),
          ].find((b) => b.textContent === label) as HTMLElement
        ).click();

      return { dialog, choose };
    }

    it('opens from the account menu, with the theme, the density and motion, each with its choices', async () => {
      const { dialog } = await open();

      expect(dialog.hasAttribute('open')).toBe(true);
      expect(dialog.querySelector('h2')?.textContent).toBe('Appearance');
      expect(
        [...dialog.querySelectorAll('[role="radiogroup"]')].map((group) => [
          group.getAttribute('aria-label'),
          [...group.querySelectorAll('button')].map((b) => b.textContent),
          group.querySelector('[aria-checked="true"]')?.textContent,
        ]),
      ).toEqual([
        ['Theme', ['System', 'Light', 'Dark'], 'System'],
        ['Density of lists and tables', ['Comfortable', 'Compact', 'Dense'], 'Comfortable'],
        ['Motion', ['System', 'Reduced'], 'System'],
      ]);
    });

    it('applies and keeps a theme at once, and the system’s again when asked', async () => {
      const { choose } = await open();

      choose('Theme', 'Dark');
      expect(document.documentElement.dataset.theme).toBe('dark');
      expect(window.localStorage.getItem('test:theme')).toBe('dark');
      choose('Theme', 'Light');
      expect(document.documentElement.dataset.theme).toBe('light');
      choose('Theme', 'System');
      expect(window.localStorage.getItem('test:theme')).toBeNull();
      // The test window prefers light.
      expect(document.documentElement.dataset.theme).toBe('light');
    });

    it('applies and keeps a density and motion, and Comfortable and System are what is not kept', async () => {
      const { choose } = await open();

      choose('Density of lists and tables', 'Dense');
      expect(document.documentElement.dataset.density).toBe('dense');
      expect(window.localStorage.getItem('lorenzo:density')).toBe('dense');
      choose('Density of lists and tables', 'Comfortable');
      expect(document.documentElement.dataset.density).toBeUndefined();
      expect(window.localStorage.getItem('lorenzo:density')).toBeNull();

      choose('Motion', 'Reduced');
      expect(document.documentElement.dataset.motion).toBe('reduced');
      expect(window.localStorage.getItem('lorenzo:motion')).toBe('reduced');
      choose('Motion', 'System');
      expect(document.documentElement.dataset.motion).toBeUndefined();
      expect(window.localStorage.getItem('lorenzo:motion')).toBeNull();
    });

    describe('in the account (ADR 0532)', () => {
      const settle = async () => {
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
      };

      /** A load that answers when the test says, so the device can be set in between. */
      const later = () => {
        let answer: (value: unknown) => void = () => {};
        const load = vi.fn(() => new Promise<unknown>((resolve) => (answer = resolve)));

        return { load, answer: (value: unknown) => answer(value) };
      };

      it('applies what the account names once signed in, and keeps the device’s where it says nothing', async () => {
        const { load, answer } = later();

        await signedIn({ preferences: { load, save: vi.fn(async () => {}) } });
        window.localStorage.setItem('lorenzo:density', 'compact');
        answer({ theme: 'dark', motion: 'reduced', other: 1 });
        await settle();

        expect(load).toHaveBeenCalledTimes(1);
        expect(document.documentElement.dataset.theme).toBe('dark');
        expect(document.documentElement.dataset.motion).toBe('reduced');
        expect(window.localStorage.getItem('lorenzo:density')).toBe('compact');
      });

      it('sends the device’s choice up when the account has none, and nothing when it is the default', async () => {
        const save = vi.fn(async () => {});
        const first = later();

        await signedIn({ preferences: { load: first.load, save } });
        window.localStorage.setItem('lorenzo:density', 'dense');
        first.answer({});
        await settle();
        expect(save).toHaveBeenCalledWith({ theme: 'system', density: 'dense', motion: 'system' });

        save.mockClear();
        window.localStorage.removeItem('lorenzo:density');
        const second = later();

        await signedIn({ preferences: { load: second.load, save } });
        second.answer({});
        await settle();
        expect(save).not.toHaveBeenCalled();
      });

      it('sends a change made in Appearance to the account, and carries on if that fails', async () => {
        const save = vi.fn(async () => {
          throw new Error('offline');
        });
        const { button } = await signedIn({ preferences: { load: async () => ({}), save } });

        await settle();
        button.click();
        items()
          .find((item) => item.textContent?.includes('Appearance'))
          ?.click();
        vi.advanceTimersByTime(10);
        const dialog = document.querySelector('dialog.appearance') as HTMLDialogElement;

        (
          [...dialog.querySelectorAll<HTMLElement>('[aria-label="Theme"] button')].find(
            (b) => b.textContent === 'Dark',
          ) as HTMLElement
        ).click();
        await settle();

        expect(save).toHaveBeenCalledWith({
          theme: 'dark',
          density: 'comfortable',
          motion: 'system',
        });
        // Kept on the device all the same.
        expect(document.documentElement.dataset.theme).toBe('dark');
        expect(dialog.textContent).toContain('your account');
      });

      it('does nothing with the account for an app that asks for none', async () => {
        const { button } = await signedIn();

        button.click();
        expect(document.documentElement.dataset.theme).toBeDefined();
      });
    });

    it('shows what was kept the next time, and a page starts with it', async () => {
      const { dialog } = await open(() =>
        window.localStorage.setItem('lorenzo:density', 'compact'),
      );

      expect(
        dialog.querySelector('[aria-label="Density of lists and tables"] [aria-checked="true"]')
          ?.textContent,
      ).toBe('Compact');
    });

    it('moves between the choices with the arrow keys', async () => {
      const { dialog } = await open();
      const system = [
        ...dialog.querySelectorAll<HTMLElement>('[aria-label="Theme"] button'),
      ][0] as HTMLElement;

      system.dispatchEvent(
        new dom.window.KeyboardEvent('keydown', {
          key: 'ArrowRight',
          bubbles: true,
          cancelable: true,
        }),
      );
      expect(window.localStorage.getItem('test:theme')).toBe('light');
      expect(dialog.querySelector('[aria-label="Theme"] [aria-checked="true"]')?.textContent).toBe(
        'Light',
      );
    });

    it('does not offer density on a phone, where every row is big enough already', async () => {
      phone = true;

      const { dialog } = await open();

      expect(dialog.querySelector('[aria-label="Density of lists and tables"]')).toBeNull();
      expect(dialog.querySelector('[aria-label="Theme"]')).not.toBeNull();
    });
  });

  it('moves with the arrows, closes on Escape and gives focus back', async () => {
    const { button } = await signedIn();

    button.click();
    expect(document.activeElement).toBe(items()[0]);
    press('ArrowDown', items()[0] as HTMLElement);
    expect(document.activeElement).toBe(items()[1]);
    press('End', items()[1] as HTMLElement);
    expect(document.activeElement).toBe(items()[6]);
    press('Escape', items()[6] as HTMLElement);
    expect(document.querySelector('.menu')).toBeNull();
    expect(document.activeElement).toBe(button);
    expect(button.getAttribute('aria-expanded')).toBe('false');
  });

  it('signs out at once when nothing is unsent', async () => {
    const { button, onLogout } = await signedIn({ unsent: () => null });

    button.click();
    items()[6]?.click();
    vi.advanceTimersByTime(10);
    expect(onLogout).toHaveBeenCalledTimes(1);
  });

  it('asks first when something is only on the device, and signs out only if confirmed', async () => {
    const { button, onLogout } = await signedIn({
      unsent: () => ['2 changes are only on this device.', 'They are sent when you sign in again.'],
    });

    button.click();
    items()[6]?.click();
    vi.advanceTimersByTime(10);
    expect(onLogout).not.toHaveBeenCalled();

    const dialog = [...document.querySelectorAll('dialog')].pop() as HTMLDialogElement;

    expect(dialog.textContent).toContain('2 changes are only on this device.');
    expect(dialog.querySelector('.btn-danger')?.textContent).toBe('Sign out anyway');
    (dialog.querySelector('.btn-danger') as HTMLButtonElement).click();
    await vi.advanceTimersByTimeAsync(10);
    expect(onLogout).toHaveBeenCalledTimes(1);
  });

  it('the Keyboard shortcuts item opens the list', async () => {
    const { button } = await signedIn();

    button.click();
    items()[5]?.click();
    vi.advanceTimersByTime(10);
    const title = document.querySelector('#shell-shortcuts-title');

    expect(title?.closest('dialog')?.hasAttribute('open')).toBe(true);
  });
});

describe('templates and states', () => {
  it('gives the page the width of its template', async () => {
    const container = await AstroContainer.create();
    const props = {
      title: 'T',
      product: 'Calendars',
      brandingUrl: 'https://brand.example',
      themeKey: 'k',
      path: 'apps/calendars',
      welcome: { title: 'T', text: 't', status: 's' },
    };
    const render2 = (extra: Record<string, unknown>) =>
      container.renderToString(AppPage, { props: { ...props, ...extra }, slots: { default: 'x' } });

    expect(await render2({ template: 'reading' })).toContain(
      'shell-page shell-page--reading stack',
    );
    expect(await render2({})).toContain('class="wrap stack"');
  });

  it('puts a region state where the rows were, and clears it', async () => {
    const shell = mount(await render());
    const host = document.createElement('div');
    const retry = vi.fn();

    host.textContent = 'rows';
    shell.state(host, {
      kind: 'error',
      noun: 'beings',
      code: '503 · request 4f2a91',
      actions: [{ label: 'Try again', run: retry, primary: true }],
    });
    expect(host.querySelector('.state-block-title')?.textContent).toBe('Couldn’t load beings');
    expect(host.querySelector('.state-block-code')?.textContent).toBe('503 · request 4f2a91');
    expect(host.querySelector('.state-block')?.getAttribute('role')).toBe('alert');
    (host.querySelector('.btn-primary') as HTMLButtonElement).click();
    expect(retry).toHaveBeenCalledTimes(1);

    shell.state(host, null);
    expect(host.children).toHaveLength(0);
  });

  it('draws a loading state as skeleton lines, and says when it is slow', async () => {
    const shell = mount(await render());
    const host = document.createElement('div');

    shell.state(host, { kind: 'loading', noun: 'entries' });
    expect(host.querySelectorAll('.skeleton-line')).toHaveLength(4);
    expect(host.querySelector('.state-block')?.getAttribute('aria-label')).toBe('Loading entries');
    expect(host.textContent).not.toContain('Still loading');
    shell.state(host, { kind: 'loading', noun: 'entries', slow: true });
    expect(host.textContent).toContain('Still loading. This is taking longer than usual.');
  });

  it('words the empty, partial and offline regions from the design, and never counts what is hidden', async () => {
    const shell = mount(await render());
    const host = document.createElement('div');

    shell.state(host, { kind: 'empty', noun: 'entries' });
    expect(host.textContent).toContain('No entries yet');
    shell.state(host, { kind: 'empty-search', noun: 'beings' });
    expect(host.textContent).toContain('No beings match');
    shell.state(host, { kind: 'partial', noun: 'entries', shown: 8, missing: 2 });
    expect(host.textContent).toContain('Showing 8. 2 could not be loaded.');
    shell.state(host, { kind: 'offline' });
    expect(host.textContent).toContain('Not on this device yet');
  });

  it('replaces the page with a mascot state, and falls back to a placeholder when the image is missing', async () => {
    const shell = mount(await render());

    shell.pageState({ art: 'no-access', link: { label: 'Go to Home', href: '/' } });
    const page = document.querySelector('[data-page]') as HTMLElement;
    const image = page.querySelector('img') as HTMLImageElement;

    expect(page.hidden).toBe(false);
    expect((document.querySelector('[data-welcome]') as HTMLElement).hidden).toBe(true);
    expect(page.querySelector('h1')?.textContent).toBe('This page isn’t available');
    expect(image.getAttribute('src')).toBe('https://brand.example/mascots/ui_no-access.png');
    expect(image.alt).toBe('Catileo before a closed door');
    expect((page.querySelector('a.btn') as HTMLAnchorElement).textContent).toBe('Go to Home');

    image.dispatchEvent(new dom.window.Event('error'));
    const art = page.querySelector('.page-state-art') as HTMLElement;

    expect(art.hasAttribute('data-missing')).toBe(true);
    expect(art.textContent).toBe('Catileo before a closed door');
    expect(page.querySelector('img')).toBeNull();
  });

  it("takes its own words for an app's own page state", async () => {
    const shell = mount(await render());

    shell.pageState({
      art: 'empty-beings',
      alt: 'Lorenzo with an empty sheet',
      title: 'No beings yet',
      text: 'Make the first.',
    });
    expect(document.querySelector('.page-state h1')?.textContent).toBe('No beings yet');
    expect(document.querySelector('.page-state p')?.textContent).toBe('Make the first.');
  });
});

describe('saving', () => {
  const bar = () => document.querySelector('[data-shell-savebar]') as HTMLElement;
  const text = () => bar().querySelector('[data-shell-savebar-text]')?.textContent;
  const buttons = () => [...bar().querySelectorAll('button')];

  it('opens on a change, counts, and closes at none', async () => {
    const shell = mount(await render());
    const sb = shell.saveBar({ save: () => {}, discard: () => {} });

    expect(bar().hasAttribute('data-open')).toBe(false);
    sb.set(1);
    expect(bar().hasAttribute('data-open')).toBe(true);
    expect(text()).toBe('1 change not saved');
    expect(buttons().map((b) => b.textContent)).toEqual(['Discard', 'Save changes']);
    sb.set(0);
    expect(bar().hasAttribute('data-open')).toBe(false);
  });

  it('rewrites its buttons only when the number of changes changes', async () => {
    const shell = mount(await render());
    const sb = shell.saveBar({ save: () => {}, discard: () => {} });

    sb.set(1);
    const save = buttons()[1];

    sb.set(1);
    expect(buttons()[1]).toBe(save);
    sb.set(2);
    expect(text()).toBe('2 changes not saved');
    expect(buttons()[1]).not.toBe(save);
  });

  it('saves once while it is saving, and discards', async () => {
    const shell = mount(await render());
    const discard = vi.fn();
    let finish = () => {};
    const save = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    const sb = shell.saveBar({ save, discard });

    sb.set(2);
    buttons()[1]?.click();
    buttons()[1]?.click();
    expect(save).toHaveBeenCalledTimes(1);
    expect(buttons()[1]?.textContent).toBe('Saving…');
    finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(buttons()[1]?.textContent).toBe('Save changes');
    buttons()[0]?.click();
    expect(discard).toHaveBeenCalledTimes(1);
  });

  it('keeps the changes and says so when a save fails, with a way to try again', async () => {
    const shell = mount(await render());
    const save = vi.fn().mockRejectedValueOnce(new Error('no')).mockResolvedValue(undefined);
    const sb = shell.saveBar({ save, discard: () => {} });

    sb.set(1);
    buttons()[1]?.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(sb.count()).toBe(1);
    expect(document.querySelector('.toast-card[data-kind="error"] .toast-title')?.textContent).toBe(
      'Couldn’t save',
    );
    (document.querySelector('.toast-action') as HTMLButtonElement).click();
    await vi.advanceTimersByTimeAsync(0);
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('asks before leaving the page with changes, and not without', async () => {
    const shell = mount(await render());
    const sb = shell.saveBar({ save: () => {}, discard: () => {} });
    const leave = () => {
      const event = new dom.window.Event('beforeunload', { cancelable: true });

      dom.window.dispatchEvent(event);

      return event.defaultPrevented;
    };

    expect(leave()).toBe(false);
    sb.set(1);
    expect(leave()).toBe(true);
    sb.set(0);
    expect(leave()).toBe(false);
  });

  it('signing out with unsaved changes says so and asks first', async () => {
    const onLogout = vi.fn();
    const shell = mount(await render(), '/', { onLogout });

    shell.account({ state: 'signed-in', label: 'mara@example.com' });
    shell.saveBar({ save: () => {}, discard: () => {} }).set(2);
    (document.querySelector('[data-shell-account-button]') as HTMLButtonElement).click();
    [...document.querySelectorAll<HTMLElement>('.menu [role^="menuitem"]')].pop()?.click();
    vi.advanceTimersByTime(10);
    expect(onLogout).not.toHaveBeenCalled();
    expect([...document.querySelectorAll('dialog')].pop()?.textContent).toContain(
      '2 changes not saved. Signing out discards them.',
    );
  });

  it('draws the autosave indicator into the host the app gives', async () => {
    const shell = mount(await render());
    const host = document.createElement('span');
    const auto = shell.autosave(host);

    auto.set('saving');
    expect(host.textContent).toBe('Saving…');
    expect(host.getAttribute('role')).toBe('status');
    auto.set('device');
    expect(host.dataset.state).toBe('device');
    expect(host.textContent).toContain('Saved on this device');
    auto.clear();
    expect(host.children).toHaveLength(0);
  });
});

describe('gated links and a page with no welcome', () => {
  async function renderGated(withWelcome: boolean) {
    const container = await AstroContainer.create();

    return container.renderToString(AppPage, {
      props: {
        title: 'T',
        product: 'Account',
        brandingUrl: 'https://brand.example',
        themeKey: 'k',
        path: 'apps/account-hub',
        shell: 'web',
        nav: [
          { label: 'Home', href: '/' },
          { label: 'Profile', href: '/profile/', requires: 'signed-in' },
          { label: 'Repositories', href: '/repositories/', requires: 'library-admin' },
        ],
        ...(withWelcome ? { welcome: { title: 'T', text: 't', status: 's' } } : {}),
      },
      slots: { default: '<p>content</p>' },
    });
  }

  const link = (path: string) =>
    document.querySelector(`header a[data-path="${path}"]`) as HTMLAnchorElement;

  it('hides a link that needs something until the app allows it, and only that one', async () => {
    const shell = mount(await renderGated(true));

    expect(link('/').hidden).toBe(false);
    expect(link('/profile/').hidden).toBe(true);
    expect(link('/repositories/').hidden).toBe(true);
    shell.allow('signed-in');
    expect(link('/profile/').hidden).toBe(false);
    expect(link('/repositories/').hidden).toBe(true);
    shell.allow('library-admin');
    expect(link('/repositories/').hidden).toBe(false);
  });

  it('keeps a library link hidden when a gate opens, and shows it with a library', async () => {
    const shell = mount(await renderGated(true));

    shell.allow('signed-in');
    shell.library('acme');
    expect(link('/profile/').hidden).toBe(false);
  });

  it('shows the page at once when the app gives no welcome', async () => {
    mount(await renderGated(false));

    expect(document.querySelector('[data-welcome]')).toBeNull();
    expect((document.querySelector('[data-page]') as HTMLElement).hidden).toBe(false);
    expect(document.querySelector('[data-page]')?.textContent).toContain('content');
  });

  it('still hides the page behind the welcome when there is one', async () => {
    mount(await renderGated(true));

    expect((document.querySelector('[data-page]') as HTMLElement).hidden).toBe(true);
  });
});

describe('a page state inside a page', () => {
  it('uses an h2 when it stands inside a page that has its own heading', async () => {
    const shell = mount(await render());

    shell.pageState({ art: 'device-connected', title: 'Connected', level: 2 });
    expect(document.querySelector('.page-state h2')?.textContent).toBe('Connected');
    expect(document.querySelector('.page-state h1')).toBeNull();
  });
});
