/** Existing app credential grant; no access-token persistence and no scope changes. */
type Environment = Record<string,string|undefined>;
let cache:{host:string;client:string;token:string;until:number}|undefined;
export async function getShopifyCpaToken(host:string,env:Environment,request:typeof fetch=fetch):Promise<string>{
 if(!/^[a-z0-9-]+\.myshopify\.com$/i.test(host))throw new Error('INVALID_CONFIG');
 if(env.HV_CPA_SHOPIFY_TOKEN)return env.HV_CPA_SHOPIFY_TOKEN;
 if(env.HV_CPA_SHOPIFY_USE_EXISTING_APP!=='1')throw new Error('NOT_CONFIGURED');
 const client=env.SHOPIFY_CLIENT_ID,secret=env.SHOPIFY_CLIENT_SECRET;
 if(!client||!secret)throw new Error('NOT_CONFIGURED');
 if(cache?.host===host&&cache.client===client&&cache.until>Date.now())return cache.token;
 const response=await request('https://'+host+'/admin/oauth/access_token',{
   method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(12000),
   headers:{'Content-Type':'application/x-www-form-urlencoded'},
   body:new URLSearchParams({grant_type:'client_credentials',client_id:client,client_secret:secret})
 });
 if(!response.ok)throw new Error('SHOPIFY_APP_GRANT_NOT_AUTHORIZED');
 const data=await response.json();
 if(typeof data.access_token!=='string'||!data.access_token)throw new Error('SHOPIFY_APP_GRANT_INVALID');
 const scopes=typeof data.scope==='string'?data.scope.split(',').map((s:string)=>s.trim()):[];
 if(!scopes.some((s:string)=>s==='read_orders'||s==='write_orders'))throw new Error('SHOPIFY_APP_SCOPE_MISSING');
 const expires=Number(data.expires_in);
 if(Number.isFinite(expires)&&expires>120)cache={host,client,token:data.access_token,until:Date.now()+Math.min(expires-60,23*3600)*1000};
 return data.access_token;
}
