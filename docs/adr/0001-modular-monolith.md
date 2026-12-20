# ADR-0001: Start with a modular monolith

- Status: Accepted
- Date: 2026-12-04
- Owners: Product and Technology

## Context

The first product release must be affordable to build, test and operate while the team is small. The ERP spans many departments, but the initial workload and independent deployment requirements are not yet known.

## Decision

Build one NestJS API organized into explicit domain modules, one Next.js web application, and one PostgreSQL transactional database. Use asynchronous messaging only for work that should not block an HTTP request. Do not split modules into microservices in the foundation phase.

## Consequences

- Lower deployment and operational complexity.
- Easier transactions across related modules.
- Module boundaries, events and adapters must be maintained so that later extraction remains possible.
- A single API deployment scales vertically/horizontally before any module is extracted.
