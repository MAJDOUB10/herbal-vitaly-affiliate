import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DRAFT_LOCALES,
  DRAFT_SCENARIOS,
  DRAFT_CURRENCIES,
  DraftValidationError,
  generateWhatsAppDraft,
  getDraftReadiness,
  normalizeDigits,
  sanitizeWhatsAppUrl,
} from '../src/lib/hv-whatsapp-drafts.ts';

const fullFields = {
  recipientName: 'Mona',
  orderNumber: '#4821',
  productName: 'TIYNEFRET',
  amount: '721.50',
  currency: 'EGP',
  trackingUrl: 'https://track.bosta.co/tracking-shipment?trackingNumber=4821',
  checkoutUrl: 'https://herbalvitaly.com/cart?ref=message',
  offerDetails: 'Offre communiquée par l’équipe : 2 boîtes pour 1395 EGP.',
  partnerCompany: 'Example Distribution',
  permitNumber: 'SOURCE-123/2026',
  notes: 'Contactez-nous pour toute question.',
};

test('every scenario is usable in every supported language with an explicit complete input', () => {
  for (const { id: locale } of DRAFT_LOCALES) {
    const outputs = new Set();
    for (const { id: scenario, marketing } of DRAFT_SCENARIOS) {
      const result = generateWhatsAppDraft({ scenario, locale, fields: fullFields });
      assert.deepEqual(result.missing, [], `${locale}/${scenario}`);
      assert.equal(result.marketing, marketing);
      assert.equal(getDraftReadiness(result.text).ready, true, `${locale}/${scenario}`);
      assert.match(result.text, /Herbal Vitaly/);
      assert.match(result.text, /https:\/\/herbalvitaly\.com/);
      assert.doesNotMatch(result.text, /undefined|null|NaN/);
      assert.doesNotMatch(result.text, /[٠-٩۰-۹０-９]/);
      outputs.add(result.text);
    }
    assert.equal(outputs.size, 9, `distinct drafts for ${locale}`);
  }
});

test('missing order details produce labeled placeholders, never a remembered price or product', () => {
  const result = generateWhatsAppDraft({ scenario: 'order_confirmation', locale: 'fr', fields: {} });
  assert.deepEqual(result.missing, ['orderNumber', 'productName', 'amount']);
  assert.match(result.text, /\[Numéro de commande\]/);
  assert.match(result.text, /\[Nom du produit\]/);
  assert.match(result.text, /\[Montant\] EGP/);
  assert.doesNotMatch(result.text, /750|850|1600|1800|TIYNEFRET|USHABTI/);
  assert.equal(getDraftReadiness(result.text).ready, false);
});

test('blank required values remain missing and optional lines are omitted', () => {
  const result = generateWhatsAppDraft({
    scenario: 'preparing', locale: 'en', fields: { orderNumber: ' \n ', productName: '', notes: ' ' },
  });
  assert.deepEqual(result.missing, ['orderNumber']);
  assert.match(result.text, /\[Order number\]/);
  assert.doesNotMatch(result.text, /Product:|Notes:|Order total:|EGP|undefined/);
  assert.equal(getDraftReadiness(result.text).ready, false);
});

test('order amount is user supplied; currency defaults to EGP without inventing an amount', () => {
  const result = generateWhatsAppDraft({
    scenario: 'order_confirmation', locale: 'en',
    fields: { orderNumber: '1357', productName: 'Named product', amount: '721.50' },
  });
  assert.match(result.text, /Order total: 721\.50 EGP/);
  assert.doesNotMatch(result.text, /750|850|free shipping|discount|guarantee/i);
  for (const currency of DRAFT_CURRENCIES) {
    assert.match(generateWhatsAppDraft({
      scenario: 'order_confirmation', locale: 'en', fields: { ...fullFields, currency },
    }).text, new RegExp(`721\\.50 ${currency}`));
  }
});

