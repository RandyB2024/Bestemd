'use strict';
/* Reopen Cookiebot's consent dialog after a visitor clicks the settings button. */
document.addEventListener('DOMContentLoaded',()=>{
  const button=document.querySelector('[data-cookie-settings]');
  if(!button)return;
  button.addEventListener('click',()=>{
    if(window.Cookiebot&&typeof window.Cookiebot.renew==='function'){
      window.Cookiebot.renew();
    }else{
      button.setAttribute('aria-describedby','cookie-help');
      let help=document.getElementById('cookie-help');
      if(!help){
        help=document.createElement('span');
        help.id='cookie-help';
        help.setAttribute('role','status');
        help.textContent='Cookie-instellingen zijn momenteel niet beschikbaar. Probeer het later opnieuw.';
        help.style.cssText='display:block;margin-top:12px;font-size:13px;';
        button.insertAdjacentElement('afterend',help);
      }
    }
  });
});