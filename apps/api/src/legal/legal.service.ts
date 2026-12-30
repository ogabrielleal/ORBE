import { BadGatewayException, BadRequestException, ConflictException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { env } from '../config/env.js';
import { requiredRow } from '../database/required-row.js';
import { TenantDatabaseService } from '../database/tenant-database.service.js';
import { collectSource } from './fetch-source.js';
import { contexts, differences, readCities, readQuery, type Passage } from './text.js';

export type Found = {id: string; label: string; context: string; content: string; source: string; title: string; url: string; jurisdiction: string;
  versionId: string; status: 'approved' | 'replaced' | 'draft'; collectedAt: string; effectiveFrom: string | null; coverage: number; exact: boolean; score: number};
export type Filter = {state?: string; day: string; approvedOnly?: boolean; limit?: number};
type Review = {decision: 'approve' | 'reject'; effectiveFrom?: string; note?: string};
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const CHECK_DAYS = 7;
/** Measured with the questions of scripts/test/rag. Change them only with a new measurement. */
export const WEIGHTS = {topic: .3, subject: 1, all: .3, annex: .15, city: .4, opening: .5};

/** Laws collected from official pages. Every method opens its own short transaction. */
@Injectable()
export class LegalService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('Legal');
  private timer?: NodeJS.Timeout;
  private busy = false;
  constructor(private readonly db: TenantDatabaseService) {}

  onModuleInit() {
    if (env.NODE_ENV === 'test' || env.ORBE_PROCESS_ROLE === 'api' || !env.ORBE_AUTOMATION_USER_ID) return;
    this.timer = setInterval(() => void this.watch(), 3_600_000);
    this.timer.unref();
    void this.watch();
  }
  onModuleDestroy() { clearInterval(this.timer); }
  /** A few pages per hour, so that the official sites are not overloaded. */
  private async watch() {
    if (this.busy) return;
    this.busy = true;
    const user = env.ORBE_AUTOMATION_USER_ID;
    try {
      const due = await this.db.withUserContext(user, () => this.db.query<{id: string}>(`SELECT id FROM legal.sources
        WHERE active AND (last_checked_at IS NULL OR last_checked_at<now()-make_interval(days=>$1)) ORDER BY last_checked_at NULLS FIRST LIMIT 5`, [CHECK_DAYS]));
      for (const {id} of due.rows) await this.collect(user, id).catch(() => undefined);
    } catch (error) { this.logger.warn(error instanceof Error ? error.message.slice(0, 200) : 'Falha ao conferir a legislação'); }
    finally { this.busy = false; }
  }

  list(user: string) {
    return this.db.withUserContext(user, async () => (await this.db.query(`SELECT s.id,s.code,s.title,s.url,s.jurisdiction,s.topics,s.active,
        s.last_checked_at AS "checkedAt",s.last_status AS "checkStatus",s.last_error AS "checkError",
        v.id AS "versionId",v.number,v.status,v.characters,v.collected_at AS "collectedAt",v.effective_from AS "effectiveFrom",
        EXISTS(SELECT 1 FROM legal.versions a WHERE a.source_id=s.id AND a.status='approved') AS approved
      FROM legal.sources s LEFT JOIN LATERAL (SELECT * FROM legal.versions v WHERE v.source_id=s.id ORDER BY v.number DESC LIMIT 1) v ON true
      ORDER BY s.jurisdiction<>'BR',s.jurisdiction,s.title`)).rows);
  }

  /** Reads the official page and creates a version for review only when the text changed. */
  async collect(user: string, id: string) {
    const source = await this.db.withUserContext(user, async () => (await this.db.query<{url: string; title: string}>('SELECT url,title FROM legal.sources WHERE id=$1 AND active', [id])).rows[0]);
    if (!source) throw new NotFoundException('Norma não encontrada ou inativa.');
    // The download runs outside the transaction: a slow site must not hold a database connection.
    let page: Awaited<ReturnType<typeof collectSource>>;
    try { page = await collectSource(source.url); }
    catch (error) {
      const message = (error instanceof Error && !('cause' in error && error.cause) ? error.message : 'A página oficial não respondeu.').slice(0, 300);
      await this.db.withUserContext(user, () => this.db.query(`UPDATE legal.sources SET last_checked_at=now(),last_status='failed',last_error=$2 WHERE id=$1`, [id, message]));
      throw new BadGatewayException(message);
    }
    return this.db.withUserContext(user, async () => {
      await this.db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['legal:' + id]);
      const last = (await this.db.query<{number: number; sha256: string}>('SELECT number,sha256 FROM legal.versions WHERE source_id=$1 ORDER BY number DESC LIMIT 1', [id])).rows[0];
      const result = last?.sha256 === page.sha256 ? 'same' : last ? 'changed' : 'loaded';
      if (result !== 'same') {
        // Only the newest text waits for review.
        await this.db.query(`UPDATE legal.versions SET status='replaced' WHERE source_id=$1 AND status='draft'`, [id]);
        const version = requiredRow(await this.db.query<{id: string}>(`INSERT INTO legal.versions(source_id,number,sha256,characters) VALUES($1,$2,$3,$4) RETURNING id`,
          [id, (last?.number ?? 0) + 1, page.sha256, page.characters]));
        await this.db.query(`INSERT INTO legal.passages(version_id,position,label,content,context)
          SELECT $1,i,label,content,context FROM unnest($2::text[],$3::text[],$4::text[]) WITH ORDINALITY u(label,content,context,i)`,
        [version.id, page.passages.map(p => p.label.slice(0, 60)), page.passages.map(p => p.content), contexts(source.title, page.passages)]);
      }
      await this.db.query('UPDATE legal.sources SET last_checked_at=now(),last_status=$2,last_error=NULL WHERE id=$1', [id, result]);
      return {result, passages: page.passages.length, characters: page.characters};
    });
  }

  version(user: string, id: string) {
    return this.db.withUserContext(user, async () => {
      const version = (await this.db.query<{sourceId: string}>(`SELECT v.id,v.source_id AS "sourceId",v.number,v.status,v.sha256,v.characters,v.collected_at AS "collectedAt",
        v.effective_from AS "effectiveFrom",v.review_note AS note,s.title,s.url FROM legal.versions v JOIN legal.sources s ON s.id=v.source_id WHERE v.id=$1`, [id])).rows[0];
      if (!version) throw new NotFoundException('Versão não encontrada.');
      const read = async (where: string, value: string) => (await this.db.query<Passage>(`SELECT p.label,p.content FROM legal.passages p
        JOIN legal.versions v ON v.id=p.version_id WHERE ${where} ORDER BY p.position`, [value])).rows;
      const passages = await read('v.id=$1', id), approved = await read(`v.source_id=$1 AND v.status='approved'`, version.sourceId);
      return {...version, passages: passages.slice(0, 1500), changes: approved.length ? differences(approved, passages).slice(0, 300) : null};
    });
  }

  review(user: string, id: string, body: Review) {
    if (!['approve', 'reject'].includes(body?.decision) || (body.effectiveFrom && !(DAY.test(body.effectiveFrom) && !Number.isNaN(Date.parse(body.effectiveFrom)))) || (body.note?.length ?? 0) > 1000)
      throw new BadRequestException('Conferência inválida.');
    if (body.decision === 'reject' && !body.note?.trim()) throw new BadRequestException('Informe o motivo da recusa.');
    return this.db.withUserContext(user, async () => {
      const version = (await this.db.query<{source: string; status: string}>('SELECT source_id AS source,status FROM legal.versions WHERE id=$1 FOR UPDATE', [id])).rows[0];
      if (!version) throw new NotFoundException('Versão não encontrada.');
      if (version.status !== 'draft') throw new ConflictException('Esta versão já foi conferida ou substituída.');
      if (body.decision === 'approve') await this.db.query(`UPDATE legal.versions SET status='replaced' WHERE source_id=$1 AND status='approved'`, [version.source]);
      await this.db.query('UPDATE legal.versions SET status=$2,effective_from=$3,reviewed_by=$4,reviewed_at=now(),review_note=$5 WHERE id=$1',
        [id, body.decision === 'approve' ? 'approved' : 'rejected', body.effectiveFrom || null, user, body.note?.trim() || null]);
      return {id, status: body.decision === 'approve' ? 'approved' : 'rejected'};
    });
  }

  /** A long article is divided in parts. The first ones found also bring the beginning of the article, where the rule is. */
  async withOpenings(found: Found[]): Promise<Found[]> {
    const divided = found.slice(0, 4).filter(f => /· parte (?!1$)\d+$/.test(f.label));
    if (!divided.length) return found;
    const {rows} = await this.db.query<Pick<Found, 'id' | 'label' | 'context' | 'content' | 'versionId'>>(`SELECT p.id,p.label,p.context,p.content,p.version_id AS "versionId"
      FROM legal.passages p JOIN unnest($1::uuid[],$2::text[]) u(version,label) ON p.version_id=u.version AND p.label=u.label`,
    [divided.map(f => f.versionId), divided.map(f => f.label.replace(/\d+$/, '1'))]);
    return found.flatMap(f => {
      const opening = divided.includes(f) && rows.find(r => r.versionId === f.versionId && r.label === f.label.replace(/\d+$/, '1'));
      return opening ? [{...f, ...opening}, f] : [f];
    });
  }

  /** Must run inside an open context. Chooses the text in force on the day and never mixes states. */
  async search(question: string, filter: Filter): Promise<Found[]> {
    if (typeof question !== 'string' || question.trim().length < 3 || question.length > 500) throw new BadRequestException('Digite de 3 a 500 caracteres.');
    if (!DAY.test(filter.day) || Number.isNaN(Date.parse(filter.day))) throw new BadRequestException('Data inválida.');
    if (filter.state && !/^[A-Z]{2}$/.test(filter.state)) throw new BadRequestException('UF inválida.');
    const cities = filter.state ? (await this.db.query<{city: string}>('SELECT DISTINCT city FROM legal.sources WHERE active AND city IS NOT NULL AND jurisdiction=$1', [filter.state])).rows.map(r => r.city) : [];
    const {named, rest} = readCities(question, cities);
    const {text, articles, terms, meanings, taxes, subject, subjectTerms, subjectMeanings} = readQuery(rest);
    return (await this.db.query<Found>(`WITH words AS (
        SELECT DISTINCT w FROM regexp_split_to_table(plainto_tsquery('legal.pt',$1)::text,' & ') w WHERE w<>''
        UNION SELECT '('||(plainto_tsquery('legal.pt',a)||plainto_tsquery('legal.pt',b))::text||')' FROM unnest($7::text[],$8::text[]) u(a,b)),
      subject AS (
        SELECT DISTINCT w FROM regexp_split_to_table(plainto_tsquery('legal.pt',$11)::text,' & ') w WHERE w<>''
        UNION SELECT '('||(plainto_tsquery('legal.pt',a)||plainto_tsquery('legal.pt',b))::text||')' FROM unnest($12::text[],$13::text[]) u(a,b)),
      asked AS MATERIALIZED (SELECT (SELECT string_agg(w,' | ') FROM words)::tsquery AS everything,
        coalesce((SELECT string_agg(w,' | ') FROM subject),(SELECT string_agg(w,' | ') FROM words))::tsquery AS subject),
      texts AS MATERIALIZED (
        SELECT v.id,v.status,v.collected_at,v.effective_from,s.code,s.title,s.url,s.jurisdiction,(s.city IS NOT NULL)::int AS city,
          -- A law about one tax is more specific than a law about several.
          (s.topics && $9::text[])::int/sqrt(greatest(cardinality(s.topics),1)) AS topic FROM legal.sources s
        CROSS JOIN LATERAL (SELECT v.* FROM legal.versions v WHERE v.source_id=s.id AND (v.status='approved' OR (v.status='replaced' AND v.reviewed_by IS NOT NULL)
            OR (v.status='draft' AND NOT $5)) AND (v.effective_from IS NULL OR v.effective_from<=$3::date)
          ORDER BY v.status='draft',v.effective_from DESC NULLS LAST,v.number DESC LIMIT 1) v
        WHERE s.active AND (s.jurisdiction='BR' OR s.jurisdiction=$2) AND (s.city IS NULL OR s.city=ANY($10::text[]))),
      matches AS MATERIALIZED (SELECT w,p.id FROM words JOIN legal.passages p ON p.search @@ w::tsquery WHERE p.version_id IN (SELECT id FROM texts)),
      -- A rare word says more about the question than a common one, such as "receita" in a tax law.
      weights AS MATERIALIZED (SELECT w,ln(1+(SELECT count(*) FROM legal.passages WHERE version_id IN (SELECT id FROM texts))::float8/(1+count(m.id))) AS weight
        FROM words LEFT JOIN matches m USING(w) GROUP BY w),
      covered AS (SELECT m.id,sum(weight)/(SELECT sum(weight) FROM weights) AS coverage FROM matches m JOIN weights USING(w) GROUP BY m.id),
      picked AS (
        SELECT p.*,t.status,t.collected_at,t.effective_from,t.code,t.title,t.url,t.jurisdiction,t.topic,t.city,split_part(p.label,' ·',1)=ANY($4::text[]) AS exact,
          coalesce(c.coverage,CASE WHEN EXISTS(SELECT 1 FROM words) THEN 0 ELSE 1 END)::float8 AS coverage
        FROM texts t JOIN legal.passages p ON p.version_id=t.id LEFT JOIN covered c ON c.id=p.id
        WHERE c.id IS NOT NULL OR split_part(p.label,' ·',1)=ANY($4::text[])
        ORDER BY exact DESC,coalesce(c.coverage,0)+t.topic*0.2 DESC,t.code,p.position LIMIT 150),
      scored AS (SELECT *,coverage+coalesce(ts_rank_cd(search,(SELECT subject FROM asked),33),0)*$14::float8+coalesce(ts_rank_cd(search,(SELECT everything FROM asked),33),0)*$15::float8
          -- The opening of the article holds the rule.
          +coalesce(ts_rank_cd(to_tsvector('legal.pt',left(content,220)),(SELECT everything FROM asked),33),0)*$19::float8
          +exact::int*0.7+topic*$16::float8+city*$17::float8-(label LIKE 'Anexo%')::int*$18::float8 AS score FROM picked),
      -- One passage per article, so that a long article does not hide the others.
      best AS (SELECT DISTINCT ON (version_id,split_part(label,' ·',1)) * FROM scored ORDER BY version_id,split_part(label,' ·',1),score DESC,position)
      SELECT id,label,context,content,code AS source,title,url,jurisdiction,version_id AS "versionId",status,collected_at AS "collectedAt",
        effective_from AS "effectiveFrom",coverage,exact,score::float8 AS score
      FROM best ORDER BY score DESC,code,position LIMIT $6`,
    [text, filter.state ?? '', filter.day, articles, filter.approvedOnly ?? false, Math.min(filter.limit ?? 10, 30), terms, meanings, taxes,
      named, subject, subjectTerms, subjectMeanings, WEIGHTS.subject, WEIGHTS.all, WEIGHTS.topic, WEIGHTS.city, WEIGHTS.annex, WEIGHTS.opening])).rows;
  }
}
/** Below this, the passages do not support an answer. */
export const supported = (found: Pick<Found, 'exact' | 'coverage'>) => found.coverage >= (found.exact ? .34 : .6);
