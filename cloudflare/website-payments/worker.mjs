import { withdrawal, retryWithdrawals } from './withdrawal.mjs';
// BESTEMD / Destination Known: isolated Stripe Checkout worker candidate.
// NEVER activate without tax review, D1 migration, live restricted Stripe key and webhook secret.
// No integration with existing website-intake route and no changes to legacy forms.
const ORIGINS=new Set(['https://mijnbestemd.nl','https://www.mijnbestemd.nl']);
const PRODUCT={
  masterclass_2027_01_25:{label:'Masterclass: Verbreek je toxische relatie met geld',cents:2950,max:1,tax:'STRIPE_TAX_CODE_MASTERCLASS',shipping:false},
  book_ebook:{label:'Kompas voor een rijker leven — e-book',cents:1399,max:20,tax:'STRIPE_TAX_CODE_EBOOK',shipping:false},
  book_paperback:{label:'Kompas voor een rijker leven — paperback',cents:2399,max:20,tax:'STRIPE_TAX_CODE_BOOK',shipping:true},
  book_bundle:{label:'Kompas voor een rijker leven — paperback + e-book',cents:3798,max:20,tax:'STRIPE_TAX_CODE_BOOK',shipping:true}
};
const encoder=new TextEncoder();
const json=(obj,status=200,extra={})=>new Response(JSON.stringify(obj),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff',...extra}});
const truncate=(v,max)=>typeof v==='string'?v.trim().slice(0,max):'';
const cmp=(a,b)=>{if(a.length!==b.length)return false;let r=0;for(let i=0;i<a.length;i++)r|=a[i]^b[i];return r===0};
const hex=b=>Array.from(b).map(v=>v.toString(16).padStart(2,'0')).join('');
const randomTag=()=>Array.from(crypto.getRandomValues(new Uint8Array(8)),v=>String.fromCharCode(97+v%26)).join('');
function readiness(env,sku){
 if(env.PAYMENTS_ENABLED!=='true')throw Error('Betalen is nog niet beschikbaar');
 if(!env.DB)throw Error('Orderopslag is niet ingesteld');
 if(!env.RESEND_API_KEY)throw Error('Bevestigingsmail niet ingesteld');
 if(env.TAX_REVIEW_CONFIRMED!=='true')throw Error('Btw-configuratie nog niet vrijgegeven');
 if(env.FULFILLMENT_READY!=='true')throw Error('Bestelverwerking nog niet vrijgegeven');
 if(!env.STRIPE_API_KEY||!/^(rk|sk)_live_/.test(env.STRIPE_API_KEY))throw Error('Stripe live sleutel is niet ingesteld');
 if(!env.STRIPE_WEBHOOK_SECRET?.startsWith('whsec_'))throw Error('Stripe webhook is niet ingesteld');
 if(['book_ebook','book_bundle'].includes(sku))throw Error('Deze uitvoering is tijdelijk niet te bestellen');
 const p=Object.hasOwn(PRODUCT,sku)?PRODUCT[sku]:null;if(!p)throw Error('Ongeldig product');
 const tax=env[p.tax];if(!/^txcd_\d+$/.test(tax||''))throw Error('Product-btw is nog niet ingesteld');
 const digitalTax=sku==='book_bundle'?env.STRIPE_TAX_CODE_EBOOK:null;
 if(sku==='book_bundle'&&!/^txcd_\d+$/.test(digitalTax||''))throw Error('Btw-code e-book ontbreekt');
 const behavior=env.STRIPE_TAX_BEHAVIOR;
 if(behavior!=='inclusive')throw Error('Alle catalogusprijzen moeten inclusief btw zijn');
 return {p,tax,behavior,digitalTax};
}
async function turnstile(token,request,env){
 if(!env.TURNSTILE_SECRET_KEY)return false;
 const data=new FormData();data.append('secret',env.TURNSTILE_SECRET_KEY);data.append('response',token||'');
 const response=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',body:data});
 if(!response.ok)return false;const result=await response.json();return result.success===true&&['mijnbestemd.nl','www.mijnbestemd.nl'].includes(result.hostname);
}
async function stripePost(env,path,data,idempotencyKey){
 const body=new URLSearchParams(data);
 const response=await fetch('https://api.stripe.com/v1/'+path,{method:'POST',headers:{
  Authorization:'Bearer '+env.STRIPE_API_KEY,
  'Content-Type':'application/x-www-form-urlencoded',
  'Stripe-Version':'2026-11-18.endive',
  'Idempotency-Key':idempotencyKey
 },body});
 const parsed=await response.json().catch(()=>({}));
 if(!response.ok)throw Error('Stripe Checkout kon niet worden gestart ('+response.status+')');
 return parsed;
}
async function checkout(request,env){
 if(request.method!=='POST')return json({ok:false,error:'Methode niet toegestaan'},405);
 if(!ORIGINS.has(request.headers.get('Origin')||''))return json({ok:false,error:'Ongeldige herkomst'},403);
 let input;try{const raw=await request.text();if(raw.length>12000)throw Error('too large');input=JSON.parse(raw);if(!input||typeof input!=='object'||Array.isArray(input))throw Error('invalid')}catch{return json({ok:false,error:'Ongeldig verzoek'},400)}
 const sku=truncate(input.sku,60);
 let conf;try{conf=readiness(env,sku)}catch(e){return json({ok:false,error:e.message},503)}
 const name=truncate(input.name,120),email=truncate(input.email,254).toLowerCase();
 const qty=Number(input.quantity||1),key=truncate(input.requestKey,36);
 if(input.consent!==true||name.length<2||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!Number.isInteger(qty)||qty<1||qty>conf.p.max||
  !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key))
  return json({ok:false,error:'Controleer de ingevulde gegevens'},400);
 if(input.website)return json({ok:false,error:'Ongeldige aanvraag'},400);
 let valid=false;try{valid=await turnstile(input.turnstileToken,request,env)}catch{}
 if(!valid)return json({ok:false,error:'Beveiligingscontrole mislukt'},403);
 if(sku==='masterclass_2027_01_25'&&Date.now()>=Date.parse('2027-01-25T20:00:00+01:00'))return json({ok:false,error:'Aanmelden voor deze editie is gesloten'},409);
 const existing=await env.DB.prepare('SELECT * FROM website_payment_orders WHERE request_key=?').bind(key).first();
 if(existing){
  if(existing.sku!==sku||existing.customer_email!==email||existing.quantity!==qty)return json({ok:false,error:'Dit verzoek is al gebruikt'},409);
  // Embedded form secrets must not be replayed to a different browser. Start a fresh request instead.
  return json({ok:false,error:'Een eerdere aanvraag wordt nog verwerkt. Probeer opnieuw met een nieuwe aanvraag.'},409);
 }
 const oid=crypto.randomUUID();
 await env.DB.prepare('INSERT INTO website_payment_orders (id,request_key,sku,quantity,customer_name,customer_email,unit_amount_cents) VALUES (?,?,?,?,?,?,?)')
  .bind(oid,key,sku,qty,name,email,conf.p.cents).run();
 const data={
  mode:'payment',
  'integration_identifier':'custom_embedded_web_0001',
  'client_reference_id':oid,
  'customer_email':email,
  'ui_mode':'form',
  'return_url':'https://mijnbestemd.nl/betaling-status.html?session_id={CHECKOUT_SESSION_ID}',
  'automatic_tax[enabled]':'true',
  'adaptive_pricing[enabled]':'false',
  'billing_address_collection':'auto',
  'phone_number_collection[enabled]':'false',
  'submit_type':'auto',
  'line_items[0][quantity]':String(qty),
  'line_items[0][price_data][currency]':'eur',
  'line_items[0][price_data][unit_amount]':String(sku==='book_bundle'?2399:conf.p.cents),
  'line_items[0][price_data][tax_behavior]':conf.behavior,
  'line_items[0][price_data][product_data][name]':conf.p.label,
  'line_items[0][price_data][product_data][tax_code]':conf.tax,
  'metadata[order_id]':oid,
  'metadata[sku]':sku,
  'payment_intent_data[metadata][order_id]':oid
 };
 if(sku==='book_bundle'){
  data['line_items[0][price_data][product_data][name]']='Kompas voor een rijker leven — paperback';
  data['line_items[1][quantity]']=String(qty);
  data['line_items[1][price_data][currency]']='eur';
  data['line_items[1][price_data][unit_amount]']='1399';
  data['line_items[1][price_data][tax_behavior]']='inclusive';
  data['line_items[1][price_data][product_data][name]']='Kompas voor een rijker leven — e-book';
  data['line_items[1][price_data][product_data][tax_code]']=conf.digitalTax;
 }
 if(conf.p.shipping){
  data['shipping_address_collection[allowed_countries][0]']='NL';
  data['shipping_options[0][shipping_rate_data][type]']='fixed_amount';
  data['shipping_options[0][shipping_rate_data][display_name]']=sku==='book_bundle'?'Gratis verzending':'Verzendkosten paperback';
  data['shipping_options[0][shipping_rate_data][fixed_amount][amount]']=sku==='book_bundle'?'0':'440';
  data['shipping_options[0][shipping_rate_data][fixed_amount][currency]']='eur';
  data['shipping_options[0][shipping_rate_data][tax_behavior]']='inclusive';
 }
 if(sku==='masterclass_2027_01_25'&&Date.now()>=Date.parse('2027-01-25T20:00:00+01:00'))return json({ok:false,error:'Aanmelden voor deze editie is gesloten'},409);
 try{
  const session=await stripePost(env,'checkout/sessions',data,'bestemd-order-'+oid);
  if(!session.id||!session.client_secret||!session.livemode)throw Error('Stripe gaf geen geldige live-betaalsessie terug');
  await env.DB.prepare("UPDATE website_payment_orders SET stripe_session_id=?,stripe_session_url=NULL,payment_status='checkout_open',updated_at=datetime('now') WHERE id=?")
   .bind(session.id,oid).run();
  return json({ok:true,client_secret:session.client_secret,orderId:oid});
 }catch{return json({ok:false,error:'Betaalpagina kon niet worden geopend. Er is niets afgeschreven.'},502)}
}
async function verifiedStripeEvent(request,secret){
 const header=request.headers.get('Stripe-Signature')||'';
 const t=/\bt=(\d+)\b/.exec(header)?.[1];
 const sigs=[...header.matchAll(/\bv1=([a-f0-9]{64})\b/g)].map(x=>x[1]);
 if(!t||!sigs.length||Math.abs(Date.now()/1000-Number(t))>300)return null;
 const raw=await request.text();if(raw.length>256000)return null;
 const key=await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const mac=hex(new Uint8Array(await crypto.subtle.sign('HMAC',key,encoder.encode(t+'.'+raw))));
 const valid=sigs.some(s=>cmp(encoder.encode(mac),encoder.encode(s)));
 if(!valid)return null;
 try{return JSON.parse(raw)}catch{return null}
}
async function webhook(request,env){
 if(request.method!=='POST')return new Response('Method not allowed',{status:405});
 if(!env.DB||!env.STRIPE_WEBHOOK_SECRET)return new Response('Not configured',{status:503});
 const event=await verifiedStripeEvent(request,env.STRIPE_WEBHOOK_SECRET);
 if(!event)return new Response('Invalid signature',{status:400});
 if(event.livemode!==true)return new Response('Unexpected mode',{status:400});
 const accepted=new Set(['checkout.session.completed','checkout.session.async_payment_succeeded',
  'checkout.session.async_payment_failed','checkout.session.expired']);
 if(!accepted.has(event.type))return json({ok:true});
 const sess=event.data?.object;
 if(!sess?.id||sess.mode!=='payment'||!sess.client_reference_id)return new Response('Invalid session',{status:400});
 const order=await env.DB.prepare('SELECT id,sku,quantity,unit_amount_cents,payment_status,stripe_session_id FROM website_payment_orders WHERE id=?')
  .bind(sess.client_reference_id).first();
 if(!order||order.stripe_session_id!==sess.id||sess.currency!=='eur')return new Response('Unknown order',{status:400});
 const expected=order.quantity*order.unit_amount_cents+(order.sku==='book_paperback'?440:0);
 if(!Number.isSafeInteger(sess.amount_total)||sess.amount_total!==expected||sess.metadata?.order_id!==order.id||sess.metadata?.sku!==order.sku)return new Response('Order mismatch',{status:400});
 const shipping=sess.collected_information?.shipping_details||sess.shipping_details||null;
 const isPaid=(event.type==='checkout.session.completed'||event.type==='checkout.session.async_payment_succeeded')&&sess.payment_status==='paid';
 const status=isPaid?'paid':event.type==='checkout.session.async_payment_failed'?'failed':event.type==='checkout.session.expired'?'expired':'pending';
 await env.DB.batch([
  env.DB.prepare('INSERT OR IGNORE INTO website_payment_webhook_events(event_id,event_type,stripe_session_id) VALUES (?,?,?)')
   .bind(event.id,event.type,sess.id),
  env.DB.prepare("UPDATE website_payment_orders SET payment_status=CASE WHEN payment_status='paid' THEN 'paid' ELSE ? END,fulfillment_status=CASE WHEN ?='paid' AND fulfillment_status='not_started' THEN 'pending' ELSE fulfillment_status END,stripe_payment_intent_id=COALESCE(?,stripe_payment_intent_id),shipping_address_json=COALESCE(?,shipping_address_json),paid_at=CASE WHEN ?='paid' THEN COALESCE(paid_at,datetime('now')) ELSE paid_at END,updated_at=datetime('now') WHERE id=?")
   .bind(status,status,typeof sess.payment_intent==='string'?sess.payment_intent:null,shipping?JSON.stringify(shipping):null,status,order.id)
 ]);
 if(isPaid)await env.DB.prepare("INSERT OR IGNORE INTO website_payment_mail_outbox(order_id) SELECT id FROM website_payment_orders WHERE id=? AND payment_status='paid'").bind(order.id).run();
 return json({ok:true});
}
const mollieReady=env=>env.MOLLIE_ENABLED==='true'&&env.PAYMENTS_ENABLED==='true'&&env.TAX_REVIEW_CONFIRMED==='true'&&env.FULFILLMENT_READY==='true'&&env.MOLLIE_EBOOK_DELIVERY_READY==='true'&&/^live_/.test(env.MOLLIE_API_KEY||'')&&!!env.DB&&!!env.RESEND_API_KEY&&!!env.TURNSTILE_SECRET_KEY;
function mollieQuote(sku,country,qty){
 const p=Object.hasOwn(PRODUCT,sku)?PRODUCT[sku]:null;
 if(!p||!['NL','BE'].includes(country)||!Number.isInteger(qty)||qty<1||qty>p.max||(sku==='masterclass_2027_01_25'&&country!=='NL'))throw Error('Ongeldige bestelling');
 const shipping=sku==='book_paperback'?(country==='BE'?695:495):0,gross=p.cents*qty+shipping,rate=sku==='masterclass_2027_01_25'?21:9;
 return {p,shipping,gross,rate,vat:Math.round(gross*rate/(100+rate))};
}
const mollieMoney=n=>(n/100).toFixed(2);
const mollieId=id=>typeof id==='string'&&/^tr_[A-Za-z0-9]+$/.test(id);
async function mollieApi(env,path,body,key){
 const headers={Authorization:'Bearer '+env.MOLLIE_API_KEY,Accept:'application/json'};
 if(body){headers['Content-Type']='application/json';headers['Idempotency-Key']=key;}
 const r=await fetch('https://api.mollie.com/v2/payments'+path,{method:body?'POST':'GET',headers,body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(15000)});
 if(!r.ok){const e=await r.json().catch(()=>({}));const field=typeof e.field==='string'&&/^[a-zA-Z0-9_.\[\]-]{1,80}$/.test(e.field)?e.field:'unknown';console.error('MOLLIE_API_FAILURE',r.status,field);throw Error('Mollie API error '+r.status+' field '+field);}return r.json();
}
async function mollieCheckout(request,env){
 if(!mollieReady(env))return json({ok:false,error:'Betalen tijdelijk niet beschikbaar'},503);
 if(request.method!=='POST'||!ORIGINS.has(request.headers.get('Origin')||''))return json({ok:false,error:'Ongeldig verzoek'},403);
 let i;try{const raw=await request.text();if(raw.length>12000)throw Error();i=JSON.parse(raw);if(!i||typeof i!=='object'||Array.isArray(i))throw Error();}catch{return json({ok:false,error:'Ongeldig verzoek'},400);}
 const sku=truncate(i.sku,60),country=truncate(i.country,2),qty=Number(i.quantity),name=truncate(i.name,120),email=truncate(i.email,254).toLowerCase(),key=truncate(i.requestKey,36);
 let q;try{q=mollieQuote(sku,country,qty);}catch{return json({ok:false,error:'Ongeldige bestelling'},400);}
 if(i.consent!==true||i.website||name.length<2||!/^\S+@[^\s@]+\.[^\s@]+$/.test(email)||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key))return json({ok:false,error:'Controleer de gegevens'},400);
 if(sku==='masterclass_2027_01_25'&&Date.now()>=Date.parse('2027-01-25T20:00:00+01:00'))return json({ok:false,error:'Aanmelding gesloten'},409);
 let address=null;
 if(q.p.shipping){const a=i.address||{},line1=truncate(a.line1,180),postal_code=truncate(a.postal_code,12),city=truncate(a.city,100);if(!line1||!postal_code||!city)return json({ok:false,error:'Vul het verzendadres in'},400);address=JSON.stringify({name,address:{line1,postal_code,city,country}});}
 let verified=false;try{verified=await turnstile(i.turnstileToken,request,env);}catch{}if(!verified)return json({ok:false,error:'Beveiligingscontrole mislukt'},403);
 const oid=crypto.randomUUID(),token=crypto.randomUUID()+crypto.randomUUID(),origin=new URL(request.url).origin;
 try{
 await env.DB.prepare("INSERT INTO website_payment_orders(id,request_key,sku,quantity,customer_name,customer_email,unit_amount_cents,payment_provider,shipping_amount_cents,shipping_country,gross_amount_cents,vat_amount_cents,vat_rate,payment_return_token,shipping_address_json,notes) VALUES(?,?,?,?,?,?,?,'mollie',?,?,?,?,?,?,?,?)").bind(oid,key,sku,qty,name,email,q.p.cents,q.shipping,country,q.gross,q.vat,q.rate,token,address,truncate(i.note,1000)).run();
 }catch{return json({ok:false,error:'Aanvraag niet opgeslagen of eerder gebruikt. Controleer je bestelling.'},409);}
 try{
 const p=await mollieApi(env,'',{amount:{currency:'EUR',value:mollieMoney(q.gross)},description:q.p.label.slice(0,100),redirectUrl:origin+'/betaling-status.html?order='+token,webhookUrl:'https://mijnbestemd.nl/api/payments/mollie-webhook',metadata:{orderId:oid}},'bestemd-'+oid);
 if(p.mode!=='live'||!mollieId(p.id)||p.amount?.currency!=='EUR'||p.amount?.value!==mollieMoney(q.gross))throw Error('Mollie response validation');
 const u=new URL(p._links.checkout.href);if(u.protocol!=='https:'||!(u.hostname==='mollie.com'||u.hostname.endsWith('.mollie.com')))throw Error();
 await env.DB.prepare("UPDATE website_payment_orders SET mollie_payment_id=?,payment_status=CASE WHEN payment_status='created' THEN 'checkout_open' ELSE payment_status END,updated_at=datetime('now') WHERE id=? AND (mollie_payment_id IS NULL OR mollie_payment_id=?)").bind(p.id,oid,p.id).run();
 return json({ok:true,checkout:u.href});
 }catch(e){console.error('MOLLIE_CHECKOUT_FAILURE',oid,e.message);return json({ok:false,error:'Betaalpagina niet bevestigd. Controleer je bestelling voordat je opnieuw probeert.'},502);}
}
async function mollieSync(env,pid,webhook=false){
 if(!mollieId(pid)||!/^live_/.test(env.MOLLIE_API_KEY||''))throw Error();
 const p=await mollieApi(env,'/'+encodeURIComponent(pid));
 if(p.mode!=='live'||p.id!==pid||typeof p.metadata?.orderId!=='string')throw Error();
 const o=await env.DB.prepare("SELECT * FROM website_payment_orders WHERE id=? AND payment_provider='mollie'").bind(p.metadata.orderId).first();
 if(!o||(o.mollie_payment_id&&o.mollie_payment_id!==pid)||p.amount?.currency!=='EUR'||p.amount?.value!==mollieMoney(o.gross_amount_cents))throw Error();
 const status=({open:'checkout_open',pending:'pending',authorized:'pending',paid:'paid',failed:'failed',canceled:'failed',expired:'expired'})[p.status];if(!status)throw Error();
 await env.DB.batch([
 env.DB.prepare("UPDATE website_payment_orders SET mollie_payment_id=?,payment_status=CASE WHEN payment_status IN ('paid','refunded') THEN payment_status ELSE ? END,fulfillment_status=CASE WHEN ?='paid' AND fulfillment_status='not_started' THEN 'pending' ELSE fulfillment_status END,paid_at=CASE WHEN ?='paid' THEN COALESCE(paid_at,datetime('now')) ELSE paid_at END,mollie_webhook_verified_at=CASE WHEN ?=1 THEN datetime('now') ELSE mollie_webhook_verified_at END,updated_at=datetime('now') WHERE id=? AND payment_provider='mollie' AND (mollie_payment_id IS NULL OR mollie_payment_id=?)").bind(pid,status,status,status,webhook?1:0,o.id,pid),
 env.DB.prepare("INSERT OR IGNORE INTO website_payment_mail_outbox(order_id) SELECT id FROM website_payment_orders WHERE id=? AND mollie_payment_id=? AND payment_status='paid'").bind(o.id,pid)]);
}
async function mollieWebhook(request,env){
 if(request.method!=='POST')return new Response('Method not allowed',{status:405});
 try{const raw=await request.text();if(raw.length>2048)return new Response('Invalid',{status:400});const pid=new URLSearchParams(raw).get('id');if(!mollieId(pid))return new Response('Invalid',{status:400});await mollieSync(env,pid,true);return new Response('OK');}catch{return new Response('Retry',{status:503});}
}
async function mollieStatus(request,env){
 const token=new URL(request.url).searchParams.get('order')||'';
 if(!/^[a-f0-9-]{72}$/.test(token))return json({ok:false,error:'Ongeldige sessie'},400);
 const o=await env.DB.prepare("SELECT payment_status FROM website_payment_orders WHERE payment_return_token=? AND payment_provider='mollie'").bind(token).first();
 return o?json({ok:true,status:o.payment_status}):json({ok:false,error:'Sessie onbekend'},404);
}
export {mollieQuote};

