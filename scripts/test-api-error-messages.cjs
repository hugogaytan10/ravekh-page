const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {transformSync}=require('esbuild');
const cache=new Map();
const root=path.resolve(__dirname,'..');
const reason='El empleado debe registrar su entrada antes de asignar el fondo.';
let status=409,payload={message:'Error',error:reason};
function load(file){
  if(cache.has(file))return cache.get(file).exports;
  const module={exports:{}};cache.set(file,module);
  const code=transformSync(fs.readFileSync(file,'utf8'),{loader:'ts',format:'cjs',target:'node18'}).code;
  const requireMock=id=>{
    if(id==='./sessionFetch')return {authenticatedFetch:async()=>new Response(JSON.stringify(payload),{status})};
    if(id.endsWith('/posBranch'))return {readActivePosBranchId:()=>1};
    if(id.startsWith('.'))return load(path.resolve(path.dirname(file),id+'.ts'));
    throw Error('Unexpected import: '+id);
  };
  new Function('require','module','exports',code)(requireMock,module,module.exports);return module.exports;
}
async function main(){
  const {getApiErrorMessage}=load(path.join(root,'src/new/core/api/apiErrorMessage.ts'));
  const {FetchHttpClient}=load(path.join(root,'src/new/core/api/FetchHttpClient.ts'));
  assert.equal(getApiErrorMessage(payload,409),reason);
  assert.equal(getApiErrorMessage({message:reason,error:reason},409),reason);
  assert.equal(getApiErrorMessage({error:{message:reason}},409),reason);
  assert.equal(getApiErrorMessage({message:reason,error:'CONFLICT'},409),reason);
  assert.equal(getApiErrorMessage({message:'No se pudo guardar.',error:'SQL details'},500),'No se pudo guardar.');
  assert.equal(getApiErrorMessage({error:{}},409),'No se pudo completar la solicitud (HTTP 409).');
  const client=new FetchHttpClient('https://example.test/api/');
  const request={path:'employee-attendance/team/1/cash-fund',method:'POST',token:'test-token',branchId:1,body:{openingCash:100}};
  for(const method of ['request','requestStatus'])await assert.rejects(client[method](request),error=>{
    assert.equal(error.status,409);assert.equal(error.message,reason);assert.deepEqual(error.payload,payload);return true;
  });
  status=201;payload={cashShift:{id:'10'}};
  assert.deepEqual(await client.request(request),payload);
  assert.equal(await client.requestStatus(request),201);
  console.log('PASS: detailed reasons in request/requestStatus, legacy payloads, server fallback and successful assignments.');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
