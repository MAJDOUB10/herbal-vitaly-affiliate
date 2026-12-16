import {NextRequest,NextResponse} from 'next/server';
import {prisma} from '@/lib/prisma';
import {platforms,summarize,type Order,type Spend,type Platform} from '@/lib/cpa-delivered';
import {ads,shopOrders} from '@/lib/cpa-sources';
export const dynamic='force-dynamic';export const runtime='nodejs';export const maxDuration=60;
export async function GET(req:NextRequest){
 const id=req.headers.get('x-user-id');if(!id||req.headers.get('x-authenticated-role')!=='ADMIN')return NextResponse.json({error:'Unauthorized'},{status:401});
 const user=await prisma.user.findUnique({where:{id},select:{role:true,status:true}});if(user?.role!=='ADMIN'||user.status!=='ACTIVE')return NextResponse.json({error:'Forbidden'},{status:403});
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Cairo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const start=req.nextUrl.searchParams.get('start')||today.slice(0,8)+'01',end=req.nextUrl.searchParams.get('end')||today;
 const valid=(s:string)=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&!isNaN(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
 if(!valid(start)||!valid(end)||start>end||end>today||Date.parse(end)-Date.parse(start)>31*86400000)return NextResponse.json({error:'Invalid cohort (max 32 days)'},{status:400});
 const bosta=await prisma.hvCodOrder.findMany({where:{currency:'EGP',bostaTrackingNumber:{not:null}},take:10001,select:{orderName:true,bostaTrackingNumber:true,bostaState:true,delivered:true,cancelled:true,refunded:true}});
 const bostaComplete=bosta.length<=10000;
 const sources:Record<string,string>={};const coverage={meta:false,google:false,tiktok:false};let orders:Order[]=[];const costs:Spend[]=[];
 await Promise.all([...(platforms.map(async(p:Platform)=>{try{costs.push(...await ads(p,start,end));coverage[p]=true;sources[p]='OK';}catch(e){sources[p]=e instanceof Error&&e.message==='NOT_CONFIGURED'?'NOT_CONFIGURED':'ERROR';}})),(async()=>{try{orders=await shopOrders(start,end,bostaComplete?bosta:[]);sources.shopify='OK';}catch(e){sources.shopify=e instanceof Error&&['NOT_CONFIGURED','SHOPIFY_APP_GRANT_NOT_AUTHORIZED','SHOPIFY_APP_SCOPE_MISSING','SHOPIFY_SCHEMA_OR_SCOPE'].includes(e.message)?e.message:'ERROR';}})()]);
 const validated=process.env.HV_CPA_COVERAGE_VALIDATED==='1'&&bostaComplete;
 let labels:Record<string,string>={};try{labels=JSON.parse(process.env.HV_CPA_PRODUCT_LABELS||'{}');}catch{}
 const report=summarize(orders,costs,coverage,sources.shopify==='OK',validated);
 return NextResponse.json({start,end,dataAsOf:new Date().toISOString(),currency:'EGP',sources,bostaTracked:bosta.length,bostaComplete,...report,rows:report.rows.map(row=>({...row,productLabel:typeof labels?.[row.product]==='string'?labels[row.product]:row.product}))},{headers:{'Cache-Control':'no-store'}});
}
