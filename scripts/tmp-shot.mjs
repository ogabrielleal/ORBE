import {chromium} from 'playwright';
process.loadEnvFile('.env');
const b=await chromium.launch({channel:process.env.ORBE_BROWSER||'chrome'});
try{
const p=await b.newPage({locale:'pt-BR',viewport:{width:1280,height:1000}});p.setDefaultTimeout(20000);
await p.goto('http://localhost:3000/inicio');await p.waitForURL('http://localhost:8080/realms/orbe/**');
await p.locator('#username').fill(process.env.ORBE_DEV_USER_EMAIL);await p.locator('#password').fill(process.env.ORBE_DEV_USER_PASSWORD);await p.locator('#kc-login').click();
await p.getByRole('button',{name:'Sair',exact:true}).waitFor();
await p.goto('http://localhost:3000/departments/operations?module=fiscal');
await p.getByText('Configurações de cálculo').first().click();
const s=p.getByText(/Situação das empresas ·/);await s.click();console.log(await s.innerText());
await p.getByRole('button',{name:/Abrir detalhes/}).first().click();
console.log((await p.getByRole('dialog').innerText()).slice(0,700));
}finally{await b.close();}
