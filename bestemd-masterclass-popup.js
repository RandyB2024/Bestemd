/* BESTEMD masterclass: accessible, time-bound, seven-day dismissal. */
(()=>{'use strict';
const modal=document.getElementById('bem-masterclass-modal');
if(!modal)return;
const dialog=modal.querySelector('[role="dialog"]');
const close=modal.querySelector('[data-bem-close]');
const dismiss=modal.querySelector('[data-bem-dismiss]');
const register=modal.querySelector('[data-bem-register]');
const info=modal.querySelector('[data-bem-info]');
const storageKey='bestemd.masterclass.2027-01-25.dismissedUntil';
const delay=1800;
const sevenDays=7*24*60*60*1000;
let trigger=null,opened=false;
const expired=()=>Date.now()>=Date.parse('2027-01-26T00:00:00+01:00');
function getDismissal(){try{return Number(localStorage.getItem(storageKey)||0)}catch{return 0}}
function markDismissed(){try{localStorage.setItem(storageKey,String(Date.now()+sevenDays))}catch{try{sessionStorage.setItem(storageKey,'1')}catch{}}}
function dismissedThisSession(){try{return sessionStorage.getItem(storageKey)==='1'}catch{return false}}
function openModal(){
 if(opened||expired()||getDismissal()>Date.now()||dismissedThisSession()||document.visibilityState==='hidden')return;
 // Do not interrupt a deep-linked section or a visitor already interacting with Wize.
 if(location.hash||document.querySelector('[data-wize-panel]:not([hidden])'))return;
 opened=true;trigger=document.activeElement;modal.hidden=false;
 document.body.classList.add('bem-modal-open');close.focus({preventScroll:true});
}
function closeModal(save=true){if(!opened)return;opened=false;modal.hidden=true;document.body.classList.remove('bem-modal-open');if(save)markDismissed();
 if(trigger&&typeof trigger.focus==='function')trigger.focus({preventScroll:true});
}
close.addEventListener('click',()=>closeModal());
dismiss.addEventListener('click',()=>closeModal());
modal.addEventListener('mousedown',e=>{if(e.target===modal)closeModal()});
register.addEventListener('click',()=>closeModal());
info.addEventListener('click',()=>closeModal());
document.addEventListener('keydown',e=>{
 if(!opened)return;
 if(e.key==='Escape'){e.preventDefault();closeModal();return}
 if(e.key!=='Tab')return;
 const controls=[...dialog.querySelectorAll('a[href],button:not([disabled])')].filter(el=>el.offsetParent!==null);
 if(!controls.length)return;
 const first=controls[0],last=controls[controls.length-1];
 if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus()}
 else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus()}
});
window.setTimeout(openModal,delay);
})();
