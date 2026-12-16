import {test} from 'node:test';
import assert from 'node:assert/strict';
import {getShopifyCpaToken} from '../src/lib/cpa-shopify-auth.ts';
const host='test-shop.myshopify.com';
test('explicit dedicated token preferred',async()=>assert.equal(await getShopifyCpaToken(host,{HV_CPA_SHOPIFY_TOKEN:'test'},()=>{throw Error('no call')}),'test'));
test('grant disabled by default',async()=>await assert.rejects(getShopifyCpaToken(host,{}),/NOT_CONFIGURED/));
test('host validation before access',async()=>await assert.rejects(getShopifyCpaToken('bad.example',{HV_CPA_SHOPIFY_TOKEN:'test'}),/INVALID_CONFIG/));
test('existing app grant refresh without disclosing secret',async()=>{
 const token=await getShopifyCpaToken(host,{HV_CPA_SHOPIFY_USE_EXISTING_APP:'1',SHOPIFY_CLIENT_ID:'example',SHOPIFY_CLIENT_SECRET:'dummy'},async(url,opts)=>{
  assert.equal(url,'https://'+host+'/admin/oauth/access_token');assert.equal(opts.redirect,'error');assert.equal(opts.body.get('grant_type'),'client_credentials');
  return new Response(JSON.stringify({access_token:'dummy-token',scope:'read_orders,read_products',expires_in:0}));
 });assert.equal(token,'dummy-token');
});
test('reject token without order scope',async()=>await assert.rejects(getShopifyCpaToken(host,{HV_CPA_SHOPIFY_USE_EXISTING_APP:'1',SHOPIFY_CLIENT_ID:'example',SHOPIFY_CLIENT_SECRET:'dummy'},async()=>new Response(JSON.stringify({access_token:'dummy-token',scope:'read_products'}))),/SHOPIFY_APP_SCOPE_MISSING/));
