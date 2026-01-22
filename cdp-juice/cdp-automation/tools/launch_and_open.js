const http = require('http');
const ports = [3002,3001];
(async ()=>{
  for(const port of ports){
    try{
      const resp = await new Promise((res, rej)=>{
        const req = http.request({ hostname: '127.0.0.1', port, path: '/api/launch', method: 'GET', timeout: 5000 }, (r)=>{
          let b=''; r.on('data', c=>b+=c); r.on('end', ()=>res({ port, body: b, statusCode: r.statusCode }));
        });
        req.on('error', rej); req.end();
      });
      try{ const j = JSON.parse(resp.body); console.log('LAUNCHED on port', resp.port); console.log(JSON.stringify(j, null, 2)); process.exit(0); }catch(e){ console.log('Non-JSON response from', resp.port); console.log(resp.body); process.exit(0); }
    }catch(e){}
  }
  console.error('Could not reach server on ports', ports.join(', ')); process.exit(2);
})();
