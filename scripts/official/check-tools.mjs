import { spawn } from 'node:child_process';
const commands=['node','openssl','xmlstarlet','xmlsec1','unzip'];
const results=[];
for(const command of commands){
 const ok=await new Promise((resolve)=>{const child=spawn(command,command==='openssl'?['version']:command==='unzip'?['-v']:['--version'],{stdio:'ignore'});child.on('error',()=>resolve(false));child.on('close',(code)=>resolve(code===0));});
 results.push({command,available:ok});
}
console.log(JSON.stringify(results,null,2));
if(results.some((item)=>!item.available))process.exitCode=1;