async function sessionStatus(request,env){
 const url=new URL(request.url);const sid=truncate(url.searchParams.get('session_id'),120);
 if(!/^cs_(live|test)_[a-zA-Z0-9_]+$/.test(sid)||!env.DB)return json({ok:false,error:'Ongeldige sessie'},400);
 const row=await env.DB.prepare('SELECT payment_status FROM website_payment_orders WHERE stripe_session_id=?').bind(sid).first();
 if(!row)return json({ok:false,error:'Sessie onbekend'},404);
 return json({ok:true,status:row.payment_status});
}
async function flushPaymentMail(env){
 if(!env.DB||!env.RESEND_API_KEY)return;
 const rows=await env.DB.prepare("SELECT o.id,o.sku,o.quantity,o.customer_name,o.customer_email,o.unit_amount_cents,o.gross_amount_cents,m.created_at FROM website_payment_mail_outbox m JOIN website_payment_orders o ON o.id=m.order_id WHERE m.sent_at IS NULL AND o.payment_status='paid' AND m.created_at>datetime('now','-23 hours') ORDER BY m.created_at LIMIT 20").all();
 for(const o of rows.results||[]){
  const p=PRODUCT[o.sku];if(!p)continue;
  const total=(o.gross_amount_cents??(o.quantity*o.unit_amount_cents+(o.sku==='book_paperback'?440:0)))/100;
  const master=o.sku==='masterclass_2027_01_25';
  const lines=['Beste '+o.customer_name+',','','We hebben je betaling ontvangen.','',p.label,'Aantal: '+o.quantity,'Betaald: '+new Intl.NumberFormat('nl-NL',{style:'currency',currency:'EUR'}).format(total),'Referentie: '+o.id,'',master?'Masterclass: maandag 25 januari 2027 om 20.00 uur (Nederlandse tijd). De praktische informatie volgt afzonderlijk.':'We nemen je bestelling in behandeling. Je ontvangt afzonderlijk informatie over levering.','','Met vriendelijke groet,','Team BESTEMD'];
  if(o.sku==='book_paperback'&&env.WITHDRAWAL_ENABLED==='true')lines.splice(-3,0,'Je kunt je bestelling herroepen tot en met 14 dagen na de dag van ontvangst. Gebruik hiervoor onze herroepingsfunctie: https://mijnbestemd.nl/api/payments/withdrawal','');
  try{
   const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':'bestemd-payment-'+o.id},body:JSON.stringify({from:'BESTEMD <website@mijnbestemd.nl>',to:[o.customer_email],reply_to:'info@mijnbestemd.nl',subject:master?'BESTEMD | Betaling masterclass ontvangen':'BESTEMD | Betaling boek ontvangen',text:lines.join('\n')}),signal:AbortSignal.timeout(10000)});
   if(!response.ok)continue;
   const result=await response.json();if(!result.id)continue;
   await env.DB.prepare("UPDATE website_payment_mail_outbox SET sent_at=datetime('now'),provider_id=? WHERE order_id=? AND sent_at IS NULL").bind(result.id,o.id).run();
  }catch{console.error('Payment receipt pending');}
 }
}
export default {async scheduled(_event,env,ctx){ctx.waitUntil(flushPaymentMail(env));ctx.waitUntil(retryWithdrawals(env).catch(()=>console.error('Withdrawal receipt recovery failed')));},async fetch(request,env){
 const url=new URL(request.url),origin=request.headers.get('Origin')||'';
 if(!ORIGINS.has(url.origin))return json({ok:false,error:'Ongeldige host'},403);
 if(url.pathname==='/api/payments/withdrawal')return withdrawal(request,env,turnstile);
 if(url.pathname==='/api/payments/mollie-webhook')return mollieWebhook(request,env);
 if(url.pathname==='/api/payments/mollie-checkout')return mollieCheckout(request,env);
 if(url.pathname==='/api/payments/mollie-status'&&request.method==='GET')return mollieStatus(request,env);
 if(url.pathname==='/api/payments/stripe-webhook')return webhook(request,env);
 if(!ORIGINS.has(url.origin))return json({ok:false,error:'Ongeldige host'},403);
 if(url.pathname==='/api/payments/checkout')return env.MOLLIE_ENABLED==='true'?json({ok:false,error:'Vernieuw de pagina om met Mollie te betalen'},409):checkout(request,env);
 if(url.pathname==='/api/payments/status'&&request.method==='GET')return sessionStatus(request,env);
 if(url.pathname==='/api/payments/config'&&request.method==='GET'){if(env.MOLLIE_ENABLED==='true')return json({ok:true,enabled:mollieReady(env),provider:'mollie'});const pk=env.STRIPE_PUBLISHABLE_KEY||'';return json({ok:true,enabled:env.PAYMENTS_ENABLED==='true'&&env.TAX_REVIEW_CONFIRMED==='true'&&env.FULFILLMENT_READY==='true'&&!!env.RESEND_API_KEY&&/^pk_live_/.test(pk),publishableKey:pk});}
 return json({ok:false,error:'Niet gevonden'},404);
}};
