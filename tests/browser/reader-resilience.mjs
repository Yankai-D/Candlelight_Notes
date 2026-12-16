import assert from 'node:assert/strict'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {testBrowser} from '../support/browser.mjs'
import {startTestServer} from '../support/server.mjs'
import {FileLibrary} from '../../server/file-library.mjs'
import {createDemo} from '../../src/demo.ts'
import {ensureNotebooks,selectNotebook,commitNotebook} from '../../shared/notebooks.mjs'
import {paragraph} from '../../shared/document.mjs'
import {illustratedAtlas} from '../fixtures/atlas-illustrated.mjs'
const s=await startTestServer({READING_TREE_FILE_STORAGE:'1'})
let browser
try{
 const store=new FileLibrary({profile:join(s.directory,'profile'),defaultDirectory:join(s.directory,'documents')})
 const {bytes}=await illustratedAtlas()
 const out=process.env.PANGZHU_TEST_OUTPUT||'artifacts/browser/reader-resilience'
 await mkdir(out,{recursive:true})
 for(const id of ['case-a','case-b']){
 const base=selectNotebook(ensureNotebooks({...createDemo(),id,title:id,kind:id==='case-a'?'pdf':'text',filename:id==='case-a'?'qa.pdf':'notes.txt',demo:false,library:undefined,currentChapter:'intro',currentPage:1}),'adaptive')
 const pages=[{number:1,text:'Figure 9: invalid match for crop check.'}]
 const chapters=['intro','attention','formula'].map((cid,k)=>({id:cid,title:'Chapter '+(k+1),sourcePages:[1],status:'ready',content:{type:'doc',content:Array.from({length:18},(_,i)=>paragraph(i===0?'Refer to Figure 9.':('Test paragraph. '.repeat(14)),{sourcePages:[1]}))}}))
 const doc=commitNotebook({...base,chapters,pages})
 await store.command({action:'import',document:doc,source:{name:doc.filename,data:Buffer.from(id==='case-a'?bytes:'Example text').toString('base64')}})
 }
 await store.command({action:'learner-save',value:{background:'',foundations:[],materials:[]},step:'complete'})
 const original=store.index.entries.find(e=>e.id==='case-a').notePath
 browser=await testBrowser()
 const p=await browser.newPage(),actions=[],errors=[]
 p.setDefaultTimeout(7000)
 await p.setViewport({width:1440,height:900})
 await p.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}])
 await p.setRequestInterception(true)
 p.on('pageerror',e=>errors.push(e.message))
 p.on('request',r=>{
 if(r.url().startsWith('http')&&!r.url().startsWith(s.base+'/'))return void r.abort()
 if(r.url().endsWith('/api/edit'))return void r.abort()
 if(r.url().endsWith('/api/storage'))actions.push(JSON.parse(r.postData()).action)
 void r.continue()
 })
 await p.goto(s.base,{waitUntil:'networkidle0'})
 const open=id=>'[aria-label="打开 '+id+'"]'
 await p.waitForSelector(open('case-a'))
 await p.click(open('case-a'))
 await p.waitForSelector('.tiptap[contenteditable="true"]')
 await delay(1500)
 actions.length=0
 for(const cid of ['attention','formula','intro']){
 await p.select('[aria-label="跳转到章节"]',cid)
 await delay(650)
 }

 assert.ok(!actions.includes('file')&&!actions.includes('save'),'Unresolved figures must not rescan on navigation')
 const reader='.source-modal-content ',viewport=reader+'.source-context-viewport'
 const click=async text=>{
   for(const btn of await p.$$('button'))if(await btn.evaluate(b=>b.innerText.trim(),text)===text){await btn.click();return}
   throw new Error('Missing button '+text)
 }
 const zoom=()=>p.$eval(reader+'.source-scale',el=>el.innerText)
 const plus=reader+'[aria-label="放大原文"]'
 const center=()=>p.$eval(viewport,root=>{
   const r=root.getBoundingClientRect(),a=root.querySelector('.pdf-context-canvas').getBoundingClientRect()
   return [(r.left+root.clientWidth/2-a.left)/a.width,(r.top+root.clientHeight/2-a.top)/a.height]
 })
 const expand=async()=>{await p.click('[aria-label="展开原文"]');await p.waitForSelector(plus)}
 const close=async()=>{await p.click('dialog [aria-label="关闭弹窗"]');await p.waitForSelector(viewport,{hidden:true})}
 await expand()
 await p.waitForFunction(()=>document.querySelector('.source-modal-content canvas')?.width>400)
 await delay(400)
 await p.$eval(viewport,el=>{el.scrollTop=80})
 const initial=await center()
 await p.$eval(viewport,root=>{
   const canvas=root.querySelector('canvas'), probe=document.createElement('canvas')
   probe.width=64;probe.height=84
   const ctx=probe.getContext('2d',{willReadFrequently:true})
   const stats={frames:0,blank:0,loading:0,commits:0}
   const observer=new MutationObserver(records=>stats.commits+=records.length)
   observer.observe(canvas,{attributes:true,attributeFilter:['width']})
   let id
   function sample(){
     stats.frames++
     ctx.clearRect(0,0,64,84)
     if(canvas.isConnected&&canvas.width&&canvas.height)ctx.drawImage(canvas,0,0,64,84)
     const pixels=ctx.getImageData(0,0,64,84).data
     if(!pixels.some((v,i)=>i%4===0&&v<245&&pixels[i+3]>128))stats.blank++
     if(root.querySelector('.source-loading'))stats.loading++
     id=requestAnimationFrame(sample)
   }
   sample()
   root.finishSampling=()=>{cancelAnimationFrame(id);observer.disconnect();return stats}
 })
 for(let i=0;i<4;i++)await p.click(plus)
 await delay(500)
 const frames=await p.$eval(viewport,root=>root.finishSampling())
 console.log('Zoom frames',frames)
 assert.ok(frames.frames>1&&frames.blank===0&&frames.loading===0,JSON.stringify(frames))
 assert.ok(frames.commits>0&&frames.commits<4,'Rapid zoom should coalesce paints')
 assert.equal(await zoom(),'175%')
 const after=await center()
 assert.ok(after.every((x,i)=>Math.abs(x-initial[i])<.01),'Zoom drift '+JSON.stringify({initial,after}))
 assert.ok(await p.$eval(viewport,el=>el.scrollWidth>el.clientWidth&&el.querySelector('canvas').width>el.clientWidth*1.6))
 await p.screenshot({path:join(out,'zoom.png')})
 const bounds=await p.$eval(viewport,el=>{const r=el.getBoundingClientRect();return {x:r.left+200,y:r.top+200,left:el.scrollLeft,top:el.scrollTop}})
 await p.mouse.move(bounds.x,bounds.y);await p.mouse.down()
 await p.mouse.move(bounds.x-64,bounds.y-42,{steps:4});await p.mouse.up()
 assert.ok(await p.$eval(viewport,(el,old)=>el.scrollLeft>=old.left+62&&el.scrollTop>=old.top+40,bounds))
 await p.click(reader+'[aria-label="缩小原文"]')
 assert.equal(await zoom(),'150%')
 await p.click(reader+'.source-scale')
 assert.equal(await zoom(),'100%')
 await p.$eval(viewport,el=>{const r=el.getBoundingClientRect();el.dispatchEvent(new WheelEvent('wheel',{ctrlKey:true,deltaY:-60,bubbles:true,cancelable:true,clientX:r.left+120,clientY:r.top+210}))})
 await p.waitForFunction(()=>document.querySelector('.source-scale')?.textContent==='110%')
 await p.keyboard.down('Control');await p.keyboard.press('0');await p.keyboard.up('Control')
 assert.equal(await zoom(),'100%')
 await p.setViewport({width:390,height:844});await delay(250)
 for(let i=0;i<7;i++)await p.click(plus)
 assert.equal(await zoom(),'300%')
 assert.ok(await p.$eval('dialog',el=>el.scrollWidth<=el.clientWidth+1))
 await p.screenshot({path:join(out,'zoom-mobile.png')})
 await close();await p.setViewport({width:1440,height:900});await delay(400)
 assert.equal(actions.filter(x=>x==='save').length,0)
 console.log('PDF zoom and focus passed',initial,after)
 const conflict=async(id,marker)=>{
   const path=store.index.entries.find(e=>e.id===id).notePath
   const ext=JSON.parse(await readFile(path,'utf8'));ext.title='Disk '+id
   await writeFile(path,JSON.stringify(ext))
   await p.click('[data-note-chapter="intro"] .tiptap p')
   await p.keyboard.type(marker)
   await p.waitForSelector('.save-error')
 }
 actions.length=0
 await conflict('case-a','localEdit')
 await p.click('[aria-label="资料库"]')
 await p.waitForSelector('.conflict-link')
 await p.click(open('case-b'))
 await p.waitForSelector('.reading-route')
 assert.equal(await p.$('.save-error'),null)
 assert.equal(actions.filter(x=>x==='save').length,1)
 await expand()
 await p.click(plus)
 assert.equal(await p.$eval(reader+'.source-flow-text',el=>getComputedStyle(el).fontSize),'17.6px')
 await close()
 await conflict('case-b','secondEdit')
 await p.click('[aria-label="资料库"]')
 await p.waitForSelector(open('case-a'));await p.click(open('case-a'))
 await p.waitForSelector('.save-error')
 assert.ok(await p.$eval('.tiptap',el=>el.textContent.includes('localEdit')))
 assert.equal(actions.filter(x=>x==='save').length,2)
 await click('处理保存冲突');await p.waitForSelector('.recovery-columns')
 await click('当前修改另存为新笔记')
 await p.waitForSelector(open('case-a · 本地副本'))
 await p.click(open('case-b'));await p.waitForSelector('.save-error')
 assert.ok(await p.$eval('.tiptap',el=>el.textContent.includes('secondEdit')))
 await click('处理保存冲突');await p.waitForSelector('.recovery-columns')
 await Promise.all([p.waitForNavigation(),click('当前修改另存为新笔记')])
 await p.waitForSelector(open('case-b · 本地副本'))
 const index=JSON.parse(await readFile(join(s.directory,'profile','library-index.json'),'utf8'))
 for(const [id,marker] of [['case-a','localEdit'],['case-b','secondEdit']]){
   const path=index.entries.find(e=>e.id===id).notePath
   assert.equal(JSON.parse(await readFile(path,'utf8')).title,'Disk '+id)
   assert.ok((await readFile(index.entries.find(e=>e.title===id+' · 本地副本').notePath,'utf8')).includes(marker))
 }
 assert.deepEqual(errors,[])
 console.log('Text zoom, missing figure cache, two independent conflicts and both copies passed')
}finally{await browser?.close();await s.stop()}
