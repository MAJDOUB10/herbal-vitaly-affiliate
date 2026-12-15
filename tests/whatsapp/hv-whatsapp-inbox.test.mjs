import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const bundlePath = process.env.HV_WHATSAPP_COMPONENT_TEST_BUNDLE;
if (!bundlePath) throw new Error('Run this optional UI suite with node scripts/verify-whatsapp-inbox.mjs.');
const { React, create, act, WhatsAppInbox, WhatsAppDraftGenerator } = createRequire(import.meta.url)(bundlePath);
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// All identities, phone numbers, messages and requests below are local fixtures.
const A_ID = 'conversationa12345';
const B_ID = 'conversationb12345';
const A = chat(A_ID, 'Alpha Fixture', 'affiliate-alpha', '201000000001');
const B = chat(B_ID, 'Beta Fixture', 'affiliate-beta', '201000000002');
const PARTNERS = [
  { id: 'affiliate-alpha', name: 'Alpha Fixture', email: 'alpha@example.invalid', code: 'ALPHA' },
  { id: 'affiliate-beta', name: 'Beta Fixture', email: 'beta@example.invalid', code: 'BETA' },
];

function chat(id, name, affiliateId, waId) {
  return {
    id, waId, maskedPhone: '+••••••' + waId.slice(-4), displayName: name,
    affiliateId, partner: { id: affiliateId, name, referralCode: name.split(' ')[0].toUpperCase() },
    lastInboundAt: '2026-12-15T08:00:00Z', lastMessageAt: '2026-12-15T08:00:00Z',
    windowOpen: true, preview: 'Fixture conversation',
  };
}

function thread(contact) {
  return {
    success: true, conversation: { ...contact },
    messages: [{
      id: 'fixture-' + contact.id, direction: 'INBOUND', messageType: 'text',
      body: 'Private history for ' + contact.displayName, status: 'RECEIVED',
      createdAt: '2026-12-15T08:00:00Z',
    }],
  };
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function response(data, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => data };
}

function text(node) {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  return node?.children?.map(text).join('') ?? '';
}

function button(renderer, label) {
  const candidates = renderer.root.findAllByType('button').filter(item => text(item).trim() === label);
  assert.equal(candidates.length, 1, `Expected one button named ${label}`);
  return candidates[0];
}

function conversationButton(renderer, name) {
  return renderer.root.findAllByType('button').find(item => item.findAllByType('strong').some(strong => text(strong) === name));
}

async function change(renderer, id, value) {
  await act(async () => renderer.root.findByProps({ id }).props.onChange({ target: { value } }));
}

async function click(renderer, label) {
  const found = button(renderer, label);
  assert.ok(!found.props.disabled, `${label} must be enabled for the test`);
  await act(async () => found.props.onClick());
}

async function select(renderer, contact) {
  const found = conversationButton(renderer, contact.displayName);
  assert.ok(found, 'Fixture conversation should be selectable');
  await act(async () => found.props.onClick());
}

async function harness(t, { configured = true, conversations = [A, B], component = 'inbox', target = null, clipboard = null } = {}) {
  const calls = [];
  const copied = [];
  const focus = [];
  const intervals = new Map();
  let intervalId = 0;
  const originals = {
    fetch: globalThis.fetch,
    setInterval: globalThis.setInterval,
    clearInterval: globalThis.clearInterval,
    navigator: Object.getOwnPropertyDescriptor(globalThis, 'navigator'),
  };
  const inbox = { success: true, configured, publicNumber: null, conversations, partners: PARTNERS, partnersTruncated: false };
  globalThis.fetch = async (url, options = {}) => {
    const pending = deferred();
    const call = {
      url: String(url), method: options.method ?? 'GET',
      body: options.body ? JSON.parse(options.body) : null, settled: false,
      respond(data, status = 200) { this.settled = true; pending.resolve(response(data, status)); },
      reject(error) { this.settled = true; pending.reject(error); },
    };
    calls.push(call);
    if (call.method === 'GET' && call.url === '/api/admin/whatsapp') call.respond(inbox);
    return pending.promise;
  };
  globalThis.setInterval = callback => { intervals.set(++intervalId, callback); return intervalId; };
  globalThis.clearInterval = id => intervals.delete(id);
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { clipboard: { writeText: async value => {
      copied.push(value);
      if (clipboard) return clipboard(value);
    } } },
  });
  let renderer;
  t.after(async () => {
    if (renderer) await act(async () => renderer.unmount());
    globalThis.fetch = originals.fetch;
    globalThis.setInterval = originals.setInterval;
    globalThis.clearInterval = originals.clearInterval;
    if (originals.navigator) Object.defineProperty(globalThis, 'navigator', originals.navigator);
    else delete globalThis.navigator;
    assert.equal(intervals.size, 0, 'Polling timers are cleaned up on unmount');
  });
  await act(async () => {
    renderer = create(React.createElement(component === 'inbox' ? WhatsAppInbox : WhatsAppDraftGenerator,
      component === 'inbox' ? {} : { target }), {
      createNodeMock: element => element.type === 'textarea' ? {
        get value() {
          try { return renderer.root.findByProps({ id: element.props.id }).props.value; }
          catch { return element.props.value; }
        },
        focus: () => focus.push({ action: 'focus', id: element.props.id }),
        select: () => focus.push({ action: 'select', id: element.props.id }),
      } : null,
    });
  });
  const writes = method => calls.filter(call => call.method === method);
  const requestsFor = id => calls.filter(call => call.method === 'GET' && call.url === '/api/admin/whatsapp?conversationId=' + id);
  async function resolveThread(contact, index = -1) {
    const requests = requestsFor(contact.id);
    const call = index < 0 ? requests.at(index) : requests[index];
    assert.ok(call, 'Expected a thread GET for ' + contact.id);
    await act(async () => call.respond(thread(contact)));
    return call;
  }
  return { renderer, calls, copied, focus, inbox, writes, requestsFor, resolveThread };
}

