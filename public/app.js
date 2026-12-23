import {PLACES,EVENTS,GAMES} from './schedule.js';
{
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

const toDate=(d,t)=>{const[y,m,dd]=d.split('-').map(Number);const[h,mi]=t.split(':').map(Number);return new Date(y,m-1,dd,h,mi)};
const fmtT=t=>{let[h,m]=t.split(':').map(Number);const ap=h>=12?'PM':'AM';h=h%12||12;return h+':'+String(m).padStart(2,'0')+' '+ap};
const mapUrl=p=>'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(p.addr?p.name+', '+p.addr:p.name);

const evs=[...EVENTS.map(([d,s,e,p])=>({type:'practice',d,s,e,p,place:PLACES[p],start:toDate(d,s),end:toDate(d,e)})),
  ...GAMES.map(([d,s,e,t,loc,addr])=>({type:'game',d,s,e,title:t,place:{name:loc,addr},start:toDate(d,s),end:toDate(d,e)}))].sort((a,b)=>a.start-b.start);
const now=new Date();
const nextOf=t=>evs.find(x=>x.type===t&&x.end>now);
const nexts={game:nextOf('game'),practice:nextOf('practice')};

// Next-up cards
{
  const day0=d=>new Date(d.getFullYear(),d.getMonth(),d.getDate());
  const card=(x,label)=>{const days=Math.round((day0(x.start)-day0(now))/864e5);
    const when=days<=0?'Today':days===1?'Tomorrow':'In '+days+' days';
    return `<div class="next"><div class="cal"><small>${x.start.toLocaleDateString('en-US',{month:'short'})}</small><strong>${x.start.getDate()}</strong></div>
      <span class="count">${label} · ${when}</span>
      <h3>${esc(x.title?'Rams '+x.title:x.place.name)}</h3>
      <span class="when">${x.start.toLocaleDateString('en-US',{weekday:'long'})}, ${fmtT(x.s)} to ${fmtT(x.e)} · <a href="${mapUrl(x.place)}">Map</a></span></div>`};
  const out=[nexts.game&&card(nexts.game,'Next game'),nexts.practice&&card(nexts.practice,'Next practice')].filter(Boolean);
  document.getElementById('next').innerHTML=out.length?out.join(''):'<div class="next"><h3 style="grid-column:1/-1">That\'s a wrap on the season. Go Rams!</h3></div>';
}

// Schedule: game days vs practices
let view=GAMES.length?'game':'practice';
const filters=document.getElementById('filters');
filters.className='toggle';
const drawFilters=()=>{filters.innerHTML=[['game','Game days'],['practice','Practices']].map(([k,l])=>`<button type="button" id="v-${k}" data-k="${k}" aria-pressed="${k===view}">${l}</button>`).join('')};
const drawList=()=>{
  const rows=evs.filter(x=>x.type===view);
  const nx=nexts[view];
  document.getElementById('src').textContent='All times Pacific. '+(view==='game'?'From the league calendar.':'From the team calendar.');
  if(!rows.length){document.getElementById('list').innerHTML='<p class="empty">Game days will show here once the league posts them.</p>';return}
  const months={};
  rows.forEach(x=>{const k=x.start.toLocaleDateString('en-US',{month:'long',year:'numeric'});(months[k]=months[k]||[]).push(x)});
  document.getElementById('list').innerHTML=Object.entries(months).map(([m,xs])=>`<div class="month"><h3>${m}</h3>${xs.map(x=>{const p=x.place;
    return `<div class="ev${x.end<now?' past':''}${x===nx?' is-next':''}">
      <div class="d"><small>${x.start.toLocaleDateString('en-US',{weekday:'short'})}</small><strong>${x.start.getDate()}</strong></div>
      <div><div class="w">${x.title?'<span class="opp">'+esc(x.title)+'</span> · ':''}${fmtT(x.s)} to ${fmtT(x.e)}${x===nx?'<span class="tag">Next</span>':''}</div><div class="p">${esc(p.name)}${p.extra?' · '+esc(p.extra):''}</div></div>
      <a class="map" href="${mapUrl(p)}">Map</a></div>`}).join('')}</div>`).join('');
};
filters.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;view=b.dataset.k;drawFilters();drawList()});
drawFilters();drawList();

// ---- Players. The roster comes from the server, and only for signed-in team members.
const PLAYERS=[];
let MEMBERS={coaches:[],fixedCoaches:[],invited:[]};
let ME={ready:false,loginReady:false,signedIn:false,member:false,admin:false,type:'',email:'',chat:false,first:'',last:'',name:'',fallback:''};
// Guests may look, and play the game for the leaderboard, but not add or change anything else.
const canAdd=()=>ME.member&&ME.type!=='guest';
// Parents and players may invite guests. (Coaches use the invite list.)
const hasGuests=()=>ME.type==='parent'||ME.type==='player';
// Shown in place of the Squad and Photos until a team member signs in.
const locked=what=>{
  if(!ME.ready)return '<p class="lock-note">Loading…</p>';
  if(ME.signedIn&&!ME.member)return `<div class="lock"><h3>Almost there</h3><p>You're signed in as <b>${esc(ME.email)}</b>, but that email isn't on the team's invite list yet. Ask Coach to add it, then come back.</p><p><button type="button" class="btn" data-signout>Sign out</button></p></div>`;
  if(!ME.loginReady)return `<div class="lock"><h3>Team families only</h3><p>${what} will open here once sign-in is switched on.</p></div>`;
  return `<div class="lock"><h3>Team families only</h3><p>${what} for players and their families. Sign in with the email address you gave Coach.</p><p><button type="button" class="btn solid" data-signin>Sign in</button></p></div>`;
};
const tag=p=>p.n??(p.first[0]+p.last[0]);

