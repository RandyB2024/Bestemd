// Offline acceptance: node cloudflare/website-payments/test-withdrawal.mjs (Node 22.13+).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const source=process.env.BESTEMD_TEST_WORKER;
const {default:worker}=await import(source?'data:text/javascript,'+encodeURIComponent(source):'./worker.mjs');
const db=new DatabaseSync(':memory:');
db.exec(process.env.BESTEMD_TEST_MIGRATIONS||readFileSync(new URL('./migrations/0005_paperback_withdrawal.sql',import.meta.url),'utf8'));
const env={WITHDRAWAL_ENABLED:'true', WITHDRAWAL_RECEIPTS_ENABLED:'true', DB: {prepare(sql) {
  const statement=db.prepare(sql);
  return {bind(...args){return {run:()=>statement.run(...args),first:()=>statement.get(...args),
    all:()=>({results:statement.all(...args)})};}};
}}, RESEND_API_KEY:'synthetic', TURNSTILE_SECRET_KEY:'synthetic',WITHDRAWAL_TURNSTILE_SITE_KEY:'synthetic_widget'};
const base='https://mijnbestemd.nl';
const path='/api/payments/withdrawal';
const req=(options={},bindings=env)=>worker.fetch(new Request(base+path,options),bindings);
const key='12609310-51a0-4b04-b3c4-ba2680e11b81';
const values={request_key:key,consumer_name:'Test <Fictief>',contract_ref:'ORDER-TEST-1',
  receipt_email:'tester@example.invalid','cf-turnstile-response':'only-offline'};
const submit=(data=values,origin=base)=>req({method:'POST',
  headers:{Origin:origin,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(data)});
const row=()=>db.prepare('SELECT * FROM website_withdrawal_declarations').get();
let sends=0, capture, mailUp=false, tokenValid=true;
const originalFetch=globalThis.fetch;
globalThis.fetch=async (target,options)=>{
  if (target==='https://challenges.cloudflare.com/turnstile/v0/siteverify')
    return Response.json({success:tokenValid,hostname:'mijnbestemd.nl'});
  if (target==='https://api.resend.com/emails') {
    sends++; capture={id:options.headers['Idempotency-Key'],body:JSON.parse(options.body)};
    return mailUp ? Response.json({id:'synthetic-provider-id'}) : new Response(null,{status:503});
  }
  throw Error('Unexpected mocked request: '+target);
};
async function retry() {
  const waits=[];
  // The actual worker also runs its payment-receipt queue. Stub only that unpaid path.
  const background={...env,DB:{prepare(sql) {
    if (sql.includes('website_payment_mail_outbox')) return {all:()=>({results:[]})};
    return env.DB.prepare(sql);
  }}};
  await worker.scheduled(null,background,{waitUntil:p=>waits.push(p)});
  await Promise.all(waits);
}
try {
  assert.equal((await req({}, {...env,WITHDRAWAL_ENABLED:'false'})).status,503);
  const html=await (await req()).text();
  assert.match(html,/Herroeping bevestigen/);
  assert.match(html,/consumer_name/);
  assert.match(html,/contract_ref/);
  assert.match(html,/receipt_email/);
  assert.doesNotMatch(html,/name="reason"/);
  assert.equal((await submit(values,'https://example.invalid')).status,403);
  assert.equal((await submit({...values,receipt_email:'not-an-email'})).status,400);
  tokenValid=false;
  assert.equal((await submit()).status,403);
  tokenValid=true;
  assert.equal(row(),undefined);
  assert.equal(sends,0);

  const first=await submit();
  assert.equal(first.status,201);
  assert.equal(first.headers.get('Cache-Control'),'no-store');
  const rendered=await first.text();
  assert.match(rendered,/nog niet verstuurd/);
  assert.match(rendered,/download="bestemd-herroepingsbevestiging.txt"/);
  assert.match(rendered,/Test &lt;Fictief&gt;/);
  assert.doesNotMatch(rendered,/Test <Fictief>/);
  const stored=row();
  assert.ok(Date.parse(stored.submitted_at));
  assert.equal(stored.review_status,'pending');
  assert.equal(stored.receipt_sent_at,null);
  assert.match(capture.body.text,/Indieningsreferentie: /);
  assert.match(capture.body.text,/ORDER-TEST-1/);
  assert.match(capture.body.text,/Nederlandse tijd/);
  const sendKey=capture.id;
  assert.equal(sends,1);

  await retry();
  assert.equal(sends,1);
  db.prepare('UPDATE website_withdrawal_declarations SET next_receipt_attempt_at=?').run('2020-01-01T00:00:00.000Z');
  mailUp=true;
  const active=env.WITHDRAWAL_ENABLED; env.WITHDRAWAL_ENABLED='false';
  try { await retry(); } finally { env.WITHDRAWAL_ENABLED=active; }
  assert.equal(sends,2);
  assert.equal(capture.id,sendKey);
  assert.equal(row().receipt_provider_id,'synthetic-provider-id');
  assert.ok(row().receipt_sent_at);
  assert.equal(row().review_status,'pending');
  assert.equal((await submit()).status,201);
  assert.equal(sends,2);
  assert.equal(row().submitted_at,stored.submitted_at);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM website_withdrawal_declarations').get().n,1);
  assert.equal((await submit({...values,contract_ref:'OTHER-TEST'})).status,409);
  assert.equal(row().contract_ref,'ORDER-TEST-1');
  console.log('PASS: offline paperback withdrawal, validation, durable record and receipt, mail retry/replay, operator queue; no refund.');
} finally { globalThis.fetch=originalFetch; db.close(); }