test('late response for A cannot replace B identity or private history', async t => {
  const h = await harness(t);
  assert.equal(h.requestsFor(A_ID).length, 1);
  await select(h.renderer, B);
  assert.equal(h.renderer.root.findByProps({ 'aria-label': 'Link conversation to partner' }).props.disabled, true);
  await h.resolveThread(B);
  await h.resolveThread(A);
  const rendered = text(h.renderer.root);
  assert.ok(rendered.includes('Private history for Beta Fixture'));
  assert.ok(!rendered.includes('Private history for Alpha Fixture'));
  assert.equal(h.renderer.root.findByProps({ 'aria-label': 'Link conversation to partner' }).props.value, B.affiliateId);
  await change(h.renderer, 'hv-wa-draft-target', 'conversation');
  assert.equal(h.renderer.root.findByProps({ id: 'hv-wa-field-recipientName' }).props.value, B.displayName);
});

test('reply and generator drafts are preserved independently for A and B', async t => {
  const h = await harness(t);
  await h.resolveThread(A);
  await change(h.renderer, 'hv-wa-draft-target', 'conversation');
  await change(h.renderer, 'hv-wa-compose', 'Private reply A');
  await change(h.renderer, 'hv-wa-generated-text', 'Private generated A');
  await select(h.renderer, B);
  await h.resolveThread(B);
  assert.equal(h.renderer.root.findByProps({ id: 'hv-wa-compose' }).props.value, '');
  assert.equal(h.renderer.root.findByProps({ id: 'hv-wa-generated-text' }).props.value, '');
  await change(h.renderer, 'hv-wa-compose', 'Private reply B');
  await change(h.renderer, 'hv-wa-generated-text', 'Private generated B');
  await select(h.renderer, A);
  await h.resolveThread(A);
  assert.equal(h.renderer.root.findByProps({ id: 'hv-wa-compose' }).props.value, 'Private reply A');
  assert.equal(h.renderer.root.findByProps({ id: 'hv-wa-generated-text' }).props.value, 'Private generated A');
  await select(h.renderer, B);
  await h.resolveThread(B);
  assert.equal(h.renderer.root.findByProps({ id: 'hv-wa-compose' }).props.value, 'Private reply B');
  assert.equal(h.renderer.root.findByProps({ id: 'hv-wa-generated-text' }).props.value, 'Private generated B');
  assert.equal(h.writes('POST').length + h.writes('PATCH').length, 0);
});

test('send and assignment target verified B and reject double invocations', async t => {
  const h = await harness(t);
  await h.resolveThread(A);
  await change(h.renderer, 'hv-wa-compose', 'A should never reach B');
  const staleSend = button(h.renderer, 'Send').props.onClick;
  const staleAssign = h.renderer.root.findByProps({ 'aria-label': 'Link conversation to partner' }).props.onChange;
  await select(h.renderer, B);
  await act(async () => {
    staleSend();
    staleAssign({ target: { value: 'affiliate-alpha' } });
  });
  assert.equal(h.writes('POST').length + h.writes('PATCH').length, 0, 'Old rendered callbacks cannot act on another selection');
  await h.resolveThread(B);
  await change(h.renderer, 'hv-wa-compose', 'Confirmed reply for B');
  const sendB = button(h.renderer, 'Send').props.onClick;
  const assignB = h.renderer.root.findByProps({ 'aria-label': 'Link conversation to partner' }).props.onChange;
  await act(async () => {
    sendB(); sendB();
    assignB({ target: { value: 'affiliate-beta' } });
    assignB({ target: { value: 'affiliate-beta' } });
  });
  assert.equal(h.writes('POST').length, 1);
  assert.equal(h.writes('PATCH').length, 1);
  assert.equal(h.writes('POST')[0].body.conversationId, B_ID);
  assert.equal(h.writes('POST')[0].body.message, 'Confirmed reply for B');
  assert.deepEqual(h.writes('PATCH')[0].body, { conversationId: B_ID, affiliateId: 'affiliate-beta' });
});

