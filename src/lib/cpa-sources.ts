import {paidPlatform,type Order,type Spend,type Platform} from './cpa-delivered';
import {getShopifyCpaToken} from './cpa-shopify-auth';
function required(k:string){const v=process.env[k]; if(!v) throw new Error('NOT_CONFIGURED'); return v;}
async function get(url:string,init:RequestInit={}):Promise<any>{
 for(let i=0;i<3;i++){
  const r=await fetch(url,{...init,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(12000)});
  if(r.ok)return r.json();
  if(![429,500,502,503,504].includes(r.status)||i===2)throw new Error('SOURCE_HTTP_ERROR');
  await new Promise(r=>setTimeout(r,500*(i+1)));
 }
 throw new Error('SOURCE_HTTP_ERROR');
}
function query(url:string,p:Record<string,string>,headers:Record<string,string>){return get(url+'?'+new URLSearchParams(p),{headers});}
function post(url:string,body:unknown,headers:Record<string,string>){return get(url,{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(body)});}
function accounts(p:Platform):string[]{const a=required('HV_CPA_'+p.toUpperCase()+'_ACCOUNTS').split(',').map(s=>s.trim());if(a.some(x=>!/^\d+$/.test(x)))throw new Error('INVALID_CONFIG');return [...new Set(a)];}
function mapping():Record<string,string>{return JSON.parse(process.env.HV_CPA_CAMPAIGN_PRODUCTS||'{}');}
function spend(p:Platform,a:string,c:string,v:unknown):Spend{
 const n=Math.round(Number(v)*100);if(!Number.isSafeInteger(n)||n<0)throw new Error('INVALID_SPEND');
 return {platform:p,account:a,campaign:c,product:mapping()[p+':'+a+':'+c]||null,piasters:n};
}
export async function ads(p:Platform,start:string,end:string):Promise<Spend[]>{
 const result:Spend[]=[];
 for(const a of accounts(p)){
  if(p==='meta'){
   const version=required('HV_CPA_META_VERSION');if(!/^v\d+\.\d+$/.test(version))throw new Error('INVALID_CONFIG');
   let after='';const headers={Authorization:'Bearer '+required('HV_CPA_META_TOKEN')};
   const acct=await query('https://graph.facebook.com/'+version+'/act_'+a,{fields:'currency,timezone_name'},headers);
   if(acct.currency!=='EGP'||acct.timezone_name!=='Africa/Cairo')throw new Error('CURRENCY_OR_TIMEZONE');
   for(let i=0;i<100;i++){
    const r=await query('https://graph.facebook.com/'+version+'/act_'+a+'/insights',{level:'campaign',time_range:JSON.stringify({since:start,until:end}),fields:'campaign_id,spend,account_currency',limit:'500',...(after?{after}:{})},headers);
    if(!Array.isArray(r.data))throw new Error('INVALID_RESPONSE');
    for(const x of r.data){if(x.account_currency!=='EGP')throw new Error('CURRENCY');result.push(spend(p,a,x.campaign_id,x.spend));}
    if(!r.paging?.next)break; after=r.paging?.cursors?.after;if(!after||i===99)throw new Error('TRUNCATED');
   }
  }else if(p==='google'){
   const token=await get('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:required('HV_CPA_GOOGLE_CLIENT_ID'),client_secret:required('HV_CPA_GOOGLE_CLIENT_SECRET'),refresh_token:required('HV_CPA_GOOGLE_REFRESH_TOKEN'),grant_type:'refresh_token'})});
   const ver=required('HV_CPA_GOOGLE_VERSION');if(!/^v\d+$/.test(ver))throw new Error('INVALID_CONFIG');
   const r=await post('https://googleads.googleapis.com/'+ver+'/customers/'+a+'/googleAds:searchStream',{query:`SELECT customer.currency_code, customer.time_zone, campaign.id, metrics.cost_micros FROM campaign WHERE segments.date BETWEEN '${start}' AND '${end}'`},{Authorization:'Bearer '+token.access_token,'developer-token':required('HV_CPA_GOOGLE_DEVELOPER_TOKEN'),...(process.env.HV_CPA_GOOGLE_MCC?{'login-customer-id':process.env.HV_CPA_GOOGLE_MCC}:{})});
   if(!Array.isArray(r))throw new Error('INVALID_RESPONSE');
   for(const chunk of r)for(const x of chunk.results||[]){if(x.customer.currencyCode!=='EGP'||x.customer.timeZone!=='Africa/Cairo')throw new Error('CURRENCY_OR_TIMEZONE');result.push(spend(p,a,x.campaign.id,Number(x.metrics?.costMicros||0)/1e6));}
  }else{
   if(required('HV_CPA_TIKTOK_CURRENCY')!=='EGP'||required('HV_CPA_TIKTOK_TIMEZONE')!=='Africa/Cairo')throw new Error('CURRENCY_OR_TIMEZONE');
   for(let page=1;page<=100;page++){
    const r=await query('https://business-api.tiktok.com/open_api/v2.0/report/integrated/get/',{advertiser_ids:JSON.stringify([a]),dimensions:JSON.stringify(['campaign_id']),metrics:JSON.stringify(['campaign_id','spend']),start_date:start,end_date:end,page:String(page),page_size:'1000'},{'Access-Token':required('HV_CPA_TIKTOK_TOKEN')});
    if(r.code!==0||!Array.isArray(r.data?.list))throw new Error('INVALID_RESPONSE');
    for(const x of r.data.list)result.push(spend(p,a,x.dimensions.campaign_id,x.metrics.spend));
    if(page>=Number(r.data.page_info?.total_page||1))break;if(page===100)throw new Error('TRUNCATED');
   }
  }
 }
 return result;
}
const shopQuery=`query($after:String,$filter:String!){orders(first:10,after:$after,query:$filter,sortKey:CREATED_AT){pageInfo{hasNextPage endCursor} nodes{id name createdAt cancelledAt test returnStatus displayFinancialStatus displayFulfillmentStatus lineItems(first:100){pageInfo{hasNextPage} nodes{product{id} currentQuantity}} customerJourneySummary{ready lastVisit{utmParameters{source medium}}} fulfillmentsCount{count} fulfillments(first:100){status deliveredAt displayStatus trackingInfo(first:50){company number}}}}}`;
type Bosta={orderName:string;bostaTrackingNumber:string|null;bostaState:number|null;delivered:boolean;cancelled:boolean;refunded:boolean};
export async function shopOrders(start:string,end:string,bosta:Bosta[]):Promise<Order[]>{
 const host=required('SHOPIFY_SHOP_DOMAIN').replace(/^https:\/\//,'');if(!/^[a-z0-9-]+\.myshopify\.com$/i.test(host))throw new Error('INVALID_CONFIG');
 const token=await getShopifyCpaToken(host,process.env);const ver=required('HV_CPA_SHOPIFY_VERSION');if(!/^\d{4}-\d{2}$/.test(ver))throw new Error('INVALID_CONFIG');
 const lower=new Date(Date.parse(start)-86400000).toISOString().slice(0,10);const upper=new Date(Date.parse(end)+86400000).toISOString().slice(0,10);
 const result:Order[]=[];const byName=new Map(bosta.map(b=>[b.orderName,b]));let after:string|null=null;
 for(let i=0;i<250;i++){
  const r=await post('https://'+host+'/admin/api/'+ver+'/graphql.json',{query:shopQuery,variables:{after,filter:`created_at:>=${lower} created_at:<=${upper}`}},{'X-Shopify-Access-Token':token});
  if(r.errors||!r.data?.orders)throw new Error('SHOPIFY_SCHEMA_OR_SCOPE');const block=r.data.orders;
  for(const o of block.nodes){
   const day=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Cairo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(o.createdAt));
   if(day<start||day>end)continue;
   if(o.lineItems.pageInfo.hasNextPage||o.fulfillmentsCount?.count>o.fulfillments.length)throw new Error('TRUNCATED');
   const ps=[...new Set<string>(o.lineItems.nodes.filter((l:any)=>l.currentQuantity>0).map((l:any)=>l.product?.id||'UNKNOWN'))];const product=ps.length===1?ps[0]:ps.length>1?'MULTI':'UNKNOWN';
   const u=o.customerJourneySummary?.ready?o.customerJourneySummary.lastVisit?.utmParameters:null;
   const b=byName.get(o.name);const packs=o.fulfillments.filter((f:any)=>f.status!=='CANCELLED');
   const track=packs.flatMap((f:any)=>f.trackingInfo||[]);
   const evidence=track.length===1&&b?.bostaTrackingNumber===String(track[0]?.number)&&b?.bostaState===45&&b?.delivered===true;
   const secondary=packs.length>0&&packs.every((f:any)=>f.trackingInfo?.length&&f.trackingInfo.every((t:any)=>/bosta/i.test(t.company||'')&&t.number)&&(f.deliveredAt||f.displayStatus==='DELIVERED'));
   const contradiction=!!b&&((b.bostaState!=null&&b.bostaState!==45)||b.cancelled||b.refunded);
   const excluded=!!(o.test||o.cancelledAt||o.returnStatus!=='NO_RETURN'||['REFUNDED','PARTIALLY_REFUNDED','VOIDED'].includes(o.displayFinancialStatus)||b?.cancelled||b?.refunded);
   result.push({id:o.id,product,platform:paidPlatform(u?.source,u?.medium),excluded,delivered:!excluded&&!contradiction&&o.displayFulfillmentStatus==='FULFILLED'&&!!(evidence||secondary),evidence:!!evidence});
  }
  if(!block.pageInfo.hasNextPage)return result;after=block.pageInfo.endCursor;if(!after)throw new Error('TRUNCATED');
 }
 throw new Error('TRUNCATED');
}