test('Arabic and Persian digits are normalized, including names, prices and permit references', () => {
  assert.equal(normalizeDigits('٠١٢٣٤٥٦٧٨٩ / ۰۱۲۳۴۵۶۷۸۹ / ０１２３４５６７８９'),
    '0123456789 / 0123456789 / 0123456789');
  const result = generateWhatsAppDraft({
    scenario: 'order_confirmation', locale: 'ar',
    fields: { recipientName: 'مُنَى', orderNumber: '٢٣٤', productName: 'اسم المنتج', amount: '۷۲۱' },
  });
  assert.match(result.text, /234/);
  assert.match(result.text, /721 EGP/);
  assert.doesNotMatch(result.text, /[٠-٩۰-۹\u064b-\u065f\u0670\u06d6-\u06ed]/);
});

test('the required shipping URL cannot be silently omitted', () => {
  const result = generateWhatsAppDraft({ scenario: 'shipped', locale: 'en', fields: { orderNumber: '12' } });
  assert.deepEqual(result.missing, ['trackingUrl']);
  assert.match(result.text, /\[Tracking link\]/);
  assert.equal(getDraftReadiness(result.text).ready, false);
});

test('link validation rejects unsafe schemes, embedded credentials, local hosts and IP forms', () => {
  const invalidLinks = [
    'javascript:alert(1)', 'data:text/html,test', 'http://herbalvitaly.com/path',
    '//herbalvitaly.com/path', 'https://name:secret@herbalvitaly.com/path',
    'https://name@herbalvitaly.com', 'https://localhost/path', 'https://admin.local/path',
    'https://service.internal/path', 'https://shop.lan/path', 'https://example.test/path',
    'https://127.0.0.1/path', 'https://10.0.0.1/path', 'https://192.168.1.1/path',
    'https://169.254.169.254/path', 'https://[::1]/path', 'https://2130706433/path',
    'https://0x7f000001/path', 'https://8.8.8.8/path', 'https://localhost./path',
    'https://example.com:3000/path', 'https://example.com/a b', 'https://example.com/a\nb',
    'https://example.com/%0aother', 'https://example.com/\u202eevil',
    'https:\\example.com\\path', 'https:example.com/path', 'https:////example.com/path', 'https://intranet/path',
  ];
  for (const trackingUrl of invalidLinks) {
    assert.throws(() => generateWhatsAppDraft({
      scenario: 'shipped', locale: 'en', fields: { orderNumber: '12', trackingUrl },
    }), (error) => error instanceof DraftValidationError && error.field === 'trackingUrl', trackingUrl);
  }
});

test('checkout URLs receive the same validation, while valid signed links remain unchanged', () => {
  assert.throws(() => generateWhatsAppDraft({
    scenario: 'abandoned_cart', locale: 'en',
    fields: { productName: 'Example', checkoutUrl: 'javascript:alert(1)' },
  }), (error) => error instanceof DraftValidationError && error.field === 'checkoutUrl');
  const link = 'https://herbalvitaly.com/cart?token=a%2Fb%2Bc&ref=4821#details';
  assert.equal(sanitizeWhatsAppUrl(link), link);
  assert.equal(sanitizeWhatsAppUrl(`  ${link}  `), link);
  const result = generateWhatsAppDraft({
    scenario: 'abandoned_cart', locale: 'en', fields: { productName: 'Example', checkoutUrl: link },
  });
  assert.ok(result.text.includes(link));
  const unicodeLink = 'https://herbalvitaly.com/cart?reference=١٢٣&name=مُنَى';
  assert.ok(generateWhatsAppDraft({
    scenario: 'abandoned_cart', locale: 'ar', fields: { productName: 'Example', checkoutUrl: unicodeLink },
  }).text.includes(unicodeLink), 'never rewrite signed URL data when normalizing visible numbers');
});

