'use client';

import { stateNames } from '../../lib/choices';
import { codes } from '../../lib/portal';
import { Picker, useCities } from '../picker';
import { DateField, Select, Text } from './ui';
import s from './portal.module.css';

export type Dependent = {name: string; birthDate: string; cpf: string; relation: string; incomeTax: boolean; familyAllowance: boolean};
export type Person = Record<string, any> & {dependents?: Dependent[]};
type Props = {value: Person; change: (fields: Person) => void; disabled?: boolean; short?: boolean};

/** Data that the company or the candidate fills in, with the same fields and the same rules. */
export function PersonFields({value, change, disabled, short}: Props) {
  const cities = useCities(), set = (key: string) => (next: string) => change({...value, [key]: next}), v = (key: string) => String(value[key] ?? ''), common = {disabled};
  return <>
    <div className={s.form}>
      <Text label="Nome completo" required wide value={v('name')} change={set('name')} {...common}/>
      <Text label="CPF" required numeric max={14} value={v('cpf')} change={set('cpf')} {...common}/>
      <DateField label="Data de nascimento" required value={v('birthDate')} change={set('birthDate')} {...common}/>
    </div>
    {!short && <>
      <div className={s.form} style={{marginTop: 14}}>
        <Text label="Nome social" hint="Só se a pessoa usar" value={v('socialName')} change={set('socialName')} {...common}/>
        <Select label="Sexo" options={codes.sex} value={v('sex')} change={set('sex')} {...common}/>
        <Select label="Raça ou cor" hint="Autodeclaração, exigida pela Lei 14.553" options={codes.race} value={v('race')} change={set('race')} {...common}/>
        <Select label="Escolaridade" options={codes.education} value={v('education')} change={set('education')} {...common}/>
        <Select label="Estado civil" options={codes.marital} value={v('maritalStatus')} change={set('maritalStatus')} {...common}/>
        <Select label="Deficiência" hint="Só se a pessoa quiser declarar" options={codes.disability} value={v('disability')} change={set('disability')} {...common}/>
        <Picker label="Nacionalidade" free options={codes.country} hint="Outro país: código do eSocial" value={v('nationality')} change={set('nationality')} {...common}/>
        <Picker label="País de nascimento" free options={codes.country} value={v('birthCountry')} change={set('birthCountry')} {...common}/>
        {v('nationality') && v('nationality') !== '105' && <>
          <Select label="Tempo de residência" options={codes.immigrantTime} value={v('immigrantTime')} change={set('immigrantTime')} {...common}/>
          <Select label="Condição de imigrante" options={codes.immigrantCondition} value={v('immigrantCondition')} change={set('immigrantCondition')} {...common}/></>}
      </div>
      <h3>Endereço e contato</h3>
      <div className={s.form}>
        <Text label="CEP" numeric max={10} value={v('zip')} change={set('zip')} {...common}/>
        <Picker label="Município" options={cities} placeholder="Digite a cidade" value={v('cityCode')} change={code => change({...value, cityCode: code, state: cities.find(c => c.value === code)?.text.slice(-2) ?? v('state')})} {...common}/>
        <Select label="UF" options={Object.entries(stateNames).map(([code, name]) => ({value: code, text: code + ' · ' + name}))} value={v('state')} change={set('state')} {...common}/>
        <Text label="Rua ou avenida" max={120} value={v('street')} change={set('street')} {...common}/>
        <Text label="Número" max={10} hint="Use S/N se não houver" value={v('number')} change={set('number')} {...common}/>
        <Text label="Complemento" max={60} value={v('complement')} change={set('complement')} {...common}/>
        <Text label="Bairro" max={90} value={v('district')} change={set('district')} {...common}/>
        <Text label="Telefone" type="tel" max={20} value={v('phone')} change={set('phone')} {...common}/>
        <Text label="E-mail" type="email" max={160} value={v('email')} change={set('email')} {...common}/>
      </div></>}
  </>;
}
export function DependentFields({value, change, disabled}: Omit<Props, 'short'>) {
  const list = value.dependents ?? [], put = (index: number, fields: Partial<Dependent>) => change({...value, dependents: list.map((d, i) => i === index ? {...d, ...fields} : d)});
  return <div className={s.grid}>
    {!list.length && <p className={s.muted}>Sem dependentes. Inclua se houver direito a dedução no imposto de renda ou a salário-família.</p>}
    {list.map((d, i) => <fieldset key={i} className={s.panel} style={{margin: 0}}><legend className={s.muted}>Dependente {i + 1}</legend>
      <div className={s.form}>
        <Text label="Nome" required value={d.name} change={name => put(i, {name})} disabled={disabled}/>
        <Select label="Parentesco" required options={codes.relation} value={d.relation} change={relation => put(i, {relation})} disabled={disabled}/>
        <DateField label="Data de nascimento" required value={d.birthDate} change={birthDate => put(i, {birthDate})} disabled={disabled}/>
        <Text label="CPF" numeric max={14} value={d.cpf} change={cpf => put(i, {cpf})} disabled={disabled}/>
        <div className={s.toggles}>
          <label className={s.toggle}><input type="checkbox" checked={d.incomeTax} disabled={disabled} onChange={e => put(i, {incomeTax: e.target.checked})}/><span>Imposto de renda</span></label>
          <label className={s.toggle}><input type="checkbox" checked={d.familyAllowance} disabled={disabled} onChange={e => put(i, {familyAllowance: e.target.checked})}/><span>Salário-família</span></label>
          {!disabled && <button type="button" className={s.link} onClick={() => change({...value, dependents: list.filter((_, at) => at !== i)})}>Retirar</button>}
        </div>
      </div></fieldset>)}
    {!disabled && list.length < 20 && <div><button type="button" className={s.secondary} onClick={() => change({...value, dependents: [...list, {name: '', birthDate: '', cpf: '', relation: '', incomeTax: true, familyAllowance: false}]})}>Incluir dependente</button></div>}
  </div>;
}
/** A dependent still being typed is left out of the draft: the API only accepts complete ones. */
export const completePerson = (person: Person): Person => ({...person, ...(person.dependents ? {dependents: person.dependents.filter(d => d.name.trim().length > 1 && d.birthDate && d.relation)} : {})});
export const incompleteDependents = (person: Person) => (person.dependents ?? []).length - (completePerson(person).dependents ?? []).length;
