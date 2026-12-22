// Plays full games through the real add-in on a local copy of the NYT board (nytimes.com is never contacted).
//   node tests/play_addin.js dozen fuzzy            hints from the live server
//   API=http://127.0.0.1:5000 node tests/play_addin.js dozen    hints from a local server
// Exits 1 if a game is lost. Needs playwright.
const {chromium}=require('playwright');
const ext=require('path').resolve(__dirname,'..');
const LIVE='https://yianhe.pythonanywhere.com';
const api=process.env.API||LIVE;
const answers=process.argv.slice(2);
const score=(g,a)=>{const r=Array(5).fill('absent'),l=[...a];for(let i=0;i<5;i++)if(g[i]==a[i]){r[i]='correct';l[i]=0}for(let i=0;i<5;i++)if(r[i]=='absent'){const j=l.indexOf(g[i]);if(j>=0){r[i]='present';l[j]=0}}return r};
const html=rows=>'<body>'+Array.from({length:30},(_,i)=>{const r=rows[Math.floor(i/5)];return `<div class="Tile-module_tile__x" data-state="${r?r.s[i%5]:'empty'}">${r?r.g[i%5]:''}</div>`}).join('')+'</body>';
(async()=>{
 const ctx=await chromium.launchPersistentContext('',{channel:'chromium',args:[`--disable-extensions-except=${ext}`,`--load-extension=${ext}`]});
 let rows=[];
 await ctx.route('https://www.nytimes.com/**',r=>r.fulfill({contentType:'text/html',body:html(rows)}));
 await ctx.route('https://yianhe.pythonanywhere.com/**',async r=>{const x=await fetch(r.request().url().replace('https://yianhe.pythonanywhere.com',api));await r.fulfill({status:x.status,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:await x.text()})});
 const p0=await ctx.newPage();await p0.goto('chrome://extensions');
 const id=await p0.evaluate(async()=>(await chrome.developerPrivate.getExtensionsInfo())[0].id);
 const game=await ctx.newPage();
 for(const a of answers){rows=[];let out=[];
  for(let t=0;t<6;t++){
   await game.goto('https://www.nytimes.com/games/wordle/index.html');
   const pop=await ctx.newPage();pop.on('dialog',d=>{console.log('ALERT',d.message());d.dismiss()});
   // the popup is opened as a tab here, so point "active tab" at the game
   await pop.addInitScript(()=>{const q=chrome.tabs.query.bind(chrome.tabs);chrome.tabs.query=(o,cb)=>q({},ts=>cb(ts.filter(x=>x.url&&x.url.includes('nytimes'))))});
   await pop.goto(`chrome-extension://${id}/popup.html`);await pop.click('#parse-wordle');
   await pop.waitForFunction(()=>document.getElementById('parse-wordle').textContent=='Get Hint'&&document.getElementById('possible-count').textContent);
   const g=await pop.evaluate(n=>[...document.querySelectorAll('#board .row')[n].children].slice(0,5).map(c=>c.textContent).join('').toLowerCase(),t);
   await pop.close();rows.push({g,s:score(g,a)});out.push(g);if(g==a)break}
  console.log(a,out.length,(out.at(-1)==a?'SOLVED':(process.exitCode=1,'FAILED')),out.join(' '))}
 await ctx.close()})().catch(e=>{console.error(e);process.exit(1)});