// Photo placeholder: athlete silhouette with rim light, replaced by a real photo later
const portrait=(p,i)=>p.photo?`<img class="pimg" src="${esc(p.photo)}" alt="" loading="lazy">`:`<svg viewBox="35 40 130 190" aria-hidden="true">
  <defs><linearGradient id="rim${i}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#0a1a3c"/><stop offset=".75" stop-color="#0e2552"/><stop offset="1" stop-color="#2a5fb8"/></linearGradient></defs>
  <g fill="url(#rim${i})">
    <path d="M132 64c20 10 26 40 14 74c-4-22-12-40-24-52z"/>
    <path d="M30 232c6-52 36-78 70-78s64 26 70 78z"/>
    <rect x="86" y="126" width="28" height="36" rx="10"/>
    <ellipse cx="100" cy="96" rx="36" ry="43"/>
    <path d="M62 96c-4-36 16-56 40-56c26 0 42 20 38 52c-10-16-26-24-40-26c-14 4-28 14-38 30z"/>
  </g>
  <path d="M152 140c-2-16-8-30-16-42M168 230c-4-40-22-64-48-72" stroke="#f2c81e" stroke-width="2" fill="none" opacity=".55"/>
  <text x="100" y="214" text-anchor="middle" font-family="Barlow Condensed,sans-serif" font-weight="800" font-size="38" fill="#ffffff22">${esc(tag(p))}</text>
</svg>`;

const cardHtml=(p,pre='')=>{const i=pre+PLAYERS.indexOf(p);return `<a class="card" href="#player-${p.id}" aria-label="${esc(p.first+' '+p.last)}">
  <div class="face front"><span class="num">${esc(tag(p))}</span>${portrait(p,i)}
    <div class="name"><span class="first">${esc(p.first)}</span><span class="last">${esc(p.last)}</span><span class="role">${esc(p.grade)}</span></div></div></a>`};
const drawSquad=()=>{document.getElementById('squad-intro').hidden=!ME.member;document.getElementById('squad').innerHTML=ME.member?`<div class="grid">${PLAYERS.map(p=>cardHtml(p)).join('')}</div>`:locked('Player pages are')};
drawSquad();

