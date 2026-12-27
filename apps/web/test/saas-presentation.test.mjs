import {test} from "node:test";
import assert from "node:assert/strict";
import {formatSaasMetric,saasMetricGroups,saasMetricLabel,saasDisplayValue,saasStatusLabel,parseSaasDiscount} from "../lib/saas-presentation.ts";

test("all twelve platform dashboard fields have natural Portuguese labels and descriptions",()=>{
 const expected=["active_subscriptions","trials","past_due","mrr_cents","open_receivables_cents","collected_month_cents","overdue_invoices","canceled_this_month","arr_cents","arpu_cents","churn_rate_bps","ltv_estimate_cents"];
 const actual=saasMetricGroups.flatMap(group=>group.metrics.map(metric=>metric.key));
 assert.deepEqual([...actual].sort(),expected.sort());
 assert.equal(saasMetricLabel("active_subscriptions"),"Assinaturas ativas");
 assert.ok(saasMetricGroups.flatMap(g=>g.metrics).every(m=>m.label&&!m.label.includes("_")&&m.description.length>5));
});

test("money and basis-point percentage are formatted without changing the underlying value",()=>{
 assert.match(formatSaasMetric("123456","money"),/1\.234,56/);
 assert.equal(formatSaasMetric(125,"percent"),"1,25%");
 assert.equal(formatSaasMetric("0","count"),"0");
 assert.equal(formatSaasMetric(null,"money"),"Não disponível");
 assert.equal(formatSaasMetric("900719925474099301","money").replace(/[^\d]/g,""),"900719925474099301");
 assert.match(formatSaasMetric("-1","money"),/-.*0,01/);
});

test("common statuses and billing terms are human-readable, and machine values are not mutated",()=>{
 const row={status:"past_due",discount_type:"percent",discount_value:125,cancelAtPeriodEnd:false};
 assert.equal(saasDisplayValue("status",row),"Em atraso");
 assert.equal(saasDisplayValue("discount_value",row),"1,25%");
 assert.equal(saasDisplayValue("cancelAtPeriodEnd",row),"Não");
 assert.equal(row.status,"past_due");
 assert.equal(saasStatusLabel("trialing"),"Em período de teste");
});

test("coupon input converts ordinary amounts and percentages exactly to API integers",()=>{
 assert.equal(parseSaasDiscount("10","percent"),1000);
 assert.equal(parseSaasDiscount("10,25","percent"),1025);
 assert.equal(parseSaasDiscount("25,90","fixed"),2590);
 assert.equal(parseSaasDiscount("0,01","fixed"),1);
 assert.equal(parseSaasDiscount("100","percent"),10000);
 assert.equal(parseSaasDiscount("100,01","percent"),null);
 for(const invalid of ["","-1","0","10,123","1e3","1.000,00"])assert.equal(parseSaasDiscount(invalid,"percent"),null);
});
