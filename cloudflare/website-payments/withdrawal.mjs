// BESTEMD paperback only. No order lookup, order update or refund from this route.
const path = '/api/payments/withdrawal';
const canonical = 'https://mijnbestemd.nl';
const allowed = new Set([canonical, 'https://www.mijnbestemd.nl']);
const esc = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const mailReady = env => Boolean(env.DB && env.RESEND_API_KEY);
const on = env => env.WITHDRAWAL_ENABLED === 'true' && env.WITHDRAWAL_RECEIPTS_ENABLED === 'true' && Boolean(env.DB && env.RESEND_API_KEY &&
  env.TURNSTILE_SECRET_KEY && /^[a-zA-Z0-9_-]{10,100}$/.test(env.WITHDRAWAL_TURNSTILE_SITE_KEY || ''));
const headers = {'Content-Type':'text/html;charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer',
  'X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex,nofollow',
  'Content-Security-Policy':"default-src 'none'; script-src https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; style-src 'unsafe-inline'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'"};
const alternative = '<p>Je kunt de herroeping ook naar <a href="mailto:info@mijnbestemd.nl">info@mijnbestemd.nl</a> sturen. Vermeld je naam en bestelreferentie.</p>';
function page(main,status=200,loadWidget=false) {
  return new Response(`<!doctype html><html lang="nl"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Koop ongedaan maken | BESTEMD</title>${loadWidget?'<script defer src="https://challenges.cloudflare.com/turnstile/v0/api.js"></script>':''}<style>body{margin:0;color:#153a37;background:#f8faf8;font:1rem/1.5 system-ui,sans-serif}main{max-width:40rem;margin:2rem auto;padding:0 1rem}a{color:#14504a}label{display:block;margin-top:1rem}input,button{box-sizing:border-box;font:inherit;padding:.65rem;max-width:100%}input{width:100%;margin-bottom:.75rem}button{background:#14504a;color:white;border:0;border-radius:.3rem;cursor:pointer}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:white;padding:1rem}.challenge{margin:1rem 0}</style><main><p><a href="/boek.html#bestellen">Terug naar het boek</a></p>${main}</main></html>`,{status,headers});
}
function form(env,key,fields={},message='',status=200) {
  return page(`<h1>Koop ongedaan maken</h1><p>Herroep hiermee je bestelling van de losse paperback <em>Kompas voor een rijker leven</em>. Je hebt geen account nodig en hoeft geen reden op te geven.</p>${message?'<p role="alert">'+esc(message)+'</p>':''}<form method="post" action="${path}">
  <input type="hidden" name="request_key" value="${esc(key)}">
  <label for="consumer_name">Je naam</label><input id="consumer_name" name="consumer_name" autocomplete="name" maxlength="120" value="${esc(fields.name||'')}" required>
  <label for="contract_ref">Bestelreferentie</label><input id="contract_ref" name="contract_ref" maxlength="100" value="${esc(fields.ref||'')}" aria-describedby="ref-help" required><p id="ref-help">Deze vind je in je bestelbevestiging. Heb je geen bestelreferentie? Geef een andere omschrijving waarmee we je bestelling kunnen vinden, zonder betaalgegevens.</p>
  <label for="receipt_email">E-mailadres voor de ontvangstbevestiging</label><input type="email" id="receipt_email" name="receipt_email" autocomplete="email" maxlength="254" value="${esc(fields.email||'')}" required>
  <div class="challenge cf-turnstile" data-size="compact" data-sitekey="${esc(env.WITHDRAWAL_TURNSTILE_SITE_KEY)}"></div>
  <button type="submit">Herroeping bevestigen</button></form>${alternative}<p><a href="/documenten/pdfs/privacyverklaring.pdf">Privacy</a></p>`,status,true);
}
const stamp = x => new Intl.DateTimeFormat('nl-NL',{dateStyle:'long',timeStyle:'long',timeZone:'Europe/Amsterdam'}).format(new Date(x));
function receipt(r) {
  return [
    'BESTEMD | Ontvangstbevestiging herroeping',
    'Wij hebben je verklaring ontvangen: ik herroep mijn bestelling van de losse paperback Kompas voor een rijker leven.',
    'Naam: '+r.consumer_name, 'Bestelling: '+r.contract_ref, 'Bevestiging aan: '+r.receipt_email,
    'Ingediend: '+stamp(r.submitted_at)+' (Nederlandse tijd)',
    'Indieningsreferentie: '+r.id,
    'Deze bevestiging legt de ontvangst vast. We beoordelen de bestelling en nemen contact met je op over de verdere afhandeling.',
    'Vragen? info@mijnbestemd.nl'
  ].join('\n');
}
async function sendReceipt(env,r) {
  if (r.receipt_sent_at) return true;
  const now=new Date();
  // Resend's idempotency window is 24 hours. Old failures stay in the operator queue.
  if (now.getTime()-Date.parse(r.submitted_at)>=23*3600000) return false;
  try {
    const response=await fetch('https://api.resend.com/emails',{method:'POST',
      headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':'bestemd-withdrawal-'+r.id},
      body:JSON.stringify({from:'BESTEMD <website@mijnbestemd.nl>',to:[r.receipt_email],reply_to:'info@mijnbestemd.nl',
        subject:'BESTEMD | Herroeping ontvangen',text:receipt(r)}),
      signal:AbortSignal.timeout(6000)});
    if (response.ok) {
      const result=await response.json();
      if (typeof result.id==='string' && result.id) {
        await env.DB.prepare('UPDATE website_withdrawal_declarations SET receipt_sent_at=?,receipt_provider_id=? WHERE id=? AND receipt_sent_at IS NULL')
          .bind(now.toISOString(),result.id,r.id).run();
        return true;
      }
    }
  } catch { /* declaration is already durable; do not log personal data */ }
  await env.DB.prepare('UPDATE website_withdrawal_declarations SET next_receipt_attempt_at=?,receipt_attempt_count=receipt_attempt_count+1 WHERE id=? AND receipt_sent_at IS NULL')
    .bind(new Date(now.getTime()+5*60000).toISOString(),r.id).run();
  return false;
}
export async function retryWithdrawals(env) {
  // A rollback may close intake without abandoning already accepted declarations.
  if (!mailReady(env) || env.WITHDRAWAL_RECEIPTS_ENABLED !== 'true') return;
  const now=new Date();
  const result=await env.DB.prepare('SELECT * FROM website_withdrawal_declarations WHERE receipt_sent_at IS NULL AND next_receipt_attempt_at<=? AND submitted_at>? ORDER BY submitted_at LIMIT 5')
    .bind(now.toISOString(),new Date(now.getTime()-23*3600000).toISOString()).all();
  for (const row of result.results||[]) await sendReceipt(env,row);
}
async function boundedForm(request) {
  if (!request.headers.get('Content-Type')?.toLowerCase().startsWith('application/x-www-form-urlencoded')) return null;
  const reader=request.body?.getReader();
  if (!reader) return null;
  const decoder=new TextDecoder('utf-8',{fatal:true});
  let bytes=0,text='';
  try {
    for (;;) {
      const {done,value}=await reader.read();
      if (done) break;
      bytes+=value.byteLength;
      if (bytes>8192) { await reader.cancel(); return null; }
      text+=decoder.decode(value,{stream:true});
    }
    text+=decoder.decode();
    return new URLSearchParams(text);
  } catch { return null; }
}
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const safeText = (s,max) => typeof s==='string' && s.length<=max && !/[\u0000-\u001f\u007f]/.test(s) ? s.trim() : '';
export async function withdrawal(request,env,verify) {
  if (!on(env)) return page('<h1>Koop ongedaan maken</h1><p>Dit formulier is tijdelijk niet beschikbaar.</p>'+alternative,503);
  if (request.method==='GET') return form(env,crypto.randomUUID());
  if (request.method!=='POST') return new Response(null,{status:405,headers:{Allow:'GET, POST'}});
  if (!allowed.has(request.headers.get('Origin'))) return page('<h1>Open de herroepingspagina opnieuw</h1>'+alternative,403);
  const fields=await boundedForm(request);
  if (!fields) return page('<h1>De verklaring kon niet worden gelezen</h1>'+alternative,400);
  const key=fields.get('request_key');
  const data={name:safeText(fields.get('consumer_name'),120),ref:safeText(fields.get('contract_ref'),100),
    email:safeText(fields.get('receipt_email'),254).toLowerCase()};
  if (!uuid.test(key||'') || !data.name || !data.ref || !/^\S+@[^\s@]+\.[^\s@]+$/.test(data.email))
    return form(env,uuid.test(key||'')?key:crypto.randomUUID(),data,'Vul je naam, bestelgegevens en een geldig e-mailadres in.',400);
  let verified=false;
  try { verified=await verify(fields.get('cf-turnstile-response'),request,env); } catch {}
  if (!verified) return form(env,key,data,'De beveiligingscontrole is niet bevestigd. Probeer opnieuw of stuur ons je verklaring per e-mail.',403);
  let row;
  try {
    const now=new Date().toISOString();
    await env.DB.prepare('INSERT INTO website_withdrawal_declarations (id,request_key,consumer_name,contract_ref,receipt_email,submitted_at,next_receipt_attempt_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(request_key) DO NOTHING')
      .bind(crypto.randomUUID(),key,data.name,data.ref,data.email,now,now).run();
    row=await env.DB.prepare('SELECT * FROM website_withdrawal_declarations WHERE request_key=?').bind(key).first();
  } catch {
    return form(env,key,data,'Ontvangst via dit formulier is niet bevestigd. Probeer opnieuw of stuur ons je verklaring per e-mail.',503);
  }
  if (!row || row.consumer_name!==data.name || row.contract_ref!==data.ref || row.receipt_email!==data.email)
    return form(env,crypto.randomUUID(),data,'Open een nieuwe verklaring als je de gegevens wilt wijzigen.',409);
  let didSend=false;
  try { didSend=await sendReceipt(env,row); } catch { /* keep receipt and retry */ }
  const text=receipt(row);
  return page(`<h1>Je herroeping is ontvangen</h1><p>${didSend?'Je ontvangt ook een bevestiging per e-mail.':'De e-mailbevestiging is nog niet verstuurd. Bewaar hieronder je ontvangstbevestiging; we proberen opnieuw te mailen.'}</p>
    <p><a download="bestemd-herroepingsbevestiging.txt" href="data:text/plain;charset=utf-8,${esc(encodeURIComponent(text))}">Bewaar je ontvangstbevestiging</a></p><pre>${esc(text)}</pre>`,201);
}