// ---- Player pages (#player-<id>) ----
const prof=document.getElementById('profile');
const showPlayer=p=>{
  const i=PLAYERS.indexOf(p),prev=PLAYERS[(i+PLAYERS.length-1)%PLAYERS.length],nxt=PLAYERS[(i+1)%PLAYERS.length];
  const others=[...PLAYERS.slice(i+1),...PLAYERS.slice(0,i)];
  prof.innerHTML=`<header class="ph band"><div class="wrap">
      <a class="back-link" href="#players">&larr; All players</a>
      <div class="txt"><span class="bignum">${esc(tag(p))}</span>
        <h1><span class="f">${esc(p.first)}</span><span class="l">${esc(p.last)}</span></h1>
        <div class="meta">${p.n!=null?`<span><b>Number</b>${p.n}</span>`:''}<span><b>Grade</b>${esc(p.grade.replace(' grade',''))}</span>${p.nick?`<span><b>Goes by</b>${esc(p.nick)}</span>`:''}</div></div>
      <div class="fig">${portrait(p,'big'+i)}</div></div></header>
    <section class="band"><div class="wrap bio"><h2>About ${esc(p.first)}</h2><div id="bio-view"><p>${p.bio?esc(p.bio):`${esc(p.first)}'s bio is coming soon.`}</p></div>
      ${LIVE&&p.canEdit?`<div class="manage">
      <button type="button" class="quiet" id="edit-toggle" aria-expanded="false">Edit Bio</button>
      <div id="edit-panel" hidden>
        <div class="tools"><label class="btn" for="pp-file">${p.photo?'Replace photo':'Upload photo'}</label><input type="file" id="pp-file" accept="image/*" hidden>
          ${p.photo?'<button type="button" class="btn" id="pp-del">Remove photo</button>':''}<span class="status" id="pp-status" role="status"></span></div>
        <form class="edit" id="bio-form">
        <label>Goes by <small>(nickname, optional)</small><input id="f-nick" maxlength="40" value="${esc(p.nick||'')}"></label>
        <label>Bio <small>(a few sentences, up to 1,200 characters)</small><textarea id="f-bio" maxlength="1200">${esc(p.bio||'')}</textarea></label>
        ${ME.admin?`<label>Jersey number <small>(coach only)</small><input id="f-n" inputmode="numeric" maxlength="2" value="${p.n??''}"></label>
        <fieldset class="who"><legend>Who can edit this page <small>(coach only; coaches can always edit)</small></legend><div class="checks" id="f-editors">${editorChoices(p).map(e=>`<label class="check"><input type="checkbox" value="${esc(e)}"${p.editors.includes(e)?' checked':''}>${esc(e)}</label>`).join('')||'<span class="lead">Nobody else is on the invite list yet. Add people under Coach first.</span>'}</div></fieldset>`:''}
        <div class="tools"><button type="submit" class="btn solid">Save</button><button type="button" class="btn" id="bio-cancel">Cancel</button><span class="status" id="bio-status" role="status"></span></div>
        </form>
      </div></div>`:''}</div></section>
    <section class="more band"><div class="wrap">
      <div class="top"><h2>More Rams</h2><div class="btns"><button type="button" id="rail-prev" aria-label="Scroll left">&larr;</button><button type="button" id="rail-next" aria-label="Scroll right">&rarr;</button></div></div>
      <div class="rail" id="rail">${others.map(p=>cardHtml(p,'r')).join('')}</div>
      <p style="margin-top:20px"><a href="#player-${prev.id}" style="color:var(--gold);font-weight:600">&larr; ${esc(prev.first)}</a> &nbsp;·&nbsp; <a href="#player-${nxt.id}" style="color:var(--gold);font-weight:600">${esc(nxt.first)} &rarr;</a></p>
    </div></section>`;
  const rail=document.getElementById('rail');
  const step=d=>rail.scrollBy({left:d*rail.clientWidth*.8,behavior:'smooth'});
  document.getElementById('rail-prev').onclick=()=>step(-1);
  document.getElementById('rail-next').onclick=()=>step(1);
  rail.onkeydown=e=>{if(e.key==='ArrowLeft')step(-1);if(e.key==='ArrowRight')step(1)};
  document.title=p.first+' '+p.last+' · Rams';
  if(LIVE&&p.canEdit)bindPlayerTools(p);
};
// ---- Live data (only on the real site; the preview keeps samples) ----
let LIVE=false,ALBUM=[];
const $=id=>document.getElementById(id);
const say=(id,t)=>{const e=$(id);if(e)e.textContent=t};

// Shrink a photo in the browser and re-encode it as JPEG. Re-drawing drops EXIF, including GPS location.
const shrink=async(file,max)=>{
  let src;
  try{src=await createImageBitmap(file,{imageOrientation:'from-image'})}
  catch{src=await new Promise((ok,no)=>{const im=new Image();im.onload=()=>ok(im);im.onerror=()=>no(new Error('Could not read that image'));im.src=URL.createObjectURL(file)})}
  const w=src.width||src.naturalWidth,h=src.height||src.naturalHeight,k=Math.min(1,max/Math.max(w,h));
  const c=document.createElement('canvas');c.width=Math.round(w*k);c.height=Math.round(h*k);
  c.getContext('2d').drawImage(src,0,0,c.width,c.height);
  return new Promise((ok,no)=>c.toBlob(b=>b?ok(b):no(new Error('Could not convert that image')),'image/jpeg',.85));
};
const api=async(path,opt={})=>{const r=await fetch(path,{credentials:'same-origin',...opt});if(!r.ok)throw new Error((await r.text().catch(()=>''))||('Error '+r.status));return r.headers.get('content-type')?.includes('json')?r.json():r.text()};

const loadPlayers=async()=>{
  const d=await api('/api/players');
  PLAYERS.length=0;
  for(const r of d.roster){const x=d.players[r.id]||{};
    PLAYERS.push({...r,photo:x.photo||'',bio:x.bio||'',nick:x.nick||'',n:x.n??null,canEdit:x.canEdit??ME.admin,editors:x.editors||[]})}
};

// People a coach can tick as editors of a player page: everyone invited who isn't a coach or a guest.
const editorChoices=p=>[...new Set([...MEMBERS.invited.filter(x=>x.type!=='guest').map(x=>x.email).filter(e=>!MEMBERS.coaches.includes(e)),...p.editors])].sort();
const bindPlayerTools=p=>{
  const file=$('pp-file');
  if(file)file.onchange=async()=>{const f=file.files[0];if(!f)return;
    try{say('pp-status','Uploading…');const b=await shrink(f,1400);await api(`/api/players/${p.id}/photo`,{method:'PUT',headers:{'content-type':'image/jpeg'},body:b});
      await loadPlayers();drawSquad();route()}catch(e){say('pp-status',e.message)}};
  const del=$('pp-del');
  if(del)del.onclick=async()=>{try{say('pp-status','Removing…');await api(`/api/players/${p.id}/photo`,{method:'DELETE'});await loadPlayers();drawSquad();route()}catch(e){say('pp-status',e.message)}};
  const form=$('bio-form'),panel=$('edit-panel'),tog=$('edit-toggle');
  const open=v=>{panel.hidden=!v;tog.setAttribute('aria-expanded',v);tog.textContent=v?'Close':'Edit Bio';if(v)panel.scrollIntoView({block:'nearest'})};
  tog.onclick=()=>open(panel.hidden);
  $('bio-cancel').onclick=()=>open(false);
  form.onsubmit=async e=>{e.preventDefault();
    const body={bio:$('f-bio').value,nick:$('f-nick').value};
    if(ME.admin){body.n=$('f-n').value.trim()===''?null:$('f-n').value.trim();body.editors=[...$('f-editors').querySelectorAll('input:checked')].map(c=>c.value)}
    try{say('bio-status','Saving…');await api(`/api/players/${p.id}`,{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
      await loadPlayers();drawSquad();if(ME.admin)drawInvites(MEMBERS);route()}catch(err){say('bio-status',err.message)}};
};

// Album
const drawAlbum=()=>{
  $('album-tools').hidden=$('album-tip').hidden=!canAdd();
  if(!ME.member){$('photo-note').textContent='Winter 2027 season';$('gallery').innerHTML=locked('Team photos are');return}
  $('photo-note').textContent=`Winter 2027 season · ${ALBUM.length} photo${ALBUM.length===1?'':'s'}`;
  $('gallery').innerHTML=ALBUM.length?ALBUM.map((a,i)=>`<button type="button" class="ph-tile" data-i="${i}" aria-label="Open photo ${i+1}"><img src="/photos/${esc(a.key)}" alt="" loading="lazy"></button>`).join('')
    :`<p class="empty-photos">No photos yet.${canAdd()?' Be the first to add some.':''}</p>`;
};
const loadAlbum=async()=>{ALBUM=await api('/api/photos');drawAlbum()};
$('album-file').onchange=async e=>{
  const files=[...e.target.files];e.target.value='';let done=0,failed=0;
  for(const f of files){say('album-status',`Uploading ${done+failed+1} of ${files.length}…`);
    try{const b=await shrink(f,2000);await api('/api/photos',{method:'POST',headers:{'content-type':'image/jpeg'},body:b});done++}catch{failed++}}
  say('album-status',`Added ${done} photo${done===1?'':'s'}${failed?`, ${failed} failed`:''}.`);
  await loadAlbum();
};

// Lightbox
let lbI=0;
const lbShow=i=>{lbI=(i+ALBUM.length)%ALBUM.length;const a=ALBUM[lbI];$('lb-img').src='/photos/'+a.key;$('lb-count').textContent=`${lbI+1} of ${ALBUM.length}`;$('lb-del').hidden=!(ME.admin||(a.mine&&canAdd()));$('lb').hidden=false;$('lb-close').focus()};
const lbClose=()=>{$('lb').hidden=true};
$('gallery').addEventListener('click',e=>{const t=e.target.closest('.ph-tile');if(t)lbShow(+t.dataset.i)});
$('lb-close').onclick=lbClose;$('lb-prev').onclick=()=>lbShow(lbI-1);$('lb-next').onclick=()=>lbShow(lbI+1);
$('lb-del').onclick=async()=>{const a=ALBUM[lbI];try{await api('/api/photos/'+a.key,{method:'DELETE'});lbClose();await loadAlbum()}catch(err){$('lb-count').textContent=err.message}};
addEventListener('keydown',e=>{if($('lb').hidden)return;if(e.key==='Escape')lbClose();if(e.key==='ArrowLeft')lbShow(lbI-1);if(e.key==='ArrowRight')lbShow(lbI+1)});

const mains=[...document.querySelectorAll('.main')];
const route=()=>{
  const m=/^#player-([a-z0-9-]+)$/.exec(location.hash),p=m&&PLAYERS.find(x=>x.id===m[1]);
  if(p){showPlayer(p);mains.forEach(x=>x.hidden=true);prof.hidden=false;window.scrollTo(0,0);return}
  prof.hidden=true;prof.innerHTML='';mains.forEach(x=>x.hidden=false);$('admin').hidden=!ME.admin;$('guests').hidden=!hasGuests();document.title='Rams team site';
  const t=location.hash&&document.getElementById(m?'players':location.hash.slice(1));if(t)t.scrollIntoView();
};
addEventListener('hashchange',route);route();

// ---- Who is here? Sign-in state, then the members-only parts ----
const drawAccount=()=>{
  $('account').innerHTML=ME.signedIn?'<button type="button" data-signout>Sign out</button>':ME.loginReady?'<button type="button" data-signin>Sign in</button>':'';
  $('foot-note').textContent=ME.signedIn?`Signed in as ${ME.email}. The squad and photos are for team families only.`:'The schedule is open to everyone. The squad and photos are for team families, after sign-in.';
  $('admin').hidden=!ME.admin;$('nav-coach').hidden=!ME.admin;
  $('guests').hidden=$('nav-guests').hidden=!hasGuests();
  // The game (play.html) is for everyone. Everyone signed in and on the team's list, guests too, plays with the squad and gets on the leaderboard.
  if(ME.member)$('drive-who').textContent='You play with our own squad, and your results go on the team leaderboard.';
  drawYou();
};
// ---- Your name on the leaderboard. Optional, and for everyone who is signed in and on the team's list. ----
// Without one the board shows a player's roster name, or the part of the email address before the @.
const drawYou=()=>{const el=$('board-you');el.hidden=!ME.member;
  if(ME.member)el.innerHTML=`On the leaderboard you are <b>${esc(ME.name)}</b>. <button type="button" class="lb-more" data-name>${ME.first||ME.last?'Change your name':'Add your name'}</button>`};
const nameDialog=$('name-dialog');
const openName=()=>{if(!ME.member)return;
  $('name-first').value=ME.first;$('name-last').value=ME.last;
  $('name-hint').textContent=`Leave both empty and the leaderboard shows ${ME.fallback}.`;
  say('name-status','');nameDialog.showModal();$('name-first').focus()};
$('name-close').onclick=()=>nameDialog.close();
let nameBusy=false;
$('name-form').onsubmit=async e=>{e.preventDefault();if(nameBusy)return;
  nameBusy=true;say('name-status','Saving…');
  try{ME={...ME,...await api('/api/me',{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify({first:$('name-first').value,last:$('name-last').value})})};
    nameDialog.close();drawYou();loadBoard()}
  catch(err){say('name-status',err.message)}
  nameBusy=false};
// The game page links here ("/#your-name") to change the name.
const nameFromHash=()=>{if(location.hash!=='#your-name')return;history.replaceState(null,'','#drive');$('drive').scrollIntoView();openName()};
addEventListener('hashchange',nameFromHash);
// ---- The game's leaderboard. Signed-in team members get names; everyone else gets the numbers only. ----
let BOARD=null,BSORT='wins',BALL=false;
const BTOP=5; // the home page shows this many rows until asked for all of them
const drawBoard=()=>{
  const el=$('board'),named=BOARD&&BOARD.names!==false;
  $('board-sort').hidden=!(BOARD&&BOARD.board.length>1);
  if(!BOARD){el.innerHTML='<p class="lb-note">The leaderboard could not be loaded.</p>';return}
  if(!BOARD.board.length){el.innerHTML='<p class="lb-note">Nobody has finished a game yet. Be the first.</p>';return}
  const all=BSORT==='points'?[...BOARD.board].sort((a,b)=>b.pf-a.pf||b.td-a.td||b.w-a.w):BOARD.board;
  // Top rows only, and your own row under them if it is further down.
  const rows=all.map((r,i)=>({...r,place:i+1})).filter(r=>BALL||r.place<=BTOP||r.you);
  const big=k=>BSORT===k?'b':'span';
  el.innerHTML=`<table class="lb-table"><thead><tr><th></th><th>Player</th><th>W-L</th><th>Points</th><th>TDs</th></tr></thead><tbody>${rows.map(r=>
    `<tr${r.you?' class="you"':''}><td>${r.place}</td><td>${named?esc(r.name)+(r.you?'<i>you</i>':''):'<span class="hid">Rams player</span>'}</td><td><${big('wins')}>${r.w}-${r.l}${r.t?'-'+r.t:''}</${big('wins')}></td><td><${big('points')}>${r.pf}</${big('points')}></td><td>${r.td}</td></tr>`).join('')}</tbody></table>
    ${all.length>BTOP?`<button type="button" class="lb-more" id="board-more" aria-expanded="${BALL}">${BALL?'Show the top '+BTOP:'Show all '+all.length}</button>`:''}
    <p class="lb-note">${BSORT==='points'?'Most points scored first.':'Most wins first, then points difference.'} ${named?'Only people signed in to the team site see the names.':'Names are shown to signed-in team families only, and only their results count.'}</p>`;
};
$('board-sort').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;BSORT=b.dataset.sort;for(const x of $('board-sort').children)x.setAttribute('aria-pressed',x===b);drawBoard()});
$('board').addEventListener('click',e=>{if(e.target.closest('#board-more')){BALL=!BALL;drawBoard()}});
const loadBoard=async()=>{try{BOARD=await api(ME.member?'/api/game':'/api/board')}catch{BOARD=null}drawBoard()};

const start=async()=>{
  try{ME={...ME,...await api('/api/me')}}catch{}
  ME.ready=true;drawAccount();
  if(ME.member){try{await loadPlayers();LIVE=true;await loadAlbum()}catch{}}
  if(ME.admin){await loadInvites();drawRoster()}
  if(hasGuests())loadGuests();
  drawSquad();drawAlbum();route();
  loadBoard();
  initChat();
  // Sent here from the game page to sign in: open the dialog, or go straight back if already in.
  if(location.hash==='#play-signin'){if(ME.member)location.replace('/play');else if(!ME.signedIn&&ME.loginReady)openSignin()}
  nameFromHash();
};

// ---- Sign in: email address, then the code we email. No passwords. ----
const signin=$('signin');
const authPost=async(path,body)=>{
  const r=await fetch(path,{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  const d=await r.json().catch(()=>({}));
  if(!r.ok&&!d.error)d.error='Something went wrong. Please try again.';
  return d;
};
const signinStep=(step,note='')=>{
  $('signin-email-form').hidden=step!=='email';$('signin-code-form').hidden=step!=='code';
  say('signin-status',note);
  (step==='email'?$('signin-email'):$('signin-code')).focus();
};
const openSignin=()=>{$('signin-code').value='';signin.showModal();signinStep('email')};
document.addEventListener('click',async e=>{
  if(e.target.closest('[data-signin]'))openSignin();
  if(e.target.closest('[data-name]'))openName();
  if(e.target.closest('[data-signout]')){await authPost('/auth/logout',{});location.reload()}
});
$('signin-close').onclick=()=>signin.close();
$('signin-back').onclick=()=>signinStep('email');
let signinBusy=false;
$('signin-email-form').onsubmit=async e=>{e.preventDefault();if(signinBusy)return;
  signinBusy=true;say('signin-status','Sending…');
  const d=await authPost('/auth/start',{email:$('signin-email').value}).catch(()=>({error:'No connection. Please try again.'}));
  signinBusy=false;
  if(d.error){say('signin-status',d.error);return}
  $('signin-to').textContent=$('signin-email').value.trim();$('signin-code').value='';signinStep('code',d.message||'');
};
$('signin-code-form').onsubmit=async e=>{e.preventDefault();if(signinBusy)return;
  signinBusy=true;say('signin-status','Checking…');
  const d=await authPost('/auth/verify',{code:$('signin-code').value}).catch(()=>({error:'No connection. Please try again.'}));
  signinBusy=false;
  if(d.signedIn){say('signin-status','You\'re in!');if(location.hash==='#play-signin')location.replace('/play');else location.reload();return}
  if(d.again){$('signin-code').value='';signinStep('code',d.message);return}
  if(d.restart){signinStep('email',d.error);return}
  say('signin-status',d.error||'');$('signin-code').select();
};

// ---- Invite list (coach only) ----
// One row per person: email, user type, and the players whose pages they may edit.
// Coach: everything. Parent and Player: may add photos and invite guests. Guest: may look, nothing else.
const TYPES=[['coach','Coach'],['parent','Parent'],['player','Player'],['guest','Guest']];
const shortName=p=>p.first+(p.last?' '+p.last[0]+'.':'');
const pickLabel=ids=>{const n=PLAYERS.filter(p=>ids.includes(p.id));return n.length?`Can edit: ${n.length>2?n.length+' players':n.map(shortName).join(', ')}`:'Can edit: nobody'};
const personRow=(x={})=>{
  const type=x.type||'parent',me=x.email===ME.email,fixed=MEMBERS.fixedCoaches.includes(x.email),ids=(x.players||[]).filter(id=>PLAYERS.some(p=>p.id===id));
  return `<div class="row" data-players="${esc(ids.join(','))}"><input type="email" aria-label="Email address" placeholder="Email address" maxlength="254" autocomplete="off" spellcheck="false" value="${esc(x.email||'')}"${me?' readonly':''}>
    <select data-type aria-label="User type"${me||fixed?' disabled':''}>${TYPES.map(([k,l])=>`<option value="${k}"${k===type?' selected':''}>${l}</option>`).join('')}</select>
    <button type="button" class="pick" data-pick aria-haspopup="dialog"></button>
    ${me?'<span></span>':'<button type="button" data-drop>Remove</button>'}
    ${x.host?`<small class="host" data-host>Guest of ${esc(x.host)}</small>`:''}</div>`;
};
const rowPlayers=r=>r.dataset.players?r.dataset.players.split(','):[];
const rowType=r=>r.querySelector('[data-type]').value;
// A coach can edit every page and a guest none, so the picker is switched off on their rows.
const syncPick=r=>{const b=r.querySelector('[data-pick]'),type=rowType(r),ids=rowPlayers(r),off=type==='coach'||type==='guest',host=r.querySelector('[data-host]');
  b.disabled=off;b.textContent=type==='coach'?'Can edit: everyone':type==='guest'?'View only':pickLabel(ids);b.classList.toggle('on',!off&&ids.length>0);
  if(host)host.hidden=type!=='guest'};
$('invite-rows').addEventListener('change',e=>{if(e.target.matches('[data-type]'))syncPick(e.target.closest('.row'))});
// Pop-up: tick the players whose pages this person may edit.
const picker=$('picker');let pickRow=null;
const openPicker=r=>{pickRow=r;const ids=rowPlayers(r);
  $('picker-for').textContent=r.querySelector('input[type=email]').value.trim()||'New person';
  $('picker-list').innerHTML=PLAYERS.map(p=>`<label class="check"><input type="checkbox" value="${esc(p.id)}"${ids.includes(p.id)?' checked':''}>${esc(p.first+' '+p.last)}</label>`).join('')||'<span class="lead">Add players to the roster first.</span>';
  picker.showModal()};
$('picker-cancel').onclick=()=>picker.close();
$('picker-done').onclick=()=>{const ids=[...$('picker-list').querySelectorAll('input:checked')].map(c=>c.value);
  pickRow.dataset.players=ids.join(',');syncPick(pickRow);
  picker.close();say('invite-status','Press Save invite list to keep this change.')};
const drawInvites=d=>{
  MEMBERS=d;
  const info=new Map(d.invited.map(x=>[x.email,x]));
  const all=[...new Set([...d.coaches,...d.invited.map(x=>x.email)])];
  // Coaches first, then everyone else by address, each person's guests right under them.
  const hostOf=e=>{const h=!d.coaches.includes(e)&&(info.get(e)||{}).host;return h&&all.includes(h)?h:''};
  const emails=all.filter(e=>!hostOf(e)).flatMap(e=>[e,...all.filter(g=>hostOf(g)===e)]);
  $('invite-rows').innerHTML=emails.map(email=>{const coach=d.coaches.includes(email),x=info.get(email)||{};
    return personRow({email,type:coach?'coach':x.type,host:coach?'':x.host,players:PLAYERS.filter(p=>p.editors.includes(email)).map(p=>p.id)})}).join('');
  [...$('invite-rows').children].forEach(syncPick);
};
const loadInvites=async()=>{try{drawInvites(await api('/api/members'))}catch(e){say('invite-status',e.message)}};
$('invite-add').onclick=()=>{$('invite-rows').insertAdjacentHTML('beforeend',personRow());const r=$('invite-rows').lastElementChild;syncPick(r);r.querySelector('input').focus()};
$('invite-rows').addEventListener('click',e=>{const k=e.target.closest('[data-pick]');if(k){openPicker(k.closest('.row'));return}
  const b=e.target.closest('[data-drop]');if(!b)return;b.closest('.row').remove();say('invite-status','Press Save invite list to keep this change.')});
$('invite-form').onsubmit=async e=>{e.preventDefault();
  const people=[...$('invite-rows').children].map(r=>{const type=rowType(r);return {email:r.querySelector('input[type=email]').value.trim().toLowerCase(),type,
    players:type==='guest'?[]:rowPlayers(r)}}).filter(x=>x.email);
  const bad=people.find(x=>!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x.email));
  if(bad){say('invite-status',`"${bad.email}" doesn't look like an email address.`);return}
  try{say('invite-status','Saving…');
    // "seen" tells the server which addresses this page knew about, so a guest someone added meanwhile isn't dropped and someone removed meanwhile doesn't come back.
    const d=await api('/api/members',{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify({people,seen:[...MEMBERS.coaches,...MEMBERS.invited.map(x=>x.email)]})});
    const had=PLAYERS.map(p=>p.email||'').join();
    await loadPlayers();drawInvites(d);
    // A player's email that came off the list is cleared on the roster too.
    if(PLAYERS.map(p=>p.email||'').join()!==had)drawRoster();
    say('invite-status',`Saved. ${d.invited.length} on the list. New people can sign in now.${(d.stale||[]).length?` Left off, because they were removed while this page was open: ${d.stale.join(', ')}. Add them again if you want them back.`:''}`)}
  catch(err){say('invite-status',err.message)}};

