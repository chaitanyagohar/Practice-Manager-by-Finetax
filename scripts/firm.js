const { connect } = require('../db/store');
const { provision } = require('../middleware/auth');
async function main() {
  const [firm, name, username] = process.argv.slice(2);
  const db = await connect({ admin: true });
  try {
    await provision(db, firm, name, username, process.env.DUESK_INITIAL_PASSWORD);
    console.log('Workspace created', firm);
  } finally {
    await db.close();
  }
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
