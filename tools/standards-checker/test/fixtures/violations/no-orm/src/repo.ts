// EXPECT no-orm: 2 — the knex import and the @prisma/client require.
// ADR-0004 rejected ORMs and query builders; 'pg' is the only permitted data dependency.
import knex from 'knex';

const prisma = require('@prisma/client');

export const db = knex({ client: 'pg' });
export const client = prisma;