// ---- Your guests (parents and players) ----
// A parent or a player can let someone look at the Squad and Photos, for example a grandparent. Changes save at once.
const drawGuests=d=>{
  $('guest-list').innerHTML=d.guests.length?d.guests.map(g=>`<li><span>${esc(g.email)}</span><button type="button" class="quiet" data-guest="${esc(g.email)}">Remove</button></li>`).join(''):'<li>No guests yet.</li>';
  $('guest-count').textContent=`${d.guests.length} of ${d.max}`;
};
const loadGuests=async()=>{try{drawGuests(await api('/api/guests'))}catch(e){say('guest-status',e.message)}};
const guestCall=(method,email)=>api('/api/guests',{method,headers:{'content-type':'application/json'},body:JSON.stringify({email})});
$('guest-form').onsubmit=async e=>{e.preventDefault();
  const email=$('guest-email').value.trim().toLowerCase();
  if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)){say('guest-status','Please type their email address.');return}
  try{say('guest-status','Saving…');drawGuests(await guestCall('POST',email));$('guest-email').value='';say('guest-status',`Added. ${email} can sign in now.`)}
  catch(err){say('guest-status',err.message)}};
$('guest-list').addEventListener('click',async e=>{const b=e.target.closest('[data-guest]');if(!b)return;
  b.disabled=true;try{drawGuests(await guestCall('DELETE',b.dataset.guest));say('guest-status',`Removed ${b.dataset.guest}.`)}catch(err){b.disabled=false;say('guest-status',err.message)}});

