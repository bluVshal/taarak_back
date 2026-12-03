import { pool } from '../src/db.js'
import { resetDatabase } from '../src/lib/reset.js'

try {
  await resetDatabase()
  const { rows: [r] } = await pool.query(`
    SELECT (SELECT count(*) FROM branches) AS branches, (SELECT count(*) FROM members) AS members,
           (SELECT count(*) FROM transactions) AS transactions, (SELECT count(*) FROM offers) AS offers,
           (SELECT count(*) FROM festivals) AS festivals`)
  console.log(`Database reset: ${r.branches} branches, ${r.members} sample members, ${r.transactions} past sales, ${r.offers} offers, ${r.festivals} festivals.`)
} finally {
  await pool.end()
}