test('A send completion cannot clear B draft or bring A history back', async t => {
  const h = await harness(t);
  await h.resolveThread(A);
  await change(h.renderer, 'hv-wa-compose', 'Sent fixture A');
  await click(h.renderer, 'Send');
  const postA = h.writes('POST')[0];
  await select(h.renderer, B);
  await h.resolveThread(B);
  await change(h.renderer, 'hv-wa-draft-target', 'conversation');
  await change(h.renderer, 'hv-wa-generated-text', 'New B draft while A is pending');
  await click(h.renderer, 'Insérer dans la réponse');
  await act(async () => postA.respond({ success: true }, 201));
  assert.equal(h.renderer.root.findByProps({ id: 'hv-wa-compose' }).props.value, 'New B draft while A is pending');
  assert.ok(text(h.renderer.root).includes('Private history for Beta Fixture'));
  assert.ok(!text(h.renderer.root).includes('Private history for Alpha Fixture'));
  assert.equal(h.requestsFor(A_ID).length, 1, 'Late A action must not refresh A over selected B');
  assert.equal(h.writes('POST').length, 1);
});

for (const duplicateStatus of ['FAILED', 'SENDING']) {
  test(`ambiguous retry with duplicate ${duplicateStatus} keeps draft and request identity`, async t => {
    const h = await harness(t);
    await h.resolveThread(A);
    const draft = 'Keep this message until delivery is confirmed';
    await change(h.renderer, 'hv-wa-compose', draft);
    await click(h.renderer, 'Send');
    const first = h.writes('POST')[0];
    await act(async () => first.reject(new Error('Fixture network timeout')));
    await click(h.renderer, 'Send');
    const second = h.writes('POST')[1];
    assert.equal(second.body.requestId, first.body.requestId, 'Ambiguous retry must not create a second external delivery');
    await act(async () => second.respond({ success: true, duplicate: true, status: duplicateStatus }));
    assert.equal(h.renderer.root.findByProps({ id: 'hv-wa-compose' }).props.value, draft);
    assert.ok(!text(h.renderer.root).includes('Message accepted by WhatsApp Business API.'));
    assert.ok(h.renderer.root.findAllByProps({ role: 'alert' }).length > 0);
    await click(h.renderer, 'Send');
    assert.equal(h.writes('POST')[2].body.requestId, first.body.requestId, 'Unconfirmed duplicate keeps the original idempotency key');
  });
}

test('generator works with no conversations and no API setup, in all three languages, without writes', async t => {
  const h = await harness(t, { configured: false, conversations: [] });
  await change(h.renderer, 'hv-wa-field-recipientName', 'Client Fixture');
  await change(h.renderer, 'hv-wa-field-orderNumber', 'TEST123');
  await change(h.renderer, 'hv-wa-field-productName', 'Produit Fixture');
  await change(h.renderer, 'hv-wa-field-amount', '850');
  for (const locale of ['fr', 'en', 'ar']) {
    await change(h.renderer, 'hv-wa-language', locale);
    await click(h.renderer, 'Générer le brouillon');
    const preview = h.renderer.root.findByProps({ id: 'hv-wa-generated-text' });
    assert.ok(preview.props.value.includes('TEST123'));
    assert.ok(preview.props.value.includes('Client Fixture'));
    assert.equal(preview.props.dir, locale === 'ar' ? 'rtl' : 'ltr');
    await click(h.renderer, 'Copier le message');
    assert.equal(h.copied.at(-1), preview.props.value);
  }
  assert.equal(h.copied.length, 3);
  assert.equal(h.calls.length, 1, 'Only the initial read-only inbox load is performed');
  assert.equal(h.writes('POST').length + h.writes('PATCH').length, 0);
  assert.equal(h.renderer.root.findAllByType('button').filter(item => text(item).trim() === 'Send').length, 0);
});

