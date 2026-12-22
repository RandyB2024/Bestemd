// Offline acceptance. Run: node cloudflare/website-payments/test-mollie-chain.mjs
// Requires Node >= 22.13. Everything uses in-memory SQLite and fake providers.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const source = process.env.BESTEMD_TEST_WORKER;
const { default: worker } = await import(source ? 'data:text/javascript,' + encodeURIComponent(source) : './worker.mjs');
const db = new DatabaseSync(':memory:');
const migrationDir = new URL('./migrations/', import.meta.url);
const migrations = process.env.BESTEMD_TEST_MIGRATIONS
  ? [process.env.BESTEMD_TEST_MIGRATIONS]
  : readdirSync(migrationDir).filter(file => file.endsWith('.sql')).sort()
    .map(file => readFileSync(new URL(file, migrationDir), 'utf8'));
db.exec('PRAGMA foreign_keys=ON');
for (const migration of migrations) db.exec(migration);
const D1 = {
  prepare(sql) {
    const statement = db.prepare(sql);
    return { bind(...args) { return {
      first: () => statement.get(...args),
      all: () => ({results: statement.all(...args)}),
      run: () => statement.run(...args)
    }; }, all: () => ({results: statement.all()}) };
  },
  async batch(statements) {
    db.exec('BEGIN');
    try {
      const result = statements.map(statement => statement.run());
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
};
const env = { DB: D1, MOLLIE_ENABLED:'true', PAYMENTS_ENABLED:'true',
  TAX_REVIEW_CONFIRMED:'true', FULFILLMENT_READY:'true', MOLLIE_EBOOK_DELIVERY_READY:'true',
  MOLLIE_API_KEY:'live_fixture_not_a_key', RESEND_API_KEY:'test_fixture_not_a_key',
  TURNSTILE_SECRET_KEY:'test_fixture_not_a_secret' };
const base = 'https://mijnbestemd.nl';
const mock = { create: 0, mail: 0, checkout: null, payStatus: 'open', wrongAmount: false, verified: true };
const originalFetch = globalThis.fetch;
globalThis.fetch = async (target, options) => {
  const url = new URL(target);
  if (url.href === 'https://challenges.cloudflare.com/turnstile/v0/siteverify')
    return Response.json({success:mock.verified,hostname:'mijnbestemd.nl'});
  if (url.href === 'https://api.mollie.com/v2/payments' && options.method === 'POST') {
    mock.create++;
    mock.checkout = JSON.parse(options.body);
    assert.deepEqual(mock.checkout.amount, {currency:'EUR',value:'28.94'});
    assert.match(options.headers['Idempotency-Key'], /^bestemd-/);
    return Response.json({mode:'live',id:'tr_fixture1',amount:mock.checkout.amount,
      _links:{checkout:{href:'https://www.mollie.com/checkout/fixture'}}});
  }
  if (url.href === 'https://api.mollie.com/v2/payments/tr_fixture1' && options.method === 'GET') {
    return Response.json({mode:'live',id:'tr_fixture1',metadata:mock.checkout.metadata,
      amount:mock.wrongAmount?{currency:'EUR',value:'0.01'}:mock.checkout.amount,status:mock.payStatus});
  }
  if (url.href === 'https://api.resend.com/emails' && options.method === 'POST') {
    mock.mail++;
    assert.equal(options.headers['Idempotency-Key'],'bestemd-payment-'+mock.checkout.metadata.orderId);
    const email = JSON.parse(options.body);
    assert.deepEqual(email.to,['fixture@example.invalid']);
    assert.equal(email.reply_to,'info@mijnbestemd.nl');
    assert.match(email.text,/betaling ontvangen/i);
    assert.match(email.text,/28,94/);
    return Response.json({id:'fixture-resend-id'});
  }
  throw Error('Unexpected mocked request: '+url.href);
};
const call = (path,options={},bindings=env) => worker.fetch(new Request(base+path, options),bindings);
const orderRow = () => db.prepare('select payment_status, fulfillment_status, gross_amount_cents, vat_amount_cents from website_payment_orders').get();
const count = name => db.prepare('select count(*) as n from '+name).get().n;
const fixture = {sku:'book_paperback',country:'NL',quantity:1,name:'BESTEMD Fictieve Test',email:'fixture@example.invalid',
  requestKey:'12609310-51a0-4b04-b3c4-ba2680e11b81',consent:true,turnstileToken:'fixture',
  address:{line1:'Testadres 12',postal_code:'0000AA',city:'Testplaats'}};
const checkout = (data=fixture,origin=base) => call('/api/payments/mollie-checkout',
  {method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(data)});
const hook = () => call('/api/payments/mollie-webhook',{method:'POST',body:'id=tr_fixture1'});
const scheduled = async () => {
  const promises=[];
  await worker.scheduled(null,env,{waitUntil:promise=>promises.push(promise)});
  await Promise.all(promises);
};
try {
  assert.deepEqual(await (await call('/api/payments/config')).json(),{ok:true,enabled:true,provider:'mollie'});
  assert.equal((await (await call('/api/payments/config',{}, {...env,PAYMENTS_ENABLED:'false'})).json()).enabled,false);
  assert.equal((await checkout(fixture,'https://example.invalid')).status,403);
  assert.equal((await checkout({...fixture,address:{}})).status,400);
  mock.verified=false;
  assert.equal((await checkout()).status,403);
  mock.verified=true;
  assert.equal(count('website_payment_orders'),0);
  assert.equal(mock.create,0);

  const started=await checkout();
  assert.equal(started.status,200,await started.clone().text());
  assert.equal((await started.json()).checkout,'https://www.mollie.com/checkout/fixture');
  assert.equal((await checkout()).status,409);
  assert.equal(mock.create,1);
  assert.equal(count('website_payment_orders'),1);
  assert.equal(orderRow().gross_amount_cents,2894);
  assert.equal(orderRow().vat_amount_cents,239);
  assert.equal(orderRow().payment_status,'checkout_open');
  const returnUrl=new URL(mock.checkout.redirectUrl);
  const status=async ()=>(await (await call('/api/payments/mollie-status'+returnUrl.search)).json()).status;
  assert.equal(await status(),'checkout_open');
  assert.equal((await call('/api/payments/mollie-status?order=fixture')).status,400);

  mock.payStatus='pending';
  assert.equal((await hook()).status,200);
  assert.equal(await status(),'pending');
  assert.equal(count('website_payment_mail_outbox'),0);
  assert.equal(count('website_payment_fulfillment_tasks'),0);
  mock.payStatus='paid';
  mock.wrongAmount=true;
  assert.equal((await hook()).status,503);
  assert.equal(await status(),'pending');
  mock.wrongAmount=false;
  assert.equal((await hook()).status,200);
  assert.equal((await hook()).status,200);
  assert.equal(await status(),'paid');
  assert.equal(orderRow().fulfillment_status,'pending');
  assert.equal(count('website_payment_mail_outbox'),1);
  assert.equal(count('website_payment_fulfillment_tasks'),1);
  assert.equal(db.prepare('select kind from website_payment_fulfillment_tasks').get().kind,'paperback');
  mock.payStatus='pending';
  assert.equal((await hook()).status,200);
  assert.equal(await status(),'paid');
  await scheduled();
  await scheduled();
  assert.equal(mock.mail,1);
  assert.equal(db.prepare('select provider_id from website_payment_mail_outbox').get().provider_id,'fixture-resend-id');
  console.log('PASS: Mollie config, input validation, checkout, webhook, amount mismatch, replay, D1 order/task, Resend outbox (all offline).');
} finally {
  globalThis.fetch=originalFetch;
  db.close();
}
