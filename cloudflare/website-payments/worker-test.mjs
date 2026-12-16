// BESTEMD / Destination Known: isolated Stripe Checkout worker candidate.
// NEVER activate without tax review, D1 migration, live restricted Stripe key and webhook secret.
// No integration with existing website-intake route and no changes to legacy forms.
const ORIGINS=new Set();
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

 if(env.TAX_REVIEW_CONFIRMED!=='true')throw Error('Btw-configuratie nog niet vrijgegeven');
 if(env.FULFILLMENT_READY!=='true')throw Error('Bestelverwerking nog niet vrijgegeven');
 if(!env.STRIPE_API_KEY||!/^(rk|sk)_test_/.test(env.STRIPE_API_KEY))throw Error('Stripe test sleutel is niet ingesteld');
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
 if(request.headers.get('Origin')!==new URL(request.url).origin)return json({ok:false,error:'Ongeldige herkomst'},403);
 let input;try{const raw=await request.text();if(raw.length>12000)throw Error('too large');input=JSON.parse(raw);if(!input||typeof input!=='object'||Array.isArray(input))throw Error('invalid')}catch{return json({ok:false,error:'Ongeldig verzoek'},400)}
 const sku=truncate(input.sku,60);
 let conf;try{conf=readiness(env,sku)}catch(e){return json({ok:false,error:e.message},503)}
 const name=truncate(input.name,120),email=truncate(input.email,254).toLowerCase();
 const qty=Number(input.quantity||1),key=truncate(input.requestKey,36);
 if(input.consent!==true||name.length<2||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!Number.isInteger(qty)||qty<1||qty>conf.p.max||
  !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key))
  return json({ok:false,error:'Controleer de ingevulde gegevens'},400);
 if(input.website)return json({ok:false,error:'Ongeldige aanvraag'},400);
 let valid=true; // isolated test worker, authenticated before checkout
 if(!valid)return json({ok:false,error:'Beveiligingscontrole mislukt'},403);
 if(sku==='masterclass_2027_01_25'&&Date.now()>=Date.parse('2027-01-25T20:00:00+01:00'))return json({ok:false,error:'Aanmelden voor deze editie is gesloten'},409);
 const existing=await env.DB.prepare('SELECT * FROM website_payment_orders WHERE request_key=?').bind(key).first();
 if(existing){
  if(existing.sku!==sku||existing.customer_email!==email||existing.quantity!==qty)return json({ok:false,error:'Dit verzoek is al gebruikt'},409);
  // Embedded form secrets must not be replayed to a different browser. Start a fresh request instead.
  return json({ok:false,error:'Een eerdere aanvraag wordt nog verwerkt. Probeer opnieuw met een nieuwe aanvraag.'},409);
 }
 const country=conf.p.shipping?(input.shippingCountry||'NL'):null;
 if(conf.p.shipping&&!['NL','BE'].includes(country))return json({ok:false,error:'Kies Nederland of België'},400);
 const shippingCents=sku==='book_paperback'?(country==='BE'?695:495):0;
 const oid=crypto.randomUUID();
 await env.DB.prepare('INSERT INTO website_payment_orders (id,request_key,sku,quantity,customer_name,customer_email,unit_amount_cents,shipping_amount_cents,shipping_country) VALUES (?,?,?,?,?,?,?,?,?)')
  .bind(oid,key,sku,qty,name,email,conf.p.cents,shippingCents,country).run();
 const data={
  mode:'payment',
  'integration_identifier':'custom_embedded_web_0001',
  'client_reference_id':oid,
  'customer_email':email,
  'ui_mode':'form',
  'return_url':new URL(request.url).origin+'/?session_id={CHECKOUT_SESSION_ID}',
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
  data['shipping_address_collection[allowed_countries][0]']=country;
  data['shipping_options[0][shipping_rate_data][type]']='fixed_amount';
  data['shipping_options[0][shipping_rate_data][display_name]']=sku==='book_bundle'?'Gratis verzending':'Verzendkosten paperback';
  data['shipping_options[0][shipping_rate_data][fixed_amount][amount]']=String(shippingCents);
  data['shipping_options[0][shipping_rate_data][fixed_amount][currency]']='eur';
  data['shipping_options[0][shipping_rate_data][tax_behavior]']='inclusive';
 }
 if(sku==='masterclass_2027_01_25'&&Date.now()>=Date.parse('2027-01-25T20:00:00+01:00'))return json({ok:false,error:'Aanmelden voor deze editie is gesloten'},409);
 try{
  const session=await stripePost(env,'checkout/sessions',data,'bestemd-order-'+oid);
  if(!session.id||!session.client_secret||session.livemode!==false)throw Error('Stripe gaf geen geldige test-betaalsessie terug');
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
 if(event.livemode!==false)return new Response('Unexpected mode',{status:400});
 const accepted=new Set(['checkout.session.completed','checkout.session.async_payment_succeeded',
  'checkout.session.async_payment_failed','checkout.session.expired']);
 if(!accepted.has(event.type))return json({ok:true});
 const sess=event.data?.object;
 if(!sess?.id||sess.mode!=='payment'||!sess.client_reference_id)return new Response('Invalid session',{status:400});
 const order=await env.DB.prepare('SELECT id,sku,quantity,unit_amount_cents,payment_status,stripe_session_id,shipping_amount_cents,shipping_country FROM website_payment_orders WHERE id=?')
  .bind(sess.client_reference_id).first();
 if(!order||order.stripe_session_id!==sess.id||sess.currency!=='eur')return new Response('Unknown order',{status:400});
 const expected=order.quantity*order.unit_amount_cents+(order.shipping_amount_cents??(order.sku==='book_paperback'?440:0));
 if(!Number.isSafeInteger(sess.amount_total)||sess.amount_total!==expected||sess.metadata?.order_id!==order.id||sess.metadata?.sku!==order.sku)return new Response('Order mismatch',{status:400});
 const shipping=sess.collected_information?.shipping_details||sess.shipping_details||null;
 const isPaid=(event.type==='checkout.session.completed'||event.type==='checkout.session.async_payment_succeeded')&&sess.payment_status==='paid';
 if(isPaid&&order.shipping_country&&shipping?.address?.country!==order.shipping_country)return new Response('Shipping country mismatch',{status:400});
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
async function sessionStatus(request,env){
 const url=new URL(request.url);const sid=truncate(url.searchParams.get('session_id'),120);
 if(!/^cs_(live|test)_[a-zA-Z0-9_]+$/.test(sid)||!env.DB)return json({ok:false,error:'Ongeldige sessie'},400);
 const row=await env.DB.prepare('SELECT payment_status FROM website_payment_orders WHERE stripe_session_id=?').bind(sid).first();
 if(!row)return json({ok:false,error:'Sessie onbekend'},404);
 return json({ok:true,status:row.payment_status});
}
async function flushPaymentMail(env){
 if(!env.DB||!env.RESEND_API_KEY)return;
 const rows=await env.DB.prepare("SELECT o.id,o.sku,o.quantity,o.customer_name,o.customer_email,o.unit_amount_cents,o.shipping_amount_cents,m.created_at FROM website_payment_mail_outbox m JOIN website_payment_orders o ON o.id=m.order_id WHERE m.sent_at IS NULL AND o.payment_status='paid' AND m.created_at>datetime('now','-23 hours') ORDER BY m.created_at LIMIT 20").all();
 for(const o of rows.results||[]){
  const p=PRODUCT[o.sku];if(!p)continue;
  const total=(o.quantity*o.unit_amount_cents+(o.shipping_amount_cents??(o.sku==='book_paperback'?440:0)))/100;
  const master=o.sku==='masterclass_2027_01_25';
  const lines=['Beste '+o.customer_name+',','','We hebben je betaling ontvangen.','',p.label,'Aantal: '+o.quantity,'Betaald: '+new Intl.NumberFormat('nl-NL',{style:'currency',currency:'EUR'}).format(total),'Referentie: '+o.id,'',master?'Masterclass: maandag 25 januari 2027 om 20.00 uur (Nederlandse tijd). De praktische informatie volgt afzonderlijk.':'We nemen je bestelling in behandeling. Je ontvangt afzonderlijk informatie over levering.','','Met vriendelijke groet,','Team BESTEMD'];
  try{
   const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':'bestemd-payment-'+o.id},body:JSON.stringify({from:'BESTEMD <website@mijnbestemd.nl>',to:[o.customer_email],reply_to:'info@mijnbestemd.nl',subject:master?'BESTEMD | Betaling masterclass ontvangen':'BESTEMD | Betaling boek ontvangen',text:lines.join('\n')}),signal:AbortSignal.timeout(10000)});
   if(!response.ok)continue;
   const result=await response.json();if(!result.id)continue;
   await env.DB.prepare("UPDATE website_payment_mail_outbox SET sent_at=datetime('now'),provider_id=? WHERE order_id=? AND sent_at IS NULL").bind(result.id,o.id).run();
  }catch{console.error('Payment receipt pending');}
 }
}
export default {async fetch(request,env){
 const url=new URL(request.url),origin=request.headers.get('Origin')||'';
 if(!url.hostname.endsWith('.workers.dev')||!url.hostname.startsWith('bestemd-website-payments-test.'))return json({ok:false,error:'Test host required'},403);
 if(url.pathname==='/api/payments/stripe-webhook')return webhook(request,env);
 if(!env.TEST_ACCESS_PASSWORD||!env.STRIPE_API_KEY||!/^(rk|sk)_test_/.test(env.STRIPE_API_KEY)||!/^pk_test_/.test(env.STRIPE_PUBLISHABLE_KEY||''))return json({ok:false,error:'Test not configured'},503);
 const expected='Basic '+btoa('tester:'+env.TEST_ACCESS_PASSWORD);
 if(request.headers.get('Authorization')!==expected)return new Response('Test login required',{status:401,headers:{'WWW-Authenticate':'Basic realm="BESTEMD test"','Cache-Control':'no-store'}});
 if(url.pathname==='/')return new Response(TEST_HTML,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}});
 if(url.pathname==='/api/payments/checkout')return checkout(request,env);
 if(url.pathname==='/api/payments/status'&&request.method==='GET')return sessionStatus(request,env);
 if(url.pathname==='/api/payments/config'&&request.method==='GET'){const pk=env.STRIPE_PUBLISHABLE_KEY||'';return json({ok:true,enabled:env.PAYMENTS_ENABLED==='true'&&env.TAX_REVIEW_CONFIRMED==='true'&&env.FULFILLMENT_READY==='true'&&/^pk_test_/.test(pk),publishableKey:pk});}
 return json({ok:false,error:'Niet gevonden'},404);
}};

