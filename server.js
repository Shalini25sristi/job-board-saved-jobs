const path = require('node:path');
const { createApp } = require('./src/app');

const port = Number(process.env.PORT) || 3000;
const dataDir = path.join(__dirname, 'data');

const app = createApp({
  jobsFile: path.join(dataDir, 'jobs.json'),
  savedFile: path.join(dataDir, 'saved.json'),
});

app.listen(port, () => {
  console.log(`Job board running at http://localhost:${port}`);
});