// ---- Roster (coach only) ----
// One row per player: names, grade (the team is 6th to 8th grade) and, if she has one, her own email address.
const GRADES=['6th grade','7th grade','8th grade'];
const gradeDigit=v=>(/[678]/.exec(v||'')||[])[0];
const rosterRow=(p={})=>`<div class="row" data-id="${esc(p.id||'')}" data-was="${esc(p.email||'')}"><input data-f="first" aria-label="First name" placeholder="First name" maxlength="40" value="${esc(p.first||'')}"><input data-f="last" aria-label="Last name" placeholder="Last name" maxlength="40" value="${esc(p.last||'')}"><select data-f="grade" aria-label="Grade"><option value="">Grade</option>${GRADES.map(g=>`<option${g[0]===gradeDigit(p.grade)?' selected':''}>${g}</option>`).join('')}</select><input data-f="email" type="email" aria-label="Player's email address (optional)" placeholder="Player's email (optional)" maxlength="254" autocomplete="off" spellcheck="false" value="${esc(p.email||'')}"><button type="button" data-drop>Remove</button></div>`;
const drawRoster=()=>{$('roster-rows').innerHTML=PLAYERS.map(rosterRow).join('')};
$('roster-add').onclick=()=>{$('roster-rows').insertAdjacentHTML('beforeend',rosterRow());$('roster-rows').lastElementChild.querySelector('input').focus()};
$('roster-rows').addEventListener('click',e=>{const b=e.target.closest('[data-drop]');if(!b)return;b.closest('.row').remove();say('roster-status','Press Save roster to keep this change.')});
$('roster-form').onsubmit=async e=>{e.preventDefault();
  const val=(r,f)=>r.querySelector(`[data-f=${f}]`).value.trim();
  const players=[...$('roster-rows').children].map(r=>({id:r.dataset.id,first:val(r,'first'),last:val(r,'last'),grade:val(r,'grade'),email:val(r,'email').toLowerCase(),was:r.dataset.was})).filter(p=>p.first||p.last);
  const bad=players.find(p=>p.email&&!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(p.email));
  if(bad){say('roster-status',`"${bad.email}" doesn't look like an email address.`);return}
  try{say('roster-status','Saving…');
    const d=await api('/api/roster',{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify({players})});
    await loadPlayers();drawSquad();drawRoster();await loadInvites();
    const n=(d.invited||[]).length,gone=(d.uninvited||[]).length;
    say('roster-status',`Saved. ${PLAYERS.length} players.${n?` ${n} player email${n===1?'':'s'} added to the invite list.`:''}${gone?` ${gone} taken off the invite list.`:''}`)}
  catch(err){say('roster-status',err.message)}};

