const { connect } = require('../db/store');
const { reconcile, shift } = require('../routes/work');
const { today } = require('../lib/practice-days');
async function main() {
  const [firm, through] = process.argv.slice(2);
  const db = await connect();
  try {
    console.log(await db.scope(firm, true, (d) => reconcile(d, through || shift(today().slice(0, 7), 1))));
  } finally {
    await db.close();
  }
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
