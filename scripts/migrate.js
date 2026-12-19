const { connect } = require('../db/store');
async function main() {
  const db = await connect({ admin: true });
  try {
    await db.migrate();
    console.log('Duesk schema ready');
  } finally {
    await db.close();
  }
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
