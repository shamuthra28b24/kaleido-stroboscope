const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'game.js'), 'utf8');
const page = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const styles = fs.readFileSync(path.join(__dirname, '..', 'style.css'), 'utf8');

class Element {
  constructor(){this.hidden=false;this.disabled=false;this.textContent='';this.innerHTML='';this.children=[];this.handlers={};this.dataset={};}
  addEventListener(type,handler){this.handlers[type]=handler}
  appendChild(child){this.children.push(child)}
  focus(){this.focused=true}
}

function createGame(storage={}, reduceMotion=false, storageThrows=false, writeThrows=storageThrows){
  const elements=new Map();
  let activeElement=null;
  const get=s=>{if(!elements.has(s))elements.set(s,new Element());return elements.get(s)};
  Element.prototype.focus=function(){this.focused=true;activeElement=this};
  const canvas=get('#board');canvas.width=1000;canvas.height=700;canvas.getContext=()=>({});canvas.addEventListener=Element.prototype.addEventListener;canvas.getBoundingClientRect=()=>({left:0,top:0,width:500,height:350});
  const windowEvents={};
  const documentEvents={};
  const sandbox={
    document:{hidden:false,events:documentEvents,addEventListener(type,handler){documentEvents[type]=handler},get activeElement(){return activeElement},querySelector:get,querySelectorAll:()=>[],createElement:()=>new Element()},
    window:{events:windowEvents,addEventListener(type,handler){windowEvents[type]=handler},matchMedia:()=>({matches:reduceMotion})},
    localStorage:{getItem:key=>{if(storageThrows)throw Error('storage disabled');return storage[key]??null},setItem:(key,value)=>{if(writeThrows)throw Error('storage disabled');storage[key]=value}},
    requestAnimationFrame(){}
  };
  const hook=`
    globalThis.gameTest={
      levels,get state(){return state},get levelIndex(){return levelIndex},get puzzle(){return puzzle},get moves(){return moves},get remaining(){return remaining},get elapsed(){return elapsed},get unlocked(){return unlocked},get completed(){return completed},get records(){return records},get selected(){return selected},set selected(value){selected=value},get history(){return history},get message(){return message},
      startLevel,changeSelected,undo,reset,hint,pause,strobe,allAligned,alignedRingCount,alignedMirrorCount,beamRoute,mirrorAngle,mirrorLabel,ringMotion,strobeOpacity,currentBeat,update,renderMenu,setElapsed(value){elapsed=value},keyDown(event){window.events.keydown(event)},visibilityChange(hidden){document.hidden=hidden;document.events.visibilitychange()}
    };
    renderMenu();requestAnimationFrame(frame);
  })();`;
  const instrumented=source.replace('  renderMenu();requestAnimationFrame(frame);\n})();',hook);
  assert.notEqual(instrumented,source,'test hook inserted');
  vm.runInNewContext(instrumented,sandbox);
  sandbox.gameTest.elements=elements;sandbox.gameTest.storage=storage;
  return sandbox.gameTest;
}

function solveCurrent(game){
  for(let i=0;i<game.puzzle.rings.length;i++){
    game.selected={type:'ring',index:i};const ring=game.puzzle.rings[i];
    while(ring.step!==ring.goal){const cw=(ring.goal-ring.step+12)%12,ccw=(ring.step-ring.goal+12)%12;game.changeSelected(cw<=ccw?1:-1)}
  }
  for(let i=0;i<game.puzzle.mirrors.length;i++){
    game.selected={type:'mirror',index:i};const mirror=game.puzzle.mirrors[i];
    while(mirror.position!==mirror.goal){const cw=(mirror.goal-mirror.position+4)%4,ccw=(mirror.position-mirror.goal+4)%4;game.changeSelected(cw<=ccw?1:-1)}
  }
}

test('the game defines three puzzles within their move budgets',()=>{
  const g=createGame();
  assert.equal(g.levels.length,3);
  assert.deepEqual(Array.from(g.levels,l=>l.rings.length),[4,5,6]);
  assert.deepEqual(Array.from(g.levels,l=>l.moves),[12,15,20]);
  assert.deepEqual(Array.from(g.levels,l=>l.mirrors.length),[0,3,3]);
});

