import './drawer.css';
import {invoke} from '@tauri-apps/api/core';
import {listen} from '@tauri-apps/api/event';
import {getCurrentWebview} from '@tauri-apps/api/webview';
import {getCurrentWindow} from '@tauri-apps/api/window';
import {paperFor} from './paper.js';
import {frameUrl, frameKeyFor} from './sheets.js';
import walnut from './drawer-assets/walnut.png';import oak from './drawer-assets/oak.png';import cherry from './drawer-assets/cherry.png';import ebony from './drawer-assets/ebony.png';
import maple from './drawer-assets/maple.png';import teak from './drawer-assets/teak.png';import rosewood from './drawer-assets/rosewood.png';import ash from './drawer-assets/ash.png';
import openWav from './drawer-assets/drawer-open.wav';import closeWav from './drawer-assets/drawer-close.wav';
const desktop=!!window.__TAURI_INTERNALS__, $=s=>document.querySelector(s), woods={walnut,oak,cherry,ebony,maple,teak,rosewood,ash}, woodNames={walnut:'胡桃木',oak:'橡木',cherry:'樱桃木',ebony:'乌木',maple:'浅枫木',teak:'金丝柚木',rosewood:'深红酸枝',ash:'白蜡木'}, defaults={frame:'walnut',wood:'walnut',frameStyle:'classic',drawerStyle:'atelier',scale:100,hover:true,openDelay:130,closeDelay:320,volume:25,sound:true,snap:true,topmost:false,edge:'top',fontSize:12,fontFamily:'yahei',iconSize:34,opacity:100,shredOnRemove:false,openingDirection:'auto',shredderAutoHide:true,shredderHideDelay:1200};
const filesCabinet=document.documentElement.dataset.cabinet==='files', cabinetKind=filesCabinet?'files':'shortcuts', previewKey=filesCabinet?'file-cabinet-preview':'drawer-preview', itemNoun=filesCabinet?'文件':'快捷方式';
const hideKey=filesCabinet?'fileAutoHide':'cabinetAutoHide', hideDelayKey=filesCabinet?'fileHideDelay':'cabinetHideDelay';
defaults[hideKey]=true;defaults[hideDelayKey]=1200;if(filesCabinet){defaults.edge='left';defaults.snap=true;}
let state={rev:0,cabinetKind,drawers:(filesCabinet?['待整理','科研文献','教学文档','项目资料']:['科研软件','办公软件','教学资料','常用工具']).map((name,i)=>({id:(filesCabinet?'files-demo':'demo')+i,name,items:[]})),removed:[],prefs:{...defaults}}, mode='',tab='drawers',opened=null,timer=0,hold=0,drag=null,serial=Promise.resolve(),msgTimer=0,closeTimer=0,layoutTimer=0,auto=false,layoutSig='',iconCache=new Map(), audio=null;
const cab=$('#cabinet'), panel=$('#panel'), ds=$('#drawers');cab.dataset.kind=cabinetKind;
let filePhase='shown',fileWakeRequested=false,fileWakeUntil=0,fileIdleSince=0,fileExternalUntil=0,fileReady=false,fileWakePromise=null;
const fileTab=document.querySelector('#file-edge-tab');
let dockLane={shared:false,limit:0,edge:'free'}, laneQuery=0, laneUpdating=false;
const title=p=>p.split(/[\\/]/).filter(Boolean).pop()||p, base=p=>title(p).replace(/\.(lnk|url|exe)$/i,''), id=()=>globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+Math.random().toString(36).slice(2);
function notify(t,detail=''){const m=$('#message');m.replaceChildren(el('span','notice-title',t));if(detail)m.append(el('span','notice-detail',detail));m.title=detail;m.hidden=false;clearTimeout(msgTimer);msgTimer=setTimeout(()=>m.hidden=true,detail?4300:2600);}
function fail(e){notify('操作未完成',String(e));}
function normalize(s){s.prefs={...defaults,...s.prefs};s.prefs.opacity=clampOpacity(s.prefs.opacity);if(!['auto','dock','up','down'].includes(s.prefs.openingDirection))s.prefs.openingDirection='auto';if(!['top','bottom','left','right','free'].includes(s.prefs.edge))s.prefs.edge='free';s.prefs[hideKey]=s.prefs[hideKey]!==false;s.prefs[hideDelayKey]=Math.max(500,Math.min(5000,Number(s.prefs[hideDelayKey])||1200));return s;}
function clampOpacity(v){const n=Number(v);return v==null||!Number.isFinite(n)?100:Math.max(20,Math.min(100,n));}
function applyOpacity(v){cab.style.setProperty('--cabinet-opacity',String(clampOpacity(v)/100));}
let writing=false;
let freeDirection='down',freeDepth=214,openSequence=0,openingPending=false,backupBusy=false;
function change(fn){serial=serial.catch(()=>{}).then(async()=>{const draft=structuredClone(state);fn(draft);if(desktop){writing=true;try{state=normalize(await invoke('drawer_save',{state:draft}));}finally{writing=false;}}else {state=draft;localStorage.setItem(previewKey,JSON.stringify(state));}await refreshDockLane(false);return state;}).catch(async e=>{fail(e);if(desktop)state=normalize(await invoke('drawer_state'));throw e;});return serial;}
function el(tag,cls,text){let n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;}
function btn(text,fn,cls=''){const n=el('button',cls,text);n.type='button';n.onclick=fn;return n;}
function getDrawer(did){return state.drawers.find(d=>d.id===did)}
// Keep resize requests ordered so a delayed close cannot clip an opening drawer.
let resizeQueue=Promise.resolve(), requestedLayout='', layoutGeneration=0, cabinetScale=1, previewScale=null;
function layout(immediate=false){
  clearTimeout(layoutTimer);const generation=++layoutGeneration;
  const p=state.prefs,edge=p.snap?p.edge:'free',vertical=edge==='left'||edge==='right';applyOpacity(p.opacity);
  cab.dataset.edge=edge;cab.style.setProperty('--label-size',p.fontSize+'px');cab.style.setProperty('--icon-size',p.iconSize+'px');cab.style.setProperty('--label-font',({yahei:'"Microsoft YaHei UI",sans-serif',song:'SimSun,serif',hei:'SimHei,sans-serif',segoe:'"Segoe UI","Microsoft YaHei UI",sans-serif'})[p.fontFamily]||'"Microsoft YaHei UI",sans-serif');
  const pitch=filesCabinet?96:74,sideDepth=filesCabinet?310:210,sideExtra=sideDepth+10;
  const cw=vertical?194:Math.max(360,32+176*state.drawers.length),ch=vertical?58+pitch*state.drawers.length:132;
  const panelW=380,panelH=mode?430:0,menuW=context?264:0,menuH=context?(context.dataset.item==='yes'?(filesCabinet?462:432):330):0;
  const depth=edge==='free'?freeDepth:214, drawerExtra=vertical?sideExtra:depth+(edge==='free'&&freeDirection==='up'?24:6);
  const extraW=Math.max(mode?panelW+8:opened?sideExtra:0,menuW?menuW+12:0),extraH=Math.max(mode?panelH+8:opened?drawerExtra:0,menuH?menuH+12:0);
  const width=vertical?cw+extraW:Math.max(cw,mode?460:0,menuW+16),height=vertical?Math.max(ch,mode?panelH+16:0,menuH+16):ch+extraH;
  const limitW=vertical?cw+Math.max(mode?panelW+8:sideExtra,extraW):Math.max(cw,mode?460:0,menuW+16),limitH=vertical?Math.max(ch,mode?panelH+16:0,menuH+16):ch+Math.max(mode?panelH+8:edge==='free'?238:220,extraH);
  const laneLimit=dockLane.shared&&dockLane.edge===edge?Math.max(1,dockLane.limit-3)/(vertical?limitH:limitW):Infinity;
  const scale=Math.max(.06,Math.min((previewScale??(Number(p.scale)||100))/100,(screen.availWidth-4)/limitW,(screen.availHeight-4)/limitH,laneLimit));
  const offset=edge==='free'&&freeDirection==='up'?extraH:0,previousEdge=cab.dataset.lastEdge;
  const apply=()=>{if(generation!==layoutGeneration)return Promise.resolve();cabinetScale=scale;cab.style.setProperty('--side-depth',sideDepth+'px');cab.style.setProperty('--side-row', (pitch-6)+'px');cab.style.setProperty('--closed-w',cw+'px');cab.style.setProperty('--closed-h',ch+'px');cab.style.setProperty('--panel-h',panelH+'px');cab.style.setProperty('--tray-depth',depth+'px');cab.style.setProperty('--free-offset',offset+'px');cab.dataset.freeDirection=edge==='free'?freeDirection:'down';cab.style.width=width+'px';cab.style.height=height+'px';cab.style.zoom=scale;
    if(context){const left=Math.max(8,Math.min(Number(context.dataset.anchorX)||8,width-menuW-8));context.style.setProperty('--menu-x',left+'px');}
    if(previousEdge&&previousEdge!==edge)requestAnimationFrame(()=>{if(generation===layoutGeneration)animateDock(previousEdge,edge);});
    cab.dataset.lastEdge=edge;
    const compact=filePhase==='hidden',w=compact?(vertical?30:102):Math.ceil(width*scale),h=compact?(vertical?102:30):Math.ceil(height*scale),topmost=compact||!!p.topmost,freeOffsetY=compact?0:offset*scale,persist=!compact&&previewScale===null,sig=[w,h,topmost,edge,freeOffsetY,persist,compact,dockLane.shared,dockLane.limit].join('/');
    if(fileTab){fileTab.dataset.edge=edge;fileTab.style.setProperty('--tab-wood',`url(${woods[p.frame]||walnut})`);}
    if(!desktop)return Promise.resolve();if(sig===requestedLayout)return resizeQueue;requestedLayout=sig;
    resizeQueue=resizeQueue.catch(()=>{}).then(async()=>{if(sig!==requestedLayout||moving)return;try{await invoke('drawer_layout',{width:w,height:h,topmost,edge,inset:compact?0:7*scale,freeOffsetY,persist,compact});layoutSig=sig;}catch(e){if(requestedLayout===sig)requestedLayout='';fail(e);throw e;}});resizeQueue.catch(()=>{});return resizeQueue;
  };
  if(immediate||previewScale!==null||opened||mode||context||moving||cab.dataset.lastEdge!==edge)return apply();layoutTimer=setTimeout(()=>{apply().catch(()=>{});},320);return Promise.resolve();
}
// Plan once, before requesting expanded native geometry. Snapped orientation is never overridden.
async function planOpening(){
 const p=state.prefs;if((p.snap?p.edge:'free')!=='free'){freeDirection='down';freeDepth=214;return;}
 let room={above:Math.max(0,window.screenY||0),below:Math.max(0,screen.availHeight-(window.screenY||0)-132*cabinetScale)};
 if(desktop)room=await invoke('drawer_space',{closedHeight:132*cabinetScale});
 const scale=Math.max(.2,cabinetScale),upNeed=238*scale,downNeed=220*scale,above=Math.max(0,room.above||0),below=Math.max(0,room.below||0),policy=p.openingDirection;
 let direction=(policy==='up')?'up':'down';
 if(policy==='auto'){direction=below>=downNeed?'down':above>=upNeed?'up':above>below?'up':'down';}
 else if((direction==='up'?above:below)<(direction==='up'?upNeed:downNeed)&&(direction==='up'?below:above)>(direction==='up'?above:below))direction=direction==='up'?'down':'up';
 freeDirection=direction;freeDepth=Math.max(40,Math.min(214,Math.floor((direction==='up'?above:below)/scale)-(direction==='up'?26:8)));
}
function play(open,force=false){if((!state.prefs.sound&&!force)||state.prefs.volume===0)return;try{audio?.pause();audio=new Audio(localStorage.getItem(open?'drawer-audio-open':'drawer-audio-close')||(open?openWav:closeWav));audio.volume=state.prefs.volume/100;audio.play().catch(()=>{});}catch{}}
async function setOpen(did,force=false){
 if(filePhase!=='shown'&&did)return;if(mode&&!force)return;if(opened===did&&!openingPending)return;
 const seq=++openSequence,prev=opened;openingPending=!!did;
 try{
  if(did){if(!prev||!ds.querySelector('.drawer.open'))await planOpening();if(seq!==openSequence)return;opened=did;await layout(true);if(seq!==openSequence)return;await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));if(seq!==openSequence)return;}
  else opened=null;
  for(const n of ds.children)n.classList.toggle('open',n.dataset.id===did);
  if(did&&prev!==did)play(true);else if(!did&&prev)play(false);
  if(!did)layout();
 }catch(e){if(seq===openSequence){opened=null;for(const n of ds.children)n.classList.remove('open');layout();fail(e);}}
 finally{if(seq===openSequence)openingPending=false;}
}
function schedule(did){clearTimeout(timer);clearTimeout(closeTimer);if((filePhase!=='shown')||pickerBusy||mode||context||resizing||!state.prefs.hover||drag||removing.size||moving||openingPending||performance.now()<dockUntil||opened===did)return;timer=setTimeout(()=>setOpen(did),state.prefs.openDelay);}
function closeSoon(){clearTimeout(timer);clearTimeout(closeTimer);if(pickerBusy||mode||context||resizing||!state.prefs.hover||drag||removing.size||moving)return;closeTimer=setTimeout(()=>{if(pickerBusy||context||resizing||drag||removing.size||moving||mode)return;if(openingPending||Date.now()<hold){closeSoon();return;}if(!ds.querySelector('.drawer.open:hover'))setOpen(null)},Math.max(80,state.prefs.closeDelay));}
function iconFor(p,n){if(!desktop)return;let cached=iconCache.get(p);if(!cached){cached=invoke('drawer_icon',{itemPath:p}).catch(()=>null);iconCache.set(p,cached);}cached.then(src=>{if(src&&n.isConnected){const img=el('img');img.src=src;img.alt='';n.replaceWith(img);}});}
// Dragging is a single transaction. The pointer hit cell never scales or moves.
const removing=new Set();
const itemKey=(did,p)=>JSON.stringify([did,p]);
// Launch feedback is a visual-only layer; it never changes the hit cell or tray geometry.
const launches=new Map();
function paintLaunch(n,phase){
 if(!n)return;
 n.classList.remove('launch-pending','launch-success','launch-error');
 n.querySelector('.launch-indicator')?.remove();n.removeAttribute('aria-busy');
 if(!phase)return;
 n.classList.add('launch-'+phase);if(phase==='pending')n.setAttribute('aria-busy','true');
 const ring=el('span','launch-indicator');ring.setAttribute('role','status');
 ring.append(el('span','launch-mark',phase==='success'?'✓':phase==='error'?'!':''),el('span','launch-sr',phase==='success'?'Windows 已接受打开请求':phase==='error'?'打开失败':'正在请求打开'));
 n.append(ring);
}
function launchTile(did,p){return [...ds.querySelectorAll('.tile[data-item-path]')].find(n=>n.dataset.itemPath===p&&n.closest('.drawer')?.dataset.id===did);}
async function launchItem(did,p){
 const key=itemKey(did,p);if(!desktop||launches.has(key)||removing.has(key))return;
 const record={phase:'pending'};launches.set(key,record);clearTimeout(closeTimer);hold=Math.max(hold,Date.now()+900);paintLaunch(launchTile(did,p),'pending');
 try{await invoke('drawer_launch',{itemPath:p});record.phase='success';}
 catch(e){record.phase='error';fail(e);}
 paintLaunch(launchTile(did,p),record.phase);const duration=record.phase==='success'?700:950;
 hold=Math.max(hold,Date.now()+duration);closeSoon();
 setTimeout(()=>{if(launches.get(key)!==record)return;launches.delete(key);paintLaunch(launchTile(did,p),null);closeSoon();},duration);
}

