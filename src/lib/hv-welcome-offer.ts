import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const OFFER_MS = 899_000;
export const MARKET_ID = 'gid://shopify/Market/100815536450';
export const TARGETS = {
  ushabti: { variantId: '52917295284546', priceCents: 85000 },
  tiynefret: { variantId: '53854339268930', priceCents: 75000 },
} as const;
export type Product = keyof typeof TARGETS;
export type Session = { version: 1; id: string; startedAt: number; expiresAt: number };

export const isProduct = (value: unknown): value is Product =>
  typeof value === 'string' && Object.prototype.hasOwnProperty.call(TARGETS, value);

function mac(secret: string, purpose: string, value: string) {
  return createHmac('sha256', secret).update('hv-welcome-v1:' + purpose + ':').update(value).digest();
}
export function issueSession(secret: string, now = Date.now()) {
  const startedAt = Math.floor(now / 1000) * 1000;
  const session: Session = { version: 1, id: randomBytes(18).toString('hex'), startedAt, expiresAt: startedAt + OFFER_MS };
  const payload = Buffer.from(JSON.stringify(session)).toString('base64url');
  return { session, token: payload + '.' + mac(secret, 'session', payload).toString('base64url') };
}
export function verifySession(secret: string, token: unknown, now = Date.now()): Session | null {
  if (typeof token !== 'string' || token.length > 500 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) return null;
  const [payload, signature] = token.split('.');
  const expected = mac(secret, 'session', payload);
  const actual = Buffer.from(signature, 'base64url');
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
  try {
    const s = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Session;
    if (s.version !== 1 || !/^[a-f0-9]{36}$/.test(s.id) || !Number.isSafeInteger(s.startedAt) ||
        !Number.isSafeInteger(s.expiresAt) || s.expiresAt - s.startedAt !== OFFER_MS ||
        s.startedAt > now || now >= s.expiresAt) return null;
    return s;
  } catch { return null; }
}
export function discountCode(secret: string, session: Session) {
  // One code per visit regardless of which of the two products is selected.
  return 'HVW' + mac(secret, 'coupon', session.id).toString('hex').slice(0, 24).toUpperCase();
}
export function discountCents(product: Product, currentPriceCents: number) {
  if (!Number.isSafeInteger(currentPriceCents) || currentPriceCents !== TARGETS[product].priceCents)
    throw new Error('Price changed; review welcome campaign before enabling');
  return Math.round(currentPriceCents * 0.25);
}
export function discountInput(secret: string, session: Session, product: Product, currentPriceCents: number, now = Date.now()) {
  if (now >= session.expiresAt || now < session.startedAt) throw new Error('Offer expired');
  const cents = discountCents(product, currentPriceCents);
  const code = discountCode(secret, session);
  return {
    title: 'Herbal Vitaly Welcome — ' + code,
    code,
    startsAt: new Date(now - 1000).toISOString(),
    endsAt: new Date(session.expiresAt).toISOString(),
    usageLimit: 1,
    appliesOncePerCustomer: true,
    context: { markets: { add: [MARKET_ID] } },
    combinesWith: { orderDiscounts: false, productDiscounts: false, shippingDiscounts: false },
    customerGets: {
      appliesOnOneTimePurchase: true,
      appliesOnSubscription: false,
      items: { products: { productVariantsToAdd: ['gid://shopify/ProductVariant/' + TARGETS[product].variantId] } },
      // Fixed value once per order, not 25% of every unit in a multipack.
      value: { discountAmount: { amount: (cents / 100).toFixed(2), appliesOnEachItem: false } },
    },
  };
}
export function rateIdentifier(secret: string, ip: string) {
  return mac(secret, 'rate-ip', ip).toString('hex');
}