test('inserting a generated draft requires explicit replacement and performs no send or assignment', async t => {
  const h = await harness(t, { configured: false });
  await h.resolveThread(A);
  await change(h.renderer, 'hv-wa-draft-target', 'conversation');
  await change(h.renderer, 'hv-wa-compose', 'Original private reply');
  await change(h.renderer, 'hv-wa-generated-text', 'New reviewed draft');
  await click(h.renderer, 'Insérer dans la réponse');
  assert.equal(h.renderer.root.findByProps({ id: 'hv-wa-compose' }).props.value, 'Original private reply');
  await click(h.renderer, 'Keep existing draft');
  assert.equal(h.renderer.root.findByProps({ id: 'hv-wa-compose' }).props.value, 'Original private reply');
  await click(h.renderer, 'Insérer dans la réponse');
  await click(h.renderer, 'Replace this draft');
  assert.equal(h.renderer.root.findByProps({ id: 'hv-wa-compose' }).props.value, 'New reviewed draft');
  assert.equal(h.writes('POST').length + h.writes('PATCH').length, 0);
  assert.equal(button(h.renderer, 'Send').props.disabled, true, 'Draft editing does not enable unconfigured transport');
});

test('late clipboard failure for A must not select B textarea or show B an A error', async t => {
  const pendingCopy = deferred();
  const targetA = { id: A_ID, name: A.displayName, phone: A.maskedPhone };
  const targetB = { id: B_ID, name: B.displayName, phone: B.maskedPhone };
  const h = await harness(t, { component: 'generator', target: targetA, clipboard: () => pendingCopy.promise });
  await change(h.renderer, 'hv-wa-draft-target', 'conversation');
  await change(h.renderer, 'hv-wa-generated-text', 'Shared wording, distinct recipients');
  await click(h.renderer, 'Copier le message');
  await act(async () => h.renderer.update(React.createElement(WhatsAppDraftGenerator, { target: targetB })));
  await change(h.renderer, 'hv-wa-generated-text', 'Shared wording, distinct recipients');
  const focusBefore = h.focus.length;
  await act(async () => pendingCopy.reject(new Error('Fixture clipboard rejection')));
  assert.equal(h.renderer.root.findByProps({ id: 'hv-wa-generated-text' }).props.value, 'Shared wording, distinct recipients');
  assert.equal(h.focus.length, focusBefore, 'A clipboard error must not select the currently displayed B draft');
  assert.equal(h.renderer.root.findAllByProps({ role: 'alert' }).length, 0);
  assert.equal(h.calls.length, 0, 'The standalone generator performs no API requests');
});

test('late clipboard success cannot announce that newer edited text was copied', async t => {
  const pendingCopy = deferred();
  const h = await harness(t, { component: 'generator', target: null, clipboard: () => pendingCopy.promise });
  await change(h.renderer, 'hv-wa-generated-text', 'Original text submitted to clipboard');
  await click(h.renderer, 'Copier le message');
  await change(h.renderer, 'hv-wa-generated-text', 'New edited text not copied');
  await act(async () => pendingCopy.resolve());
  assert.deepEqual(h.copied, ['Original text submitted to clipboard']);
  assert.equal(h.renderer.root.findByProps({ id: 'hv-wa-generated-text' }).props.value, 'New edited text not copied');
  assert.ok(!text(h.renderer.root).includes('Message copié.'));
  assert.equal(h.calls.length, 0);
});

test('free draft remains available after a first conversation appears and after a targeted draft', async t => {
  const h = await harness(t, { component: 'generator', target: null });
  await change(h.renderer, 'hv-wa-generated-text', 'Free draft prepared before any conversation');
  const targetA = { id: A_ID, name: A.displayName, phone: A.maskedPhone };
  await act(async () => h.renderer.update(React.createElement(WhatsAppDraftGenerator, { target: targetA })));
  assert.equal(h.renderer.root.findByProps({ id: 'hv-wa-draft-target' }).props.value, 'free');
  assert.equal(h.renderer.root.findByProps({ id: 'hv-wa-generated-text' }).props.value, 'Free draft prepared before any conversation');
  await change(h.renderer, 'hv-wa-draft-target', 'conversation');
  assert.equal(h.renderer.root.findByProps({ id: 'hv-wa-generated-text' }).props.value, '');
  await change(h.renderer, 'hv-wa-generated-text', 'Targeted draft for A');
  await change(h.renderer, 'hv-wa-draft-target', 'free');
  assert.equal(h.renderer.root.findByProps({ id: 'hv-wa-generated-text' }).props.value, 'Free draft prepared before any conversation');
  await change(h.renderer, 'hv-wa-draft-target', 'conversation');
  assert.equal(h.renderer.root.findByProps({ id: 'hv-wa-generated-text' }).props.value, 'Targeted draft for A');
  assert.equal(h.calls.length, 0);
});