// The native WebView is a finite transparent surface. Keep the entire paper bag
// inside that surface, including its protruding paper, rotation and shadow.
function bagBounds(){
 const w=Math.max(1,window.innerWidth),h=Math.max(1,window.innerHeight);
 const scale=Math.min(1,w/142,h/154);return {w,h,scale,mx:65*scale,my:73*scale};
}
function bagPoint(x,y,b=bagBounds()){
 const clamp=(v,m,total)=>Math.max(m,Math.min(total-m,Number.isFinite(v)?v:total/2));
 return {x:clamp(x,b.mx,b.w),y:clamp(y,b.my,b.h)};
}
function placeDragBag(bag,x,y){const b=bagBounds(),p=bagPoint(x,y,b);bag.style.left=p.x+'px';bag.style.top=p.y+'px';bag.style.setProperty('--bag-scale',b.scale);return p;}
function makeDragBag(g){
 const ghost=el('div','drag-bag');ghost.setAttribute('aria-hidden','true');
 const rear=el('div','drag-bag-rear'),paper=el('div','drag-bag-paper'),front=el('div','drag-bag-front');
 const art=g.node.querySelector('img,.symbol');if(art){const copy=art.cloneNode(true);copy.removeAttribute('title');paper.append(copy);}
 front.append(el('span','drag-bag-label',base(g.p)));ghost.append(rear,paper,front);document.body.append(ghost);return ghost;
}
function updateDrag(g,x,y){
 if(drag!==g)return;g.lastX=x;g.lastY=y;
 if(!g.active&&Math.hypot(x-g.x,y-g.y)>7){g.active=true;g.ghost=makeDragBag(g);g.node.classList.add('drag-source');document.body.classList.add('item-dragging');}
 if(g.active){placeDragBag(g.ghost,x,y);$('#shred').classList.toggle('target',inside($('#shred'),x,y));}
}
function finishDrag(g,x,y,opts={}){
 if(drag!==g)return;const active=g.active,source=g.node.closest('.drawer'),toShred=!!opts.shred||inside($('#shred'),x,y);
 const removeIt=!opts.cancel&&active&&(!insideDrawer(source,x,y)||toShred);
 drag=null;clearTimeout(g.poll);const releaseBag=removeIt?g.ghost:null;if(!releaseBag)g.ghost?.remove();document.body.classList.remove('item-dragging');$('#shred').classList.remove('target');
 try{if(g.node.hasPointerCapture(g.pointerId))g.node.releasePointerCapture(g.pointerId)}catch{}
 if(removeIt){ // Keep the original image hidden until the model update succeeds.
  const rect=g.node.getBoundingClientRect();remove(g.did,g.p,toShred||state.prefs.shredOnRemove,rect,g.node,releaseBag,{x,y}).finally(closeSoon);
 }else{g.node.classList.remove('drag-source');if(!opts.cancel&&!active&&inside(g.node,x,y))launchItem(g.did,g.p);closeSoon();}
}
// Native polling is a release fallback when Windows/WebView loses pointer events
// outside the transparent window. Never treat a cancelled capture as deletion.
function pollDrag(g){
 if(!desktop||drag!==g)return;
 g.poll=setTimeout(async()=>{if(drag!==g)return;try{
  const p=await invoke('drawer_pointer_state');if(drag!==g)return;
  if(p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&typeof p.down==='boolean'){
   updateDrag(g,p.x,p.y);if(!p.down){finishDrag(g,p.x,p.y);return;}
  }
 }catch{if(drag===g&&g.captureLost){finishDrag(g,g.lastX,g.lastY,{cancel:true});return;}}if(drag===g)pollDrag(g);},65);
}
function tile(p,d){
 const n=el('button','tile');n.type='button';n.setAttribute('aria-label',base(p));if(filesCabinet)n.title=title(p);n.draggable=false;
 const ext=title(p).split('.').pop().slice(0,5).toUpperCase();const sym=el('span','symbol',ext==='LNK'?'APP':ext||'FILE');n.append(sym,el('span','caption',base(p)));iconFor(p,sym);
 n.addEventListener('dragstart',e=>e.preventDefault());
 n.addEventListener('pointerdown',e=>{if(e.button!==0||drag||removing.has(itemKey(d.id,p)))return;clearTimeout(timer);clearTimeout(closeTimer);const g={did:d.id,p,x:e.clientX,y:e.clientY,lastX:e.clientX,lastY:e.clientY,active:false,node:n,pointerId:e.pointerId,poll:0};drag=g;try{n.setPointerCapture(e.pointerId)}catch{}pollDrag(g);});
 n.addEventListener('pointermove',e=>{const g=drag;if(!g||g.node!==n||g.pointerId!==e.pointerId)return;if(!(e.buttons&1)){finishDrag(g,e.clientX,e.clientY,{cancel:!g.active});return;}updateDrag(g,e.clientX,e.clientY);});
 n.addEventListener('pointerup',e=>{const g=drag;if(!g||g.node!==n||g.pointerId!==e.pointerId)return;finishDrag(g,e.clientX,e.clientY);});
 n.addEventListener('pointercancel',()=>{const g=drag;if(g?.node===n)finishDrag(g,g.lastX,g.lastY,{cancel:true});});
 n.addEventListener('lostpointercapture',()=>{const g=drag;if(g?.node!==n)return;if(!desktop||!g.active)finishDrag(g,g.lastX,g.lastY,{cancel:true});else g.captureLost=true;});
 n.dataset.itemPath=p;const feedback=launches.get(itemKey(d.id,p));if(feedback)paintLaunch(n,feedback.phase);
 // Native keyboard activation only; pointer releases are handled by finishDrag.
 n.addEventListener('click',e=>{if(e.detail===0&&!drag)launchItem(d.id,p);});return n;
}
window.addEventListener('blur',()=>{const g=drag;if(g&&(!desktop||!g.active))finishDrag(g,g.lastX,g.lastY,{cancel:true});});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&drag){e.preventDefault();e.stopImmediatePropagation();const g=drag;finishDrag(g,g.lastX,g.lastY,{cancel:true});}},true);
function inside(n,x,y){if(!n)return false;const r=n.getBoundingClientRect();return x>=r.left&&x<=r.right&&y>=r.top&&y<=r.bottom;}
function insideDrawer(n,x,y){return inside(n,x,y)|| (n?.classList.contains('open')&&(inside(n.querySelector('.tray'),x,y)||inside(n.querySelector('.face'),x,y)));}
async function remove(did,p,shred=false,sourceRect=null,sourceNode=null,releaseBag=null,releasePoint=null){
 const key=itemKey(did,p);if(removing.has(key)){releaseBag?.remove();return;}removing.add(key);
 hold=Date.now()+2000;clearTimeout(closeTimer);clearTimeout(timer);
 try{await serial.catch(()=>{});if(!getDrawer(did)?.items.includes(p))return;
  if(!mode&&opened!==did)await setOpen(did,true);
  const source=ds.querySelector(`[data-id="${CSS.escape(did)}"]`),tileNode=[...(source?.querySelectorAll('.tile[data-item-path]')||[])].find(n=>n.dataset.itemPath===p),rect=sourceRect||tileNode?.getBoundingClientRect();
  tileNode?.classList.add('drag-source');
  if(desktop){writing=true;try{state=normalize(await invoke('drawer_remove',{drawerId:did,itemPath:p,shred}));}finally{writing=false;}}
  else await change(s=>{let d=s.drawers.find(d=>d.id===did);d.items=d.items.filter(x=>x!==p);s.removed.push({id:id(),path:p,drawerId:did,drawerName:d.name})});
  render();await layout(true);const n=ds.querySelector(`[data-id="${CSS.escape(did)}"]`);hold=Date.now()+1000;if(releaseBag){await finishBagFlight(releaseBag,releasePoint,rect);releaseBag=null;}else if(n?.classList.contains('open'))await fileBag(n,p,'out',rect);
 }catch(e){fail(e);}finally{releaseBag?.remove();sourceNode?.classList.remove('drag-source');for(const n of ds.querySelectorAll('.tile.drag-source'))if(n.dataset.itemPath===p&&n.closest('.drawer')?.dataset.id===did)n.classList.remove('drag-source');removing.delete(key);closeSoon();}
}
let pickerBusy=false;
async function pickFiles(did,folder=false){
 if(pickerBusy||!getDrawer(did))return;
 if(!desktop){notify('请在 Windows 安装版中选择文件，或拖放文件');return;}
 pickerBusy=true;clearTimeout(timer);clearTimeout(closeTimer);
 try{const paths=await invoke('drawer_pick_files',{folder});if(paths?.length){mode='';await insert(did,paths);} }
 catch(e){fail(e);}finally{pickerBusy=false;closeSoon();}
}
function render(){if(drag){const g=drag;finishDrag(g,g.lastX,g.lastY,{cancel:true});}hideMenu(false);const p=state.prefs;cab.className=p.frameStyle;cab.dataset.edge=p.snap?p.edge:'free';cab.style.setProperty('--frame',`url(${woods[p.frame]||walnut})`);ds.replaceChildren();if(!getDrawer(opened))opened=null;for(const d of state.drawers){const n=el('section','drawer '+((d.style||p.drawerStyle)==='minimal'?'simple':(d.style||p.drawerStyle)));n.dataset.id=d.id;n.style.setProperty('--drawer',`url(${woods[d.wood||p.wood]||walnut})`);if(opened===d.id)n.classList.add('open');const well=el('div','well'),tray=el('div','tray'),tiles=el('div','tiles'),face=el('div','face'),label=el('div','label'),handle=el('div','handle');label.append(el('span','',d.name));face.append(label,handle);face.tabIndex=0;face.title=mode?'点击铭牌改名':'悬停打开 · 右键管理';if(mode==='edit')face.classList.add('edit-face');for(const item of d.items)tiles.append(tile(item,d));let add=btn('',()=>{if(filesCabinet){pickFiles(d.id);return;}mode='settings';tab='drawers';setOpen(null,true);render();const box=el('div','foot'),input=el('input');input.placeholder='文件或文件夹完整路径';box.append(input,btn('添加',()=>{const p=input.value.trim();if(p){mode='';insert(d.id,[p])}}));panel.prepend(box);input.focus();layout()},'tile add');add.append(el('span','symbol','＋'),el('span','caption','添加'));tiles.append(add);tray.append(tiles);const openName=el('div','open-name',d.name);n.append(well,tray,face,openName);ds.append(n);face.onclick=()=>{if(mode==='edit'){tab='drawers';renderPanel();panel.querySelector(`[data-edit-id="${CSS.escape(d.id)}"]`)?.focus();}else if(!mode)setOpen(opened===d.id&&!p.hover?null:d.id)};face.ondblclick=()=>{mode='edit';tab='drawers';setOpen(null,true);render();panel.querySelector(`[data-edit-id="${CSS.escape(d.id)}"]`)?.focus();};n.onmouseenter=()=>schedule(d.id);n.onmouseleave=()=>closeSoon();}renderPanel();layout().catch(()=>{});}
// A kraft document envelope and its paper are separate visual layers. The animation
// stays inside the drawer's allocated region and never participates in hit testing.
function bagDirection(){const edge=cab.dataset.edge;return edge==='left'?[1,0]:edge==='right'?[-1,0]:edge==='bottom'||(edge==='free'&&freeDirection==='up')?[0,-1]:[0,1];}
function animateBag(bag,kind,from,to,bounds){
 const scale=bounds.scale,trans=(p,angle,zoom)=>`translate(${p.x}px,${p.y}px) translate(-50%,-50%) rotate(${angle}deg) scale(${scale*zoom})`;
 const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
 const frames=kind==='in'?[{transform:trans(from,-8,.86),opacity:0},{transform:trans(from,-5,1),opacity:1,offset:.18},{transform:trans(to,0,1),opacity:1,offset:.70},{transform:trans(to,0,.48),opacity:0}]:[{transform:trans(from,-4,1),opacity:1},{transform:trans(to,6,1),opacity:1,offset:.76},{transform:trans(to,6,.86),opacity:0}];
 bag.style.left='0px';bag.style.top='0px';bag.classList.add('bag-flight');
 const anim=bag.animate(frames,{duration:reduced?1:720,easing:'cubic-bezier(.22,.68,.22,1)',fill:'both'});
 return anim.finished.catch(()=>{}).finally(()=>bag.remove());
}
function finishBagFlight(bag,point,rect){
 const b=bagBounds(),from=bagPoint(point?.x,point?.y,b),v=bagDirection();
 const to=bagPoint(from.x+v[0]*35,from.y+v[1]*35,b);
 return animateBag(bag,'out',from,to,b);
}
function fileBag(n,path,kind,rect=null){
 if(!n?.isConnected||!n.classList.contains('open'))return Promise.resolve();
 const tr=n.querySelector('.tray').getBoundingClientRect();if(!tr.width||!tr.height)return Promise.resolve();
 const raw=rect||tr,b=bagBounds(),center=bagPoint((raw.left+raw.right)/2,(raw.top+raw.bottom)/2,b),v=bagDirection();
 const other=bagPoint(center.x+v[0]*38,center.y+v[1]*38,b);
 const bag=el('div','file-bag '+kind);bag.setAttribute('aria-hidden','true');
 const rear=el('div','bag-rear'),paper=el('div','bag-paper'),front=el('div','bag-front');const file=title(path),item={name:file,ext:file.split('.').pop()||'',isDir:false};
 try{const u=frameUrl(frameKeyFor(paperFor(item)));if(u){const img=el('img');img.src=u;img.alt='';paper.append(img)}else paper.append(el('span','bag-type',item.ext.slice(0,4).toUpperCase()||'FILE'));}catch{paper.append(el('span','bag-type','FILE'))}
 front.append(el('span','bag-label',base(path)));bag.append(rear,paper,front);document.body.append(bag);
 return animateBag(bag,kind,kind==='in'?other:center,kind==='in'?center:other,b);
}
async function insert(did,paths){
 const d=getDrawer(did);if(!d)return;const fresh=[...new Set(paths)].filter(p=>p&&!d.items.some(x=>x.toLowerCase()===p.toLowerCase()));if(!fresh.length)return;
 try{hold=Date.now()+1800;clearTimeout(closeTimer);await change(s=>s.drawers.find(x=>x.id===did).items.push(...fresh));if(opened!==did||!ds.querySelector('.drawer.open'))await setOpen(did,true);render();await layout(true);
  const n=ds.querySelector(`[data-id="${CSS.escape(did)}"]`);const count=Math.min(3,fresh.length);hold=Date.now()+850+count*150;
  for(let i=0;i<count;i++)setTimeout(()=>{if(!n?.isConnected)return;const tileNode=[...n.querySelectorAll('.tile[data-item-path]')].find(t=>t.dataset.itemPath===fresh[i]);if(tileNode){tileNode.classList.add('arriving');setTimeout(()=>tileNode.classList.remove('arriving'),700);}fileBag(n,fresh[i],'in',tileNode?.getBoundingClientRect());},i*150);
  closeSoon();
 }catch(e){fail(e);closeSoon();}
}
function setting(text,control){const l=el('label','setting');l.append(el('span','',text),control);panel.append(l)}
function pref(k,v,redraw=true){change(s=>s.prefs[k]=v).then(()=>{if(redraw)render();else layout()}).catch(()=>{})}
function check(k){let n=el('input');n.type='checkbox';n.checked=!!state.prefs[k];n.onchange=()=>pref(k,n.checked);return n}
function range(k,min,max,step=1,suffix=''){let w=el('span');w.style.display='flex';w.style.gap='7px';w.style.flex='1';w.style.justifyContent='flex-end';let n=el('input');n.type='range';n.min=min;n.max=max;n.step=step;n.value=state.prefs[k];let label=el('span','',n.value+suffix);let sg=null;n.oninput=()=>{label.textContent=n.value+suffix;if(k==='scale'){sg=sg&&scaleGesture===sg?sg:beginScale('slider');if(!sg&&scaleGesture?.kind==='slider'&&!scaleGesture.committing){sg=scaleGesture;sg.ending=false;}if(sg)aimScale(sg,Number(n.value));}if(k==='volume'&&audio)audio.volume=Number(n.value)/100;if(k==='fontSize')cab.style.setProperty('--label-size',n.value+'px');if(k==='iconSize')cab.style.setProperty('--icon-size',n.value+'px');if(k==='opacity')applyOpacity(n.value)};n.onchange=()=>{if(k==='scale'&&sg){aimScale(sg,Number(n.value));finishScale(sg);sg=null;}else pref(k,Number(n.value),['scale','fontSize','iconSize'].includes(k));};if(k==='scale'){n.addEventListener('pointercancel',()=>{if(sg){finishScale(sg,true);sg=null;}});n.addEventListener('blur',()=>{if(sg){finishScale(sg);sg=null;}});}w.append(n,label);return w}
function select(values,current,fn){let n=el('select');for(const [key,txt] of values){let opt=el('option','',txt);opt.value=key;n.append(opt)}n.value=current;n.onchange=()=>fn(n.value);return n}
function swatches(k){panel.append(el('p','',k==='frame'?'柜体木纹':'默认抽屉木纹'));let r=el('div','swatches');for(const [key,url] of Object.entries(woods)){let n=btn('',()=>pref(k,key),state.prefs[k]===key?'active':'');let im=el('img');im.src=url;n.append(im,el('div','',woodNames[key]));r.append(n)}panel.append(r)}
function renderPanel(){panel.hidden=!mode;panel.replaceChildren();$('#edit').classList.toggle('active',mode==='edit');$('#settings').classList.toggle('active',mode==='settings');if(!mode)return;const top=el('div','foot');top.append(el('h2','',mode==='edit'?'抽屉管理':'设置中心'),btn('完成',()=>{mode='';render()}));panel.append(top);if(mode==='settings'){const tabs=el('div','tabs');for(const [key,name] of [['drawers','抽屉'],['appearance','外观'],['motion','交互'],['audio','声音'],['layout','布局'],['system','系统'],['history','恢复'],['about','关于']])tabs.append(btn(name,()=>{tab=key;renderPanel();layout()},tab===key?'active':''));panel.append(tabs)}else tab='drawers';
if(tab==='drawers'){if(filesCabinet)panel.append(el('p','','文件柜独立收纳文件与文件夹的路径。拖入、移出和删除抽屉都不会移动或删除原始文件。'));for(const [i,d] of state.drawers.entries()){const row=el('div','editrow');const inp=el('input');inp.value=d.name;inp.dataset.editId=d.id;inp.onchange=()=>{const val=inp.value.trim();if(val)change(s=>s.drawers.find(x=>x.id===d.id).name=val).then(()=>{const n=ds.querySelector(`[data-id="${CSS.escape(d.id)}"]`);if(n){n.querySelector('.label span').textContent=val;n.querySelector('.open-name').textContent=val;}}).catch(()=>{});else inp.value=d.name};inp.onkeydown=e=>{if(e.key==='Enter')inp.blur()};row.append(inp,btn(cab.dataset.edge==='left'||cab.dataset.edge==='right'?'↑':'←',()=>reorder(i,-1),'mini'),btn(cab.dataset.edge==='left'||cab.dataset.edge==='right'?'↓':'→',()=>reorder(i,1),'mini'),btn('删除',()=>{if(state.drawers.length===1){notify('至少保留一个抽屉');return;}confirmAction('删除抽屉及收纳记录？原文件不会删除。').then(ok=>{if(ok)change(s=>{s.drawers=s.drawers.filter(x=>x.id!==d.id)}).then(render).catch(()=>{})})},'mini'));panel.append(row);const sub=el('div','foot');sub.style.marginBottom='9px';sub.append(select([['','跟随全局木纹'],...Object.entries(woodNames)],d.wood||'',v=>change(s=>s.drawers.find(x=>x.id===d.id).wood=v).then(render).catch(()=>{})),select([['','跟随全局样式'],['atelier','复古铭牌'],['library','图书卡片'],['minimal','极简拉手']],d.style||'',v=>change(s=>s.drawers.find(x=>x.id===d.id).style=v).then(render).catch(()=>{})));if(filesCabinet)sub.append(btn('添加文件…',()=>pickFiles(d.id)),btn('添加文件夹…',()=>pickFiles(d.id,true)));panel.append(sub)}panel.append(btn('＋ 新建抽屉',addDrawer));}
if(tab==='appearance'){setting('柜体不透明度',range('opacity',20,100,5,'%'));panel.append(el('p','','100% 完全不透明；20% 最透明。设置与右键菜单始终清晰。'));swatches('frame');swatches('wood');setting('边框样式',select([['classic','经典'],['rounded','圆润'],['minimal','极简']],state.prefs.frameStyle,v=>pref('frameStyle',v)));setting('默认抽屉样式',select([['atelier','复古铭牌'],['library','图书卡片'],['minimal','极简拉手']],state.prefs.drawerStyle,v=>pref('drawerStyle',v)));}
if(tab==='motion'){setting('悬停自动开合',check('hover'));setting('打开延迟',range('openDelay',0,800,25,' ms'));setting('关闭延迟',range('closeDelay',80,1200,20,' ms'));setting('拖出即播放碎纸动画（仅移除记录）',check('shredOnRemove'));panel.append(el('p','','默认仅移出收纳记录，原文件不变。'));}
if(tab==='layout'){setting('整体缩放',range('scale',35,200,5,'%'));setting('抽屉字体',select([['yahei','微软雅黑'],['song','宋体'],['hei','黑体'],['segoe','Segoe UI']],state.prefs.fontFamily,v=>pref('fontFamily',v)));setting('抽屉及图标文字大小',range('fontSize',9,20,1,' px'));setting(itemNoun+'图标大小',range('iconSize',24,48,2,' px'));setting('四边磁吸（24px）',check('snap'));setting('自由摆放时展开方向',select([['auto','按剩余空间自动判断'],['dock','优先默认向下'],['up','优先向上'],['down','优先向下']],state.prefs.openingDirection,v=>pref('openingDirection',v)));panel.append(el('p','','贴边时始终朝屏幕内部展开；自由摆放时空间不足会自动改向或缩短托盘。'));setting('贴边方向',select([['free','自由摆放'],['top','顶部 · 向下'],['bottom','底部 · 向上'],['left','左侧 · 向右'],['right','右侧 · 向左']],state.prefs.edge,v=>change(s=>{s.prefs.edge=v;if(v!=='free')s.prefs.snap=true}).then(render).catch(()=>{})));setting('始终置顶',check('topmost'));}
if(tab==='about'){panel.append(el('h2','','Drawer Studio 3.5.2'),el('p','','木质桌面抽屉 · 独立设置中心 · 四边磁吸'),el('p','','碎纸机模块源自 LionZLH/screen-shredder v0.2.4，保留原作者署名与 PolyForm Noncommercial 1.0.0 许可。个人非商业使用。'));panel.append(btn('项目主页',()=>invoke('open_external_url',{url:'https://github.com/DrXUTong/DrawerStudio-V3'}).catch(fail)));}
if(tab==='audio'){setting('抽屉音效',check('sound'));setting('独立音量',range('volume',0,100,1,'%'));for(const [k,t] of [['open','拉开'],['close','合拢']]){const r=el('div','foot'),f=el('input');f.type='file';f.accept='.wav,.mp3,.ogg';f.style.display='none';f.onchange=()=>{const file=f.files?.[0];if(!file)return;if(file.size>1500000){notify('请选择小于 1.5 MB 的音效');return}const reader=new FileReader();reader.onload=()=>{try{localStorage.setItem('drawer-audio-'+k,reader.result);notify('音效已保存')}catch(e){fail(e)}};reader.readAsDataURL(file)};r.append(btn(t+' · 导入',()=>f.click()),btn('试听',()=>play(k==='open',true)),btn('恢复默认',()=>{localStorage.removeItem('drawer-audio-'+k);notify('已恢复默认')}),f);panel.append(r)}panel.append(el('p','','碎纸机的音效和主题在原机身铭牌 / 灯钮中设置。'));}
if(tab==='system'){let a=el('input');a.type='checkbox';a.checked=auto;a.onchange=async()=>{try{auto=await invoke('drawer_autostart',{enabled:a.checked});a.checked=auto}catch(e){a.checked=auto;fail(e)}};a.disabled=!desktop;if(desktop)invoke('drawer_autostart',{enabled:null}).then(v=>{auto=v;if(a.isConnected)a.checked=v}).catch(fail);setting('开机启动（安装版）',a);setting((filesCabinet?'文件柜':'快捷方式柜')+'闲置自动隐藏',check(hideKey));setting('柜体隐藏延迟',range(hideDelayKey,500,5000,100,' ms'));panel.append(el('p','','贴边时自动缩回屏幕边缘；悬停木质拉耳唤醒。自由摆放时保持显示。同侧双柜自动分区。'));if(!filesCabinet){setting('碎纸机闲置自动收起',check('shredderAutoHide'));setting('碎纸机收起延迟',range('shredderHideDelay',500,5000,250,' ms'));}panel.append(btn(filesCabinet?'隐藏文件柜':'显示文件柜',()=>desktop&&invoke('file_cabinet_visibility',{visible:!filesCabinet}).catch(fail)));panel.append(btn('打开碎纸机',()=>invoke('drawer_show_shredder').catch(fail)),btn('隐藏碎纸机',()=>invoke('drawer_hide_shredder').catch(fail)));const f=el('input');f.type='file';f.accept=filesCabinet?'.json':'.xml,.json';f.style.display='none';f.onchange=()=>importConfig(f.files?.[0]);panel.append(btn(filesCabinet?'导入文件柜 JSON':'导入 V2 XML / V3 JSON',()=>f.click()),f,btn('备份 JSON…',exportConfig,'backup-button'),el('p','',filesCabinet?'文件柜备份仅含收纳记录与设置，不含真实文件；导入仅替换文件柜。':'旧版配置：%LOCALAPPDATA%\\DrawerStudio\\cabinet.xml；导入会替换当前抽屉，请先备份。'));}
if(tab==='history'){panel.append(el('p','','只恢复抽屉收纳记录，不涉及真实文件。清空碎纸机纸屑也不会删除这里的恢复记录。'));for(const r of [...state.removed].reverse()){const h=el('div','history');h.append(el('span','',r.drawerName+' / '+base(r.path)),btn('恢复',async()=>{try{await serial.catch(()=>{});state=normalize(await invoke('drawer_restore',{id:r.id}));render()}catch(e){fail(e)}}));panel.append(h)}if(!state.removed.length)panel.append(el('p','','暂无移出记录。'));}}
function reorder(i,delta){if(i+delta<0||i+delta>=state.drawers.length)return;change(s=>{let [d]=s.drawers.splice(i,1);s.drawers.splice(i+delta,0,d)}).then(render).catch(()=>{})}
function addDrawer(){if(state.drawers.length>=8){notify('最多 8 个抽屉');return}mode='edit';tab='drawers';setOpen(null,true);change(s=>s.drawers.push({id:id(),name:'新抽屉',items:[]})).then(()=>{render();panel.querySelector('.editrow:last-of-type input')?.focus()}).catch(()=>{})}
async function exportConfig(){
 if(backupBusy)return;backupBusy=true;const b=panel.querySelector('.backup-button');if(b){b.disabled=true;b.textContent='选择保存位置…';}
 try{await serial;const audio={open:localStorage.getItem('drawer-audio-open'),close:localStorage.getItem('drawer-audio-close')};
  if(desktop){const saved=await invoke('drawer_backup',{audio});if(saved)notify('备份已保存',saved);}
  else {const blob=new Blob([JSON.stringify({...state,cabinetKind,customAudio:audio,backupFormat:1},null,2)],{type:'application/json'}),a=el('a');a.href=URL.createObjectURL(blob);a.download=(filesCabinet?'DrawerStudio-Files-backup-':'DrawerStudio-backup-')+new Date().toISOString().slice(0,10)+'.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),1000);notify('已请求下载备份');}
 }catch(e){fail(e);}finally{backupBusy=false;if(b?.isConnected){b.disabled=false;b.textContent='备份 JSON…';}}
}
async function importConfig(file){if(!file)return;try{const txt=await file.text();let next;if(file.name.toLowerCase().endsWith('.xml')){const doc=new DOMParser().parseFromString(txt,'application/xml');const drawers=[...doc.querySelectorAll('DrawerData')].map(n=>({id:id(),name:n.querySelector('Name')?.textContent||'新抽屉',items:[...n.querySelectorAll('Items > string')].map(x=>x.textContent)}));if(!drawers.length)throw Error('没有找到旧版抽屉');next={drawers,prefs:{...defaults},removed:[]};const map={FrameWood:'frame',DrawerWood:'wood',FrameStyle:'frameStyle',DrawerStyle:'drawerStyle'};for(const [from,to] of Object.entries(map)){const v=doc.querySelector(from)?.textContent;if(v)next.prefs[to]=v;}const vol=doc.querySelector('SoundVolume')?.textContent;if(vol)next.prefs.volume=Math.round(Number(vol)*100);const size=doc.querySelector('Size')?.textContent;if(size)next.prefs.scale=Math.max(50,Math.min(160,Math.round(Number(size)*100)));for(const [from,to] of Object.entries({SoundEnabled:'sound',HoverOpen:'hover',Topmost:'topmost',SnapTop:'snap'})){const v=doc.querySelector(from)?.textContent;if(v)next.prefs[to]=v==='true'}}else next=JSON.parse(txt);if(filesCabinet?next.cabinetKind!=='files':next.cabinetKind==='files')throw Error('该备份属于另一个柜体，请在对应柜体中导入');if(!Array.isArray(next.drawers)||!next.drawers.length||next.drawers.length>8||!next.drawers.every(d=>typeof d.id==='string'&&typeof d.name==='string'&&Array.isArray(d.items)&&d.items.every(x=>typeof x==='string')))throw Error('配置格式不正确');if(!await confirmAction('替换当前抽屉配置？建议先备份。'))return;await change(s=>{s.drawers=next.drawers;s.prefs={...defaults,...next.prefs};s.removed=Array.isArray(next.removed)?next.removed:[]});if(next.customAudio&&typeof next.customAudio==='object'){for(const k of ['open','close']){const v=next.customAudio[k];try{if(typeof v==='string'&&/^data:audio\/[a-z0-9.+-]+;base64,/i.test(v)&&v.length<2200000)localStorage.setItem('drawer-audio-'+k,v);else if(v===null)localStorage.removeItem('drawer-audio-'+k);}catch{}}}mode='';opened=null;render();await layout(true);if(desktop&&state.prefs.edge==='free'&&Number.isInteger(next.position?.x)&&Number.isInteger(next.position?.y)){await invoke('drawer_restore_anchor',{x:next.position.x,y:next.position.y});requestedLayout='';await layout(true);}notify('配置导入成功')}catch(e){fail(e)}}
$('#close-app').onclick=async()=>{if(!desktop){notify(filesCabinet?'预览模式：正式软件将隐藏文件柜':'预览模式：正式软件将退出');return;}const button=$('#close-app');button.disabled=true;try{await serial;if(filesCabinet){mode='';await setOpen(null,true);render();}await invoke('drawer_exit_app');}catch(e){fail(e);}finally{button.disabled=false;}};
$('#edit').onclick=()=>{mode=mode==='edit'?'':'edit';tab='drawers';setOpen(null,true);render()};$('#settings').onclick=()=>{mode? (mode='',render()):openSettings('drawers')};$('#add').onclick=addDrawer;if($('#files'))$('#files').onclick=()=>desktop&&invoke('file_cabinet_visibility',{visible:true}).catch(fail);$('#shred').onclick=()=>desktop&&invoke('drawer_show_shredder').catch(fail);
// One settings center for menu, toolbar and tray.
function confirmAction(text){return new Promise(resolve=>{const d=el('dialog','ds-confirm');d.append(el('p','',text));const row=el('div','foot');const done=ok=>{d.close();d.remove();resolve(ok)};row.append(btn('取消',()=>done(false)),btn('确定',()=>done(true)));d.append(row);document.body.append(d);d.addEventListener('cancel',e=>{e.preventDefault();done(false)});d.showModal();});}
function openSettings(t='drawers'){if(filePhase!=='shown'){wakeFileCabinet().then(()=>{if(filePhase==='shown')openSettings(t)}).catch(fail);return;}clearTimeout(timer);clearTimeout(closeTimer);hideMenu();mode='settings';tab=t;setOpen(null,true);render();}
function editDrawer(did){openSettings('drawers');panel.querySelector(`[data-edit-id="${CSS.escape(did)}"]`)?.focus();}
// One menu model for all parts of Drawer Studio. Target-specific commands are grouped, not a separate menu.
let context=null, dockUntil=0;
function hideMenu(relayout=true){if(!context)return;context.remove();context=null;if(relayout){layout();closeSoon();}}
function showMenu(e){
  const d=e.target.closest('.drawer'),did=d?.dataset.id,item=e.target.closest('.tile[data-item-path]')?.dataset.itemPath;
  const targetName=getDrawer(did)?.name;
  const anchor=(e.clientX-cab.getBoundingClientRect().left)/cabinetScale;
  hideMenu(false);clearTimeout(timer);clearTimeout(closeTimer);
  context=el('div','context-menu');context.dataset.anchorX=anchor;context.dataset.item=item?'yes':'no';context.setAttribute('role','menu');
  const header=el('div','menu-header');header.append(el('span','menu-brand','DRAWER STUDIO'),el('span','menu-target',targetName||(filesCabinet?'左侧文件柜':'桌面抽屉')));context.append(header);
  const entry=(glyph,name,act)=>{const b=btn('',()=>{hideMenu();act()},'menu-row');b.setAttribute('role','menuitem');b.append(el('span','menu-glyph',glyph),el('span','',name));context.append(b);};
  entry('✎','管理抽屉 / 重命名',()=>did?editDrawer(did):openSettings('drawers'));
  entry('＋','新建抽屉',addDrawer);
  entry('◈','外观与材质',()=>openSettings('appearance'));
  entry('↔','尺寸、字体与磁吸',()=>openSettings('layout'));
  entry('♫','声音与交互',()=>openSettings('audio'));
  entry('↶','恢复'+itemNoun,()=>openSettings('history'));
  entry('▤','碎纸工具',()=>invoke('drawer_show_shredder').catch(fail));
  entry('⚙','系统设置',()=>openSettings('system'));entry('▥',filesCabinet?'隐藏文件柜':'显示左侧文件柜',()=>desktop&&invoke('file_cabinet_visibility',{visible:!filesCabinet}).catch(fail));
  if(item&&did){context.append(el('div','menu-rule'));entry('↗','打开此'+itemNoun,()=>launchItem(did,item));entry('−','移出此'+itemNoun,()=>remove(did,item,false));entry('▤','碎纸动画（仅移出记录）',()=>remove(did,item,true));if(filesCabinet)entry('⌕','打开所在文件夹',()=>invoke('drawer_reveal',{itemPath:item}).catch(fail));}
  cab.append(context);layout();
}
document.addEventListener('pointerdown',e=>{if(e.button!==2&&context&&!context.contains(e.target))hideMenu()});
document.addEventListener('contextmenu',e=>{e.preventDefault();if(filePhase!=='shown'){wakeFileCabinet().then(()=>openSettings('system')).catch(fail);return;}if(!e.target.closest('.context-menu')&&!e.target.closest('dialog'))showMenu(e);});
// Reflow animation maps the previous row/column to the new dock's interior coordinates.
// Text and icons are never rotated. The native window is anchored immediately; artwork morphs inside it.
function animateDock(from,to){
 if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
 const vertical=e=>e==='left'||e==='right', oldV=vertical(from), newV=vertical(to), count=ds.children.length;
 clearTimeout(timer);clearTimeout(closeTimer);dockUntil=performance.now()+400; const duration=360,easing='cubic-bezier(.22,.78,.25,1)';
 const animate=(n,frames,ms=duration)=>{for(const a of n.getAnimations())a.cancel();n.animate(frames,{duration:ms,easing});};
 const rail=$('#rail');
 const railStart=oldV!==newV?(newV?'scaleX(.72) scaleY(1.18)':'scaleX(.78) scaleY(1.2)'):(to==='bottom'?'translateY(-13px)':to==='right'?'translateX(-13px)':to==='left'?'translateX(13px)':'translateY(13px)');
 animate(rail,[{transform:railStart,opacity:.72},{transform:'none',opacity:1}]);
 [...ds.children].forEach((n,i)=>{
   const fraction=count<=1?0:i/(count-1)-.5;
   let dx=0,dy=0;
   if(oldV!==newV){if(newV){dx=fraction*50;dy=(.5*count-i-.5)*(filesCabinet?96:74)*.76;}else{dx=(.5*count-i-.5)*176*.76;dy=fraction*26;}}
   else if(newV)dx=to==='right'?-22:22;else dy=to==='bottom'?-20:20;
   animate(n,[{transform:`translate(${dx}px,${dy}px) scale(.84,.84)`,opacity:.45},{transform:'translate(0,0) scale(1)',opacity:1}],duration);
 });
}
// Native dragging uses physical cursor positions, including outside the webview.
let moving=false;
$('#rail').addEventListener('pointerdown',e=>{
  if(!desktop||e.button!==0||e.target.closest('button')||moving||resizing||(filePhase!=='shown'))return;
  e.preventDefault();hideMenu();clearTimeout(timer);clearTimeout(closeTimer);moving=true;
  if(opened||openingPending){++openSequence;openingPending=false;opened=null;for(const n of ds.children)n.classList.remove('open');}
  const oldEdge=state.prefs.snap?state.prefs.edge:'free';
  invoke('drawer_drag',{snap:!!state.prefs.snap,topInset:7*cabinetScale,edge:oldEdge})
    .then(async edge=>{moving=false;requestedLayout='';if(edge&&edge!==state.prefs.edge)await change(s=>s.prefs.edge=edge);await refreshDockLane(false);opened=null;mode='';render();})
    .catch(fail).finally(()=>{moving=false;closeSoon();});
});
// Live scale preview: animate one continuous value, update native geometry in
// the existing ordered queue, and persist only once at the end of a gesture.
const grip=$('#resize');let resizing=false, scaleGesture=null;
function beginScale(kind){
 if(scaleGesture||moving||drag||openingPending)return null;
 clearTimeout(timer);clearTimeout(closeTimer);clearTimeout(layoutTimer);
 const g={kind,original:Number(state.prefs.scale)||100,value:cabinetScale*100,target:cabinetScale*100,raf:0,last:performance.now(),ending:false};
 scaleGesture=g;resizing=true;previewScale=g.value;cab.classList.add('live-resize');return g;
}
function scaleFrame(g,now){
 g.raf=0;if(scaleGesture!==g)return;
 const dt=Math.max(1,Math.min(50,now-g.last));g.last=now;
 const difference=g.target-g.value;
 g.value=Math.abs(difference)<.12?g.target:g.value+difference*(1-Math.exp(-dt/38));
 previewScale=g.value;layout(true).catch(()=>{});
 grip.title='实时缩放 '+Math.round(cabinetScale*100)+'%';
 if(g.value!==g.target)g.raf=requestAnimationFrame(t=>scaleFrame(g,t));
 else if(g.ending)completeScale(g);
}
function aimScale(g,v){if(scaleGesture!==g||g.ending)return;g.target=Math.max(35,Math.min(200,Number(v)||100));if(!g.raf){g.last=performance.now();g.raf=requestAnimationFrame(t=>scaleFrame(g,t));}}
function finishScale(g,cancel=false){if(scaleGesture!==g||g.ending)return;g.ending=true;g.cancel=cancel;if(cancel)g.target=g.original;if(!g.raf){g.last=performance.now();g.raf=requestAnimationFrame(t=>scaleFrame(g,t));}}
async function completeScale(g){
 if(scaleGesture!==g)return;g.committing=true;
 try{if(!g.cancel&&Math.abs(g.target-g.original)>.01)await change(s=>s.prefs.scale=Math.round(g.target*10)/10);}
 catch(e){/* change() already restores persisted state and reports the error */}
 finally{previewScale=null;scaleGesture=null;resizing=false;cab.classList.remove('live-resize');grip.title='拖动实时缩放';requestedLayout='';await layout(true).catch(()=>{});closeSoon();}
}
grip.addEventListener('pointerdown',e=>{
 if(e.button!==0||resizing||(filePhase!=='shown'))return;e.preventDefault();e.stopPropagation();
 const g=beginScale('grip');if(!g)return;
 const x=e.screenX,y=e.screenY,start=g.value,edge=state.prefs.snap?state.prefs.edge:'free';
 const cw=parseFloat(cab.style.getPropertyValue('--closed-w'))||736,ch=parseFloat(cab.style.getPropertyValue('--closed-h'))||132;
 const signX=edge==='right'?-1:1,signY=edge==='bottom'?-1:1;
 let moved=false;
 const move=ev=>{if(ev.pointerId!==e.pointerId)return;const dx=(ev.screenX-x)*signX,dy=(ev.screenY-y)*signY;if(Math.hypot(dx,dy)<2&&!moved)return;moved=true;aimScale(g,start+100*(dx*cw+dy*ch)/(cw*cw+ch*ch));};
 const clean=()=>{grip.removeEventListener('pointermove',move);grip.removeEventListener('pointerup',up);grip.removeEventListener('pointercancel',cancel);grip.removeEventListener('lostpointercapture',lost);window.removeEventListener('keydown',escape,true);};
 const done=(cancelled)=>{clean();if(grip.hasPointerCapture(e.pointerId))grip.releasePointerCapture(e.pointerId);finishScale(g,cancelled||!moved);};
 const up=ev=>{if(ev.pointerId===e.pointerId){move(ev);done(false);}};
 const cancel=ev=>{if(ev.pointerId===e.pointerId)done(true);};
 const lost=ev=>{if(ev.pointerId===e.pointerId)done(false);};
 const escape=ev=>{if(ev.key==='Escape'){ev.preventDefault();ev.stopImmediatePropagation();done(true);}};
 grip.addEventListener('pointermove',move);grip.addEventListener('pointerup',up);grip.addEventListener('pointercancel',cancel);grip.addEventListener('lostpointercapture',lost);window.addEventListener('keydown',escape,true);
 try{grip.setPointerCapture(e.pointerId);}catch{done(true);}
});
window.addEventListener('keydown',e=>{if(e.key==='Escape'){if(context){hideMenu();return;}if(document.querySelector('dialog[open]'))return;if(mode){mode='';render()}else setOpen(null,true)}});
async function boot(){if(desktop){state=normalize(await invoke('drawer_state'));auto=await invoke('drawer_autostart',{enabled:null}).catch(()=>false);await listen('drawer-state-changed',({payload})=>{if(writing||(payload.cabinetKind&&payload.cabinetKind!==cabinetKind)||payload.rev<=state.rev)return;state=normalize(payload);refreshDockLane(false).then(render).catch(fail)});await listen('drawer-open-settings',({payload})=>openSettings(typeof payload==='string'?payload:'drawers'));await listen(filesCabinet?'file-cabinet-wake':'drawer-cabinet-wake',()=>wakeFileCabinet().catch(fail));await listen('drawer-dock-changed',()=>refreshDockLane(true).catch(()=>{}));await getCurrentWebview().onDragDropEvent(({payload:p})=>{{if(p.type==='enter'||p.type==='over'){fileExternalUntil=Date.now()+2200;if(filePhase!=='shown'){wakeFileCabinet().catch(fail);return;}}else if(p.type==='drop'||p.type==='leave'){fileExternalUntil=Date.now()+900;if(filePhase!=='shown'){if(p.type==='drop')wakeFileCabinet().then(()=>notify('请拖入具体抽屉')).catch(fail);return;}}}if(mode)return;let hit=null;if(p.position){const x=p.position.x/devicePixelRatio,y=p.position.y/devicePixelRatio;hit=[...ds.children].find(n=>insideDrawer(n,x,y));}for(const n of ds.children)n.classList.toggle('drop',n===hit&&p.type!=='drop'&&p.type!=='leave');if((p.type==='enter'||p.type==='over')&&hit){hold=Date.now()+1000;if(!openingPending&&opened!==hit.dataset.id)setOpen(hit.dataset.id)}if(p.type==='drop'&&hit)insert(hit.dataset.id,p.paths||[]);if(p.type==='leave')closeSoon()});}else {try{state=normalize(JSON.parse(localStorage.getItem(previewKey))||state)}catch{}}await refreshDockLane(false);render();await layout(true);if(desktop&&filesCabinet)await invoke('file_cabinet_visibility',{visible:true,focus:false});fileReady=true;fileWakeUntil=Date.now()+350;startFileAutoHide();setInterval(()=>refreshDockLane(true).catch(()=>{}),900);}
// Native monitor and peer-aware allocation. Both cabinets use identical lanes.
async function refreshDockLane(relayout=true){
 if(!desktop)return;
 if(relayout&&(!fileReady||moving||resizing||drag||removing.size||openingPending||filePhase==='hiding'||filePhase==='waking'||fileWakePromise||laneUpdating))return;
 const edge=fileEdge(),seq=++laneQuery;laneUpdating=true;
 try{
  const value=edge==='free'?null:await invoke('drawer_dock_lane',{edge}).catch(()=>null);
  if(seq!==laneQuery||edge!==fileEdge())return;
  const next={edge,shared:value?.shared===true,limit:Number(value?.limit)||0};
  const changed=next.shared!==dockLane.shared||next.edge!==dockLane.edge||Math.abs(next.limit-dockLane.limit)>.5;
  if(relayout&&(moving||resizing||drag||removing.size||openingPending||filePhase==='hiding'||filePhase==='waking'||fileWakePromise))return;
  dockLane=next;
  if(relayout&&changed){requestedLayout='';await layout(true);}
 }finally{if(seq===laneQuery)laneUpdating=false;}
}
// File cabinet auto-hide: a compact native edge tab, not an invisible full window.
function fileEdge(){return state.prefs.snap?state.prefs.edge:'free';}
function fileCanHide(){return fileReady&&state.prefs[hideKey]&&fileEdge()!=='free';}
function fileBusy(){return !!(mode||context||pickerBusy||backupBusy||moving||resizing||drag||removing.size||launches.size||writing||openingPending||Date.now()<hold||Date.now()<fileExternalUntil||document.querySelector('dialog[open],.file-bag'));}
function fileHovered(){return cab.matches(':hover')||fileTab.matches(':hover');}
function fileShift(){const e=fileEdge();return ({left:'translateX(-100%)',right:'translateX(100%)',top:'translateY(-100%)',bottom:'translateY(100%)'})[e]||'translateX(-100%)';}
function filePhaseTo(phase){filePhase=phase;cab.dataset.filePhase=phase;fileTab.hidden=phase!=='hidden';}
function fileMotion(hiding){const shift={transform:fileShift(),opacity:0},normal={transform:'none',opacity:1};return cab.animate(hiding?[normal,shift]:[shift,normal],{duration:matchMedia('(prefers-reduced-motion: reduce)').matches?1:260,easing:'cubic-bezier(.22,.72,.23,1)',fill:'both'});}
async function hideFileCabinet(){
 if(filePhase!=='shown'||!fileCanHide()||fileBusy()||fileHovered())return;
 fileWakeRequested=false;filePhaseTo('hiding');clearTimeout(timer);clearTimeout(closeTimer);
 let a;
 try{
  if(opened){await setOpen(null,true);await new Promise(r=>setTimeout(r,330));}
  if(fileWakeRequested||fileHovered()||fileBusy()||!fileCanHide()){filePhaseTo('shown');return;}
  a=fileMotion(true);await a.finished.catch(()=>{});
  if(fileWakeRequested||fileHovered()||fileBusy()||!fileCanHide()){a.cancel();filePhaseTo('shown');return;}
  filePhaseTo('hidden');fileTab.hidden=true;a.cancel();requestedLayout='';await layout(true);
  if(filePhase==='hidden')fileTab.hidden=false;
 }catch(e){a?.cancel();filePhaseTo('shown');requestedLayout='';await layout(true).catch(()=>{});fileWakeUntil=Date.now()+2000;fail(e);}
 finally{fileIdleSince=0;}
}
function wakeFileCabinet(){
 fileWakeUntil=Date.now()+500;fileIdleSince=0;
 if(filePhase==='shown')return Promise.resolve();
 if(filePhase==='hiding'){fileWakeRequested=true;return new Promise(resolve=>{const t=setInterval(()=>{if(filePhase!=='hiding'){clearInterval(t);resolve(wakeFileCabinet());}},25);});}
 if(fileWakePromise)return fileWakePromise;
 filePhaseTo('waking');requestedLayout='';
 fileWakePromise=(async()=>{let a;try{await layout(true);filePhaseTo('shown');a=fileMotion(false);await a.finished.catch(()=>{});}catch(e){filePhaseTo('hidden');requestedLayout='';await layout(true).catch(()=>{});throw e;}finally{a?.cancel();fileWakePromise=null;fileWakeUntil=Date.now()+500;fileIdleSince=0;}})();return fileWakePromise;
}
function startFileAutoHide(){
 fileTab.addEventListener('pointerenter',()=>wakeFileCabinet().catch(fail));fileTab.addEventListener('click',()=>wakeFileCabinet().catch(fail));
 cab.addEventListener('pointerenter',()=>{fileIdleSince=0;if(filePhase==='hiding')fileWakeRequested=true;});
 setInterval(()=>{
  if(filePhase==='hidden'){if(!fileCanHide())wakeFileCabinet().catch(fail);return;}
  if(filePhase!=='shown'||fileWakePromise||!fileCanHide()||fileBusy()||fileHovered()||Date.now()<fileWakeUntil){fileIdleSince=0;return;}
  if(!fileIdleSince)fileIdleSince=Date.now();
  if(Date.now()-fileIdleSince>=state.prefs[hideDelayKey])hideFileCabinet().catch(fail);
 },100);
}
boot().catch(e=>{fail(e);render()});
