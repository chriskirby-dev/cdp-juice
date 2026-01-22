const http = require('http');
const sid = process.argv[2] || 's-1768525186095-4505';
const host = '127.0.0.1';
const port = 3002;
const path = `/api/inspect/poll?sessionId=${sid}`;
(async ()=>{
  for(let i=0;i<120;i++){
    try{
      const r = await new Promise((res, rej)=>{
        http.get({host,port,path,timeout:3000}, (resp)=>{
          let b='';
          resp.on('data',c=>b+=c);
          resp.on('end',()=>{
            try{ res(JSON.parse(b)); }catch(e){ rej(e); }
          });
        }).on('error', rej);
      });
      if(r && r.events && r.events.length>0){
        console.log(JSON.stringify(r,null,2));
        process.exit(0);
      }
    }catch(e){}
    await new Promise(r=>setTimeout(r,500));
  }
  console.log('TIMEOUT_NO_EVENTS');
  process.exit(1);
})();
