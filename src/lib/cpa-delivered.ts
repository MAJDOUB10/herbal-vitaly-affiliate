export type Platform = 'meta'|'google'|'tiktok';
export type Spend = {platform:Platform; account:string; campaign:string; product:string|null; piasters:number};
export type Order = {id:string; product:string; platform:Platform|'unknown'; delivered:boolean; excluded:boolean; evidence:boolean};
export const platforms:Platform[]=['meta','google','tiktok'];
export function summarize(orders:Order[],spend:Spend[],coverage:Record<Platform,boolean>,shopify:boolean,validated:boolean){
 const unique=new Map(orders.map(o=>[o.id,o])); const delivered=[...unique.values()].filter(o=>o.delivered&&!o.excluded);
 const basis=[...unique.values()].filter(o=>!o.excluded);
 const unknown=delivered.some(o=>o.platform==='unknown');
 const unmapped=spend.some(s=>!s.product&&s.piasters>0);
 const mixed=delivered.some(o=>o.product==='MULTI'||o.product==='UNKNOWN');
 const ready=shopify&&validated;
 function row(platform:string,product:string,ss:Spend[],oo:Order[],ok:boolean){
  const amount=ss.reduce((n,s)=>n+s.piasters,0), d=oo.filter(o=>o.delivered).length;
  return {platform,product,observedSpendEGP:amount/100,orders:oo.length,delivered:d,cpaEGP:ok&&d?Math.round(amount/d)/100:null};
 }
 const rows=[row('global','TOTAL',spend,basis,ready&&platforms.every(p=>coverage[p]))];
 for(const p of platforms) rows.push(row(p,'TOTAL',spend.filter(s=>s.platform===p),basis.filter(o=>o.platform===p),ready&&coverage[p]&&!unknown));
 const products=new Set([...basis.map(o=>o.product),...spend.flatMap(s=>s.product?[s.product]:[])]);
 for(const product of products){
  rows.push(row('global',product,spend.filter(s=>s.product===product),basis.filter(o=>o.product===product),ready&&platforms.every(p=>coverage[p])&&!unmapped&&!mixed));
  for(const p of platforms) rows.push(row(p,product,spend.filter(s=>s.platform===p&&s.product===product),basis.filter(o=>o.platform===p&&o.product===product),ready&&coverage[p]&&!unknown&&!unmapped&&!mixed));
 }
 return {rows,coverage,shopify,validated,unmapped,unknown,mixed,trackedDeliveryEvidence:delivered.filter(o=>o.evidence).length};
}
export function paidPlatform(source:string|null,medium:string|null):Order['platform']{
 if(!['cpc','ppc','paid','paid_social','paid-social','paidsearch','paid_search','paid_video'].includes((medium||'').toLowerCase())) return 'unknown';
 const s=(source||'').toLowerCase(); if(['facebook','fb','instagram','ig','meta'].includes(s))return 'meta';
 if(['google','youtube'].includes(s))return 'google'; if(s==='tiktok')return 'tiktok'; return 'unknown';
}