test('marketing drafts contain a localized opt-out and never treat the draft as approved', () => {
  const optOut = {
    ar: 'لإيقاف الرسائل التسويقية، ابعت STOP.',
    fr: 'Pour ne plus recevoir de messages commerciaux, répondez STOP.',
    en: 'To stop receiving marketing messages, reply STOP.',
  };
  for (const locale of ['ar', 'fr', 'en']) {
    for (const scenario of ['promotion', 'abandoned_cart']) {
      const result = generateWhatsAppDraft({ scenario, locale, fields: fullFields });
      assert.equal(result.marketing, true);
      assert.ok(result.text.includes(optOut[locale]));
      assert.doesNotMatch(result.text, /approved by Meta|approuvé par Meta|معتمد من ميتا/i);
    }
  }
  assert.doesNotMatch(generateWhatsAppDraft({
    scenario: 'preparing', locale: 'en', fields: fullFields,
  }).text, /STOP/);
});

test('promotion uses only supplied offer details and permit number; absent permit is not fabricated', () => {
  const blank = generateWhatsAppDraft({ scenario: 'promotion', locale: 'en', fields: {} });
  assert.deepEqual(blank.missing, ['productName', 'offerDetails', 'permitNumber']);
  assert.match(blank.text, /\[Offer details\]/);
  assert.match(blank.text, /NFSA permit number: \[NFSA permit number\]/);
  assert.doesNotMatch(blank.text, /12551|14315|850|750|cure|testosterone|% off/i);
  assert.match(blank.text, /Tax Registration No\.: 761-271-945/);
  const result = generateWhatsAppDraft({ scenario: 'promotion', locale: 'en', fields: fullFields });
  assert.ok(result.text.includes(fullFields.offerDetails));
  assert.match(result.text, /NFSA permit number: SOURCE-123\/2026/);
  assert.doesNotMatch(result.text, /NFSA approved|approved by NFSA|cures|treats/i);
});

test('unknown scenario, language, currency and malformed field values fail closed', () => {
  const invalid = [
    { scenario: 'unknown', locale: 'en', fields: {} },
    { scenario: 'preparing', locale: 'de', fields: {} },
    { scenario: 'preparing', locale: 'en', fields: { currency: 'BTC' } },
    { scenario: 'preparing', locale: 'en', fields: { orderNumber: 123 } },
    { scenario: 'preparing', locale: 'en', fields: [] },
    { scenario: 'preparing', locale: 'en', fields: { unknown: 'bad' } },
    null,
  ];
  for (const input of invalid) assert.throws(() => generateWhatsAppDraft(input), DraftValidationError);
});

test('readiness blocks empty, bracketed, templated and partially edited placeholders', () => {
  for (const text of ['', ' \n ', 'Hello [Name]', 'Hello {{name}}', 'Hello ${name}', 'Order [Number', 'Order Number]']) {
    assert.equal(getDraftReadiness(text).ready, false, text);
  }
  const result = getDraftReadiness('Hi [Name], order [Number], [Name].');
  assert.deepEqual(result.placeholders, ['[Name]', '[Number]']);
  assert.equal(getDraftReadiness('Bonjour Mona, votre commande 123 est prête.').ready, true);
});

test('readiness enforces 4096 characters and never silently truncates user content', () => {
  assert.equal(getDraftReadiness('a'.repeat(4096)).ready, true);
  const long = getDraftReadiness('a'.repeat(4097));
  assert.equal(long.ready, false);
  assert.equal(long.tooLong, true);
  assert.equal(long.length, 4097);
  assert.equal(long.maxLength, 4096);
  const draft = generateWhatsAppDraft({
    scenario: 'preparing', locale: 'en', fields: { orderNumber: '123', notes: 'x'.repeat(5000) },
  });
  assert.ok(draft.text.includes('x'.repeat(5000)));
  assert.equal(getDraftReadiness(draft.text).ready, false);
});

test('the generator is deterministic and never mutates caller fields', () => {
  const fields = Object.freeze({ ...fullFields, orderNumber: ' ١٢٣ ' });
  const input = { scenario: 'shipped', locale: 'ar', fields };
  assert.deepEqual(generateWhatsAppDraft(input), generateWhatsAppDraft(input));
  assert.equal(fields.orderNumber, ' ١٢٣ ');
});
