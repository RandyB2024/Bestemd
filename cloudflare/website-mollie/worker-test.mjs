const HOST='bestemd-website-mollie-test';
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const idOk=s=>typeof s==='string'&&/^tr_[a-zA-Z0-9]+$/.test(s);
const money=n=>(n/100).toFixed(2);
function quote(sku,country,qty){
 if(!['NL','BE'].includes(country)||!Number.isInteger(qty)||qty<1||qty>20)throw Error('Ongeldige bestelling');
 const prices={book_paperback:2399,book_ebook:1399,book_bundle:3798,masterclass_2027_01_25:2950};
 if(!Object.hasOwn(prices,sku))throw Error('Ongeldig product');
 const master=sku==='masterclass_2027_01_25';
 if(master&&(qty!==1||country!=='NL'))throw Error('Masterclass test: uitsluitend Nederlandse afnemer');
 const shipping=sku==='book_paperback'?(country==='BE'?695:495):0,gross=prices[sku]*qty+shipping,rate=master?21:9;
 return {sku,country,qty,shipping,gross,rate,vat:Math.round(gross*rate/(100+rate))};
}
async function api(env,path,body,key){
 const headers={Authorization:'Bearer '+env.MOLLIE_API_KEY,Accept:'application/json'};
 if(body){headers['Content-Type']='application/json';headers['Idempotency-Key']=key;}
 const res=await fetch('https://api.mollie.com/v2/payments'+path,{method:body?'POST':'GET',headers,body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(15000)});
 if(!res.ok)throw Error('Mollie API: '+res.status);
 return res.json();
}
async function sync(env,pid){
 if(!idOk(pid))throw Error('Ongeldig betaal-ID');
 const p=await api(env,'/'+encodeURIComponent(pid));
 if(p.mode!=='test'||p.id!==pid||typeof p.metadata?.orderId!=='string')throw Error('Ongeldige testbetaling');
 const o=await env.DB.prepare('SELECT * FROM mollie_test_orders WHERE id=?').bind(p.metadata.orderId).first();
 if(!o||(o.mollie_id&&o.mollie_id!==pid)||p.amount?.currency!=='EUR'||p.amount?.value!==money(o.gross_cents))throw Error('Betaling komt niet overeen');
 if(!['open','pending','authorized','paid','failed','canceled','expired'].includes(p.status))throw Error('Onbekende betaalstatus');
 await env.DB.prepare("UPDATE mollie_test_orders SET mollie_id=?,status=CASE WHEN status='paid' THEN 'paid' ELSE ? END,paid_at=CASE WHEN ?='paid' THEN COALESCE(paid_at,datetime('now')) ELSE paid_at END WHERE id=? AND (mollie_id IS NULL OR mollie_id=?)").bind(pid,p.status,p.status,o.id,pid).run();
 return env.DB.prepare('SELECT sku,country,status,gross_cents,vat_cents,shipping_cents FROM mollie_test_orders WHERE id=?').bind(o.id).first();
}
export {quote};
export default {async fetch(req,env){
 const url=new URL(req.url);
 if(!url.hostname.startsWith(HOST+'.')||!url.hostname.endsWith('.workers.dev'))return json({error:'Testhost vereist'},403);
 if(!/^test_/.test(env.MOLLIE_API_KEY||'')||!env.TEST_ACCESS_PASSWORD||!env.DB)return json({error:'Testconfiguratie ontbreekt'},503);
 try{
 if(url.pathname==='/webhook'&&req.method==='POST'){
 const raw=await req.text();if(raw.length>2048)return json({error:'Te groot'},400);
 const pid=new URLSearchParams(raw).get('id');if(!idOk(pid))return json({error:'Ongeldig ID'},400);
 await sync(env,pid);return new Response('OK');
 }
 if(req.headers.get('Authorization')!=='Basic '+btoa('tester:'+env.TEST_ACCESS_PASSWORD))return new Response('Login vereist',{status:401,headers:{'WWW-Authenticate':'Basic realm="BESTEMD Mollie test"','Cache-Control':'no-store'}});
 if(url.pathname==='/'&&req.method==='GET')return new Response(HTML,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}});
 if(url.pathname==='/checkout'&&req.method==='POST'){
 if(req.headers.get('Origin')!==url.origin)return json({error:'Ongeldige herkomst'},403);
 const raw=await req.text();if(raw.length>2048)return json({error:'Te groot'},400);
 const input=JSON.parse(raw),q=quote(input.sku,input.country,input.quantity);
 const id=crypto.randomUUID();
 await env.DB.prepare('INSERT INTO mollie_test_orders(id,sku,country,quantity,gross_cents,shipping_cents,vat_cents,vat_rate) VALUES(?,?,?,?,?,?,?,?)').bind(id,q.sku,q.country,q.qty,q.gross,q.shipping,q.vat,q.rate).run();
 const p=await api(env,'',{amount:{currency:'EUR',value:money(q.gross)},description:'BESTEMD TEST '+q.sku+' '+id,redirectUrl:url.origin+'/?order='+id,webhookUrl:url.origin+'/webhook',metadata:{orderId:id}},id);
 if(p.mode!=='test'||!idOk(p.id)||p.amount?.value!==money(q.gross)||p.amount?.currency!=='EUR')throw Error('Ongeldige Mollie sessie');
 const link=new URL(p._links.checkout.href);if(link.protocol!=='https:'||!(link.hostname==='mollie.com'||link.hostname.endsWith('.mollie.com')))throw Error('Ongeldige betaallink');
 await env.DB.prepare("UPDATE mollie_test_orders SET mollie_id=?,status=CASE WHEN status='paid' THEN 'paid' ELSE 'open' END WHERE id=? AND (mollie_id IS NULL OR mollie_id=?)").bind(p.id,id,p.id).run();
 return json({checkout:link.href});
 }
 if(url.pathname==='/status'&&req.method==='GET'){
 const id=url.searchParams.get('order');if(!/^[a-f0-9-]{36}$/.test(id||''))return json({error:'Ongeldig ordernummer'},400);
 const o=await env.DB.prepare('SELECT mollie_id,status,gross_cents,vat_cents,shipping_cents FROM mollie_test_orders WHERE id=?').bind(id).first();
 if(!o)return json({error:'Onbekende bestelling'},404);
 return json(o.mollie_id?await sync(env,o.mollie_id):{status:o.status});
 }
 return json({error:'Niet gevonden'},404);
 }catch(e){return json({error:'Testverzoek mislukt: '+e.message},502);}
}};
const HTML=`<!doctype html><html lang="nl"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>BESTEMD Mollie test</title><style>body{font:16px system-ui;max-width:640px;margin:50px auto;padding:20px}select,button{padding:10px;margin:5px}pre{white-space:pre-wrap}</style><h1>BESTEMD — Mollie test</h1><p>Uitsluitend fictieve betalingen, geen e-mails of echte bestellingen.</p><select id="sku"><option value="book_paperback">Paperback</option><option value="book_ebook">E-book</option><option value="book_bundle">Paperback + e-book</option><option value="masterclass_2027_01_25">Masterclass</option></select><select id="country"><option value="NL">Nederland</option><option value="BE">België</option></select><p id="total"></p><button id="start">Testbetaling starten</button><pre id="result"></pre><script>
const sku=document.getElementById('sku'),country=document.getElementById('country'),start=document.getElementById('start'),result=document.getElementById('result'),total=document.getElementById('total');function update(){country.disabled=sku.value==='masterclass_2027_01_25';if(country.disabled)country.value='NL';total.textContent='Totaal '+(sku.value==='book_ebook'?'€13,99':sku.value==='book_bundle'?'€37,98':country.disabled?'€29,50':country.value==='BE'?'€30,94':'€28,94')}sku.onchange=country.onchange=update;update();
start.onclick=async()=>{start.disabled=true;try{const r=await fetch('/checkout',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sku:sku.value,country:country.value,quantity:1})});const j=await r.json();if(!r.ok)throw Error(j.error);location.href=j.checkout}catch(e){result.textContent=e.message;start.disabled=false}};
const order=new URLSearchParams(location.search).get('order');if(order){start.disabled=true;fetch('/status?order='+encodeURIComponent(order)).then(r=>r.json()).then(j=>{if(j.sku){sku.value=j.sku;country.value=j.country;update();sku.disabled=country.disabled=true;}result.textContent=JSON.stringify(j,null,2)}).catch(e=>{result.textContent=e.message})}
</script></html>`;
