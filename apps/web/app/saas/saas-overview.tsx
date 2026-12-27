import type {ReactNode} from "react";
import { formatSaasMetric, saasMetricGroups, saasMetricIsPositive, saasMetricLabel } from "../../lib/saas-presentation";
import styles from "./overview.module.css";
type Row=Record<string,unknown>;
type Props={dashboard:Row|null;loading:boolean;error:string;updatedAt:string|null;onSubscriptions:()=>void;onInvoices:()=>void};
function fallbackValue(key:string,value:unknown):ReactNode{
  if(value===null||value===undefined)return "Não disponível";
  if(key.endsWith("_cents"))return formatSaasMetric(value,"money");
  if(key.endsWith("_bps"))return formatSaasMetric(value,"percent");
  if(typeof value==="object")return <pre>{JSON.stringify(value,null,2)}</pre>;
  return String(value);
}
export function SaasOverview({dashboard,loading,error,updatedAt,onSubscriptions,onInvoices}:Props){
 const others=Object.entries(dashboard??{}).filter(([key])=>!saasMetricLabel(key));
 return <div className={styles.overview}>
  <section className={styles.hero} aria-labelledby="saas-overview-heading">
   <div><span className={styles.kicker}>Gestão da plataforma</span><h2 id="saas-overview-heading">Seu negócio em números</h2><p>Entenda a carteira de assinaturas, os recebimentos e o que precisa de atenção.</p></div>
   {updatedAt&&<p className={styles.updated}>Consulta atualizada em {new Date(updatedAt).toLocaleString("pt-BR",{dateStyle:"short",timeStyle:"short"})}</p>}
  </section>
  {loading&&<p className={styles.notice} role="status">{dashboard?"Atualizando indicadores…":"Carregando indicadores da plataforma…"}</p>}
  {error&&<p className={styles.error} role="alert">{dashboard?"Não foi possível atualizar. Os valores da última consulta bem-sucedida permanecem abaixo.":"Não foi possível consultar os indicadores."} {error}</p>}
  {dashboard&&saasMetricGroups.map(group=><section key={group.id} className={styles.group} aria-labelledby={"saas-group-"+group.id}>
   <div className={styles.groupHeader}><div><h3 id={"saas-group-"+group.id}>{group.title}</h3><p>{group.description}</p></div>
    {group.id==="attention"&&<button className={styles.textAction} type="button" onClick={onSubscriptions}>Consultar assinaturas</button>}
    {group.id==="finance"&&<button className={styles.textAction} type="button" onClick={onInvoices}>Consultar faturas</button>}
   </div>
   <div className={group.id==="summary"?styles.primaryGrid:styles.metricGrid}>
    {group.metrics.map(metric=>{
      const attention=metric.attention&&saasMetricIsPositive(dashboard[metric.key]);
      return <article key={metric.key} className={[styles.metric,group.id==="summary"?styles.primary:"",attention?styles.attention:""].filter(Boolean).join(" ")}>
       <div className={styles.metricTop}><h4>{metric.label}</h4>{attention&&<span className={styles.badge}>Acompanhar</span>}</div>
       <strong className={styles.metricValue}>{formatSaasMetric(dashboard[metric.key],metric.kind)}</strong><p>{metric.description}</p>
      </article>;
    })}
   </div>
  </section>)}
  {others.length>0&&<details className={styles.additional}><summary>Outros indicadores disponíveis ({others.length})</summary><dl>{others.map(([key,value],i)=><div key={key}><dt>Indicador adicional {i+1}</dt><dd>{fallbackValue(key,value)}</dd><details><summary>Referência técnica</summary><code>{key}</code></details></div>)}</dl></details>}
 </div>;
}
