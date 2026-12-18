'use strict';
(()=>{
 const widget=document.querySelector('#wize-public-widget');
 if(!widget)return;
 const openBtn=widget.querySelector('[data-wize-open]'),panel=widget.querySelector('[data-wize-panel]'),closeBtn=widget.querySelector('[data-wize-close]'),form=widget.querySelector('form'),messages=widget.querySelector('[data-wize-messages]'),status=widget.querySelector('[data-wize-status]'),submit=form.querySelector('button[type=submit]'),input=form.querySelector('textarea'),turnstileBox=widget.querySelector('[data-wize-turnstile]');
 const key=document.querySelector('meta[name=bestemd-turnstile-sitekey]')?.content?.trim();
 const session=crypto.randomUUID();let token='',widgetId=null,busy=false,loaded=false;
 function msg(role,body,sources=[]){const item=document.createElement('div');item.className='wize-msg '+(role==='visitor'?'wize-msg-user':'wize-msg-bot');const p=document.createElement('p');p.textContent=body;item.append(p);if(sources.length){const links=document.createElement('div');links.className='wize-sources';const label=document.createElement('strong');label.textContent='Officiële bronnen';links.append(label);sources.forEach(source=>{if(!/^https:\/\/(www\.)?(belastingdienst\.nl|rijksoverheid\.nl|kvk\.nl|autoriteitpersoonsgegevens\.nl)\//i.test(source.url))return;const a=document.createElement('a');a.href=source.url;a.target='_blank';a.rel='noopener noreferrer';a.textContent=source.title;links.append(a)});item.append(links)}messages.append(item);messages.scrollTop=messages.scrollHeight}
 let motionTimer,closeTimer;const presence=widget.querySelector('[data-wize-presence]');function motion(state){clearTimeout(motionTimer);widget.dataset.motion=state;if(presence)presence.textContent=({enter:'Ik ben er voor je',idle:'Jouw digitale gids bij BESTEMD',thinking:'Ik denk met je mee…',answer:'Hier is mijn antwoord',error:'Verbinding niet gelukt',closing:'Tot zo!'})[state]||'Jouw digitale gids bij BESTEMD';if(state==='enter'||state==='answer')motionTimer=setTimeout(()=>{if(!busy&&!panel.hidden)motion('idle')},1200)}
 function open(){clearTimeout(closeTimer);panel.hidden=false;motion(busy?'thinking':'enter');openBtn.setAttribute('aria-expanded','true');if(!loaded){loaded=true;setupTurnstile();checkApiRoute()}input.focus()}
 function close(){clearTimeout(closeTimer);motion('closing');openBtn.setAttribute('aria-expanded','false');openBtn.focus();const finish=()=>{panel.hidden=true;motion('idle')};if(window.matchMedia('(prefers-reduced-motion: reduce)').matches)finish();else closeTimer=setTimeout(finish,490)}
 openBtn.addEventListener('click',()=>panel.hidden||widget.dataset.motion==='closing'?open():close());closeBtn.addEventListener('click',close);
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!panel.hidden)close()});
 async function checkApiRoute(){
  // A correctly routed Wize Worker returns JSON 405 to a GET on the POST-only chat endpoint.
  try{
   const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),6000);
   let response;try{response=await fetch('/api/wize/chat',{method:'GET',credentials:'omit',cache:'no-store',signal:controller.signal})}finally{clearTimeout(timer)}
   if(response.status===405&&response.headers.get('content-type')?.includes('application/json'))return;
   if(!status.textContent)status.textContent='De verbinding met Wize is nog niet beschikbaar. Stuur je vraag naar info@mijnbestemd.nl.';
  }catch{if(!status.textContent)status.textContent='Wize kan de chatservice momenteel niet bereiken. Probeer later opnieuw.'}
 }
 async function setupTurnstile(){
  if(!key){status.textContent='De beveiliging wordt nog ingesteld. Stel je vraag via info@mijnbestemd.nl.';return}
  try{
   if(!window.turnstile)await new Promise((resolve,reject)=>{const s=document.createElement('script');s.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';s.async=true;s.onload=resolve;s.onerror=reject;document.head.append(s)});
   widgetId=window.turnstile.render(turnstileBox,{sitekey:key,theme:'light',appearance:'always',callback:v=>{token=v;status.textContent=''},'expired-callback':()=>token='','error-callback':()=>{token='';status.textContent='Verificatie is niet beschikbaar.'}});
  }catch{status.textContent='De veiligheidscontrole kon niet worden geladen.'}
 }
 form.addEventListener('submit',async e=>{
  e.preventDefault();if(busy)return;
  const question=input.value.trim();if(question.length<2||question.length>900){status.textContent='Typ een vraag van maximaal 900 tekens.';return}
  if(!token){status.textContent='Rond eerst de beveiligingscontrole af.';return}
  let answered=false;busy=true;motion('thinking');submit.disabled=true;status.textContent='Wize controleert je vraag…';
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
  try{
   const response=await fetch('/api/wize/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({message:question,session,turnstileToken:token}),credentials:'omit',signal:controller.signal});
   const contentType=response.headers.get('content-type')||'';
   if(response.status===404||!contentType.includes('application/json'))throw Error('De Wize-chatservice is niet aangesloten op de website. Neem contact op via info@mijnbestemd.nl.');
   const data=await response.json();
   if(!response.ok||!data?.ok)throw Error(data?.error||'Wize is tijdelijk niet bereikbaar.');
   msg('visitor',question);msg('wize',data.answer,data.sources);answered=true;input.value='';status.textContent='';
  }catch(err){status.textContent=err.name==='AbortError'?'De verbinding duurt te lang. Probeer opnieuw of mail info@mijnbestemd.nl.':(err instanceof TypeError?'De Wize-chatservice is niet bereikbaar. Mail naar info@mijnbestemd.nl.':err.message||'Wize is momenteel niet beschikbaar. Mail info@mijnbestemd.nl.')}
  finally{clearTimeout(timer);busy=false;if(widget.dataset.motion!=='closing')motion(panel.hidden?'idle':answered?'answer':'error');submit.disabled=false;token='';if(widgetId!==null&&window.turnstile){try{window.turnstile.reset(widgetId)}catch{status.textContent='De beveiligingscontrole moet opnieuw worden geladen. Vernieuw de pagina.'}}}
 });
})();
