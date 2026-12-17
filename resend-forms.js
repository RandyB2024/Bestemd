'use strict';
// Install this in the EXISTING website (not Office). Turnstile widget key is public.
// Set <meta name="bestemd-turnstile-sitekey" content="YOUR_WEBSITE_WIDGET_SITEKEY"> on the website.
const key=document.querySelector('meta[name="bestemd-turnstile-sitekey"]')?.content?.trim()||'';
let scriptPromise=null;
function loadWidget(){
 if(!key||key==='YOUR_WEBSITE_WIDGET_SITEKEY')return Promise.reject(new Error('Verificatie nog niet ingesteld'));
 if(window.turnstile)return Promise.resolve();
 if(!scriptPromise)scriptPromise=new Promise((resolve,reject)=>{
  const script=document.createElement('script');script.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';script.async=true;
  script.onload=resolve;script.onerror=()=>reject(new Error('Beveiligingscontrole niet beschikbaar'));document.head.append(script);
 });
 return scriptPromise;
}
// Only the two designated sales pages can switch to payment mode.
const pagePath=location.pathname.replace(/\/$/,'').replace(/\.html$/i,'');
const salesPage=pagePath==='/boek'?'book':pagePath==='/masterclass-geld'?'masterclass':null;
const paymentConfig=salesPage?fetch('/api/payments/config?v='+Date.now(),{cache:'no-store',signal:AbortSignal.timeout(10000)}).then(r=>r.ok?r.json():null).catch(()=>null):Promise.resolve(null);
let stripeLoader;
function loadStripe(){
 if(typeof window.Stripe==='function')return Promise.resolve();
 return stripeLoader||=new Promise((resolve,reject)=>{
  const s=document.createElement('script');s.src='https://js.stripe.com/dahlia/stripe.js';s.async=true;s.onload=resolve;s.onerror=()=>reject(Error('Stripe kan niet worden geladen.'));document.head.append(s);
 });
}
document.querySelectorAll('form[data-type]').forEach(form=>{
 const isSale=(salesPage==='book'&&form.dataset.type==='book')||(salesPage==='masterclass'&&form.dataset.type==='contact'&&form.elements.namedItem('message')?.value?.startsWith('AANMELDING MASTERCLASS:'));
 let payment=null,mounted=false;
 if(isSale&&salesPage==='book'){for(const input of form.querySelectorAll('[name="book_format"]')){if(input.value!=='paperback'){input.disabled=true;input.checked=false;}else input.checked=true;}}
 const paymentBlock=document.createElement('section');
 paymentBlock.hidden=true;
 const paymentStatus=document.createElement('p');paymentStatus.setAttribute('role','status');paymentStatus.setAttribute('aria-live','polite');
 const paymentMount=document.createElement('div');
 paymentBlock.append(paymentMount,paymentStatus);
 if(isSale){
  form.after(paymentBlock);
  paymentConfig.then(c=>{
   if(!c?.enabled||c.provider!=='mollie')return;
   payment=c;
   if(salesPage==='book'&&c.provider==='mollie'){for(const input of form.querySelectorAll('[name="book_format"]'))input.disabled=false;form.dataset.mollie='true';form.dispatchEvent(new Event('change',{bubbles:true}));}
   if(salesPage==='masterclass'){document.querySelectorAll('[data-payment-intro]').forEach(el=>{el.textContent='Meld je aan en betaal veilig online. Je ontvangt de praktische informatie vóór de masterclass.';});}
   submit.textContent='Verder naar betalen';
   submit.disabled=false;submit.removeAttribute('aria-disabled');
   const intro=form.querySelector('h3 + p');if(intro)intro.textContent='Vul je gegevens in en betaal veilig online.';
   const small=form.querySelector('.b-small,.mc-smallprint');if(small)small.textContent='Je ontvangt een betalingsbevestiging na ontvangst van je betaling.';
  });
 }
 let sending=false,widgetId=null,token='',requestKey=crypto.randomUUID();
 const status=form.querySelector('[role="status"]'),submit=form.querySelector('button[type="submit"]');
 if(isSale&&submit){submit.disabled=true;submit.setAttribute('aria-disabled','true');submit.textContent='Betalingen controleren…';paymentConfig.then(c=>{if(!c?.enabled||c.provider!=='mollie'){submit.textContent='Betalen tijdelijk niet beschikbaar';if(status)status.textContent='Online betalen is tijdelijk niet beschikbaar. Probeer het later opnieuw.';}});}
 const widget=document.createElement('div');widget.className='bestemd-website-turnstile';widget.style.margin='14px 0';
 submit?.insertAdjacentElement('beforebegin',widget);
 loadWidget().then(()=>{
  widgetId=window.turnstile.render(widget,{sitekey:key,appearance:'always',theme:'light',callback:value=>{token=value},'expired-callback':()=>{token=''},'error-callback':()=>{token='';if(status)status.textContent='Beveiligingscontrole kon niet worden geladen.'}});
 }).catch(()=>{if(status)status.textContent='Beveiligingscontrole niet beschikbaar. Probeer later opnieuw.'});
 form.addEventListener('submit',async event=>{
  event.preventDefault();if(sending||mounted||!form.reportValidity())return;
  if(!token){if(status)status.textContent='Bevestig eerst de Cloudflare-beveiligingscontrole.';return;}
  const data={type:form.dataset.type,consent:false,requestKey,turnstileToken:token};
  for(const [name,value]of new FormData(form))data[name]=typeof value==='string'?value.trim():value;
  data.consent=form.querySelector('[name="consent"]')?.checked===true;
  // Newsletter unsubscribe does not need marketing consent; all others maintain original consent setting.
  if(data.website)return;
  sending=true;submit.disabled=true;if(status)status.textContent='Veilig opslaan…';
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
  try{
   if(isSale&&!payment)throw Error('Online betalen is tijdelijk niet beschikbaar. Probeer later opnieuw.');
   if(isSale&&payment){
    const formats={paperback:'book_paperback',ebook:'book_ebook',bundle:'book_bundle'};
    const sku=salesPage==='masterclass'?'masterclass_2027_01_25':formats[data.book_format];
    if(!sku)throw Error('Kies een geldige uitvoering.');
    if(status)status.textContent='Beveiligd betaalformulier openen…';
    if(payment.provider==='mollie'){
     const response=await fetch('/api/payments/mollie-checkout',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sku,quantity:salesPage==='masterclass'?1:Number(data.quantity),country:salesPage==='masterclass'?'NL':data.shipping_country,name:data.name,email:data.email,consent:data.consent,website:data.website,requestKey,turnstileToken:token,address:{line1:data.address,postal_code:data.postcode,city:data.city},note:data.customer_note}),signal:controller.signal});
     const result=await response.json();if(!response.ok||!result.ok||!result.checkout)throw Error(result.error||'Betalen niet beschikbaar.');
     const u=new URL(result.checkout);if(u.protocol!=='https:'||!(u.hostname==='mollie.com'||u.hostname.endsWith('.mollie.com')))throw Error('Ongeldige betaalpagina');
     mounted=true;location.assign(u.href);return;
    }
    await loadStripe();
    const response=await fetch('/api/payments/checkout',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sku,quantity:salesPage==='masterclass'?1:Number(data.quantity),name:data.name,email:data.email,consent:data.consent,website:data.website,requestKey,turnstileToken:token}),signal:controller.signal});
    const result=await response.json();
    if(!response.ok||!result.ok||!result.client_secret)throw Error(result.error||'Betalen is niet beschikbaar.');
    const stripe=window.Stripe(payment.publishableKey);
    const checkout=stripe.initCheckoutFormSdk({clientSecret:Promise.resolve(result.client_secret),appearance:{theme:'stripe',variables:{colorPrimary:'#0a555b',borderRadius:'10px',fontFamily:'Arial, sans-serif'}}});
    const loaded=await checkout.loadActions();
    if(loaded.type!=='success')throw Error('Betaalformulier kon niet worden gestart.');
    const embedded=checkout.createForm({layout:'expanded'});
    let confirming=false;
    embedded.on('confirm',async e=>{
     if(confirming)return;confirming=true;paymentStatus.textContent='Betaling verwerken…';
     try{
      const r=await loaded.actions.confirm({formConfirmEvent:e});
      if(r?.type==='error')paymentStatus.textContent=r.error?.message||'Betaling niet bevestigd.';
      else paymentStatus.textContent='Controleer je betaalstatus. Wacht op bevestiging.';
     }catch{paymentStatus.textContent='Betaling niet bevestigd. Controleer je betaalstatus voordat je opnieuw betaalt.';}
     finally{confirming=false;}
    });
    paymentBlock.hidden=false;
    try{embedded.mount(paymentMount);}catch(e){paymentBlock.hidden=true;throw e;}
    mounted=true;form.hidden=true;form.style.display='none';paymentBlock.scrollIntoView({block:'start',behavior:'smooth'});
    return;
   }
   const response=await fetch('/api/website/intake',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'omit',body:JSON.stringify(data),signal:controller.signal});
   const result=await response.json();if(!response.ok||!result.ok)throw Error(result.error||'Ontvangst niet bevestigd');
   if(status)status.textContent=result.notice||'Je aanvraag is opgeslagen.';
   requestKey=crypto.randomUUID();form.reset();
  }catch(error){if(status)status.textContent=error.message||'Opslaan niet bevestigd. Probeer opnieuw.';}
  finally{clearTimeout(timer);sending=false;submit.disabled=mounted||(isSale&&!payment);token='';if(isSale&&payment&&!mounted)requestKey=crypto.randomUUID();if(!mounted&&widgetId!==null&&window.turnstile)window.turnstile.reset(widgetId)}
 });
});
