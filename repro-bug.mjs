import puppeteer from 'puppeteer-core'
import fs from 'node:fs'
const BASE='https://juice-menu-eight.vercel.app'
const session=JSON.parse(fs.readFileSync('/tmp/w/rep_session.json','utf8'))
const keys=JSON.parse(fs.readFileSync('/tmp/w/keys.json','utf8'))
const wait=(ms)=>new Promise(r=>setTimeout(r,ms))
const b=await puppeteer.launch({args:['--no-sandbox','--disable-gpu','--lang=ar-EG'],executablePath:'/usr/bin/google-chrome',headless:true})
const ctx=await b.createBrowserContext()
const guest=await ctx.newPage()
await guest.setViewport({width:390,height:844,deviceScaleFactor:2})
await guest.evaluateOnNewDocument(()=>localStorage.setItem('juice-menu-language','ar'))
guest.on('dialog',d=>d.accept())
const stored=()=>guest.evaluate(()=>{const raw=localStorage.getItem('table-session::alharam');return raw?JSON.parse(raw).session_id:null})

await guest.goto(BASE+'/s/alharam?table=1',{waitUntil:'networkidle2',timeout:90000})
await wait(5000)
const s1=await stored()
console.log('scan 1 -> session', s1)

// staff closes table 1 from the tables screen
const res=await fetch(keys.B+'/rest/v1/rpc/close_table_session',{method:'POST',headers:{apikey:keys.ANON,Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},body:JSON.stringify({p_shop_id:'alharam',p_table_number:1})})
console.log('staff closed table 1:', res.status, await res.text())

// the same guest scans the same code again
await guest.reload({waitUntil:'networkidle2'})
await wait(5000)
const s2=await stored()
console.log('scan 2 after the close -> session', s2, 'different from the first:', s1!==s2)

// and orders
await guest.evaluate(()=>document.querySelector('button[aria-label*="أضف"]')?.click())
await wait(1200)
await guest.evaluate(()=>{const x=[...document.querySelectorAll('button')].find(y=>(y.getAttribute('aria-label')||'').includes('طلبك')); x&&x.click()})
await wait(1500)
const placed=await guest.evaluate(()=>{const d=document.querySelector('[role="dialog"]'); if(!d) return 'no-dialog'; const btn=[...d.querySelectorAll('button')].find(x=>x.className.includes('bg-brand')&&!x.disabled); if(!btn) return 'disabled'; btn.click(); return btn.textContent.trim()})
await wait(8000)
console.log('after the close, submitting:', placed, '->', await guest.evaluate(()=>location.href))
await guest.screenshot({path:'/tmp/w/repro-after-close.png'})
await b.close()
