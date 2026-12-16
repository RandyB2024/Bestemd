'use strict';
// Book variant selection and inclusive-VAT estimate. No payment is collected until Stripe checkout goes live.
// Keep the choice in the existing 'message' field, which the current
// /api/website/intake book schema already persists and emails.
(()=>{
const form=document.querySelector('form[data-type="book"]');
if(!form)return;
const variants={paperback:{label:'Paperback',price:23.99,shipping:'Verzending € 4,40 per bestelling.',shippingPrice:4.40},
ebook:{label:'E-book',price:13.99,shipping:'Digitaal exemplaar; geen verzendkosten.',shippingPrice:0},
bundle:{label:'Paperback + e-book',price:37.98,shipping:'Gratis verzending.',shippingPrice:0}};
const country=form.elements.namedItem('shipping_country'),address=form.querySelector('[data-mollie-address]'),countryField=form.querySelector('[data-mollie-country]');
const format=form.querySelectorAll('input[name="book_format"]');
const amount=form.querySelector('input[name="quantity"]');
const customerNote=form.querySelector('[name="customer_note"]');
const payload=form.querySelector('input[name="message"]');
const price=document.querySelector('[data-book-total]');
const shipping=document.querySelector('[data-book-shipping]');
const euro=n=>new Intl.NumberFormat('nl-NL',{style:'currency',currency:'EUR'}).format(n);
function update(){
 const variant=form.querySelector('input[name="book_format"]:checked')?.value||'paperback',v=variants[variant];
 const qty=Math.max(1,Math.min(20,Number.parseInt(amount?.value||'1',10)||1));
 const mollie=form.dataset.mollie==='true',physical=variant!=='ebook';
 if(countryField){countryField.hidden=!mollie;country.disabled=!mollie;}
 if(address){address.hidden=!(mollie&&physical);for(const field of address.querySelectorAll('input')){field.disabled=!(mollie&&physical);field.required=mollie&&physical;}}
 const fee=variant==='paperback'&&mollie?(country.value==='BE'?6.95:4.95):v.shippingPrice;
 const goods=Math.round(v.price*100)*qty,shippingCents=Math.round(fee*100),total=(goods+shippingCents)/100;
 const note=(customerNote?.value||'').trim();
 // Backend limits message to 2000 characters. Limit note field accordingly.
 payload.value='Uitvoering: '+v.label+' | Aantal: '+qty+' | Prijs per stuk incl. btw: '+euro(v.price)+' | Verzendkosten incl. btw: '+euro(fee)+' | Totaal incl. btw en verzending: '+euro(total)+(note?'\nOpmerking: '+note:'');
 if(price)price.textContent=euro(total);
 if(shipping)shipping.textContent=variant==='paperback'&&mollie?'Verzending '+euro(fee)+' per bestelling.':v.shipping;
}
format.forEach(x=>x.addEventListener('change',update));form.addEventListener('change',update);
amount?.addEventListener('input',update);
customerNote?.addEventListener('input',update);
form.addEventListener('submit',update,{capture:true});
form.addEventListener('reset',()=>setTimeout(update,0));
update();
})();
