#!/usr/bin/env node
// Stand-in for browser-lock.js: logs the command so the test can see acquire / release calls.
const fs = require('fs'); fs.appendFileSync(process.env.LOCK_LOG, process.argv.slice(2).join(' ') + '\n');
console.log(process.argv[2] === 'acquire' ? 'LOCK ACQUIRED (stub)' : 'ok (stub)');