// ---- Team helper (chat) ----
const CHAT=[];let chatBusy=false;
const initChat=()=>{
  if(!ME.chat)return;
  $('chat-open').hidden=false;
  $('chat-hint').textContent=canAdd()?'Ask about games, practices or rules. You can also tell me things the team should know, and I\'ll offer to save them.':'Ask about games, practices or flag football rules.';
  $('chat-notes-open').hidden=!canAdd();
};
const chatLog=$('chat-log');
const bubble=(cls,text)=>{const d=document.createElement('div');d.className='msg '+cls;d.textContent=text;chatLog.append(d);chatLog.scrollTop=chatLog.scrollHeight;return d};
const describe=p=>p.action==='add'?['Save this to the team notes?',p.text]:p.action==='replace'?['Update this team note?',p.text,'Was: '+p.old]:['Remove this team note?',p.old];
const offer=p=>{
  const [title,main,was]=describe(p);
  const card=document.createElement('div');card.className='msg offer';
  card.innerHTML=`<b>${esc(title)}</b><p>${esc(main)}</p>${was?`<p class="was">${esc(was)}</p>`:''}<small>Anyone who visits the site can ask the helper about team notes. No player names, phone numbers or addresses.</small>
    <div class="row"><button type="button" class="btn solid" data-a="yes">${p.action==='delete'?'Remove':'Save'}</button><button type="button" class="btn" data-a="no">Cancel</button></div>`;
  card.onclick=async e=>{const b=e.target.closest('[data-a]');if(!b)return;
    const row=card.querySelector('.row');
    if(b.dataset.a==='no'){row.textContent='Not saved.';return}
    row.textContent='Saving…';
    try{await api('/api/kb',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:p.action,id:p.id,text:p.text})});
      row.textContent=p.action==='delete'?'Removed.':'Saved. Thanks!'}
    catch(err){row.textContent=err.message}};
  chatLog.append(card);chatLog.scrollTop=chatLog.scrollHeight;
};
const openChat=v=>{$('chat').hidden=!v;$('chat-open').setAttribute('aria-expanded',v);if(v){showNotes(false);$('chat-input').focus()}else $('chat-open').focus()};
$('chat-open').onclick=()=>openChat($('chat').hidden);
$('chat-close').onclick=()=>openChat(false);
addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('chat').hidden)openChat(false)});
$('chat-form').onsubmit=async e=>{e.preventDefault();
  const q=$('chat-input').value.trim();if(!q||chatBusy)return;
  chatBusy=true;$('chat-send').disabled=true;$('chat-input').value='';
  bubble('me',q);CHAT.push({role:'user',content:q});
  const wait=bubble('bot wait','Thinking…');
  try{
    const r=await fetch('/api/chat',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({messages:CHAT.slice(-10)})});
    const d=await r.json().catch(()=>({}));
    if(!r.ok)throw new Error(d.error||'Something went wrong. Please try again.');
    wait.className='msg bot';wait.textContent=d.reply;CHAT.push({role:'assistant',content:d.reply});
    if(d.proposal)offer(d.proposal);
  }catch(err){wait.className='msg bot err';wait.textContent=err.message;CHAT.pop()}
  chatBusy=false;$('chat-send').disabled=false;chatLog.scrollTop=chatLog.scrollHeight;$('chat-input').focus();
};
// Team notes: what members have taught the helper
const showNotes=async v=>{
  $('chat-notes').hidden=!v;$('chat-main').hidden=v;
  $('chat-notes-open').textContent=v?'Back to chat':'Team notes';
  if(!v)return;
  const list=$('notes-list');list.innerHTML='<li>Loading…</li>';
  try{const d=await api('/api/kb');
    list.innerHTML=d.notes.length?d.notes.map(n=>`<li><span>${esc(n.text)}<small>${esc(String(n.at).slice(0,10))}${n.by?' · '+esc(n.by):''}</small></span><button type="button" class="quiet" data-id="${esc(n.id)}">Remove</button></li>`).join('')
      :'<li>No notes yet. Tell the helper something the team should know, like what to bring to practice.</li>'}
  catch(err){list.innerHTML=`<li>${esc(err.message)}</li>`}
};
$('chat-notes-open').onclick=()=>showNotes($('chat-notes').hidden);
$('notes-list').addEventListener('click',async e=>{const b=e.target.closest('[data-id]');if(!b)return;
  b.disabled=true;try{await api('/api/kb',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'delete',id:b.dataset.id})});showNotes(true)}catch(err){b.textContent=err.message}});

drawSquad();drawAlbum();
if(location.protocol.startsWith('http')&&!/claude|usercontent/.test(location.hostname))start();
else{ME.ready=true;drawSquad();drawAlbum()}

addEventListener('claude:export',e=>e.detail.setRows('#list',evs.map(x=>({Type:x.type==='game'?'Game':'Practice',Date:x.start.toDateString(),Time:fmtT(x.s)+' to '+fmtT(x.e),Event:x.title||'',Place:x.place.name,Map:mapUrl(x.place)}))));
}
