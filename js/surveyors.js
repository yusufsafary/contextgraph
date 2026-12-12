(function(){
  var vids=[].slice.call(document.querySelectorAll('video'));
  if(!vids.length)return;
  function play(v){var p=v.play();if(p&&p.catch)p.catch(function(){});}
  if('IntersectionObserver' in window){
    var io=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting)play(e.target);else e.target.pause();});},{threshold:.25});
    vids.forEach(function(v){io.observe(v);});
  }else{vids.forEach(play);}
})();
