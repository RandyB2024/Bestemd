/* Stripe Checkout Form SDK client — staged only, not linked by public pages. */
(()=>{'use strict';
const form=document.querySelector('#checkout-identity'),container=document.querySelector('#checkout-form'),status=document.querySelector('#checkout-status');
if(!form||!container||!status)return;
const submit=form.querySelector('button[type="submit"]');
const item=form.elements.namedItem('sku'),quantity=form.elements.namedItem('quantity');
const pk=document.querySelector('meta[name="stripe-publishable-key"]')?.content?.trim()||'';
const sitekey=document.querySelector('meta[name="bestemd-turnstile-sitekey"]')?.content?.trim()||'';
const appearance={
 theme:'stripe',labels:'auto',inputs:'spaced',
 variables:{borderRadius:'10px',colorBackground:'#ffffff',colorDanger:'#c43748',
  colorPrimary:'#0a555b',colorSuccess:'#11856e',colorText:'#103e49',
  fontFamily:'Manrope, Arial, sans-serif',fontSizeBase:'16px',spacingUnit:'4px'}
};
let challengeToken='',loading=false,widgetId=null;
function note(message){status.textContent=message}
function sync(){if(item.value==='masterclass_2027_01_25'){quantity.value='1';quantity.max='1'}else{quantity.max='20'}}
item.addEventListener('change',sync);sync();
async function prepareCaptcha(){
 if(!/^0x[0-9A-Za-z]+$/.test(sitekey)){note('Beveiligingscontrole is nog niet ingesteld.');return}
 if(!window.turnstile){
  await new Promise((resolve,reject)=>{const s=document.createElement('script');s.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';s.async=true;s.onload=resolve;s.onerror=reject;document.head.appendChild(s)});
 }
 widgetId=window.turnstile.render('#checkout-turnstile',{sitekey,theme:'light',callback:t=>{challengeToken=t},'expired-callback':()=>{challengeToken=''},'error-callback':()=>{challengeToken='';note('De beveiligingscontrole is mislukt.')}});
}
prepareCaptcha().catch(()=>note('Beveiligingscontrole kan niet worden geladen.'));
form.addEventListener('submit',async e=>{
 e.preventDefault();if(loading||!form.reportValidity())return;
 if(!/^pk_(test|live)_[A-Za-z0-9]+$/.test(pk)){note('De Stripe-sleutel voor deze omgeving ontbreekt.');return}
 if(typeof Stripe!=='function'){note('Stripe kon niet worden geladen.');return}
 if(!challengeToken){note('Voltooi eerst de beveiligingscontrole.');return}
 loading=true;submit.disabled=true;note('Beveiligde betaalpagina voorbereiden…');
 const payload=Object.fromEntries(new FormData(form).entries());
 payload.quantity=Number(payload.quantity);
 payload.consent=form.elements.namedItem('consent')?.checked===true;
 payload.requestKey=crypto.randomUUID();
 payload.turnstileToken=challengeToken;
 try{
  const response=await fetch('/api/payments/checkout',{method:'POST',headers:{'content-type':'application/json'},credentials:'same-origin',body:JSON.stringify(payload)});
  const data=await response.json();
  if(!response.ok||!data.ok||!data.client_secret)throw Error(data.error||'Betaalformulier is niet beschikbaar.');
  const stripe=Stripe(pk);
  const checkout=stripe.initCheckoutFormSdk({clientSecret:Promise.resolve(data.client_secret),appearance});
  const embeddedForm=checkout.createForm({layout:'expanded'});
  container.hidden=false;embeddedForm.mount('#checkout-form');
  const loaded=await checkout.loadActions();
  if(loaded.type!=='success')throw Error('Betaalformulier kon niet worden gestart.');
  embeddedForm.on('confirm',async event=>{
   try{
    note('Betaling veilig verwerken…');
    await loaded.actions.confirm({formConfirmEvent:event});
   }catch(error){note(error?.message||'Betaling is niet bevestigd. Controleer je betaalstatus.')}
  });
  form.hidden=true;note('');
 }catch(error){
  note(error?.message||'Betaalformulier kon niet worden geladen.');
  if(widgetId!==null&&window.turnstile){window.turnstile.reset(widgetId);challengeToken=''}
 }finally{loading=false;submit.disabled=false}
});
})();
