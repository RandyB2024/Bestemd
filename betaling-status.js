(()=>{'use strict';
const status=document.querySelector('#status'),button=document.querySelector('#refresh');
const sid=new URL(location.href).searchParams.get('session_id')||'';
const order=new URL(location.href).searchParams.get('order')||'';
let busy=false,count=0,timer;
const messages={paid:'Je betaling is ontvangen. Je ontvangt een bevestiging per e-mail.',pending:'Je betaling wordt nog verwerkt. Betaal niet opnieuw.',checkout_open:'Je betaling is nog niet bevestigd. Betaal niet opnieuw zolang de status onzeker is.',created:'Je betaling is nog niet bevestigd.',failed:'De betaling is niet geslaagd.',expired:'De betaalsessie is verlopen.',refunded:'De betaling is terugbetaald.'};
async function check(){
 if(busy)return;clearTimeout(timer);
 if(!/^[a-f0-9-]{72}$/.test(order)&&!/^cs_live_[A-Za-z0-9_]+$/.test(sid)){status.textContent='Geen geldige betaalsessie gevonden.';button.disabled=true;return;}
 busy=true;button.disabled=true;
 try{
 const r=await fetch(order?'/api/payments/mollie-status?order='+encodeURIComponent(order):'/api/payments/status?session_id='+encodeURIComponent(sid),{cache:'no-store',signal:AbortSignal.timeout(8000)});
 const data=await r.json();if(!r.ok||!data.ok)throw Error();
 status.textContent=messages[data.status]||'De betaalstatus is nog onbekend. Betaal niet opnieuw.';
 if(['pending','checkout_open','created'].includes(data.status)&&++count<12)timer=setTimeout(check,5000);
 }catch{status.textContent='De betaalstatus kan nu niet worden opgehaald. Controleer later opnieuw en betaal niet dubbel.';}
 finally{busy=false;button.disabled=false;}
}
button.addEventListener('click',()=>{count=0;check();});check();
})();