test('a shortest alignment path solves every puzzle within its move limit',()=>{
  const g=createGame({kaleidoStroboscopeProgress:'{"unlocked":3}'});
  for(let i=0;i<g.levels.length;i++){
    g.startLevel(i);solveCurrent(g);assert.ok(g.moves<=g.levels[i].moves,`${g.levels[i].name}: ${g.moves}/${g.levels[i].moves}`);
    g.setElapsed(g.levels[i].flash*3+.1);g.strobe();assert.ok(['levelwin','final'].includes(g.state),`${g.levels[i].name} should accept its target flash`);
  }
});

test('level cards preview each puzzle timer and target flash',()=>{
  const g=createGame();const cards=g.elements.get('#levelCards').children;
  assert.equal(cards.length,3);
  assert.match(cards[0].innerHTML,/3 MIN · FLASH 03/);
  assert.match(cards[1].innerHTML,/3 MIN · FLASH 04/);
  assert.match(cards[2].innerHTML,/3 MIN · FLASH 05/);
});

test('level cards display saved personal bests',()=>{
  const g=createGame({kaleidoStroboscopeProgress:JSON.stringify({unlocked:2,records:{0:{moves:7,seconds:65}}})});
  assert.match(g.elements.get('#levelCards').children[0].innerHTML,/BEST 7 MOVES · 01:05/);
  assert.doesNotMatch(g.elements.get('#levelCards').children[1].innerHTML,/BEST/);
});

test('invalid saved personal bests are ignored safely',()=>{
  const g=createGame({kaleidoStroboscopeProgress:JSON.stringify({unlocked:3,records:{0:{moves:99,seconds:60},1:{moves:5,seconds:-2},2:'corrupt'}})});
  assert.doesNotMatch(g.elements.get('#levelCards').children[0].innerHTML,/BEST/);
  assert.doesNotMatch(g.elements.get('#levelCards').children[1].innerHTML,/BEST/);
  assert.doesNotMatch(g.elements.get('#levelCards').children[2].innerHTML,/BEST/);
});

test('invalid unlock metadata cannot unlock puzzles or claim completion',()=>{
  const g=createGame({kaleidoStroboscopeProgress:'{"unlocked":"3","completed":"true"}'});
  assert.equal(g.unlocked,1);assert.equal(g.completed,false);
  assert.equal(g.elements.get('#levelCards').children[1].disabled,true);
});

test('completion metadata cannot contradict a partially unlocked run',()=>{
  const g=createGame({kaleidoStroboscopeProgress:'{"unlocked":1,"completed":true}'});
  assert.equal(g.completed,false);assert.match(g.elements.get('#savedMessage').textContent,/Progress saves/);
});

test('completion overlay reports when saving progress fails',()=>{
  const g=createGame({},false,false,true);g.startLevel(0);solveCurrent(g);g.setElapsed(g.levels[0].flash*3+.1);g.strobe();
  assert.match(g.elements.get('#overlayText').textContent,/could not be saved/);
});

test('menu explains when browser storage is unavailable',()=>{
  const g=createGame({},false,true);assert.match(g.elements.get('#savedMessage').textContent,/session only/i);
});

test('game overlays expose a named modal dialog to assistive technology',()=>{
  assert.match(page,/role="dialog" aria-modal="true" aria-labelledby="overlayTitle" aria-describedby="overlayText"/);
});

