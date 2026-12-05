(() => {
  const controls=[];
  function closeAll(restore=false){for(const c of controls){if(c.wrap.classList.contains('open')&&restore)c.trigger.focus();c.wrap.classList.remove('open');c.trigger.setAttribute('aria-expanded','false');}}
  function enhance(sel){
    if(sel.dataset.mangaEnhanced)return;sel.dataset.mangaEnhanced='1';
    const wrap=document.createElement('div');wrap.className='manga-select';sel.before(wrap);wrap.append(sel);sel.classList.add('manga-select-native');sel.tabIndex=-1;sel.setAttribute('aria-hidden','true');
    const trigger=document.createElement('button');trigger.type='button';trigger.className='manga-select-trigger';trigger.setAttribute('aria-haspopup','listbox');trigger.setAttribute('aria-expanded','false');
    const name=sel.getAttribute('aria-label')||Array.from(sel.labels||[]).map(l=>Array.from(l.childNodes).filter(n=>n.nodeType===3).map(n=>n.textContent).join(' ').trim()).join(' ')||'选择选项';trigger.setAttribute('aria-label',name);
    const label=document.createElement('span');label.className='manga-select-label';const arrow=document.createElement('span');arrow.className='manga-select-arrow';arrow.textContent='▼';arrow.setAttribute('aria-hidden','true');trigger.append(label,arrow);
    const menu=document.createElement('div');menu.className='manga-select-menu';menu.id='manga-menu-'+sel.id;menu.setAttribute('role','listbox');menu.setAttribute('aria-label',name);trigger.setAttribute('aria-controls',menu.id);wrap.append(trigger,menu);
    const c={wrap,trigger};controls.push(c);let last='';
    function sync(){const signature=JSON.stringify([sel.selectedIndex,sel.disabled,Array.from(sel.options,o=>[o.text,o.value,o.disabled])]);if(signature===last)return;last=signature;label.textContent=sel.selectedOptions[0]?.textContent||'';trigger.disabled=sel.disabled;if(sel.disabled){wrap.classList.remove('open');trigger.setAttribute('aria-expanded','false');}menu.replaceChildren();Array.from(sel.options).forEach((opt,i)=>{const item=document.createElement('button');item.type='button';item.className='manga-select-option'+(i===sel.selectedIndex?' is-selected':'');item.setAttribute('role','option');item.setAttribute('aria-selected',String(i===sel.selectedIndex));item.disabled=opt.disabled;item.tabIndex=-1;item.textContent=opt.text;item.onclick=e=>{e.stopPropagation();sel.selectedIndex=i;sel.dispatchEvent(new Event('input',{bubbles:true}));sel.dispatchEvent(new Event('change',{bubbles:true}));sync();closeAll();trigger.focus();};menu.append(item);});}
    function open(){if(sel.disabled)return;closeAll();sync();wrap.classList.add('open');trigger.setAttribute('aria-expanded','true');(menu.querySelector('[aria-selected=true]:not(:disabled)')||menu.querySelector('button:not(:disabled)'))?.focus();}
    trigger.onclick=e=>{e.stopPropagation();wrap.classList.contains('open')?closeAll():open();};
    trigger.onkeydown=e=>{if(['ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();open();}};
    menu.onkeydown=e=>{const options=Array.from(menu.querySelectorAll('button:not(:disabled)')),i=options.indexOf(document.activeElement);let next;if(e.key==='ArrowDown')next=(i+1)%options.length;if(e.key==='ArrowUp')next=(i-1+options.length)%options.length;if(e.key==='Home')next=0;if(e.key==='End')next=options.length-1;if(next!==undefined){e.preventDefault();options[next]?.focus();}if(e.key==='Tab')closeAll();};
    wrap.addEventListener('focusout',()=>setTimeout(()=>{if(!wrap.contains(document.activeElement)){wrap.classList.remove('open');trigger.setAttribute('aria-expanded','false');}}));
    sel.addEventListener('change',sync);sel.addEventListener('input',sync);new MutationObserver(sync).observe(sel,{attributes:true,childList:true,subtree:true});c.sync=sync;sync();
  }
  function init(){document.querySelectorAll('select').forEach(enhance);document.addEventListener('click',()=>closeAll());document.addEventListener('keydown',e=>{if(e.key==='Escape')closeAll(true);});document.addEventListener('input',()=>queueMicrotask(()=>controls.forEach(c=>c.sync())));document.addEventListener('change',()=>queueMicrotask(()=>controls.forEach(c=>c.sync())));window.syncMangaSelects=()=>controls.forEach(c=>c.sync());}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