const TEST_HTML="<!doctype html><html lang=\"nl\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>BESTEMD Sandbox</title><style>body{font:16px system-ui;max-width:680px;margin:40px auto;padding:20px}button,select{padding:12px}#status{white-space:pre-wrap}</style><h1>BESTEMD – uitsluitend testbetalingen</h1><p>Geen echte bestelling of e-mail. Gebruik uitsluitend Stripe-testbetaalgegevens.</p><select id=\"sku\"><option value=\"book_paperback\">Paperback – kies verzendland</option><option value=\"masterclass_2027_01_25\">Masterclass €29,50</option></select> <label>Verzendland <select id=\"country\"><option value=\"NL\">Nederland €4,95 (totaal €28,94)</option><option value=\"BE\">België €6,95 (totaal €30,94)</option></select></label> <button id=\"start\">Start test</button><p id=\"status\"></p><div id=\"mount\"></div><script src=\"https://js.stripe.com/dahlia/stripe.js\"></script><script>\nconst statusEl=document.getElementById('status');const start=document.getElementById('start');const sid=new URLSearchParams(location.search).get('session_id');if(sid){start.disabled=true;const poll=async()=>{try{const r=await fetch('/api/payments/status?session_id='+encodeURIComponent(sid));const j=await r.json();statusEl.textContent='Teststatus: '+(j.status||j.error);if(!['paid','failed','expired'].includes(j.status))setTimeout(poll,3000)}catch(e){statusEl.textContent=e.message}};poll()}\nstart.onclick=async()=>{start.disabled=true;try{const cfg=await fetch('/api/payments/config').then(r=>r.json());if(!cfg.enabled)throw Error('Testconfiguratie niet gereed');const r=await fetch('/api/payments/checkout',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sku:document.getElementById('sku').value,quantity:1,shippingCountry:document.getElementById('country').value,name:'BESTEMD Test',email:'test@example.com',consent:true,requestKey:crypto.randomUUID()})});const j=await r.json();if(!j.ok)throw Error(j.error);const sdk=Stripe(cfg.publishableKey).initCheckoutFormSdk({clientSecret:Promise.resolve(j.client_secret)});const a=await sdk.loadActions();if(a.type!=='success')throw Error('SDK niet beschikbaar');const form=sdk.createForm({layout:'expanded'});form.on('confirm',async e=>{try{const result=await a.actions.confirm({formConfirmEvent:e});statusEl.textContent=result?.error?.message||'Controleer de teststatus';}catch(err){statusEl.textContent=err.message}});form.mount('#mount');statusEl.textContent='Testformulier geopend';}catch(e){statusEl.textContent=e.message;start.disabled=false}};\n</script></html>";