test('canvas instructions are available to assistive technology and keyboard focus',()=>{
  assert.match(page,/<canvas id="board"[^>]*aria-describedby="boardHelp" tabindex="0"/);
  assert.match(page,/<span id="boardHelp" class="visually-hidden">Select a ring or mirror/);
  assert.match(styles,/\.visually-hidden\{/);
});

test('starting a puzzle places keyboard focus on its interactive board',()=>{
  const g=createGame();g.startLevel(0);assert.equal(g.elements.get('#board').focused,true);
});

test('opening an overlay moves keyboard focus to its primary action',()=>{
  const g=createGame();g.startLevel(0);g.pause();assert.equal(g.elements.get('#overlayPrimary').focused,true);
});

test('resuming a paused puzzle returns focus to the pause control',()=>{
  const g=createGame();g.startLevel(0);g.pause();g.elements.get('#overlayPrimary').onclick();
  assert.equal(g.elements.get('#pauseButton').focused,true);
});

test('returning from a puzzle dialog focuses the level selection',()=>{
  const g=createGame();g.startLevel(0);g.pause();g.elements.get('#overlaySecondary').onclick();
  assert.equal(g.state,'menu');assert.equal(g.elements.get('#levelCards').children[0].focused,true);
});

test('pausing clears any in-progress strobe flash',()=>{
  const g=createGame();g.startLevel(0);g.strobe();assert.ok(g.strobeOpacity()>0);g.pause();assert.equal(g.strobeOpacity(),0);
});

test('keyboard focus wraps among modal actions while the dialog is open',()=>{
  const g=createGame();g.startLevel(0);g.pause();let prevented=false;
  g.elements.get('#overlaySecondary').focus();
  g.keyDown({key:'Tab',repeat:false,shiftKey:false,preventDefault(){prevented=true}});
  assert.equal(g.elements.get('#overlayPrimary').focused,true);assert.equal(prevented,true);
  g.elements.get('#overlayPrimary').focus();
  g.keyDown({key:'Tab',repeat:false,shiftKey:true,preventDefault(){}});
  assert.equal(g.elements.get('#overlaySecondary').focused,true);
});

test('keyboard users get visible focus and reduced-motion styling',()=>{
  assert.match(styles,/:focus-visible/);
  assert.match(styles,/prefers-reduced-motion:\s*reduce/);
});

test('primary game controls meet the 44 pixel touch target minimum',()=>{
  assert.match(styles,/\.quiet,\.utility-deck button,\.turn,\.strobe\{min-height:44px\}/);
  assert.match(styles,/\.turn\{width:44px;height:44px\}/);
});

test('reduced motion preference removes ambient ring drift',()=>{
  const motionUser=createGame(),quietUser=createGame({},true);motionUser.startLevel(0);quietUser.startLevel(0);
  motionUser.setElapsed(1);quietUser.setElapsed(1);
  assert.notEqual(motionUser.ringMotion(motionUser.puzzle.rings[0]),0);
  assert.equal(quietUser.ringMotion(quietUser.puzzle.rings[0]),0);
});

test('reduced motion preference softens the canvas strobe flash',()=>{
  const regular=createGame(),quiet=createGame({},true);regular.startLevel(0);quiet.startLevel(0);regular.strobe();quiet.strobe();
  assert.ok(quiet.strobeOpacity()<regular.strobeOpacity());
});

test('the flash status includes an accessible pulse progress indicator',()=>{
  assert.match(page,/<progress id="beatProgress" max="1" value="0" aria-label="Current strobe pulse progress">/);
  const g=createGame();g.startLevel(0);g.setElapsed(.41);g.update(0);
  assert.ok(g.elements.get('#beatProgress').value>.45&&g.elements.get('#beatProgress').value<.55);
  g.setElapsed(1.2);g.update(0);assert.equal(g.elements.get('#beatProgress').value,0);
});

test('timer warns at thirty seconds and clears urgency above threshold',()=>{
  const g=createGame();g.startLevel(0);g.update(149.8);
  assert.equal(g.elements.get('#timeLeft').dataset.urgent,'false');
  g.update(.3);assert.equal(g.elements.get('#timeLeft').dataset.urgent,'true');
  assert.match(styles,/#timeLeft\[data-urgent="true"\]/);
});

test('a wrong flash cannot finish a correctly aligned puzzle',()=>{
  const g=createGame();g.startLevel(0);solveCurrent(g);g.setElapsed(.12);g.strobe();
  assert.equal(g.state,'play');
  assert.match(g.message,/target responds to flash/i);
});

test('undo, reset, hint, timer, and pause preserve their contracts',()=>{
  const g=createGame();g.startLevel(0);g.selected={type:'ring',index:0};const initial=g.puzzle.rings[0].step;
  g.changeSelected(1);assert.equal(g.moves,1);g.undo();assert.equal(g.puzzle.rings[0].step,initial);assert.equal(g.moves,0);
  g.changeSelected(1);g.hint();assert.equal(g.moves,1);g.reset();assert.equal(g.moves,0);assert.equal(g.puzzle.rings[0].step,initial);
  const before=g.remaining;g.update(2);assert.equal(g.remaining,before-2);g.pause();const paused=g.remaining;g.update(4);assert.equal(g.remaining,paused);
});

test('the final allowed turn can be undone before the next turn fails',()=>{
  const g=createGame();g.startLevel(0);
  for(let i=0;i<g.levels[0].moves;i++)g.changeSelected(1);
  assert.equal(g.state,'play');assert.equal(g.moves,g.levels[0].moves);
  g.undo();assert.equal(g.state,'play');assert.equal(g.moves,g.levels[0].moves-1);
  g.changeSelected(1);g.changeSelected(1);assert.equal(g.state,'failed');
});

test('game controls disable while paused and recover on resume',()=>{
  const g=createGame();g.startLevel(0);g.pause();
  for(const id of ['#strobeButton','#turnLeft','#turnRight','#hintButton','#pauseButton','#resetButton','#undoButton'])assert.equal(g.elements.get(id).disabled,true,id);
  g.elements.get('#overlayPrimary').onclick();
  assert.equal(g.state,'play');assert.equal(g.elements.get('#strobeButton').disabled,false);assert.equal(g.elements.get('#resetButton').disabled,false);
});

test('switching away pauses the countdown automatically',()=>{
  const g=createGame();g.startLevel(0);g.update(1);const left=g.remaining;
  g.visibilityChange(true);assert.equal(g.state,'paused');g.update(20);assert.equal(g.remaining,left);
  g.visibilityChange(false);assert.equal(g.state,'paused');
});

test('held arrow keys do not spend repeated moves',()=>{
  const g=createGame();g.startLevel(0);
  g.keyDown({key:'ArrowRight',repeat:true,preventDefault(){}});
  assert.equal(g.moves,0);
  g.keyDown({key:'ArrowRight',repeat:false,preventDefault(){}});
  assert.equal(g.moves,1);
});

test('H shows a free hint for the current puzzle',()=>{
  const g=createGame();g.startLevel(0);g.keyDown({key:'h',repeat:false,preventDefault(){}});
  assert.match(g.message,/Hint · Ring 1/);assert.equal(g.moves,0);
  assert.match(page,/id="hintButton">◎ Hint <kbd>H<\/kbd>/);
});

test('P pauses and resumes without resetting the puzzle',()=>{
  const g=createGame();g.startLevel(0);g.changeSelected(1);g.keyDown({key:'p',repeat:false,preventDefault(){}});
  assert.equal(g.state,'paused');g.keyDown({key:'p',repeat:false,preventDefault(){}});
  assert.equal(g.state,'play');assert.equal(g.moves,1);assert.match(page,/P \/ ESC/);
});

test('number keys select rings and Shift plus number selects mirrors',()=>{
  const g=createGame({kaleidoStroboscopeProgress:'{"unlocked":3}'});g.startLevel(2);
  g.keyDown({key:'6',code:'Digit6',repeat:false,shiftKey:false,preventDefault(){}});
  assert.deepEqual({...g.selected},{type:'ring',index:5});
  g.keyDown({key:'@',code:'Digit2',repeat:false,shiftKey:true,preventDefault(){}});
  assert.deepEqual({...g.selected},{type:'mirror',index:1});
  assert.equal(g.elements.get('#selectedLabel').textContent,'Mirror 2');
  assert.match(page,/id="selectedLabel" aria-live="polite" aria-atomic="true"/);
  assert.equal(g.moves,0);
});

test('pointer selection maps responsive canvas coordinates to game space',()=>{
  const g=createGame({'kaleidoStroboscopeProgress':'{"unlocked":3}'});g.startLevel(1);
  g.elements.get('#board').handlers.pointerdown({clientX:198,clientY:175});
  assert.deepEqual({...g.selected},{type:'ring',index:0});
  g.elements.get('#board').handlers.pointerdown({clientX:285,clientY:86});
  assert.deepEqual({...g.selected},{type:'mirror',index:0});
});

test('alignment tallies count rings and mirrors independently',()=>{
  const g=createGame({kaleidoStroboscopeProgress:'{"unlocked":3}'});g.startLevel(2);
  assert.equal(g.alignedRingCount(),0);assert.equal(g.alignedMirrorCount(),0);
  g.selected={type:'ring',index:0};g.changeSelected(1);g.changeSelected(1);
  assert.equal(g.alignedRingCount(),1);assert.equal(g.alignedMirrorCount(),0);
  g.selected={type:'mirror',index:0};g.changeSelected(1);
  assert.equal(g.alignedMirrorCount(),1);
});

test('mirror readouts report their normalized 45 degree orientation',()=>{
  const g=createGame();assert.deepEqual([0,1,2,3,4,-1].map(g.mirrorAngle),[0,45,90,135,0,135]);
});

test('mirror labels distinguish alignment without relying on color',()=>{
  const g=createGame({kaleidoStroboscopeProgress:'{"unlocked":3}'});g.startLevel(1);const mirror=g.puzzle.mirrors[0];
  assert.match(g.mirrorLabel(mirror,0),/0° ×$/);mirror.position=mirror.goal;
  assert.match(g.mirrorLabel(mirror,0),/90° ✓$/);
});

test('light stops at the first misaligned mirror and reaches the receiver when solved',()=>{
  const g=createGame({kaleidoStroboscopeProgress:'{"unlocked":3}'});g.startLevel(1);
  assert.equal(g.beamRoute().filter(s=>s.kind==='incoming').length,1);
  g.selected={type:'mirror',index:0};g.changeSelected(1);g.changeSelected(1);
  assert.equal(g.beamRoute().filter(s=>s.kind==='incoming').length,2);
  for(let i=1;i<g.puzzle.mirrors.length;i++){g.selected={type:'mirror',index:i};const m=g.puzzle.mirrors[i],cw=(m.goal-m.position+4)%4,ccw=(m.position-m.goal+4)%4;for(let n=0;n<Math.min(cw,ccw);n++)g.changeSelected(cw<=ccw?1:-1)}
  assert.equal(g.beamRoute().at(-1).kind,'receiver');
});

test('each solved puzzle unlocks the next and completion is saved',()=>{
  const storage={},g=createGame(storage);g.startLevel(0);
  for(let i=0;i<3;i++){
    solveCurrent(g);g.setElapsed(g.levels[g.levelIndex].flash*3+.12);g.strobe();
    if(i<2){assert.equal(g.state,'levelwin');g.elements.get('#overlayPrimary').onclick()}
  }
  assert.equal(g.state,'final');assert.equal(g.completed,true);assert.equal(g.unlocked,3);
  assert.equal(JSON.parse(storage.kaleidoStroboscopeProgress).completed,true);
});

test('completed puzzles save best move and time records without worsening them',()=>{
  const storage={},g=createGame(storage);g.startLevel(0);solveCurrent(g);g.setElapsed(g.levels[0].flash*3+.12);g.strobe();
  const first={...g.records[0]};assert.equal(JSON.parse(storage.kaleidoStroboscopeProgress).records[0].moves,first.moves);
  g.startLevel(0);solveCurrent(g);g.setElapsed(g.levels[0].flash*3+.12);g.strobe();
  assert.deepEqual({...g.records[0]},first);
});

test('victory dialogs summarize the completed run record',()=>{
  const g=createGame();g.startLevel(0);solveCurrent(g);g.setElapsed(6.1);g.strobe();
  assert.match(g.elements.get('#overlayText').textContent,/Best: \d+ moves · 00:06/);
});
