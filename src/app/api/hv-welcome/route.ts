import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { createShopifyDiscount, shopifyAdminGraphQL } from '@/lib/hv-shopify-discounts';
import { TARGETS, isProduct, issueSession, verifySession, discountInput, discountCode, discountCents, rateIdentifier } from '@/lib/hv-welcome-offer';
import type { Product, Session } from '@/lib/hv-welcome-offer';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const ORIGIN = 'https://herbalvitaly.com';
const HEADERS = { 'Access-Control-Allow-Origin': ORIGIN, 'Access-Control-Allow-Methods': 'POST, GET, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Vary': 'Origin', 'Cache-Control': 'private, no-store' };
const response = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: HEADERS });
const allowedOrigin = (req: NextRequest) => req.headers.get('origin') === ORIGIN;
const staging = () => process.env.VERCEL_ENV === 'preview';
// Do not issue a real coupon unless the Shopify checkout quantity guard has passed acceptance tests.
const live = () => process.env.VERCEL_ENV === 'production' && process.env.HV_WELCOME_ENABLE === 'true' && process.env.HV_ENABLE_SHOPIFY_DISCOUNT_WRITES === 'true' && process.env.HV_WELCOME_SINGLE_BOX_GUARD_VERIFIED === 'true';

function getSecret(): string | null {
  // No reuse of the project's private affiliate-auth signing secret.
  const secret = process.env.HV_WELCOME_SECRET;
  return secret && secret.length >= 32 ? secret : null;
}

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: allowedOrigin(req) ? 204 : 403, headers: HEADERS });
}
export async function GET() {
  return response({ feature: 'hv-welcome-single-box', mode: staging() ? 'staging-no-shopify-writes' : live() ? 'enabled' : 'disabled', signingConfigured: Boolean(getSecret()), checkoutReady: Boolean(live() && getSecret()) });
}

// Isolated, atomically incremented fixed-window limits in the existing rate-limit
// table; no migration, no deletion of other features' rate-limit records.
async function rateAllowed(req: NextRequest, secret: string, action: string) {
  const ip = req.headers.get('x-vercel-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  const identifier = rateIdentifier(secret, ip);
  const endpoint = '/api/hv-welcome/' + action;
  const windowStart = new Date(Math.floor(Date.now()/60000)*60000);
  const row = await prisma.rateLimitEntry.upsert({
    where: { identifier_endpoint_windowStart: { identifier, endpoint, windowStart } },
    create: { identifier, endpoint, windowStart, requestCount: 1 },
    update: { requestCount: { increment: 1 } },
    select: { requestCount: true },
  });
  return row.requestCount <= (action === 'claim' ? 8 : 60);
}

async function checkedPrice(product: Product) {
  const target = TARGETS[product];
  const query = 'query WelcomeVariant($id: ID!) { productVariant(id: $id) { id price availableForSale product { handle status } } }';
  const out = await shopifyAdminGraphQL<{ productVariant: { id: string; price: string; availableForSale: boolean; product: { handle: string; status: string } } | null }>(query,{ id:'gid://shopify/ProductVariant/'+target.variantId });
  const v=out.productVariant;
  if (!v || v.product.handle!==product || v.product.status!=='ACTIVE' || !v.availableForSale) throw new Error('Unavailable product');
  const cents=Math.round(Number(v.price)*100);
  discountCents(product,cents);
  return cents;
}
type Existing = { codeDiscount: { status: string; endsAt: string; title: string; usageLimit: number; asyncUsageCount: number; customerGets: { items: { productVariants?: {nodes: {id: string}[]} }; value: { amount?: {amount: string; currencyCode: string}; appliesOnEachItem?: boolean } } } };
async function existingCode(code: string) {
  const q='query WelcomeCode($code:String!) { codeDiscountNodeByCode(code:$code) { codeDiscount { ... on DiscountCodeBasic { title status endsAt usageLimit asyncUsageCount customerGets { items { ... on DiscountProducts { productVariants(first:2) {nodes{id}} } } value { ... on DiscountAmount { amount {amount currencyCode} appliesOnEachItem } } } } } } }';
  return (await shopifyAdminGraphQL<{codeDiscountNodeByCode: Existing|null}>(q,{code})).codeDiscountNodeByCode;
}
function matches(existing: Existing, code: string, session: Session, product: Product, expected: number) {
  const d=existing.codeDiscount;
  const variants=d?.customerGets?.items?.productVariants?.nodes;
  const amount=d?.customerGets?.value?.amount;
  return d?.title==='Herbal Vitaly Welcome — '+code &&
    d.status==='ACTIVE' && d.usageLimit===1 && d.asyncUsageCount===0 &&
    new Date(d.endsAt).getTime()===session.expiresAt &&
    variants?.length===1 && variants[0].id==='gid://shopify/ProductVariant/'+TARGETS[product].variantId &&
    amount?.currencyCode==='EGP' && Math.round(Number(amount.amount)*100)===expected &&
    d.customerGets.value.appliesOnEachItem===false;
}

export async function POST(req: NextRequest) {
  if (!allowedOrigin(req)) return response({error:'Forbidden'},403);
  const secret=getSecret();
  if (!secret || (!staging() && !live())) return response({error:'Offer unavailable'},503);
  if (!req.headers.get('content-type')?.startsWith('application/json')) return response({error:'Invalid content type'},415);
  let body: {action?:unknown; token?:unknown; product?:unknown};
  try {
    const text=await req.text();
    if(text.length>2048) return response({error:'Request too large'},413);
    body=JSON.parse(text);
    if (!body || typeof body!=='object') return response({error:'Invalid request'},400);
  } catch { return response({error:'Invalid request'},400); }
  if (body.action!=='start' && body.action!=='claim') return response({error:'Unknown action'},400);

  try {
    // Preview is deliberately a simulation, never calls discount writes or the production DB.
    if (!staging() && !(await rateAllowed(req,secret,body.action))) return response({error:'Try again later'},429);
    const now=Date.now();
    if (body.action==='start') {
      const {session,token}=issueSession(secret,now);
      return response({token,expiresAt:session.expiresAt,serverNow:now,checkoutReady:live(),simulation:staging()});
    }
    const session=verifySession(secret,body.token,now);
    if (!session) return response({error:'Invalid or expired offer'},410);
    if (!isProduct(body.product)) return response({error:'Product not eligible'},400);
    const product=body.product;
    if (staging()) {
      const cents=discountCents(product,TARGETS[product].priceCents);
      return response({simulation:true,checkoutReady:false,variantId:TARGETS[product].variantId,discountCents:cents,expiresAt:session.expiresAt});
    }
    const price=await checkedPrice(product);
    const expected=discountCents(product,price);
    const code=discountCode(secret,session);
    if (Date.now()>=session.expiresAt) return response({error:'Offer expired'},410);
    let existing=await existingCode(code);
    if (!existing) {
      try { await createShopifyDiscount(discountInput(secret,session,product,price)); }
      catch { /* A concurrent request may have created this deterministic code. Read back. */ }
      existing=await existingCode(code);
    }
    if (!existing||!matches(existing,code,session,product,expected)||Date.now()>=session.expiresAt)
      return response({error:'Offer already used, expired or unavailable for this product'},409);
    return response({checkoutReady:true,code,variantId:TARGETS[product].variantId,discountCents:expected,expiresAt:session.expiresAt});
  } catch {
    // Avoid echoing credentials, code values, IPs or upstream errors.
    return response({error:'Offer unavailable'},503);
  }
}
