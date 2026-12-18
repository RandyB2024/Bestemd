/* BESTEMD GA4: public site only, opt-in statistics. */
(()=>{'use strict';
const id='G-YWN8LLEP2S',disabled='ga-disable-'+id;
const allowed=new Set(['/','/index.html','/boek','/boek.html','/masterclass-geld','/masterclass-geld.html','/tarieven','/tarieven.html','/trajecten','/trajecten.html','/contact','/contact.html','/documenten','/documenten.html']);
if(!['mijnbestemd.nl','www.mijnbestemd.nl'].includes(location.hostname)||!allowed.has(location.pathname))return;
let loaded=false,granted=false,viewSent=false;
window[disabled]=true;
function sync(){
 const permitted=window.Cookiebot?.consent?.statistics===true;
 if(!permitted){window[disabled]=true;granted=false;return;}
 window[disabled]=false;granted=true;
 if(!loaded){
  loaded=true;
  window.dataLayer=window.dataLayer||[];
  window.gtag=window.gtag||function(){window.dataLayer.push(arguments)};
  window.gtag('consent','default',{analytics_storage:'denied',ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied'});
  window.gtag('consent','update',{analytics_storage:'granted',ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied'});
  window.gtag('js',new Date());
  let ref='';try{const u=new URL(document.referrer);if(['http:','https:'].includes(u.protocol))ref=u.origin+'/';}catch{}
  window.gtag('config',id,{send_page_view:false,allow_google_signals:false,allow_ad_personalization_signals:false,page_location:location.origin+location.pathname,page_referrer:ref,ignore_referrer:false});
  const tag=document.createElement('script');tag.async=true;tag.src='https://www.googletagmanager.com/gtag/js?id='+id;tag.setAttribute('data-cookieconsent','statistics');document.head.append(tag);
 }else{window.gtag('consent','update',{analytics_storage:'granted',ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied'});}
 if(granted&&!viewSent){viewSent=true;window.gtag('event','page_view',{send_to:id,page_location:location.origin+location.pathname,page_title:document.title});}
}
['CookiebotOnConsentReady','CookiebotOnAccept','CookiebotOnDecline'].forEach(event=>window.addEventListener(event,sync));sync();
})();