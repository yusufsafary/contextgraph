(function(){
  var vids=[].slice.call(document.querySelectorAll('video'));
  if(!vids.length)return;
  function play(v){var p=v.play();if(p&&p.catch)p.catch(function(){});}
  if('IntersectionObserver' in window){
    var io=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting)play(e.target);else e.target.pause();});},{threshold:.25});
    vids.forEach(function(v){io.observe(v);});
  }else{vids.forEach(play);}
})();

/* Eligibility checker: snapshot hashes only, address never leaves browser. */
(function(){
  var form=document.getElementById('sv-check-form');
  if(!form||!window.SV_SNAPSHOT)return;
  var input=document.getElementById('sv-check-input');
  var box=document.getElementById('sv-check-result');
  var S=window.SV_SNAPSHOT;
  function fill(id,val){var el=document.getElementById(id);if(el)el.textContent=val;}
  fill('sv-snap-node',S.nodeHolders.toLocaleString('en-US'));
  fill('sv-snap-chainworks',S.chainworksHolders.toLocaleString('en-US'));
  fill('sv-snap-overlap',S.overlap.toLocaleString('en-US'));
  fill('sv-snap-eligible',S.eligible.toLocaleString('en-US'));
  fill('sv-snap-block','Allowlist window '+S.wlStartUtc+' to '+S.wlEndUtc+' · cap '+S.cap.toLocaleString('en-US')+' FCFS · public mint from '+S.publicStartUtc);
  var windowText=' Allowlist window '+S.wlStartUtc+' to '+S.wlEndUtc+', cap '+S.cap.toLocaleString('en-US')+' FCFS, public mint from '+S.publicStartUtc+'.';
  function show(verdict,yes,detail,addr){
    box.className='sv-result show';
    box.innerHTML='';
    var v=document.createElement('div');v.className='verdict'+(yes?' yes':'');v.textContent=verdict;
    var d=document.createElement('div');d.className='detail';d.textContent=detail;
    box.appendChild(v);box.appendChild(d);
    if(addr){var a=document.createElement('div');a.className='addr';a.textContent=addr;box.appendChild(a);}
  }
  function sha256hex(str){
    return crypto.subtle.digest('SHA-256',new TextEncoder().encode(str)).then(function(buf){
      return Array.from(new Uint8Array(buf)).map(function(b){return b.toString(16).padStart(2,'0')}).join('');
    });
  }
  form.addEventListener('submit',function(e){
    e.preventDefault();
    var addr=(input.value||'').trim().toLowerCase();
    if(!/^0x[0-9a-f]{40}$/.test(addr)){show('Address not read',false,'Enter a full BNB Chain wallet address, 0x plus 40 hex characters.',null);return;}
    sha256hex(addr).then(function(h){
      var code=S.map[h.slice(0,20)];
      if(code==='N')show('Eligible · Node seat',true,'Snapshot records a Node holding for this wallet. One free allowlist mint, 1 per wallet, first come first served within 2,222 seats, on OpenSea, BNB Chain.'+windowText,addr);
      else if(code==='C')show('Eligible · Chainworks seat',true,'Snapshot records a Chainworks holding for this wallet. One free allowlist mint, 1 per wallet, first come first served within 2,222 seats, on OpenSea, BNB Chain.'+windowText,addr);
      else if(code==='NB')show('Eligible · Node seat',true,'Snapshot records Node and Chainworks holdings for this wallet. One seat per wallet, assigned from Node holders. One free allowlist mint, first come first served within 2,222 seats, on OpenSea, BNB Chain.'+windowText,addr);
      else if(code==='CB')show('Eligible · Chainworks seat',true,'Snapshot records Node and Chainworks holdings for this wallet. One seat per wallet, assigned from Chainworks holders. One free allowlist mint, first come first served within 2,222 seats, on OpenSea, BNB Chain.'+windowText,addr);
      else if(code==='A')show('Eligible · Chainworks activity seat',true,'Allowlist records this wallet from Chainworks activity. One free allowlist mint, 1 per wallet, first come first served within 2,222 seats, on OpenSea, BNB Chain.'+windowText,addr);
      else if(code==='W')show('Eligible · Allowlist seat',true,'Allowlist records this wallet among 18,435 eligible wallets. One free allowlist mint, 1 per wallet, first come first served within 2,222 seats, on OpenSea, BNB Chain.'+windowText,addr);
      else if(code==='n'||code==='c'||code==='b')show('Holder · no seat',false,'Snapshot records a qualifying holding, yet 1,111 seats per source filled earlier in holding order. Public mint opens '+S.publicStartUtc+' at $1.50 on OpenSea, BNB Chain.'+windowText,addr);
      else show('Not eligible',false,'Snapshot records no Node or Chainworks holding for this wallet. Public mint opens '+S.publicStartUtc+' at $1.50 on OpenSea, BNB Chain.'+windowText,addr);
    }).catch(function(){show('Checker unavailable',false,'Browser could not run a local hash. Refresh and try again.',null);});
  });
})();
