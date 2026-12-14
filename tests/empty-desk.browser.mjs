// An empty desk opens on a new Doc: a fresh install at boot, a desk just
// made, and a desk with only Trash. A desk with files but nothing to land
// on keeps the "No file selected" pane. Same setup as startup.browser.mjs:
// npm run dev, then ENNOUS_PLAYWRIGHT_MODULE=… node tests/empty-desk.browser.mjs
const { chromium } = await import(process.env.ENNOUS_PLAYWRIGHT_MODULE || 'playwright-core');
import assert from 'node:assert/strict';
const browser = await chromium.launch({executablePath: process.env.ENNOUS_CHROMIUM || '/usr/bin/chromium', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']});
async function run(scenario) {
  const page = await browser.newPage();
  page.on('pageerror', e => console.log('PAGE ERROR', e.message));
  await page.route('**/harness', r => r.fulfill({contentType:'text/html',body:'<div id="app"><div id="editor-container"></div><div id="editor-empty-state"></div><div id="notebook-container"></div><div id="pdf-container"></div><div id="stack-container"></div></div>'}));
  await page.goto('http://localhost:5173/harness');
  const out = await page.evaluate(async (scenario) => {
    const calls = [];
    const file = (id,type='document') => ({id:'node-'+id,fileId:id,type,name:id,children:[]});
    const desk = (id, inbox, extra=[]) => ({id,type:'desk',name:id,children:[{id:'__inbox__:'+id,type:'project',name:'Inbox',children:inbox},...extra,...['images','archive','trash'].map(k=>({id:`__${k}__:${id}`,type:'folder',name:k,children:k==='trash'&&scenario==='trash-only'?[file('gone')]:[]}))]});
    let tree, disk, files;
    if (scenario === 'fresh') { tree = []; disk = {}; files = []; }
    else if (scenario === 'trash-only') { tree=[desk('a',[])]; disk={activeDeskId:'a',desks:[{id:'a'}],useDesks:true}; files=[{id:'gone',name:'gone',content:null}]; }
    else { // desk with a file in a folder but no landing file
      tree=[desk('a',[],[{id:'f1',type:'folder',name:'F',children:[file('x')]}])]; disk={activeDeskId:'a',desks:[{id:'a'}],useDesks:true}; files=[{id:'x',name:'x',content:null}];
    }
    let n = 0;
    window.__TAURI_INTERNALS__ = { metadata:{currentWindow:{label:'main'},currentWebview:{label:'main'}}, transformCallback:()=>1, convertFileSrc:x=>x, invoke:async(cmd,args)=>{
      calls.push(cmd);
      if(cmd==='get_settings') return structuredClone(disk);
      if(cmd==='list_files') return structuredClone(files);
      if(cmd==='get_file_tree') return structuredClone(tree);
      if(cmd==='load_file') return {id:args.id,name:args.id,content:`Body of ${args.id}`,hash:'hash'};
      if(cmd==='patch_settings') {Object.assign(disk,args.patch);return disk;}
      if(cmd==='save_file_tree') return args.tree;
      if(cmd==='create_file') return {id:'new'+(++n),name:'Untitled',content:'',modified:0};
      if(cmd==='file_availability') return {available:true};
      return null;
    }};
    const { AppState } = await import('/src/state/state.js');
    const state = new AppState();
    await state.init();
    clearInterval(state.autosaveInterval);
    const {createEditor} = await import('/src/editor/editor.js');
    state.setEditor(createEditor(document.getElementById('editor-container'),state));
    const {setupModeSwitching} = await import('/src/main-modes.js');
    await setupModeSwitching(state);
    const deskOf = id => state.getActiveDesk()?.id;
    const boot = { current: state.currentFileId, empty: document.body.classList.contains('empty-mode'), inbox: state.getActiveDesk()?.children.find(c=>c.id.startsWith('__inbox__'))?.children.map(c=>c.fileId) };
    // New desk → switch → should land on a new Doc in that desk's Inbox.
    const { openLastFileForDesk } = await import('/src/state/state-desks-ops.js');
    const id = await state.createDesk('Fresh');
    await state.setActiveDesk(id);
    await openLastFileForDesk(state, id); // what main.js's listener does
    const fresh = state.fileTree.find(d=>d.id===id);
    const freshInbox = fresh.children.find(c=>c.id==='__inbox__:'+id).children.map(c=>c.fileId);
    // Switch away and back: no second Untitled.
    const firstDesk = state.fileTree.find(d=>d.type==='desk' && d.id!==id).id;
    await state.setActiveDesk(firstDesk); await openLastFileForDesk(state, firstDesk);
    await state.setActiveDesk(id); await openLastFileForDesk(state, id);
    const freshInbox2 = fresh.children.find(c=>c.id==='__inbox__:'+id).children.map(c=>c.fileId);
    return { boot, newDesk: { current: state.currentFileId, inbox: freshInbox, inboxAfterRoundTrip: freshInbox2, empty: document.body.classList.contains('empty-mode') } };
  }, scenario);
  await page.close();
  return out;
}
const fresh = await run('fresh');
console.log('fresh', JSON.stringify(fresh));
assert.equal(fresh.boot.empty, false); assert.equal(fresh.boot.current, 'new1'); assert.deepEqual(fresh.boot.inbox, ['new1']);
assert.deepEqual(fresh.newDesk.inbox, ['new2']); assert.deepEqual(fresh.newDesk.inboxAfterRoundTrip, ['new2']); assert.equal(fresh.newDesk.current, 'new2'); assert.equal(fresh.newDesk.empty, false);
const trash = await run('trash-only');
console.log('trash-only', JSON.stringify(trash));
assert.equal(trash.boot.current, 'new1');
const filed = await run('filed');
console.log('filed', JSON.stringify(filed));
assert.equal(filed.boot.empty, true); assert.equal(filed.boot.current, null);
assert.equal(filed.newDesk.current, 'new1');
await browser.close();
console.log('OK');
